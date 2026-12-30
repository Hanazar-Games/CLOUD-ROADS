import { expect, test } from '@playwright/test';

test('compact departure panels remain clickable under the Pages project path', async ({ page }) => {
  const timeout = process.env.CI ? 30_000 : 5_000;
  await page.setViewportSize({ width: 320, height: 240 });
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    const preset = document.querySelector<HTMLSelectElement>('#graphics-preset')!;
    preset.value = 'minimal'; preset.dispatchEvent(new Event('change', { bubbles: true }));
  }, { once: true }));
  await page.goto('./?seed=PAGES-COMPACT-DEPARTURES');
  await page.locator('#aircraft-toggle').click();
  await expect(page.locator('#airport-board')).toBeEnabled({ timeout: 30000 });
  await page.locator('#airport-board').click({ trial: true, timeout });
  await page.locator('#airport-rail').click();
  await expect(page.locator('#metro-board')).toBeEnabled({ timeout: 30000 });
  await page.locator('#metro-board').click();
  const hud = page.locator('#metro-hud');
  await expect(hud).toBeVisible();
  await hud.locator('[data-metro-action="pause"]').click({ timeout });
  await expect(hud.locator('[data-metro-action="pause"]')).toHaveText('继续 · P');
  await hud.locator('[data-metro-action="return"]').click({ timeout });
  await expect(hud).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
