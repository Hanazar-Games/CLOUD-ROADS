import { expect, test } from '@playwright/test';

test('aircraft GLBs and distant mountain workers load from the Pages project path', async ({ page }) => {
  const failures: string[] = [], paths: string[] = [];
  page.on('pageerror', error => failures.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
    paths.push(new URL(response.url()).pathname);
  });
  await page.goto('./?seed=PAGES-FLIGHT');
  await page.locator('#aircraft-toggle').click();
  await expect(page.locator('#airport-board')).toBeEnabled({ timeout: 30000 });
  await page.locator('#airport-board').click();
  await expect(page.locator('#aviation')).toHaveClass(/av-cockpit/);
  await page.locator('[data-action="pause"]').click();
  await page.locator('[data-action="hangar"]').click();
  await expect(page.locator('.av-load-status')).toHaveAttribute('data-state', 'ready', { timeout: 60000 });
  await page.locator('[data-aircraft="j20"]').click();
  await expect(page.locator('.av-load-status')).toHaveAttribute('data-state', 'ready', { timeout: 60000 });
  await page.locator('[data-action="airborne"]').click();
  // The airborne spawn streams a different terrain window from the runway.
  await expect(page.locator('#aviation')).toHaveClass(/av-flying/, { timeout: 60000 });
  await expect(page.locator('.av-panel')).toBeHidden();
  await page.keyboard.press('KeyV');
  await expect(page.locator('#aviation')).toHaveClass(/av-cockpit/);
  expect(paths.some(path => /^\/CLOUD-ROADS\/assets\/a380-.+\.glb$/.test(path))).toBe(true);
  expect(paths.filter(path => /^\/CLOUD-ROADS\/assets\/a380-.+\.glb$/.test(path))).toHaveLength(1);
  expect(paths.some(path => /^\/CLOUD-ROADS\/assets\/j20-.+\.glb$/.test(path))).toBe(true);
  expect(paths.some(path => /^\/CLOUD-ROADS\/assets\/FlightHorizonWorker-.+\.js$/.test(path))).toBe(true);
  await page.locator('[data-action="exit"]').click();
  await expect(page.locator('#app > #world')).toHaveCount(1);
  await expect(page.locator('#error')).toBeHidden();
  expect(failures).toEqual([]);
});
