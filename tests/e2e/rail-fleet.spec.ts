import { expect, test } from '@playwright/test';
import { closeSettings, control } from './settings';

test('dispatches both heavy engines with alternating mixed wagons on the original airport platforms', async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=HEAVY-FLEET');
  await page.locator('#metro-toggle').click();
  await page.locator('#rail-kind').selectOption('freight');
  await page.locator('#metro-config').click();
  await page.getByText('货运编组', { exact: true }).click();
  await page.locator('#rail-wagon-style').selectOption('alternating');
  await page.locator('#rail-mixed').check();
  await page.locator('#rail-cargo-steel').fill('3');
  await page.locator('#rail-locomotives').fill('2');
  await page.locator('#metro-editor-apply').click();
  for (const [model, lane, power] of [['tundra', '6', '7200'], ['canyon', '8', '4900']]) {
    await page.locator('#rail-freight-model').selectOption(model);
    await expect(page.locator('#rail-platform')).toHaveValue(lane);
    await expect(page.locator('#metro-model-details')).toContainText(power + ' kW');
    await page.locator('#metro-board').click();
    await expect(page.locator('.metro-consist')).toContainText('7 节货车 · 2 台机车');
    await page.locator('[data-metro-action="return"]').click();
  }
  await page.reload();
  await page.locator('#metro-toggle').click();
  await expect(page.locator('#rail-freight-model')).toHaveValue('canyon');
  await page.locator('#metro-config').click();
  await expect(page.locator('#rail-wagon-style')).toHaveValue('alternating');
  expect(errors).toEqual([]);
});

test('customizes train traffic and paint and switches working models on a phone', async ({ page }, info) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?seed=STEEL-1975');
  await page.locator('#metro-toggle').click();
  const dock = page.locator('#metro-dock'), stock = page.locator('#metro-model');
  await expect(stock.locator('option')).toHaveCount(13);
  await expect(page.locator('#rail-freight-model option')).toHaveCount(7);
  await stock.selectOption('steel');
  await page.locator('#metro-config').click();
  await page.locator('#metro-cars').fill('6');
  await page.locator('#metro-doors').fill('4');
  await page.locator('#rail-npc').uncheck();
  await expect(page.locator('#rail-npc-count')).toBeHidden();
  await page.locator('#rail-npc').check();
  await page.locator('#rail-npc-count').fill('4');
  await page.locator('#rail-npc-density').fill('95');
  await page.locator('#rail-npc-stock').selectOption('maglev');
  await page.locator('#rail-npc-livery').selectOption('varied');
  await page.screenshot({ path: info.outputPath('traffic.png') });
  await page.getByText('行车与外观', { exact: true }).click();
  const paint = page.locator('#rail-livery');
  for (const id of ['0', '1', '2', '3', '4', '5', '6', '7', 'factory', '1']) {
    await paint.selectOption(id);
    expect(await paint.inputValue()).toBe(id);
  }
  await expect(page.locator('#rail-body-color')).toHaveValue('#e5d4ad');
  await page.locator('#metro-editor-apply').click();
  await page.reload();
  await page.locator('#metro-toggle').click();
  await expect(stock).toHaveValue('steel');
  await page.locator('#metro-config').click();
  for (const [id, value] of Object.entries({ count: '4', density: '95', stock: 'maglev', livery: 'varied' }))
    await expect(page.locator(`#rail-npc-${id}`)).toHaveValue(value);
  await expect(paint).toHaveValue('1');
  await page.locator('#metro-editor-close').click();
  await expect(dock).toHaveAttribute('data-metro-model', 'glb', { timeout: 15000 });
  const detail = page.locator('#train-detail');
  await (await control(page, detail)).press('Home');
  await expect(page.locator('#train-detail-value')).toHaveText('低模');
  await closeSettings(page);
  await expect(dock).toHaveAttribute('data-metro-model', 'basic');
  await page.locator('#rail-departure').selectOption('station');
  await page.locator('#metro-board').click();
  await page.locator('[data-metro-action="passengers"]').click({ timeout: 5000 });
  await expect(page.locator('#metro-hud')).toHaveAttribute('data-rail-view', 'passengers');
  await page.screenshot({ path: info.outputPath('steel-low.png') });
  await page.locator('[data-metro-action="return"]').click();
  await stock.selectOption('maglev');
  await expect(page.locator('#metro-model-details')).toContainText('320 km/h');
  await (await control(page, detail)).press('End');
  await closeSettings(page);
  await expect(dock).toHaveAttribute('data-metro-model', 'glb', { timeout: 15000 });
  await page.locator('#metro-board').click();
  await expect(page.locator('.metro-stock-name')).toContainText('磁悬浮');
  await expect(page.locator('#metro-hud')).toHaveAttribute('data-rail-npcs', '4');
  await page.keyboard.press('KeyW');
  await expect.poll(async () => Number(await page.locator('[data-metro-value="speed"]').textContent())).toBeGreaterThan(0);
  await page.screenshot({ path: info.outputPath('maglev.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(errors).toEqual([]);
});
