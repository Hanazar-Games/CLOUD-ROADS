import { expect, test } from '@playwright/test';

test('boards from the outer platform, changes metro model and queues a skipped stop', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=METRO-SERVICE-1323');
  await page.locator('#metro-toggle').click();
  await page.locator('#metro-config').click();
  await page.getByText('轨道生成', { exact: true }).first().click();
  await page.locator('#rail-tracks').fill('4');
  await page.locator('#metro-editor-apply').click();
  await page.locator('#rail-departure').selectOption('station');
  await page.locator('#rail-station-number').fill('1');
  await page.locator('#rail-jump button').click();
  const track = page.locator('#rail-station-track');
  await expect(track.locator('option')).toHaveCount(2);
  await track.selectOption('3');
  for (const model of ['urban', 'rapid']) {
    await page.locator('#metro-model').selectOption(model);
    await expect(page.locator('#metro-dock')).toHaveAttribute('data-metro-model', 'glb');
  }
  await page.locator('#metro-board').click();
  const hud = page.locator('#metro-hud'), skip = hud.locator('[data-metro-action="skip"]');
  await expect(hud).toHaveAttribute('data-rail-lane', '4');
  await expect(hud.locator('.metro-stock-name')).toContainText('市域快线型');
  await skip.click();
  await expect(skip).toHaveAttribute('aria-pressed', 'true');
  await expect(hud.locator('[data-metro-value="skip"]')).toContainText('云海002');
  await page.keyboard.press('KeyY');
  await expect(skip).toHaveAttribute('aria-pressed', 'false');
  await hud.locator('[data-metro-action="return"]').click();
  await expect(track).toHaveValue('3');

  await page.locator('#rail-departure').selectOption('mainline');
  await expect(track.locator('option')).toHaveCount(4);
  await track.selectOption('1');
  await page.locator('#metro-board').click();
  await expect(hud).toHaveAttribute('data-rail-lane', '2');
  await expect(hud.locator('[data-metro-value="next"]')).toHaveText('直通线');
  await expect(skip).toBeDisabled();
  await hud.locator('[data-metro-action="auto"]').click();
  await expect.poll(async () => Number(await hud.locator('[data-metro-value="speed"]').textContent())).toBeGreaterThan(5);
  expect(errors).toEqual([]);
});
