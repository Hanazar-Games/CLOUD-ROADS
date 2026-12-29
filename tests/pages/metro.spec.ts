import { expect, test } from '@playwright/test';
import { closeSettings, control } from '../e2e/settings';

test('Pages loads all three metro generations and applies each model cap', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    const preset = document.querySelector<HTMLSelectElement>('#graphics-preset')!;
    preset.value = 'minimal'; preset.dispatchEvent(new Event('change', { bubbles: true }));
  }, { once: true }));
  await page.goto('./?seed=CLOUD-PAGES-METRO-GENERATIONS');
  await (await control(page, page.locator('#train-detail'))).fill('1');
  await closeSettings(page);
  await page.locator('#metro-toggle').click();
  await page.locator('#metro-config').click();
  await page.getByText('行车与外观', { exact: true }).click();
  await page.locator('#rail-speed-mode').selectOption('model');
  await page.locator('#metro-editor-apply').click();
  for (const [model, speed] of [['vintage', '110'], ['standard', '126'], ['express', '160']]) {
    await page.locator('#metro-model').selectOption(model);
    await expect(page.locator('#metro-dock')).toHaveAttribute('data-metro-model', 'glb');
    await page.locator('#metro-board').click();
    await expect(page.locator('[data-metro-value="permitted"]')).toHaveText(speed);
    await page.locator('[data-metro-action="return"]').click();
  }
  expect(errors).toEqual([]);
});
