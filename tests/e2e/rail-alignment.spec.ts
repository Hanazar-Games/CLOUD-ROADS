import { expect, test } from '@playwright/test';

test('configures rail alignment and independent speed limits and restores them after reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-RAIL-ALIGNMENT');
  await page.locator('#metro-toggle').click();
  await page.locator('#metro-config').click();
  await page.locator('#metro-spacing').selectOption('fixed');
  await page.locator('#metro-first-gap').fill('2800');
  await page.locator('.rail-settings summary').filter({ hasText: '轨道生成' }).click();
  await page.locator('#rail-altitude-mode').selectOption('absolute');
  const track = { curveBends: '2', grade: '3', downhillGrade: '5', altitudeMin: '700', altitudeMax: '1500', hubInterval: '2', airportSpeed: '0' };
  for (const [key, value] of Object.entries(track)) await page.locator(`#rail-${key}`).fill(value);
  await page.locator('#rail-flyovers').check();
  await page.locator('#rail-altitudeMax').fill('600');
  await expect(page.locator('#metro-editor-preview')).toHaveText('上限不能低于下限。');
  await page.locator('#rail-altitudeMax').fill(track.altitudeMax);
  await page.locator('.rail-settings summary').filter({ hasText: '行车与外观' }).click();
  await page.locator('#rail-speed-mode').selectOption('model');
  await page.locator('#rail-freight-speed').fill('87');
  await page.locator('#metro-speed-standard').fill('445');
  const dynamics = { minSpeed: '23.5', acceleration: '2.15', deceleration: '1.75' };
  for (const [field, value] of Object.entries(dynamics)) await page.locator('#rail-' + field).fill(value);
  await page.locator('#metro-editor-apply').click();
  await page.locator('#metro-board').click();
  const hud = page.locator('#metro-hud');
  await expect(hud).toHaveAttribute('data-rail-route', 'airport');
  await expect(hud.locator('[data-metro-value="limit"]')).toHaveText('∞');
  await expect(hud.locator('[data-metro-value="permitted"]')).toHaveText('445');
  await page.locator('#metro-trip-speed').fill('815');
  await page.locator('#metro-trip-speed').press('Enter');
  await expect(hud.locator('[data-metro-value="permitted"]')).toHaveText('815');
  await page.reload();
  await page.locator('#metro-toggle').click();
  await page.locator('#metro-config').click();
  await expect(page.locator('#rail-altitude-mode')).toHaveValue('absolute');
  for (const [key, value] of Object.entries(track)) await expect(page.locator(`#rail-${key}`)).toHaveValue(value);
  await expect(page.locator('#rail-flyovers')).toBeChecked();
  await expect(page.locator('#rail-speed-mode')).toHaveValue('model');
  await expect(page.locator('#rail-freight-speed')).toHaveValue('87');
  await expect(page.locator('#metro-speed-standard')).toHaveValue('445');
  for (const [field, value] of Object.entries(dynamics)) await expect(page.locator('#rail-' + field)).toHaveValue(value);
  expect(errors).toEqual([]);
});

test('switches from road height to seeded rail elevation without editing the road range', async ({ page }) => {
  await page.goto('/?seed=RAIL-HEIGHT');
  const open = async () => {
    await page.locator('#metro-toggle').click();
    await page.locator('#metro-config').click();
    await page.locator('.rail-settings summary').filter({ hasText: '轨道生成' }).click();
  };
  await open();
  const mode = page.locator('#rail-altitude-mode'), direction = page.locator('#rail-elevation-direction');
  await expect(mode).toHaveValue('relative');
  await expect(direction).toBeDisabled();
  await mode.selectOption('cycles');
  await page.locator('#rail-climbMin').fill('650');
  await page.locator('#rail-climbMax').fill('400');
  await expect(page.locator('#metro-editor-preview')).toHaveText('上限不能低于下限。');
  await mode.selectOption('relative');
  await mode.selectOption('cycles');
  await expect(page.locator('#rail-climbMax')).toHaveValue('400');
  await page.locator('#rail-climbMax').fill('825');
  await mode.selectOption('random');
  await direction.selectOption('down');
  await page.locator('#rail-altitudeMin').fill('740');
  await page.locator('#rail-altitudeMax').fill('920');
  await page.locator('#metro-editor-apply').click();
  await expect(page.locator('#metro-editor-form')).toBeHidden();
  await page.reload();
  await open();
  await expect(mode).toHaveValue('random');
  await expect(direction).toHaveValue('down');
  await expect(page.locator('#rail-altitudeMin')).toHaveValue('740');
  await expect(page.locator('#rail-altitudeMax')).toHaveValue('920');
  await expect(page.locator('#altitude-min')).toHaveValue('300');
  await expect(page.locator('#altitude-max')).toHaveValue('1500');
});

