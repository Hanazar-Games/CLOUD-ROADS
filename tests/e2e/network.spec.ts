import { expect, test } from '@playwright/test';
import { ignite, control, toggleSettings } from './settings';

test('randomizes a new trip while reproducing explicit seeds', async ({ page }) => {
  const metric = (name: string) => page.locator(`[data-metric="${name}"]`);
  await page.goto('/');
  await expect(metric('Seed')).toHaveText(/^ROAD-/);
  const first = await metric('Seed').textContent();
  await page.reload();
  await expect(metric('Seed')).not.toHaveText(first!);
  await page.goto('/?seed=REPLAY-JOURNEY');
  await expect(metric('Road ready')).toHaveText('yes', { timeout: 30000 });
  const altitude = await page.locator('#altitude').textContent();
  await page.reload();
  await expect(metric('Seed')).toHaveText('REPLAY-JOURNEY');
  await expect(page.locator('#altitude')).toHaveText(altitude!);
  const terrain = page.locator('#terrain-kind'), water = page.locator('#terrain-water');
  const previous = await terrain.inputValue();
  await (await control(page, page.locator('#random-world'))).click();
  await expect(metric('Seed')).toHaveText(/^ROAD-/);
  await expect(terrain).not.toHaveValue(previous);
  const seed = await metric('Seed').innerText(), landscape = await terrain.inputValue(), waterStyle = await water.inputValue();
  await (await control(page, page.locator('#random-seed'))).click();
  await expect(metric('Seed')).not.toHaveText(seed);
  await expect(terrain).toHaveValue(landscape);
  await expect(water).toHaveValue(waterStyle);
  await page.goto('/?seed=' + seed);
  await expect(metric('Seed')).toHaveText(seed);
  await expect(terrain).toHaveValue(landscape);
  await expect(water).toHaveValue(waterStyle);
});

test('reverses across the starting seam and loads the opposite route', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const metric = (name: string) => page.locator(`[data-metric="${name}"]`);
  await page.goto('/?seed=CLOUD-ROAD-001');
  await expect(page.locator('#drive-toggle')).toBeEnabled({ timeout: 30000 });
  await (await control(page, page.locator('#drive-toggle'))).click(); await ignite(page);
  await page.keyboard.down('KeyS');
  await expect(metric('Active route')).toHaveText('back', { timeout: 20000 });
  await expect.poll(async () => Number((await metric('Vehicle position').textContent())!.split(',')[2])).toBeGreaterThan(160);
  await page.keyboard.up('KeyS');
  await page.keyboard.press('KeyR');
  await expect(page.locator('#vehicle-gear')).toHaveText('P');
  expect(errors).toEqual([]);
});

test('uses signals and adjustable headlights across the fleet and isolates dialog shortcuts', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const metric = (name: string) => page.locator(`[data-metric="${name}"]`);
  await page.goto('/?seed=CLOUD-ROAD-001');
  await (await control(page, page.locator('#vehicle-lights'))).selectOption('high');
  await (await control(page, page.locator('#light-range'))).fill('800'); await (await control(page, page.locator('#light-power'))).fill('175');
  await expect(page.locator('#drive-toggle')).toBeEnabled({ timeout: 30000 });
  await (await control(page, page.locator('#drive-toggle'))).click(); await ignite(page);
  await page.keyboard.press('KeyQ'); await expect(metric('Vehicle signal')).toHaveText('left');
  await expect(page.locator('#turn-left')).toHaveClass('lit');
  await expect(page.locator('#turn-left')).not.toHaveClass('lit');
  await page.keyboard.press('KeyE'); await expect(metric('Vehicle signal')).toHaveText('right');
  await page.keyboard.press('KeyH'); await expect(metric('Vehicle signal')).toHaveText('hazard');
  await (await control(page, page.locator('#release-open'))).click();
  await page.keyboard.press('KeyQ'); await expect(metric('Vehicle signal')).toHaveText('hazard');
  await page.keyboard.press('Escape');
  await toggleSettings(page);
  for (const kind of ['sedan', 'suv', 'truck5', 'truck8', 'semi15', 'semi20', 'minibus', 'coach', 'motorcycle', 'roadster']) {
    await (await control(page, page.locator('#vehicle-kind'))).selectOption(kind);
    await expect(metric('Vehicle signal')).toHaveText('hazard');
    await expect(metric('Light range')).toHaveText('800 m');
    await expect(metric('Light power')).toHaveText('175%');
  }
  await (await control(page, page.locator('#world'))).focus(); await page.keyboard.press('KeyH');
  await expect(metric('Vehicle signal')).toHaveText('off');
  expect(errors).toEqual([]);
});
