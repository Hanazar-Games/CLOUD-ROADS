import { expect, test } from '@playwright/test';

for (const [width, height] of [[320, 240], [390, 450], [640, 360], [390, 844]]) {
  test(`travel controls remain reachable at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
      const preset = document.querySelector<HTMLSelectElement>('#graphics-preset')!;
      preset.value = 'minimal'; preset.dispatchEvent(new Event('change', { bubbles: true }));
    }, { once: true }));
    await page.goto('/?seed=CLOUD-UI-REACHABLE');
    await page.locator('#aircraft-toggle').click();
    const board = page.locator('#airport-board');
    await expect(board).toBeEnabled({ timeout: 20000 });
    await board.click({ trial: true, timeout: 2500 });
    await expect(board).toBeInViewport({ ratio: 1 });
    await page.locator('#airport-rail').click();
    await expect(page.locator('#metro-dock')).toBeVisible();
    await page.locator('#metro-board').click({ trial: true, timeout: 2500 });
    await expect(page.locator('#metro-board')).toBeInViewport({ ratio: 1 });
    await page.locator('#metro-board').click();
    const hud = page.locator('#metro-hud');
    await hud.locator('[data-metro-action="pause"]').click({ timeout: 2500 });
    await expect(hud.locator('[data-metro-action="pause"]')).toHaveText('继续 · P');
    await hud.locator('[data-metro-action="return"]').click({ timeout: 2500 });
    await expect(hud).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test('overflow navigation keeps keyboard access to settings and release notes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 450 });
  await page.goto('/?seed=CLOUD-UI-KEYBOARD');
  await page.locator('#controls-toggle').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#explorer')).toBeVisible();
  await expect(page.locator('#settings-close')).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(page.locator('#explorer')).toBeHidden();
  await page.locator('#release-open').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#release-notes')).toBeVisible();
  await expect(page.getByRole('button', { name: '关闭公告' })).toBeInViewport();
});
