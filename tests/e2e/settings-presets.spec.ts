import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { visualControls } from '../../src/game/GraphicsSettings';
import { ignite, closeSettings, openSettings } from './settings';

const category = async (page: Page, name: string) => {
  await openSettings(page); await page.locator(`[data-settings-target="${name}"]`).click();
  const expand = page.locator(`#settings-${name} [data-settings-expand]`); if (await expand.count()) await expand.click();
};
const metric = (page: Page, name: string) => page.locator(`[data-metric="${name}"]`);

test('rejects reversed active ranges while allowing a return to natural terrain after invalid drafts', async ({ page }) => {
  await page.goto('/?seed=FLEET-FLAT'); await category(page, 'world');
  await page.locator('#elevation-mode').selectOption('fixed');
  await page.locator('#altitude-min').fill('1200'); await page.locator('#altitude-max').fill('200');
  await page.locator('#world-options button[type="submit"]').click(); await expect(page.locator('#explorer')).toBeVisible();
  await page.locator('#elevation-mode').selectOption('cycles'); await page.locator('#climb-min').fill('75');
  await page.locator('#elevation-mode').selectOption('natural');
  await page.locator('#mountain-height').selectOption('range'); await page.locator('#mountain-min').fill('5000');
  await page.locator('#mountain-height').selectOption('natural');
  await page.locator('#world-options button[type="submit"]').click(); await expect(page.locator('#explorer')).toBeHidden();
  await expect(metric(page, 'Climb range')).toHaveText('natural'); await expect(metric(page, 'Road ready')).toHaveText('yes');
});

test('applies absolute altitude, mountain and vegetation controls and retains them after a new seed', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/?seed=FLEET-FLAT'); await category(page, 'world');
  await page.locator('#mountain-height').selectOption('range');
  await page.locator('#mountain-min').fill('100'); await page.locator('#mountain-max').fill('500');
  await page.locator('#mountain-density').fill('150'); await page.locator('#vegetation-density').fill('0');
  await page.locator('#elevation-mode').selectOption('fixed');
  await page.locator('#altitude-min').fill('600'); await page.locator('#altitude-max').fill('900');
  await page.locator('#elevation-direction').selectOption('down');
  await page.locator('#world-options button[type="submit"]').click();
  await expect(metric(page, 'Road ready')).toHaveText('yes');
  await expect(metric(page, 'Climb range')).toHaveText('fixed 600–900 m');
  await expect(metric(page, 'Mountain range')).toHaveText('100–500 m');
  await expect(metric(page, 'Mountain density')).toHaveText('150%');
  await expect(metric(page, 'Vegetation density')).toHaveText('0%');
  await expect(metric(page, 'Tree canopies')).toHaveText('0');
  await page.locator('#drive-toggle').click(); await ignite(page); await expect(page.locator('#drive-hud')).toBeVisible();
  await page.keyboard.down('KeyW');
  await expect.poll(async () => Number(await page.locator('#vehicle-speed').textContent())).toBeGreaterThan(3); await page.keyboard.up('KeyW');
  await category(page, 'world'); await page.locator('#random-world').click();
  await expect(metric(page, 'Road ready')).toHaveText('yes');
  await category(page, 'world'); await expect(page.locator('#altitude-min')).toHaveValue('600');
  await expect(page.locator('#mountain-density')).toHaveValue('150');
  await page.locator('#elevation-mode').selectOption('random'); await page.locator('#world-options button[type="submit"]').click();
  await expect(metric(page, 'Climb range')).toHaveText('random 600–900 m');
  expect(errors).toEqual([]);
});

