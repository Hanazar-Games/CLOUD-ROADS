import { expect, test } from '@playwright/test';
import { control } from './settings';

test('streams water on both scenic trips, disables it on other planets and returns to dry land', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/?seed=DRY');
  const metric = (name: string) => page.locator(`[data-metric="${name}"]`);
  const water = page.locator('#terrain-water'), terrain = page.locator('#terrain-kind');
  await expect(metric('Water tiles')).toHaveText('0');
  for (const [seed, kind] of [['CLOUD-LAKE', 'lakes'], ['CLOUD-COAST', 'coast']]) {
    await (await control(page, page.locator('#world-seed-preset'))).selectOption(seed);
    await page.locator('#load-seed-preset').click();
    await expect(metric('Seed')).toHaveText(seed);
    await expect(metric('Road ready')).toHaveText('yes', { timeout: 20000 });
    await expect(metric('Water tiles')).toHaveText(/^[1-9]\d*$/, { timeout: 15000 });
    await expect(water).toHaveValue(kind);
  }
  await (await control(page, terrain)).selectOption('moon');
  await expect(water).toBeDisabled();
  await terrain.selectOption('mars');
  await expect(water).toBeDisabled();
  await terrain.selectOption('meadow');
  await water.selectOption('off');
  await page.locator('#world-options button[type=submit]').click();
  await expect(metric('Water tiles')).toHaveText('0');
  await expect(metric('Road ready')).toHaveText('yes', { timeout: 20000 });
  expect(errors).toEqual([]);
});