test('changes a main-line station from underground to surface and saves its platform and curves', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-RAIL-STATION-LAYOUT');
  await page.locator('#metro-toggle').click();
  const openSettings = async () => {
    await page.locator('#metro-config').click();
    const group = page.locator('.rail-settings').filter({ has: page.locator('#rail-structure') });
    if (await group.getAttribute('open') === null) await group.locator('summary').click();
  };
  await openSettings();
  await page.locator('#rail-structure').selectOption('underground');
  await page.locator('#rail-platformLength').fill('410');
  await page.locator('#rail-curve-direction').selectOption('toward');
  await page.locator('#rail-curveCoverage').fill('55');
  await page.locator('#rail-curveBends').fill('5');
  await page.locator('#metro-editor-apply').click();
  await expect(page.locator('#metro-board')).toBeEnabled();
  await page.locator('#rail-departure').selectOption('station');
  await page.locator('#metro-departure').selectOption('1');
  await expect(page.locator('#rail-departure')).toHaveValue('station');
  const position = async () => (await page.locator('[data-metric="Walking position"]').textContent())!.split(',').map(Number);
  const streetY = (await position())[1];
  const disembark = async () => {
    await page.locator('#metro-board').click();
    const hud = page.locator('#metro-hud');
    await hud.locator('[data-metro-action="doors"]').click();
    await hud.locator('[data-metro-action="exit"]').click();
    await expect(hud).toHaveCount(0);
  };
  await disembark();
  await expect.poll(async () => (await position())[1]).toBeLessThan(streetY - 6);
  await openSettings();
  await page.locator('#rail-structure').selectOption('surface');
  await page.locator('#metro-editor-apply').click();
  await disembark();
  await expect.poll(async () => (await position())[1]).toBeGreaterThan(streetY);
  await page.reload();
  await page.locator('#metro-toggle').click();
  await openSettings();
  for (const [key, value] of Object.entries({ structure: 'surface', platformLength: '410', 'curve-direction': 'toward', curveCoverage: '55', curveBends: '5' })) {
    await expect(page.locator(`#rail-${key}`)).toHaveValue(value);
  }
  expect(errors).toEqual([]);
});

test('opens railway generation directly from main settings and restores its road-style values and livery', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?seed=CLOUD-RAIL-MAIN-SETTINGS');
  await page.locator('#controls-toggle').click();
  await page.locator('#settings-search').fill('沿线城市密度');
  await page.locator('#settings-search-results button').first().click();
  await expect(page.locator('[data-settings-target="rail"]')).toHaveAttribute('aria-current', 'true');
  await page.locator('#rail-profile-preset').selectOption('mountain');
  await expect(page.locator('#rail-curveBends')).toHaveValue('3');
  await page.locator('#rail-cityDensity').fill('70');
  await page.locator('#rail-city-style').selectOption('commercial');
  await page.locator('#rail-radius').fill('777.7');
  await page.locator('#rail-grade-slider').press('End');
  await expect(page.locator('#rail-grade')).toHaveValue('40');
  await page.locator('#rail-downhillGrade').fill('1');
  await page.getByText('行车与外观', { exact: true }).click();
  await page.locator('#rail-custom-body').check();
  await page.locator('#rail-body-color').fill('#4467af');
  await page.locator('#rail-custom-color').check();
  await page.locator('#rail-color').fill('#da532b');
  await page.locator('#rail-custom-roof').check();
  await page.locator('#rail-roof-color').fill('#c3bf46');
  await page.locator('#rail-stripe-style').selectOption('plain');
  await expect(page.locator('#rail-color')).toBeDisabled();
  await page.locator('#rail-stripe-style').selectOption('double');
  await page.locator('#metro-editor-apply').click();
  await expect(page.locator('#explorer')).toBeHidden();
  await page.reload();
  await page.locator('#controls-toggle').click();
  await page.locator('[data-settings-target="rail"]').click();
  for (const [key, value] of Object.entries({ grade: '40', downhillGrade: '1', radius: '777.7', cityDensity: '70', 'city-style': 'commercial',
    'body-color': '#4467af', color: '#da532b', 'roof-color': '#c3bf46', 'stripe-style': 'double' })) {
    await expect(page.locator(`#rail-${key}`)).toHaveValue(value);
  }
});
