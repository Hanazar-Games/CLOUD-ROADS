import { expect, test } from '@playwright/test';

test('boards a selected airport freight service with mixed cargo, uncapped speed and railway audio', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-AIRPORT-RAIL');
  await page.locator('#metro-toggle').click();
  await page.locator('#rail-departure').selectOption('airport');
  const platform = page.locator('#rail-platform');
  await expect(platform.locator('option')).toHaveCount(10);
  await platform.selectOption('7');
  await expect(page.locator('#rail-freight-model')).toHaveValue('delta');
  await page.locator('#metro-config').click();
  await page.getByText('轨道生成', { exact: true }).click();
  await page.locator('#rail-supply').selectOption('none');
  await page.locator('#rail-bedWidth').fill('5.8');
  await page.getByText('货运编组', { exact: true }).click();
  await page.locator('#rail-locomotives').fill('4');
  await page.locator('#rail-mixed').check();
  await page.locator('#rail-cargo-timber').fill('8');
  await page.locator('#rail-cargo-grain').fill('3');
  await expect(page.locator('#metro-editor-preview')).toContainText('15 节货车');
  await page.getByText('行车与外观', { exact: true }).click();
  await page.locator('#rail-speed-mode').selectOption('unrestricted');
  await page.locator('#rail-custom-color').check();
  await page.locator('#rail-color').fill('#0b68bb');
  await page.locator('#metro-editor-apply').click();
  await expect(platform).toHaveValue('7');
  await page.locator('#metro-board').click();
  const hud = page.locator('#metro-hud');
  const action = (name: string) => hud.locator(`[data-metro-action="${name}"]`);
  const value = (name: string) => hud.locator(`[data-metro-value="${name}"]`);
  await expect(hud).toHaveAttribute('data-rail-route', 'airport');
  await expect(hud).toHaveAttribute('data-rail-speed-mode', 'unrestricted');
  await expect(value('next')).toHaveText('云海国际机场铁路总站');
  await expect(value('distance')).toHaveText('8 号站台');
  await expect(value('permitted')).toHaveText('∞');
  await expect(hud.locator('.metro-consist')).toContainText('15 节货车 · 4 台机车');
  await page.screenshot({ path: info.outputPath('airport-freight-cab.png') });
  await action('sound').click();
  await expect(action('sound')).toHaveAttribute('aria-pressed', 'true');
  await action('mix').click();
  const mix = page.locator('#rail-audio-mix');
  await expect(mix.getByRole('slider')).toHaveCount(6);
  await mix.locator('#rail-audio-runway').fill('35');
  await expect(mix.locator('#rail-audio-runway-value')).toHaveText('35%');
  await mix.locator('#rail-audio-runway').focus();
  await page.keyboard.press('ArrowUp');
  await expect(mix.locator('#rail-audio-runway')).toHaveValue('36');
  await expect(value('notch')).toHaveText('滑行');
  await page.keyboard.press('Escape');
  await expect(mix).toBeHidden();
  await expect(action('pause')).toHaveText('暂停 · P');
  await action('horn').click();
  await expect(action('music')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('KeyM');
  await expect(action('music')).toHaveAttribute('aria-pressed', 'false');
  for (let notch = 0; notch < 8; notch++) await page.keyboard.press('KeyW');
  await expect.poll(async () => Number(await value('speed').textContent()), { timeout: 10000 }).toBeGreaterThan(1);
  await page.keyboard.press('KeyZ');
  await page.keyboard.press('KeyZ');
  await page.keyboard.press('KeyZ');
  await page.screenshot({ path: info.outputPath('airport-freight-locomotive.png') });
  await page.keyboard.press('KeyZ');
  await page.screenshot({ path: info.outputPath('airport-rail-terminal.png') });
  await action('return').click();
  await page.locator('#metro-board').click();
  await action('mix').click();
  await expect(mix.locator('#rail-audio-runway')).toHaveValue('36');
  expect(errors).toEqual([]);
});

