import { expect, test } from '@playwright/test';
import { closeSettings, control, openSettings } from './settings';

test('ranks the named setting first, shows its current value and avoids updating unrelated controls while searching', async ({ page }) => {
  await page.goto('/?seed=SETTINGS-INDEX');
  const limit = await control(page, page.locator('#frame-limit'));
  await limit.fill('2');
  const search = page.locator('#settings-search'), results = page.locator('#settings-search-results button');
  const writes = await search.evaluate(node => {
    const observer = new MutationObserver(() => {});
    observer.observe(document.getElementById('settings-content')!, { attributes: true, subtree: true });
    for (const term of ['帧', '帧率', '帧率上限']) {
      (node as HTMLInputElement).value = term;
      node.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const count = observer.takeRecords().length;
    observer.disconnect();
    return count;
  });
  expect(writes).toBe(0);
  await expect(results.first().locator('strong')).toHaveText('帧率上限');
  await expect(results.first()).toContainText('90 FPS');
  await search.press('Enter'); await expect(limit).toBeFocused();
  await limit.fill('1');
  await search.fill('帧率'); await expect(results.first()).toContainText('60 FPS');
  await search.press('ArrowUp'); await expect(results.last()).toBeFocused();
  await page.keyboard.press('Escape');
  await search.fill('短站间 横移空间');
  await search.press('Enter'); await expect(page.locator('#rail-radius')).toBeFocused();
});

test('exposes usable controls on very short screens and keeps search results clear of the footer', async ({ page }) => {
  await page.goto('/?seed=SETTINGS-COMPACT'); await openSettings(page);
  await page.locator('[data-settings-target="graphics"]').click();
  for (const [width, height] of [[320, 240], [568, 320], [700, 350]]) {
    await page.setViewportSize({ width, height });
    if (width <= 640) await expect(page.locator('#settings-context')).toBeHidden();
    const content = page.locator('#settings-content');
    expect(await content.evaluate(el => el.clientHeight)).toBeGreaterThanOrEqual(96);
    await expect(page.locator('#settings-close')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#settings-presets-shortcut')).toBeInViewport({ ratio: 1 });
    await page.locator('#settings-search').fill('帧率');
    await expect(page.locator('#settings-search-results button').nth(1)).toBeInViewport({ ratio: 1 });
    const results = await page.locator('#settings-search-results').boundingBox();
    const footer = await page.locator('.settings-footer').boundingBox();
    expect(results!.y + results!.height).toBeLessThanOrEqual(footer!.y + 1);
    await page.locator('#settings-search').press('Enter');
    await expect(page.locator('#frame-limit')).toBeInViewport({ ratio: 1 });
  }
});

test('adjusts graphics steps directly, explains capped targets and keeps precision fields synchronized', async ({ page }) => {
  await page.goto('/?seed=SETTINGS-STEPS');
  const limit = await control(page, page.locator('#frame-limit'));
  const choices = page.locator('#frame-limit-choices');
  await expect(choices.getByRole('button', { pressed: true })).toHaveText('60 FPS');
  await choices.getByText('30 FPS', { exact: true }).click();
  await expect(limit).toHaveValue('0');
  await page.locator('#adaptive-target-choices').getByText('60 FPS').click();
  await expect(page.locator('#adaptive-status')).toContainText('30 FPS');
  await limit.fill('1');
  await expect(page.locator('#adaptive-status')).toBeHidden();
  await page.locator('#adaptive-floor').fill('100');
  await expect(page.locator('#adaptive-status')).toContainText('100%');
  await page.locator('#graphics-preset').selectOption('economy');
  await expect(page.locator('#adaptive-target-choices [aria-pressed=true]')).toHaveText('关闭');
  await expect(page.locator('#render-scale-number')).toHaveValue('65');
  await expect(page.locator('#render-scale-range')).toHaveText(/25–200.*步长 5/);
  const scale = page.locator('#render-scale-number'), range = page.locator('#render-scale-range');
  const color = () => range.evaluate(el => getComputedStyle(el).color);
  const normal = await color();
  for (const invalid of ['102', '210']) {
    await scale.fill(invalid);
    expect(await color()).not.toBe(normal);
    await scale.press('Escape');
    await expect(scale).toHaveValue('65');
    expect(await color()).toBe(normal);
  }
  const number = await control(page, page.locator('#master-volume-number'));
  await number.fill('41'); await number.press('Enter');
  await page.locator('#master-volume-parameter-help').locator('..').locator('summary').click();
  const help = page.locator('#master-volume-parameter-help').locator('..');
  await help.getByRole('button', { name: '恢复此项默认值' }).click();
  await expect(number).toHaveValue(await page.locator('#master-volume').evaluate(el => (el as HTMLInputElement).defaultValue));
  await help.getByRole('button', { name: '恢复展开时的数值' }).click();
  await expect(number).toHaveValue('41');
  await expect(page.locator('#master-volume-value')).toHaveText('41%');
});

test('keeps steady equipment and diagnostic fields quiet while the game continues sampling', async ({ page }) => {
  await page.goto('/?seed=SETTINGS-IDLE');
  await (await control(page, page.locator('#interface-language'))).selectOption('en');
  await page.locator('[data-settings-target=audio]').click();
  const updates = await page.evaluate(async () => {
    let count = 0;
    const observer = new MutationObserver(records => count += records.length);
    for (const selector of ['#vehicle-ignition', '#vehicle-doors', '#ambient-light', '#engine-response', '[data-metric="Seed"]'])
      observer.observe(document.querySelector(selector)!, { attributes: true, childList: true, subtree: true });
    await new Promise(resolve => setTimeout(resolve, 750));
    observer.disconnect();
    return count;
  });
  expect(updates).toBe(0);
});

test('tracks unapplied world edits, locates Apply safely and undoes only terrain and road changes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 650 });
  await page.goto('/?seed=SETTINGS-WORLD');
  const volume = await control(page, page.locator('#master-volume'));
  await volume.fill('47');
  const grade = await control(page, page.locator('#max-grade'));
  const original = await grade.inputValue(), draft = page.locator('#world-draft');
  await expect(draft).toBeHidden();
  const updates = await grade.evaluate(node => {
    const observer = new MutationObserver(() => {});
    for (const id of ['water-level-value', 'road-lanes', 'terrain-water', 'landmark-length'])
      observer.observe(document.getElementById(id)!, { attributes: true, childList: true, subtree: true });
    const water = document.getElementById('water-level')!;
    const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
    let reads = 0;
    Object.defineProperty(water, 'value', { ...value, get() { reads++; return value.get!.call(this); } });
    for (const value of ['11', '12', '13']) {
      (node as HTMLInputElement).value = value;
      node.dispatchEvent(new Event('input', { bubbles: true }));
    }
    Reflect.deleteProperty(water, 'value');
    const writes = observer.takeRecords().length;
    observer.disconnect(); return { reads, writes };
  });
  expect(updates).toEqual({ reads: 0, writes: 0 });
  await expect(page.locator('#world-change-count')).toHaveText('1');
  await page.locator('#terrain-kind').selectOption('mixed');
  await expect(page.locator('#world-change-count')).toHaveText('2');
  await expect(draft).toBeInViewport({ ratio: 1 });
  await page.locator('[data-settings-target=audio]').click();
  await expect(draft).toBeHidden();
  const tab = page.locator('[data-settings-target=world]');
  await expect(tab).toHaveAccessibleDescription(/待应用.*2/);
  await tab.click();
  await page.locator('[data-settings-shortcut=world-apply]').click();
  await expect(page.locator('#world-apply')).toBeFocused();
  await expect(page.locator('#explorer')).toBeVisible();
  await page.locator('#world-discard').click();
  await expect(draft).toBeHidden();
  await expect(tab).toHaveAccessibleDescription('');
  await expect(page.locator('#max-grade-number')).toHaveValue(original);
  await expect(page.locator('#terrain-kind')).toHaveValue('alpine');
  await expect(volume).toHaveValue('47');
  await expect(page.locator('[data-metric="Seed"]')).toHaveText('SETTINGS-WORLD');
});

test('searches graphics choices and restores factory speed as a per-vehicle default', async ({ page }) => {
  await page.goto('/?seed=SETTINGS-FACTORY');
  const speed = await control(page, page.locator('#vehicle-max-speed'));
  const model = page.locator('#vehicle-kind');
  await model.selectOption('crane');
  const help = page.locator('#vehicle-max-speed-parameter-help').locator('..');
  await help.locator('summary').click();
  await speed.fill('40');
  await help.getByRole('button', { name: '恢复展开时的数值' }).click();
  await expect(page.locator('#vehicle-max-speed-value')).toHaveText('79 km/h · 车型默认');
  await help.locator('summary').click();
  await speed.fill('85'); await speed.fill('79');
  await help.locator('summary').click();
  await help.getByRole('button', { name: '恢复此项默认值' }).click();
  await expect(page.locator('#vehicle-max-speed-value')).toHaveText('79 km/h · 车型默认');
  await help.getByRole('button', { name: '恢复展开时的数值' }).click();
  await expect(page.locator('#vehicle-max-speed-value')).toHaveText('79 km/h');
  await help.getByRole('button', { name: '恢复此项默认值' }).click();
  await model.selectOption('sedan');
  await expect(speed).not.toHaveValue('79');
  await speed.fill('52');
  await help.getByRole('button', { name: '恢复此项默认值' }).click();
  await expect(page.locator('#vehicle-max-speed-value')).toContainText('车型默认');
  const search = page.locator('#settings-search');
  await search.fill('144 FPS'); await search.press('Enter');
  await expect(page.locator('#frame-limit')).toBeFocused();
  await expect(page.locator('#frame-limit-value')).toHaveText('60 FPS');
});

test('shows one category at a time and restores its scroll and folds on return', async ({ page }) => {
  await page.goto('/?seed=SETTINGS-NAV'); await openSettings(page);
  await expect(page.locator('.settings-category:visible')).toHaveCount(1);
  await expect(page.locator('#settings-driving')).toBeVisible();
  await page.locator('#steering-settings > summary').click();
  await page.locator('#steering-directness').scrollIntoViewIfNeeded();
  const position = await page.locator('#settings-content').evaluate(node => node.scrollTop);
  expect(position).toBeGreaterThan(100);
  await page.locator('[data-settings-target="graphics"]').click();
  await expect(page.locator('#settings-driving')).toBeHidden();
  await expect(page.locator('[data-settings-target="graphics"]')).toHaveAttribute('aria-current', 'true');
  await page.locator('[data-settings-target="driving"]').click();
  expect(await page.locator('#settings-content').evaluate(node => node.scrollTop)).toBeCloseTo(position, 0);
  await expect(page.locator('#steering-settings')).toHaveAttribute('open', '');
  await closeSettings(page); await openSettings(page);
  await expect(page.locator('#steering-directness')).toBeInViewport();
  await page.locator('[data-settings-target="driving"]').press('ArrowDown');
  await expect(page.locator('#settings-autopilot')).toBeVisible();
  await expect(page.locator('[data-settings-target="autopilot"]')).toBeFocused();
});

test('jumps to common controls and searches actions without executing them', async ({ page }) => {
  await page.goto('/?seed=SETTINGS-SEARCH'); await openSettings(page);
  await page.locator('[data-settings-shortcut="tree-density"]').click();
  await expect(page.locator('#tree-density')).toBeFocused();
  await expect(page.locator('#settings-graphics')).toBeVisible();
  await page.keyboard.press('Control+k'); await expect(page.locator('#settings-search')).toBeFocused();
  await page.locator('#settings-search').fill('声音 恢复默认混音');
  await expect(page.locator('#settings-search-results')).toContainText('声音与音乐');
  await page.locator('#settings-search').press('Enter');
  await expect(page.locator('#audio-mix-reset')).toBeFocused();
  await expect(page.locator('#settings-audio')).toBeVisible();
  await (await control(page, page.locator('#master-volume'))).fill('55');
  await page.locator('#settings-search').fill('恢复默认混音'); await page.locator('#settings-search').press('Enter');
  await expect(page.locator('#master-volume')).toHaveValue('55');
  await page.locator('#settings-presets-shortcut').click();
  await expect(page.locator('#preset-name')).toBeFocused();
  await expect(page.locator('#settings-presets')).toBeVisible();
});

test('keeps navigation, search and controls reachable on short touch screens', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 450 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?seed=SETTINGS-SMALL'); await openSettings(page);
  for (const category of ['world', 'graphics', 'weather', 'audio', 'presets']) {
    await page.locator(`[data-settings-target="${category}"]`).click();
    await expect(page.locator('.settings-category:visible')).toHaveCount(1);
    await expect(page.locator('#settings-close')).toBeInViewport();
    await expect(page.locator('#settings-presets-shortcut')).toBeInViewport();
    expect(await page.locator('#settings-content').evaluate(node => node.scrollWidth <= node.clientWidth + 1 && node.clientHeight >= 100)).toBe(true);
  }
  await page.locator('[data-settings-target="world"]').click();
  await expect(page.locator('#settings-context')).toContainText('应用');
  await page.locator('#settings-search').fill('植被 树木'); await page.locator('#settings-search').press('Enter');
  await expect(page.locator('#tree-density')).toBeFocused(); await expect(page.locator('#tree-density')).toBeInViewport();
  expect(await page.locator('#explorer').evaluate(node => node.scrollTop)).toBe(0);
  const dialog = await page.locator('#explorer').boundingBox(), title = await page.locator('#settings-title').boundingBox();
  expect(title!.y).toBeGreaterThan(dialog!.y);
  await expect(page.locator('#settings-presets-shortcut')).toBeInViewport();
  const content = await page.locator('#settings-content').boundingBox(), footer = await page.locator('.settings-footer').boundingBox();
  expect(content!.y + content!.height).toBeLessThanOrEqual(footer!.y + 1);
  const slider = await page.locator('#tree-density').boundingBox(); expect(slider!.height).toBeGreaterThanOrEqual(32);
  await page.screenshot({ path: info.outputPath('settings-short.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[data-settings-target="graphics"]').click();
  await page.screenshot({ path: info.outputPath('settings-mobile.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('[data-settings-target="graphics"]').click();
  await page.screenshot({ path: info.outputPath('settings-desktop.png') });
});

test('keeps settings search shortcuts independent of vehicle key bindings', async ({ page }) => {
  await page.goto('/?seed=SETTINGS-KEYS');
  await (await control(page, page.locator('[data-binding="KeyK"]'))).click(); await page.keyboard.press('F10');
  await expect(page.locator('[data-binding="KeyK"]')).toHaveText('F10');
  await expect(page.locator('#settings-help')).toContainText('Ctrl / ⌘ K');
  await page.keyboard.press('Control+k'); await expect(page.locator('#settings-search')).toBeFocused();
});
