import { expect, test } from '@playwright/test';
import { closeSettings, control } from './settings';

test('drives three generations with distinct caps and saves independent speed settings', async ({ page }, info) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-METRO-GENERATIONS');
  await page.locator('#metro-toggle').click();
  await page.getByText('如何驾驶列车', { exact: true }).click();
  await expect(page.locator('.rail-driving-guide')).toContainText('Space');
  await page.locator('#metro-config').click();
  await page.getByText('行车与外观', { exact: true }).click();
  for (const [id, cap] of [['vintage', '110'], ['standard', '126'], ['express', '160']]) {
    await expect(page.locator(`#metro-speed-${id}`)).toHaveValue(cap);
  }
  await page.locator('#rail-speed-mode').selectOption('model');
  await page.locator('#metro-editor-apply').click();
  const hud = page.locator('#metro-hud');
  for (const [id, year, cap] of [['vintage', '1990', '110'], ['standard', '2010', '126'], ['express', '2030', '160']]) {
    await page.locator('#metro-model').selectOption(id);
    await expect(page.locator('#metro-dock')).toHaveAttribute('data-metro-model', 'glb', { timeout: 20000 });
    await expect(page.locator('#metro-model-details')).toContainText(`${cap} km/h`);
    await page.locator('#metro-board').click();
    await expect(hud.locator('.metro-stock-name')).toContainText(year);
    await expect(hud.locator('[data-metro-value="permitted"]')).toHaveText(cap);
    await expect(hud.locator('[data-metro-value="drive-hint"]')).toContainText('W');
    await expect(hud.locator('[data-metro-action="recover"]')).toBeHidden();
    await expect(hud).not.toContainText('脱轨');
    await page.keyboard.press('KeyW');
    await expect.poll(async () => Number(await hud.locator('[data-metro-value="speed"]').textContent())).toBeGreaterThan(0);
    await page.keyboard.press('KeyP');
    await page.keyboard.press('KeyZ'); await page.keyboard.press('KeyZ');
    await page.screenshot({ path: info.outputPath(`${year}-exterior.png`) });
    await hud.locator('[data-metro-action="view"]').click();
    await expect(hud).toHaveAttribute('data-rail-view', 'cab');
    await page.screenshot({ path: info.outputPath(`${year}-cab.png`) });
    await hud.locator('[data-metro-action="return"]').click();
  }
  await page.locator('#metro-config').click();
  for (const [id, cap] of [['vintage', '142'], ['standard', '188'], ['express', '260']]) await page.locator(`#metro-speed-${id}`).fill(cap);
  await page.locator('#metro-editor-apply').click();
  await page.reload();
  await page.locator('#metro-toggle').click();
  await page.locator('#metro-model').selectOption('vintage');
  await page.locator('#metro-config').click();
  await page.getByText('行车与外观', { exact: true }).click();
  for (const [id, cap] of [['vintage', '142'], ['standard', '188'], ['express', '260']]) await expect(page.locator(`#metro-speed-${id}`)).toHaveValue(cap);
  await page.locator('#metro-editor-close').click();
  await page.locator('#metro-board').click();
  await expect(hud.locator('[data-metro-value="permitted"]')).toHaveText('142');
  await hud.locator('[data-metro-action="return"]').click();
  await page.locator('#metro-config').click();
  await page.locator('#rail-speed-mode').selectOption('unrestricted');
  await page.locator('#metro-editor-apply').click();
  await page.locator('#metro-board').click();
  await expect(hud.locator('[data-metro-value="permitted"]')).toHaveText('∞');
  await expect(hud.locator('[data-metro-value="speed-policy"]')).toContainText('∞');
  expect(errors).toEqual([]);
});

test('metro speed editing and controls fit a phone', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?seed=CLOUD-METRO-PHONE');
  await page.locator('#metro-toggle').click();
  await page.locator('#metro-model').selectOption('express');
  await page.locator('#metro-config').click();
  await page.getByText('行车与外观', { exact: true }).click();
  await page.locator('#rail-speed-mode').selectOption('model');
  await page.locator('#metro-speed-express').fill('180');
  await page.locator('#metro-editor-apply').click();
  await page.locator('#metro-board').click();
  const hud = page.locator('#metro-hud');
  await expect(hud.locator('[data-metro-value="permitted"]')).toHaveText('180');
  await expect(hud.locator('[data-metro-action="up"]')).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('phone-driving.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('both new streamlined models board, open five doors and run in their short formation', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    const preset = document.querySelector<HTMLSelectElement>('#graphics-preset')!;
    preset.value = 'minimal'; preset.dispatchEvent(new Event('change', { bubbles: true }));
  }, { once: true }));
  await page.goto('/?seed=CLOUD-RAIL-STREAMLINERS');
  await (await control(page, page.locator('#train-detail'))).fill('1');
  await closeSettings(page);
  await page.locator('#metro-toggle').click();
  await page.locator('#metro-config').click();
  await page.locator('#metro-cars').fill('1');
  await page.locator('#metro-car-length').fill('18');
  await page.locator('#metro-doors').fill('5');
  await expect(page.locator('#metro-door-size')).toHaveText('1.68 × 1.93 m');
  await page.locator('#metro-car-length').fill('14');
  await expect(page.locator('#metro-door-diagram i')).toHaveCount(5);
  await expect(page.locator('#metro-door-size')).toHaveText('1.52 × 1.93 m');
  await expect(page.locator('#metro-door-action')).toHaveText('向内对开');
  await page.getByText('轨道生成', { exact: true }).click();
  await page.locator('#rail-structure').selectOption('surface');
  await page.getByText('行车与外观', { exact: true }).click();
  await page.locator('#rail-speed-mode').selectOption('model');
  await page.locator('#metro-editor-apply').click();
  await page.locator('#rail-departure').selectOption('station');
  await page.locator('#rail-station-number').fill('12');
  await page.locator('#rail-jump button').click();
  const hud = page.locator('#metro-hud');
  const action = (name: string) => hud.locator(`[data-metro-action="${name}"]`);
  for (const [id, name, cap] of [['coastal', '海湾流线型', '140'], ['intercity', '曙光快线型', '175']]) {
    await page.locator('#metro-model').selectOption(id);
    await expect(page.locator('#metro-dock')).toHaveAttribute('data-metro-model', 'glb', { timeout: 20000 });
    await page.locator('#metro-board').click();
    await expect(hud.locator('.metro-stock-name')).toContainText(name);
    await expect(hud.locator('.metro-consist')).toContainText('1 节 · 14.0 m · 每节每侧 5 组门');
    await expect(hud.locator('[data-metro-value="permitted"]')).toHaveText(cap);
    await action('doors').click();
    await expect(action('exit')).toBeEnabled();
    await action('doors').click();
    await expect(action('up')).toBeEnabled();
    await action('up').click();
    await expect.poll(async () => Number(await hud.locator('[data-metro-value="speed"]').textContent())).toBeGreaterThan(0);
    await action('cycle').click();
    await action('cycle').click();
    await page.screenshot({ path: info.outputPath(`${id}-exterior.png`) });
    await action('view').click();
    await expect(hud).toHaveAttribute('data-rail-view', 'cab');
    await page.screenshot({ path: info.outputPath(`${id}-cab.png`) });
    await action('return').click();
  }
  expect(errors).toEqual([]);
});
