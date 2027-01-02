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

test('opens the six-level taxi plaza with public shortcuts and two departure tracks', async ({ page }) => {
  await page.goto('/?seed=CLOUD-ROAD-001');
  await page.locator('#metro-toggle').click();
  await expect(page.locator('#station-hint')).toContainText('站前广场', { timeout: 20000 });
  await expect(page.locator('#rail-levels')).toContainText('B5 站台');
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    if (width < height) expect((await page.locator('#metro-dock').boundingBox())!.y).toBeGreaterThan(height * .4);
    await page.locator('#rail-entrance').click();
    await expect(page.locator('#station-hint')).toContainText('1F 接待厅');
    await page.locator('#rail-taxi').click();
    await expect(page.locator('#station-hint')).toContainText('车库 B3 / B4');
    await expect(page.locator('#station-departures')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.locator('#rail-departure').selectOption('mainline');
  await expect(page.locator('#rail-station-track option')).toHaveCount(2);
  await expect(page.locator('#rail-levels')).toBeHidden();
});

test('the airport departure sheet leaves the platform title visible and boarding accessible', async ({ page }) => {
  await page.goto('/?seed=CLOUD-ROAD-001');
  await page.locator('#metro-toggle').click();
  await page.locator('#rail-departure').selectOption('airport');
  await expect(page.locator('#rail-departure')).toHaveValue('airport');
  for (const [width, height] of [[1024, 768], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height });
    const dock = (await page.locator('#metro-dock').boundingBox())!;
    if (width > height) expect(dock.x).toBeGreaterThan(width / 2 + height * .2);
    else expect(dock.y).toBeGreaterThan(height * .37);
    await page.locator('#metro-board').click({ trial: true });
    await expect(page.locator('#metro-board')).toBeInViewport({ ratio: 1 });
    expect(await page.locator('#metro-dock').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
});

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
