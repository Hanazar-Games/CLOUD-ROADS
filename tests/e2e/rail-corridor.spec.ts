import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ignite } from './settings';

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };

test('configures a shared viaduct corridor, operates points and reaches its drivable road', async ({ page }, info) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=RAIL-CORRIDOR-1322');
  await expect(page.locator('#release-open')).toContainText(version);
  await page.locator('#metro-toggle').click();
  await page.locator('#metro-config').click();
  await page.getByText('轨道生成', { exact: true }).first().click();
  await page.locator('#rail-corridor').selectOption('roadside');
  await page.locator('#rail-structure').selectOption('viaduct');
  await page.locator('#rail-bridgeHeight').fill('64');
  await page.locator('#rail-sidingInterval').fill('3');
  await page.locator('#rail-sidingOffset').fill('14.5');
  await page.locator('#rail-supply').selectOption('third');
  await page.locator('#rail-radius').fill('100');
  await page.locator('#metro-editor-apply').click();
  await expect(page.locator('#metro-editor')).toBeVisible();
  await page.locator('#rail-radius').fill('100.1');
  await expect(page.locator('#metro-editor-preview')).toContainText('高架 64 m');
  await page.locator('#metro-editor-apply').click();
  await page.locator('#rail-departure').selectOption('station');
  await page.locator('#rail-station-number').fill('1'); await page.locator('#rail-jump button').click();
  await page.locator('#metro-board').click();
  const hud = page.locator('#metro-hud'), points = hud.locator('[data-metro-action="points"]');
  await points.click(); await expect(points).toHaveAttribute('aria-pressed', 'true');
  await expect(hud).toHaveAttribute('data-rail-route', 'siding');
  await page.keyboard.press('KeyT'); await expect(points).toHaveAttribute('aria-pressed', 'false');
  await expect(hud).toHaveAttribute('data-rail-route', 'main');
  await page.keyboard.press('KeyZ');
  await hud.locator('[data-metro-action="pause"]').click();
  await page.screenshot({ path: info.outputPath('rail-viaduct-roadside.png') });
  await hud.locator('[data-metro-action="return"]').click();
  await page.locator('#rail-road').click();
  await expect(page.locator('[data-metric="Active route"]')).toHaveText('rail-corridor');
  await expect(page.locator('#drive-toggle')).toBeEnabled({ timeout: 30000 });
  await page.locator('#drive-toggle').click(); await ignite(page);
  await expect(page.locator('[data-metric="Travel mode"]')).toHaveText('driving');
  await page.keyboard.down('KeyW');
  await expect.poll(async () => Number(await page.locator('#vehicle-speed').textContent())).toBeGreaterThan(5);
  await page.keyboard.up('KeyW');
  await expect(page.locator('[data-metric="Active route"]')).toHaveText('rail-corridor');
  await page.screenshot({ path: info.outputPath('shared-road-corridor.png') });
  await page.reload(); await page.locator('#metro-toggle').click(); await page.locator('#metro-config').click();
  for (const [id, value] of [['rail-corridor', 'roadside'], ['rail-structure', 'viaduct'], ['rail-bridgeHeight', '64'],
    ['rail-sidingInterval', '3'], ['rail-sidingOffset', '14.5'], ['rail-radius', '100.1'], ['rail-supply', 'third']]) {
    await expect(page.locator(`#${id}`)).toHaveValue(value);
  }
  expect(errors).toEqual([]);
});

test('freight without contact wires selects a diesel locomotive and can move on a phone', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?seed=RAIL-DIESEL-1322');
  await page.locator('#metro-toggle').click();
  await page.locator('#rail-kind').selectOption('freight');
  await page.locator('#metro-config').click();
  await page.getByText('轨道生成', { exact: true }).first().click();
  await page.locator('#rail-supply').selectOption('none');
  await page.locator('#rail-sidingOffset').fill('');
  await page.locator('#rail-sidingInterval').fill('0');
  await expect(page.locator('#rail-sidingOffset')).toBeDisabled();
  await expect(page.locator('#metro-editor-preview')).toContainText('内燃机车');
  await page.locator('#metro-editor-apply').click();
  await expect(page.locator('#rail-freight-model')).toHaveValue('delta');
  await page.locator('#rail-freight-model').selectOption('summit');
  await expect(page.locator('#rail-freight-model')).toHaveValue('delta');
  await page.locator('#metro-board').click();
  const points = page.locator('[data-metro-action="points"]');
  await expect(points).toBeDisabled();
  await page.keyboard.press('KeyT');
  await expect(points).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('KeyQ'); await page.keyboard.down('KeyW');
  await expect.poll(async () => Number(await page.locator('[data-metro-value="speed"]').textContent())).toBeGreaterThan(0);
  await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyP');
  await page.screenshot({ path: info.outputPath('diesel-freight-phone.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