test('jumps to a generated station, enables automatic operation and operates the free camera', async ({ page }, info) => {
  await page.setContent('<button id="pointer-lock-probe">Test pointer lock</button>');
  const probe = page.locator('#pointer-lock-probe');
  await probe.evaluate(button => button.addEventListener('click', async () => {
    try { await document.body.requestPointerLock(); button.dataset.result = 'locked'; }
    catch (error) { button.dataset.result = 'unavailable'; button.dataset.error = String(error); }
  }));
  await probe.click();
  await expect(probe).toHaveAttribute('data-result', /locked|unavailable/);
  const pointerLock = await probe.getAttribute('data-result') === 'locked';
  if (pointerLock) await page.evaluate(() => document.exitPointerLock());
  else info.annotations.push({ type: 'pointer-lock-unavailable', description: (await probe.getAttribute('data-error'))! });
  await page.addInitScript(() => {
    const request = Element.prototype.requestPointerLock;
    Element.prototype.requestPointerLock = function (...args) {
      if (this.classList.contains('metro-look')) {
        this.setAttribute('data-lock-request-visible', String(this.checkVisibility()));
        this.setAttribute('data-lock-requests', String(Number(this.getAttribute('data-lock-requests')) + 1));
      }
      return request.apply(this, args);
    };
  });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-RAIL-CONTINUOUS');
  await page.locator('#metro-toggle').click();
  await page.locator('#metro-config').click();
  await page.getByText('轨道生成', { exact: true }).click();
  await page.locator('#rail-tracks').fill('4');
  await expect(page.locator('#rail-npc')).toBeChecked();
  await page.locator('#metro-editor-apply').click();
  await page.locator('#rail-station-number').fill('21');
  await page.locator('#rail-jump button').click();
  await expect(page.locator('#metro-departure')).toHaveValue('20');
  await expect(page.locator('#metro-departure option:checked')).toHaveText('云海021站');
  await page.locator('#metro-board').click();
  const hud = page.locator('#metro-hud');
  await expect(hud.locator('[data-metro-value="next"]')).toHaveText('云海021站');
  await expect(hud.locator('[data-metro-value="opposing"]')).toContainText('对向列车');
  await page.keyboard.press('KeyA');
  await expect(hud.locator('[data-metro-action="auto"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(hud.locator('[data-metro-action="doors"]')).toHaveText('关门 · D');
  await expect(hud.locator('[data-metro-value="next"]')).toHaveText('下一站 云海022', { timeout: 22000 });
  await page.keyboard.press('KeyF');
  const look = hud.locator('.metro-look');
  await expect(look).toHaveAttribute('data-lock-request-visible', 'true');
  await expect(look).toHaveAttribute('data-lock-requests', '1');
  if (pointerLock) {
    await expect(hud).toHaveClass(/metro-look-locked/);
    await expect(look).toHaveCSS('cursor', 'none');
  } else {
    await expect(look).toHaveCSS('cursor', 'grab');
    await page.mouse.move(640, 330);
    await page.mouse.down();
    await page.mouse.move(715, 370, { steps: 3 });
    await page.mouse.up();
  }
  await page.keyboard.down('KeyI');
  await page.keyboard.down('KeyU');
  await page.mouse.move(660, 450, { steps: 9 });
  await page.keyboard.up('KeyI');
  await page.keyboard.up('KeyU');
  await page.screenshot({ path: info.outputPath('generated-station-free-view.png') });
  await page.keyboard.press('Escape');
  await expect(hud).not.toHaveClass(/metro-look-locked/);
  if (!pointerLock) await page.keyboard.press('KeyP');
  await hud.locator('[data-metro-action="free"]').click();
  await hud.locator('[data-metro-action="free"]').click();
  await expect(look).toHaveAttribute('data-lock-requests', '2');
  await expect(look).toHaveAttribute('data-lock-request-visible', 'true');
  if (pointerLock) await expect(hud).toHaveClass(/metro-look-locked/);
  await page.keyboard.press('Escape');
  await expect(hud).not.toHaveClass(/metro-look-locked/);
  if (!pointerLock) await page.keyboard.press('KeyP');
  await expect(hud.locator('[data-metro-action="pause"]')).toHaveText('暂停 · P');
  await page.keyboard.press('Space');
  await expect(hud.locator('[data-metro-action="auto"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(hud.locator('[data-metro-action="emergency"]')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('drives a customized freight train from the depot, changes control mode and uses free camera', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-RAIL-DEPOT');
  await page.locator('#metro-toggle').click();
  await page.locator('#rail-kind').selectOption('freight');
  await page.locator('#metro-config').click();
  await page.getByText('轨道生成', { exact: true }).click();
  await page.locator('#rail-yardOffset').fill('76');
  await page.locator('#rail-speed').fill('92');
  await page.getByText('货运编组', { exact: true }).click();
  await page.locator('#rail-wagons').fill('6');
  await page.locator('#rail-load').fill('55');
  await page.locator('#rail-cargo').selectOption('tank');
  await expect(page.locator('#metro-editor-preview')).toContainText('6 节货车 · 载货 330 t');
  await page.locator('#metro-editor-apply').click();
  await page.locator('#rail-departure').selectOption('yard');
  await page.locator('#metro-board').click();
  const hud = page.locator('#metro-hud');
  const action = (name: string) => hud.locator(`[data-metro-action="${name}"]`);
  const value = (name: string) => hud.locator(`[data-metro-value="${name}"]`);
  await expect(hud).toHaveAttribute('data-rail-route', 'yard');
  await expect(value('next')).toHaveText('云海车辆段');
  await expect(value('limit')).toHaveText('25');
  await expect(hud.locator('.metro-consist')).toContainText('总重 589 t');
  await expect(action('doors')).toBeHidden();
  await page.keyboard.press('KeyB');
  await expect(value('air')).toHaveText('456 kPa · 1/5');
  await page.keyboard.press('KeyN');
  await expect(value('air')).toHaveText('500 kPa · 0/5');
  await page.keyboard.press('KeyQ');
  await expect(hud).toHaveAttribute('data-rail-mode', 'simple');
  await expect(hud.locator('.rail-shortcuts')).toBeInViewport({ ratio: 1 });
  await page.keyboard.down('KeyW');
  try { await expect.poll(async () => Number(await value('speed').textContent())).toBeGreaterThan(2); }
  finally { await page.keyboard.up('KeyW'); }
  await expect(value('notch')).toHaveText('滑行');
  await page.keyboard.press('KeyZ');
  await expect(hud).toHaveAttribute('data-rail-view', 'side');
  await page.screenshot({ path: info.outputPath('rail-yard-freight.png') });
  await page.keyboard.press('KeyF');
  await expect(hud).toHaveAttribute('data-rail-view', 'free');
  await expect(hud.locator('.rail-free-controls')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(hud).not.toHaveClass(/metro-look-locked/);
  await action('return').click();
  await page.locator('#rail-departure').selectOption('mainline');
  await page.locator('#metro-board').click();
  await expect(hud).toHaveAttribute('data-rail-route', 'main');
  await expect(hud).toHaveAttribute('data-rail-mode', 'simple');
  await expect(value('limit')).toHaveText('92');
  expect(errors).toEqual([]);
});

test('boards the metro from the road, drives, then boards beneath the city at another station', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-METRO');
  await page.locator('#metro-toggle').click();
  await page.locator('#rail-departure').selectOption('station');
  await page.locator('#metro-departure').selectOption('0');
  const board = page.locator('#metro-board');
  await expect(board).toBeEnabled({ timeout: 20000 });
  await expect(page.locator('#metro-dock')).toHaveAttribute('data-metro-model', 'glb', { timeout: 15000 });
  await expect(page.locator('#metro-departure')).toHaveValue('0');
  await board.click();
  const hud = page.locator('#metro-hud');
  const action = (name: string) => hud.locator(`[data-metro-action="${name}"]`);
  const value = (name: string) => hud.locator(`[data-metro-value="${name}"]`);
  await expect(hud).toBeVisible();
  await expect(value('next')).toContainText('云海001站');
  await page.screenshot({ path: info.outputPath('metro-line.png') });
  await action('passengers').click();
  await expect(action('passengers')).toHaveAttribute('aria-pressed', 'true');
  await expect(action('center')).toBeVisible();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await page.screenshot({ path: info.outputPath('metro-passengers.png') });
  await action('passengers').click();
  await action('doors').click();
  await expect(action('up')).toBeDisabled();
  await expect(action('exit')).toBeEnabled();
  await action('doors').click();
  await expect(action('up')).toBeEnabled();
  await page.keyboard.press('KeyW');
  await page.keyboard.press('KeyW');
  await page.keyboard.press('KeyW');
  await page.keyboard.press('KeyW');
  await expect(value('notch')).toHaveText('牵引 4');
  await expect.poll(async () => Number(await value('speed').textContent()), { timeout: 15000 }).toBeGreaterThan(4);
  await expect(value('stopping')).toHaveText(/\d+ m/);
  await page.keyboard.press('KeyX');
  await expect(value('notch')).toHaveText('滑行');
  await page.keyboard.press('KeyD');
  await expect(value('status')).toContainText('停车标记');
  await page.keyboard.press('Space');
  await expect(action('emergency')).toHaveAttribute('aria-pressed', 'true');
  await expect(value('speed')).toHaveText('0', { timeout: 10000 });
  await action('return').click();
  await expect(hud).toHaveCount(0);
  await page.locator('#metro-departure').selectOption('1');
  const walkingPosition = async () => (await page.locator('[data-metric="Walking position"]').textContent())!.split(',').map(Number);
  await expect.poll(async () => (await walkingPosition())[2]).toBeCloseTo(148, 0);
  const streetY = (await walkingPosition())[1];
  await board.click();
  await expect(value('next')).toContainText('云海002站');
  await expect(value('limit')).toHaveText('60');
  await action('view').click();
  await expect(action('view')).toHaveText(/跟随视角/);
  await expect(action('center')).toBeVisible();
  await expect(value('permitted')).toHaveText('60');
  await page.mouse.move(640, 330);
  await page.mouse.down();
  await page.mouse.move(715, 370, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.press('KeyC');
  await page.screenshot({ path: info.outputPath('metro-underground.png') });
  await action('doors').click();
  await action('exit').click();
  await expect(hud).toHaveCount(0);
  await expect(page.locator('#metro-departure')).toHaveValue('1');
  await expect.poll(async () => (await walkingPosition())[1]).toBeLessThan(streetY - 6);
  const platform = await walkingPosition();
  await page.keyboard.down('KeyE');
  await page.keyboard.down('KeyW');
  try {
    await expect.poll(async () => (await walkingPosition())[1], { timeout: 20000 }).toBeGreaterThan(streetY - .5);
    await expect.poll(async () => (await walkingPosition())[0]).toBeGreaterThan(platform[0] + 33);
  } finally { await page.keyboard.up('KeyW'); await page.keyboard.up('KeyE'); }
  await page.keyboard.down('KeyA');
  try { await expect.poll(async () => (await walkingPosition())[2]).toBeLessThan(platform[2] - 3.3); }
  finally { await page.keyboard.up('KeyA'); }
  await page.keyboard.down('KeyE');
  await page.keyboard.down('KeyS');
  try { await expect.poll(async () => (await walkingPosition())[0], { timeout: 15000 }).toBeLessThan(platform[0] + 1); }
  finally { await page.keyboard.up('KeyS'); await page.keyboard.up('KeyE'); }
  await page.keyboard.down('KeyA');
  try { await expect.poll(async () => (await walkingPosition())[2], { timeout: 15000 }).toBeLessThan(150); }
  finally { await page.keyboard.up('KeyA'); }
  await expect.poll(async () => (await walkingPosition())[1]).toBeCloseTo(streetY, 0);
  await expect(page.locator('#seed')).toHaveValue('CLOUD-METRO');
  expect(errors).toEqual([]);
});

test('touch controls can start and stop the metro in a narrow viewport', async ({ browser }, info) => {
  const context = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    await page.goto('/?seed=CLOUD-METRO-TOUCH');
    await page.locator('#metro-toggle').tap();
    await page.locator('#metro-config').tap();
    await expect(page.locator('#metro-editor-apply')).toBeInViewport({ ratio: 1 });
    await page.locator('#metro-editor-close').tap();
    await page.locator('#metro-board').tap();
    const hud = page.locator('#metro-hud');
    const up = hud.locator('[data-metro-action="up"]');
    const emergency = hud.locator('[data-metro-action="emergency"]');
    await hud.locator('[data-metro-action="mix"]').tap();
    await expect(hud.locator('#rail-audio-music')).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('rail-audio-mix-mobile.png') });
    await hud.locator('[data-metro-action="close-mix"]').tap();
    await expect(up).toBeInViewport({ ratio: 1 });
    await up.tap();
    await expect(hud.locator('[data-metro-value="notch"]')).toHaveText('牵引 1');
    await expect(emergency).toBeInViewport({ ratio: 1 });
    await emergency.tap();
    await expect(emergency).toHaveAttribute('aria-pressed', 'true');
    await hud.locator('[data-metro-action="return"]').tap();
    await expect(page.locator('#metro-board')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  } finally { await context.close(); }
});

test('changes both station gaps and the train formation, then restores them on reload', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-METRO-CUSTOM');
  await page.locator('#metro-toggle').click();
  await page.locator('#rail-departure').selectOption('station');
  await page.locator('#metro-departure').selectOption('1');
  await page.locator('#metro-config').click();
  const editor = page.locator('#metro-editor');
  const preview = page.locator('#metro-editor-preview');
  const fields = { 'car-length': '24', cars: '8', doors: '5', 'first-gap': '800', 'second-gap': '1600' };
  await page.locator('#metro-spacing').selectOption('random');
  await page.locator('#metro-first-gap').fill('1600');
  await page.locator('#metro-second-gap').fill('1500');
  await expect(preview).toContainText('最大站距不能小于最小站距');
  await page.locator('#metro-editor-apply').click();
  await expect(editor).toBeVisible();
  await page.locator('#metro-spacing').selectOption('alternating');
  for (const [name, value] of Object.entries(fields)) await page.locator(`#metro-${name}`).fill(value);
  await expect(preview).toHaveText('整列 197.6 m · 每侧共 40 组车门 · 站间共 2400 m');
  await page.screenshot({ path: info.outputPath('metro-custom-editor.png') });
  await page.locator('#metro-editor-apply').click();
  await expect(editor).toBeHidden();
  await expect(page.locator('#metro-departure')).toHaveValue('1');
  await expect(page.locator('#metro-dock')).toHaveAttribute('data-metro-model', 'glb', { timeout: 15000 });
  await page.locator('#metro-board').click({ timeout: 30000 });
  const hud = page.locator('#metro-hud');
  await expect(hud.locator('.metro-consist')).toHaveText('8 节 · 197.6 m · 每节每侧 5 组门');
  const progress = hud.locator('progress');
  await expect(progress).toHaveAttribute('max', '2701');
  await expect(progress).toHaveAttribute('value', '926');
  await expect(hud.locator('[data-metro-value="limit"]')).toHaveText('60');
  await hud.locator('[data-metro-action="view"]').click();
  await page.screenshot({ path: info.outputPath('metro-custom-underground.png') });
  await hud.locator('[data-metro-action="doors"]').click();
  await expect(hud.locator('[data-metro-action="up"]')).toBeDisabled();
  await page.reload();
  await page.locator('#metro-toggle').click();
  await page.locator('#metro-config').click();
  for (const [name, value] of Object.entries(fields)) await expect(page.locator(`#metro-${name}`)).toHaveValue(value);
  expect(errors).toEqual([]);
});

test('the train remains drivable when the local GLB cannot be loaded', async ({ page }) => {
  await page.route('**/metro-car-kit*.glb', route => route.abort());
  await page.goto('/?seed=CLOUD-METRO-FALLBACK');
  await page.locator('#metro-toggle').click();
  await expect(page.locator('#metro-dock')).toHaveAttribute('data-metro-model', 'basic');
  await page.locator('#metro-board').click();
  const hud = page.locator('#metro-hud');
  await expect(hud.locator('[data-metro-action="passengers"]')).toBeDisabled();
  await page.keyboard.press('KeyW');
  await expect(hud.locator('[data-metro-value="notch"]')).toHaveText('牵引 1');
  await expect.poll(async () => Number(await hud.locator('[data-metro-value="speed"]').textContent())).toBeGreaterThan(0);
});

test('localizes the train editor, validation and room controls', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cloud-roads.language', 'en'));
  await page.goto('/?seed=CLOUD-METRO-LOCALE');
  await page.getByRole('button', { name: 'Metro station' }).click();
  await page.getByRole('button', { name: 'Train and station spacing' }).click();
  await expect(page.getByRole('dialog', { name: 'Journey settings' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Rail and metro' })).toBeVisible();
  await page.locator('#metro-spacing').selectOption('random');
  await page.locator('#metro-first-gap').fill('1600');
  await page.locator('#metro-second-gap').fill('1500');
  await expect(page.locator('#metro-editor-preview')).toHaveText('Maximum spacing cannot be less than minimum spacing.');
  expect(await page.locator('#metro-second-gap').evaluate((field: HTMLInputElement) => field.validationMessage)).toBe('Maximum spacing cannot be less than minimum spacing.');
  await expect(page.locator('#metro-editor-close')).toHaveText('Back to journey');
  await page.locator('#metro-editor-close').click();
  await page.getByRole('button', { name: 'Multiplayer', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Multiplayer world' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create a room with this world' })).toBeVisible();
});

test('switches to both sourced metro models and restores the last choice', async ({ page }, info) => {
  const loaded: string[] = [], errors: string[] = [];
  page.on('response', response => { if (response.ok()) loaded.push(response.url()); });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-METRO-FLEET');
  await page.locator('#metro-toggle').click();
  await page.locator('#rail-departure').selectOption('station');
  const dock = page.locator('#metro-dock'), picker = page.locator('#metro-model');
  await expect(picker).toHaveValue('standard');
  for (const [model, name] of [['vintage', '1990 · 复古红白型'], ['express', '2030 · 超流线型']] as const) {
    await picker.selectOption(model);
    await expect(dock).toHaveAttribute('data-metro-type', model);
    await expect(dock).toHaveAttribute('data-metro-model', 'glb', { timeout: 15000 });
    expect(loaded.some(url => url.includes(`${model}-cab`) && url.endsWith('.glb'))).toBe(true);
    await expect(page.locator('#metro-model-credit')).toContainText('CC BY 4.0');
    await page.locator('#metro-board').click();
    const hud = page.locator('#metro-hud');
    await expect(hud.locator('.metro-stock-name')).toHaveText(name);
    await expect(hud.locator('.metro-consist')).toContainText('3 节');
    await page.screenshot({ path: info.outputPath(`${model}-exterior.png`) });
    await hud.locator('[data-metro-action="view"]').click();
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await page.screenshot({ path: info.outputPath(`${model}-cab.png`) });
    await hud.locator('[data-metro-action="doors"]').click();
    await expect(hud.locator('[data-metro-action="up"]')).toBeDisabled();
    await expect(hud.locator('[data-metro-action="exit"]')).toBeEnabled();
    await hud.locator('[data-metro-action="return"]').click();
  }
  await page.reload();
  await page.locator('#metro-toggle').click();
  await expect(picker).toHaveValue('express');
  await expect(dock).toHaveAttribute('data-metro-model', 'glb');
  await expect(page.locator('#seed')).toHaveValue('CLOUD-METRO-FLEET');
  expect(errors).toEqual([]);
});

test('walks from a station beneath the airport to the street through its exit ramp', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-METRO-AIRPORT-EXIT');
  await page.locator('#metro-toggle').click();
  await page.locator('#rail-station-number').fill('5');
  await page.locator('#rail-jump button').click();
  await expect(page.locator('#metro-departure')).toHaveValue('4');
  const position = async () => (await page.locator('[data-metric="Walking position"]').textContent())!.split(',').map(Number);
  await expect.poll(async () => (await position())[0]).toBeCloseTo(6524, 0);
  const streetY = (await position())[1];
  await page.locator('#metro-board').click();
  const hud = page.locator('#metro-hud');
  await hud.locator('[data-metro-action="doors"]').click();
  await hud.locator('[data-metro-action="exit"]').click();
  await expect(hud).toHaveCount(0);
  await expect.poll(async () => (await position())[1]).toBeLessThan(streetY - 6);
  const platform = await position();
  await page.keyboard.down('KeyE');
  await page.keyboard.down('KeyW');
  try {
    await expect.poll(async () => (await position())[1], { timeout: 20000 }).toBeGreaterThan(streetY - .5);
    await expect.poll(async () => (await position())[0]).toBeGreaterThan(platform[0] + 33);
  } finally { await page.keyboard.up('KeyW'); await page.keyboard.up('KeyE'); }
  await page.screenshot({ path: info.outputPath('airport-underpass-exit.png') });
  expect(errors).toEqual([]);
});

test('loads the sourced station kit and orbits and zooms around the train', async ({ page }, info) => {
  const errors: string[] = [], assets: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.ok() && response.url().includes('station-kit')) assets.push(response.url()); });
  await page.goto('/?seed=CLOUD-RAIL-MODEL-UPGRADE');
  await page.locator('#metro-toggle').click();
  await expect(page.locator('#metro-dock')).toHaveAttribute('data-metro-model', 'glb', { timeout: 20000 });
  await expect.poll(() => assets.length).toBeGreaterThan(0);
  await page.locator('#metro-board').click();
  await page.keyboard.press('KeyP');
  await page.keyboard.press('KeyZ');
  const hud = page.locator('#metro-hud'), look = hud.locator('.metro-look');
  await expect(look).toBeVisible();
  await expect(hud.locator('[data-metro-value="look-help"]')).toContainText('360° 环绕');
  const before = await page.screenshot({ path: info.outputPath('station-and-passenger-train.png') });
  await page.mouse.move(640, 330); await page.mouse.down();
  await expect(look).toHaveCSS('cursor', 'grabbing');
  await page.mouse.move(1000, 420, { steps: 10 }); await page.mouse.up();
  await page.mouse.wheel(0, -500);
  const after = await page.screenshot({ path: info.outputPath('passenger-train-orbit.png') });
  expect(after.equals(before)).toBe(false);
  await page.keyboard.press('KeyC');
  await hud.locator('[data-metro-action="passengers"]').click();
  await expect(hud).toHaveAttribute('data-rail-view', 'passengers');
  await page.screenshot({ path: info.outputPath('detailed-passenger-interior.png') });
  expect(errors).toEqual([]);
});

test('station asset failure leaves train controls available', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/station-kit*.glb', route => route.abort());
  await page.goto('/?seed=CLOUD-RAIL-STATION-FALLBACK');
  await page.locator('#metro-toggle').click();
  await page.locator('#metro-board').click();
  await page.keyboard.press('KeyW');
  await expect.poll(async () => Number(await page.locator('[data-metro-value="speed"]').textContent())).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