test('saves and reloads local presets, exports and imports JSON without applying before confirmation', async ({ page }) => {
  await page.goto('/?seed=FLEET-FLAT'); await category(page, 'driving');
  await page.locator('#vehicle-kind').selectOption('suv'); await page.locator('#hud-style').selectOption('dial');
  await page.locator('#engine-response').fill('125');
  await page.locator('#vehicle-max-speed').fill('75'); await page.locator('#steering-assist').uncheck();
  await page.locator('#road-grip').fill('45'); await page.locator('#handbrake-strength').fill('75'); await page.locator('#countersteer-assist').fill('35');
  await page.locator('#drift-min-speed').fill('55'); await page.locator('#drift-delay').fill('600'); await page.locator('#stability-assist').fill('80');
  await category(page, 'weather'); await page.locator('#weather-rain').check();
  await category(page, 'audio'); await page.locator('#music-ducking').fill('65'); await page.locator('#collision-volume').fill('40');
  await page.locator('#wet-tire-volume').fill('95'); await page.locator('#music-rhythm-volume').fill('25');
  await category(page, 'world'); await page.locator('#mountain-density').fill('125');
  await category(page, 'graphics'); await page.locator('#vegetation-lod').fill('50');
  await page.locator('#distant-trees').fill('25'); await page.locator('#vehicle-detail-distance').fill('120');
  await page.locator('#parked-detail-limit').fill('8'); await page.locator('#garage-cache').fill('5');
  for (const [id, value] of [['tree-density', '45'], ['ground-density', '20'], ['flower-density', '65'], ['rock-density', '35'], ['detail-distance', '175'], ['frame-limit', '3']]) await page.locator(`#${id}`).fill(value);
  await category(page, 'traffic'); await page.locator('#traffic-scenario').selectOption('stopgo');
  await category(page, 'presets'); await page.locator('#preset-name').fill('雨中山路'); await page.locator('#preset-save').click();
  await expect(page.locator('#preset-status')).toContainText('已保存');
  const downloadPromise = page.waitForEvent('download'); await page.locator('#preset-export').click();
  const download = await downloadPromise, buffer = await readFile((await download.path())!);
  const saved = JSON.parse(buffer.toString());
  expect(saved.world.mountainDensity).toBe(1.25); expect(saved.settings['vehicle-max-speed']).toBe(75);
  expect(saved.factorySpeed).toBe(false); expect(saved.position).toBeUndefined();
  expect(saved.version).toBe(20); expect(saved.settings['road-grip']).toBe(45);
  for (const [id, value] of [['drift-min-speed', 55], ['drift-delay', 600], ['stability-assist', 80], ['parked-detail-limit', 8], ['garage-cache', 5]]) expect(saved.settings[id]).toBe(value);
  expect(saved.settings['engine-response']).toBe(125); expect(saved.settings['music-ducking']).toBe(65); expect(saved.settings['collision-volume']).toBe(40);
  expect(saved.settings['wet-tire-volume']).toBe(95); expect(saved.settings['music-rhythm-volume']).toBe(25);
  expect(saved.settings['vegetation-lod']).toBe(50); expect(saved.settings['distant-trees']).toBe(25);
  expect(saved.settings['vehicle-detail-distance']).toBe(120); expect(saved.settings['traffic-scenario']).toBe('stopgo');
  expect(saved.settings['tree-density']).toBe(45); expect(saved.settings['ground-density']).toBe(20);
  expect(saved.settings['flower-density']).toBe(65); expect(saved.settings['rock-density']).toBe(35);
  expect(saved.settings['detail-distance']).toBe(175); expect(saved.settings['frame-limit']).toBe(3);
  expect(saved.settings['handbrake-strength']).toBe(75); expect(saved.settings['countersteer-assist']).toBe(35);
  await page.reload(); await category(page, 'presets');
  await expect(page.locator('#preset-list option')).toHaveText(['雨中山路']);
  await expect(metric(page, 'Mountain density')).toHaveText('100%');
  await page.locator('#preset-apply').click();
  await expect(metric(page, 'Mountain density')).toHaveText('125%');
  await category(page, 'driving'); await expect(page.locator('#vehicle-kind')).toHaveValue('suv');
  await expect(page.locator('#vehicle-max-speed')).toHaveValue('75'); await expect(page.locator('#steering-assist')).not.toBeChecked();
  await expect(page.locator('#road-grip')).toHaveValue('45'); await expect(page.locator('#handbrake-strength')).toHaveValue('75');
  await expect(page.locator('#countersteer-assist')).toHaveValue('35');
  await expect(page.locator('#drift-min-speed')).toHaveValue('55'); await expect(page.locator('#drift-delay')).toHaveValue('600');
  await expect(page.locator('#stability-assist')).toHaveValue('80');
  await expect(page.locator('#drive-hud')).toHaveAttribute('data-style', 'dial');
  await page.locator('#vehicle-max-speed').fill('40');
  await category(page, 'presets'); await page.locator('#preset-import').setInputFiles({ name: 'trip.json', mimeType: 'application/json', buffer });
  await expect(page.locator('#preset-status')).toContainText('已校验');
  await expect(metric(page, 'Vehicle speed limit')).toHaveText('40.0 km/h');
  await page.locator('#preset-apply').click(); await expect(metric(page, 'Vehicle speed limit')).toHaveText('75.0 km/h');
  const repeatDownload = page.waitForEvent('download'); await page.locator('#preset-export').click();
  const restored = JSON.parse(await readFile((await (await repeatDownload).path())!, 'utf8'));
  expect(restored).toEqual(saved);
  for (const channel of ['wet-tire', 'gravel', 'skid', 'brake', 'air-brake', 'wiper', 'music-harmony', 'music-rhythm'])
    delete restored.settings[`${channel}-volume`];
  await page.locator('#preset-import').setInputFiles({ name: 'old-trip.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(restored)) });
  await expect(page.locator('#preset-status')).toContainText('已校验');
  await page.locator('#preset-apply').click(); await category(page, 'audio');
  await expect(page.locator('#wet-tire-volume')).toHaveValue('75');
  await expect(page.locator('#music-rhythm-volume')).toHaveValue('100');
  await expect(page.locator('#collision-volume')).toHaveValue('40');
  await category(page, 'presets');
  await page.locator('#preset-list').selectOption('0'); await page.locator('#preset-delete').click();
  await page.reload(); await category(page, 'presets'); await expect(page.locator('#preset-list option')).toHaveText(['尚无预设']);
});

test('previews graphics, exports a selection without applying it and opens released format 20 files', async ({ page }) => {
  await page.goto('/?seed=FLEET-FLAT'); await category(page, 'graphics');
  const defaults = await page.evaluate(ids => Object.fromEntries(ids.map(id => [id, Number((document.getElementById(id) as HTMLInputElement).defaultValue)])), [...visualControls, 'rail-friction']);
  const changes = { 'color-grade': 3, 'water-reflections': 2, 'reflection-interval': 5, 'render-scale': 75, 'motion-blur': 25,
    'adaptive-target': 2, 'adaptive-floor': 85, 'film-temperature': 120, 'film-saturation': 75, 'film-contrast': 95, vignette: 35, 'film-grain': 15 };
  for (const [id, value] of Object.entries(changes)) await page.locator(`#${id}`).fill(String(value));
  await category(page, 'presets'); await page.locator('#preset-name').fill('云海 / 胶片'); await page.locator('#preset-save').click();
  await category(page, 'graphics'); await page.locator('#graphics-preset').selectOption('minimal');
  await category(page, 'presets');
  await expect(page.locator('#preset-summary')).toContainText('75%');
  await expect(page.locator('#preset-summary')).toContainText('768');
  await expect(page.locator('#preset-graphics-diff')).toContainText('35% → 75%');
  const downloadPromise = page.waitForEvent('download'); await page.locator('#preset-export-selected').click();
  const download = await downloadPromise, buffer = await readFile((await download.path())!);
  expect(download.suggestedFilename()).toMatch(/^cloud-roads-云海_胶片-\w+-75pct\.json$/);
  const saved = JSON.parse(buffer.toString()); expect(saved.settings).toMatchObject(changes);
  for (const id of visualControls) expect(Number.isFinite(saved.settings[id]), id).toBe(true);
  await page.locator('#preset-import').setInputFiles({ name: 'graphics.json', mimeType: 'application/json', buffer });
  await expect(page.locator('#preset-status')).toContainText('已校验');
  await expect(page.locator('#render-scale')).toHaveValue('35');
  await page.locator('#preset-apply').click();
  await expect(page.locator('#preset-graphics-diff')).toBeHidden();
  for (const id of visualControls) await expect(page.locator(`#${id}`)).toHaveValue(String(saved.settings[id]));
  saved.settings['water-reflections'] = 3;
  await page.locator('#preset-import').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(saved)) });
  await expect(page.locator('#preset-status')).toContainText('操作未完成');
  await expect(page.locator('#water-reflections')).toHaveValue('2');
  await expect(page.locator('#preset-apply')).toBeDisabled();
  await expect(page.locator('#preset-export-selected')).toBeDisabled();
  await expect(page.locator('#preset-list option')).toHaveText(['云海 / 胶片']);
  for (const id of Object.keys(defaults)) delete saved.settings[id];
  await page.locator('#preset-import').setInputFiles({ name: 'released.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(saved)) });
  await expect(page.locator('#preset-status')).toContainText('已校验');
  await page.locator('#preset-apply').click();
  for (const [id, value] of Object.entries(defaults)) await expect(page.locator(`#${id}`)).toHaveValue(String(value));
});

test('applies graphics from saved and portable presets without resetting a journey or unrelated settings', async ({ page }) => {
  await page.goto('/?seed=FLEET-FLAT'); await category(page, 'graphics');
  await page.locator('#graphics-preset').selectOption('minimal'); await page.locator('#frame-limit').fill('3');
  await category(page, 'presets'); await page.locator('#preset-name').fill('轻装'); await page.locator('#preset-save').click();
  const download = page.waitForEvent('download'); await page.locator('#preset-export-graphics').click();
  const buffer = await readFile((await (await download).path())!), file = JSON.parse(buffer.toString());
  expect(file.format).toBe('cloud-roads-graphics'); expect(file.version).toBe(1);
  expect(Object.keys(file).sort()).toEqual(['format', 'name', 'settings', 'version']);
  expect(file.settings).toMatchObject({ 'frame-limit': 3, 'cloud-toggle': false, 'render-scale': 35 });
  expect(file.settings['vehicle-max-speed']).toBeUndefined(); expect(file.settings['weather-kind']).toBeUndefined();
  await category(page, 'driving'); await page.locator('#vehicle-max-speed').fill('55');
  await category(page, 'weather'); await page.locator('#weather-rain').check();
  await expect(metric(page, 'Road ready')).toHaveText('yes');
  const origin = await metric(page, 'Coordinates').innerText();
  await category(page, 'explore'); await page.locator('#road-view').click();
  await expect(metric(page, 'Coordinates')).not.toHaveText(origin);
  await category(page, 'presets');
  const position = await metric(page, 'Coordinates').textContent();
  for (const imported of [false, true]) {
    await category(page, 'graphics'); await page.locator('#graphics-preset').selectOption('balanced');
    await page.locator('#frame-limit').fill('1'); await category(page, 'presets');
    if (imported) {
      await page.locator('#preset-import').setInputFiles({ name: 'graphics.json', mimeType: 'application/json', buffer });
      await expect(page.locator('#preset-status')).toContainText('已校验');
      await expect(page.locator('#preset-apply')).toBeDisabled();
      await expect(page.locator('#preset-summary')).toContainText('仅包含画质');
    }
    await expect(page.locator('#preset-graphics-diff')).toBeVisible();
    await page.locator('#preset-apply-graphics').click();
    await expect(page.locator('#preset-status')).toContainText('已应用画质');
    await expect(page.locator('#preset-graphics-diff')).toBeHidden();
    await expect(page.locator('#graphics-preset')).toHaveValue('custom');
    await expect(metric(page, 'Frame limit')).toHaveText('120');
    await expect(metric(page, 'Render scale')).toHaveText('35%');
    await expect(page.locator('#cloud-toggle')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#weather-rain')).toBeChecked();
    await expect(page.locator('#vehicle-max-speed')).toHaveValue('55');
    await expect(metric(page, 'Coordinates')).toHaveText(position!);
    await expect(metric(page, 'Seed')).toHaveText('FLEET-FLAT');
  }
  file.settings['vehicle-max-speed'] = 250;
  await page.locator('#preset-import').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await expect(page.locator('#preset-status')).toContainText('操作未完成');
  await expect(page.locator('#preset-apply-graphics')).toBeDisabled();
  await expect(page.locator('#preset-list option')).toHaveText(['轻装']);
  await expect(page.locator('#vehicle-max-speed')).toHaveValue('55');
});

test('keeps the latest local selection or name edit when an older file read completes', async ({ page }) => {
  await page.goto('/?seed=FLEET-FLAT'); await category(page, 'presets');
  const name = page.locator('#preset-name'), list = page.locator('#preset-list');
  await name.fill('本机'); await page.locator('#preset-save').click();
  await name.fill('文件');
  const download = page.waitForEvent('download'); await page.locator('#preset-export-graphics').click();
  const json = await readFile((await (await download).path())!, 'utf8');
  await page.evaluate(text => {
    File.prototype.text = () => new Promise(resolve => window.addEventListener('finish-import', () => resolve(text), { once: true }));
  }, json);
  for (const selectLocal of [true, false]) {
    await page.locator('#preset-import').setInputFiles({ name: 'slow.json', mimeType: 'application/json', buffer: Buffer.from(json) });
    await expect(list).toHaveValue('');
    if (selectLocal) await list.selectOption('0');
    else await name.fill('草稿');
    await page.evaluate(() => window.dispatchEvent(new Event('finish-import')));
    await expect(name).toHaveValue(selectLocal ? '本机' : '草稿');
    await expect(list).toHaveValue(selectLocal ? '0' : '');
    await expect(list.locator('option')).toHaveText(['本机']);
  }
});

test('directs blank preset names to the field without blocking export of a saved selection', async ({ page }) => {
  await page.goto('/?seed=FLEET-FLAT'); await category(page, 'presets');
  const name = page.locator('#preset-name');
  await name.fill('已保存'); await page.locator('#preset-save').click();
  for (const id of ['preset-save', 'startup-save', 'preset-export', 'preset-export-graphics']) {
    await name.fill('   '); await page.locator('#' + id).click();
    await expect(name).toBeFocused();
    await expect(page.locator('#preset-status')).toBeEmpty();
    expect(await name.evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true);
  }
  const download = page.waitForEvent('download'); await page.locator('#preset-export-selected').click();
  expect((await download).suggestedFilename()).toContain('已保存');
});

test('rejects invalid imports and remains usable when browser storage is blocked', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new DOMException('Storage unavailable', 'SecurityError'); };
    Storage.prototype.setItem = () => { throw new DOMException('Storage unavailable', 'SecurityError'); };
  });
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/?seed=FLEET-FLAT'); await category(page, 'presets');
  await expect(page.locator('#preset-status')).toContainText('Storage unavailable');
  await page.locator('#preset-save').click(); await expect(page.locator('#preset-status')).toContainText('操作未完成');
  const fileChooser = page.waitForEvent('filechooser'); await page.locator('#preset-import-open').click();
  await (await fileChooser).setFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{bad') });
  await expect(page.locator('#preset-status')).toContainText('有效的 JSON');
  await expect(page.locator('#preset-apply')).toBeDisabled();
  const downloadPromise = page.waitForEvent('download'); await page.locator('#preset-export').click();
  expect((await downloadPromise).suggestedFilename()).toMatch(/\.json$/);
  await closeSettings(page); await page.locator('#drive-toggle').click(); await ignite(page);
  await expect(page.locator('#drive-hud')).toBeVisible(); expect(errors).toEqual([]);
});

