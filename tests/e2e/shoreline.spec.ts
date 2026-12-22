import { expect, test } from '@playwright/test';
import { control, sceneShot } from './settings';

test('keeps ocean settings reachable from search on narrow screens without hidden targets', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/?seed=SHORELINE-SEARCH');
  await (await control(page, page.locator('#terrain-kind'))).selectOption('ocean');
  const search = page.locator('#settings-search'), results = page.locator('#settings-search-results');
  await search.fill('terrain-water');
  await expect(results.locator('button')).toHaveCount(0);
  await search.fill('滨水城区');
  await search.press('Enter');
  await expect(page.locator('#shore-city-density')).toBeFocused();
  await expect(page.locator('#shore-city-density-parameter-help')).toContainText('0%');
  await expect(page.locator('#water-level-parameter-help')).toContainText('机场');
  await expect(page.locator('#water-coverage-parameter-help')).toContainText('海岛');
  await page.locator('#terrain-kind').selectOption('meadow');
  await search.fill('terrain-water'); await search.press('Enter');
  await expect(page.locator('#terrain-water')).toBeFocused();
  await page.locator('#terrain-water').selectOption('coast');
  await expect(page.locator('#water-level-number')).toBeEnabled();
  await page.locator('#water-level-number').fill('-11'); await page.locator('#water-level-number').press('Enter');
  await expect(page.locator('#water-level-value')).toHaveText('-11 m');
});

test('loads open ocean and applies a custom shoreline to an island world', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/?seed=OCEAN-SETTINGS');
  const metric = (name: string) => page.locator(`[data-metric="${name}"]`);
  const coverage = page.locator('#water-coverage'), level = page.locator('#water-level');
  await expect(coverage).toBeEnabled();
  await (await control(page, page.locator('#world-seed-preset'))).selectOption('CLOUD-OCEAN');
  await page.locator('#load-seed-preset').click();
  await expect(metric('Landscape')).toHaveText('无尽海洋');
  await expect(metric('Water tiles')).toHaveText(/^[1-9]\d*$/, { timeout: 15000 });
  await expect(coverage).toHaveValue('100');
  await (await control(page, coverage)).fill('70');
  await level.fill('-9');
  await expect(page.locator('#water-coverage-value')).toHaveText('70%');
  await expect(page.locator('#water-level-value')).toHaveText('-9 m');
  await page.locator('#world-options button[type=submit]').click();
  await expect(metric('Road ready')).toHaveText('yes', { timeout: 20000 });
  await expect(level).toHaveValue('-9');
  await expect(coverage).toHaveValue('70');
  await (await control(page, page.locator('#terrain-kind'))).selectOption('mars');
  await expect(level).toBeDisabled();
  expect(errors).toEqual([]);
});

test('loads a harbor at night and removes buildings when waterfront density is zero', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/?seed=HARBOR-SETTINGS');
  const density = page.locator('#shore-city-density'), buildings = page.locator('[data-metric="Waterfront buildings"]');
  await expect(density).toBeEnabled();
  await (await control(page, page.locator('#world-seed-preset'))).selectOption('CLOUD-HARBOR');
  await page.locator('#load-seed-preset').click();
  await expect(buildings).toHaveText(/^[1-9]\d*$/, { timeout: 15000 });
  await expect(density).toHaveValue('90');
  await (await control(page, page.locator('#time-preset'))).selectOption('150');
  await expect(page.locator('#daylight')).toHaveValue('150');
  await (await control(page, density)).fill('0');
  await expect(page.locator('#shore-city-density-value')).toHaveText('0%');
  await page.locator('#world-options button[type=submit]').click();
  await expect(page.locator('[data-metric="Road ready"]')).toHaveText('yes', { timeout: 20000 });
  await expect(page.locator('[data-metric="Pending / queued"]')).toHaveText('0 / 0', { timeout: 20000 });
  await expect(buildings).toHaveText('0');
  expect(errors).toEqual([]);
});

test('streams the default river and scenic trips, disables water on other planets and returns to dry land', async ({ page }, info) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/?seed=CLOUD-ROAD-001');
  const metric = (name: string) => page.locator(`[data-metric="${name}"]`);
  const water = page.locator('#terrain-water'), terrain = page.locator('#terrain-kind');
  await expect(water).toHaveValue('river');
  await expect(metric('Water tiles')).toHaveText(/^[1-9]\d*$/, { timeout: 15000 });
  for (const [seed, kind, landscape] of [
    ['CLOUD-RIVER', 'river', 'terraces'], ['CLOUD-GLACIER', 'river', 'glacial'], ['CLOUD-WILDS', 'lakes', 'mixed'],
    ['CLOUD-LAKE', 'lakes', 'meadow'], ['CLOUD-COAST', 'coast', 'meadow'],
  ]) {
    await (await control(page, page.locator('#world-seed-preset'))).selectOption(seed);
    await page.locator('#load-seed-preset').click();
    await expect(metric('Seed')).toHaveText(seed);
    await expect(metric('Road ready')).toHaveText('yes', { timeout: 20000 });
    await expect(metric('Water tiles')).toHaveText(/^[1-9]\d*$/, { timeout: 15000 });
    await expect(water).toHaveValue(kind);
    await expect(terrain).toHaveValue(landscape);
    if (seed === 'CLOUD-RIVER') {
      await expect(metric('Pending / queued')).toHaveText('0 / 0', { timeout: 20000 });
      await sceneShot(page, { path: info.outputPath('river.png'), style: '#app > :not(#world) {visibility:hidden!important}' });
    }
  }
  await (await control(page, terrain)).selectOption('moon');
  await expect(water).toBeDisabled();
  await terrain.selectOption('mars');
  await expect(water).toBeDisabled();
  await terrain.selectOption('meadow');
  await water.selectOption('off');
  for (const id of ['water-coverage', 'water-level', 'shore-city-density']) await expect(page.locator('#' + id)).toBeDisabled();
  await page.locator('#world-options button[type=submit]').click();
  await expect(metric('Water tiles')).toHaveText('0');
  await expect(metric('Road ready')).toHaveText('yes', { timeout: 20000 });
  expect(errors).toEqual([]);
});