test('applies factory speed and parked equipment preferences after leaving a moving vehicle', async ({ page }) => {
  await page.goto('/?seed=FLEET-FLAT'); await category(page, 'equipment');
  await page.locator('#vehicle-roof').click();
  await category(page, 'presets'); await page.locator('#preset-name').fill('关闭车顶'); await page.locator('#preset-save').click();
  await expect(page.locator('#preset-status')).toContainText('已保存');
  await category(page, 'equipment'); await page.locator('#vehicle-roof').click();
  await category(page, 'driving'); await page.locator('#vehicle-max-speed').fill('40'); await closeSettings(page);
  await page.locator('#drive-toggle').click(); await ignite(page); await page.keyboard.down('KeyW');
  await expect.poll(async () => Number(await page.locator('#vehicle-speed').textContent())).toBeGreaterThan(6);
  await category(page, 'presets'); await page.keyboard.up('KeyW'); await page.locator('#preset-apply').click();
  await expect(page.locator('#preset-status')).toContainText('已应用');
  await expect(metric(page, 'Vehicle speed limit')).toHaveText('172.8 km/h');
  await category(page, 'equipment'); await expect(page.locator('#vehicle-roof')).toHaveAttribute('aria-pressed', 'true');
  await category(page, 'driving'); await expect(page.locator('#vehicle-max-speed-value')).toContainText('车型默认');
  await page.locator('#vehicle-kind').selectOption('crane'); await expect(page.locator('#vehicle-max-speed')).toHaveValue('79');
});

test('provides matching specification and equipment panels for every vehicle', async ({ page }) => {
  test.setTimeout(120000);
  await page.goto('/?seed=FLEET-FLAT'); await category(page, 'driving');
  const vehicles = await page.locator('#vehicle-kind option').evaluateAll(options => options.map(o => ({ value: (o as HTMLOptionElement).value, name: o.textContent! })));
  for (const vehicle of vehicles) {
    await category(page, 'driving'); await page.locator('#vehicle-kind').selectOption(vehicle.value);
    await page.locator('#vehicle-panel-settings').click();
    await expect(page.locator('#vehicle-panel-title')).toHaveText(vehicle.name);
    await expect(page.locator('#vehicle-panel-specs dd')).toHaveCount(9);
    await expect(page.locator('#panel-seats')).toBeDisabled();
    if (vehicle.value === 'motorcycle') await expect(page.locator('#vehicle-panel-equipment')).toContainText('无车窗与雨刮');
    await page.locator('#panel-driving').click(); await expect(page.locator('#vehicle-kind')).toBeInViewport();
  }
});

test('keeps all HUD styles and vehicle menus reachable in a narrow window', async ({ page }, info) => {
  await page.goto('/?seed=FLEET-FLAT');
  await expect(page.locator('#drive-toggle')).toBeEnabled({ timeout: 25000 });
  await page.locator('#drive-toggle').click(); await ignite(page);
  await page.setViewportSize({ width: 390, height: 450 });
  for (const style of ['digital', 'dial', 'minimal']) {
    await category(page, 'driving'); await page.locator('#hud-style').selectOption(style); await closeSettings(page);
    await expect(page.locator('#drive-hud')).toHaveAttribute('data-style', style);
    await expect(page.locator('#vehicle-speed')).toBeInViewport(); await expect(page.locator('#hud-vehicle-panel')).toBeInViewport();
    const hud = await page.locator('#drive-hud').boundingBox(), header = await page.locator('.masthead').boundingBox();
    expect(hud!.y, style).toBeGreaterThanOrEqual(header!.y + header!.height);
    await expect(page.locator('#shortcut-items [data-action="KeyW"]')).toHaveCount(1);
    await page.screenshot({ path: info.outputPath(`compact-${style}.png`) });
    await page.locator('#hud-vehicle-panel').click(); await expect(page.locator('#vehicle-panel')).toBeVisible();
    const position = await metric(page, 'Vehicle position').textContent(); await page.keyboard.press('KeyW'); await page.waitForTimeout(150);
    await expect(metric(page, 'Vehicle position')).toHaveText(position!);
    await expect(page.locator('#vehicle-panel button[data-close]')).toBeInViewport();
    await page.keyboard.press('Escape'); await expect(page.locator('#world')).toBeFocused();
  }
});
