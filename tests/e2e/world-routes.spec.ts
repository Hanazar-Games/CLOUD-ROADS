import { expect, test } from '@playwright/test';
import { control } from './settings';

test('loads a mixed world preset and edits the garage road independently', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=GARAGE-ROAD');
  const metric = (name: string) => page.locator(`[data-metric="${name}"]`);
  await expect(metric('Landscape')).toHaveText('高山雪岭');
  await expect(page.locator('#terrain-kind')).toHaveValue('alpine');
  await expect(page.locator('#region-size')).toBeDisabled();
  await expect(page.locator('#valley-width')).toBeDisabled();
  const preset = page.locator('#world-seed-preset');
  await (await control(page, preset)).selectOption('CLOUD-MOSAIC');
  await page.locator('#load-seed-preset').click();
  await expect(metric('Seed')).toHaveText('CLOUD-MOSAIC');
  await expect(metric('Landscape')).toHaveText('混合地貌');
  await expect(metric('Road ready')).toHaveText('yes', { timeout: 20000 });
  await expect(metric('Pending / queued')).toHaveText('0 / 0', { timeout: 30000 });
  const turn = page.locator('#road-eastbound');
  await (await control(page, turn)).uncheck();
  await expect(page.locator('#road-swing')).toBeDisabled();
  await expect(page.locator('#road-north')).toBeDisabled();
  await turn.check();
  for (const [id, value] of [['region-size', '4'], ['terrain-relief', '85'], ['road-swing', '1700'], ['road-period', '7.5'],
    ['valley-width', '1700'], ['road-north', '4.6']])
    await page.locator('#' + id).fill(value);
  await page.locator('#world-options button[type=submit]').click();
  await expect(page.locator('#explorer')).toBeHidden();
  await (await control(page, page.locator('#random-world'))).click();
  await expect(metric('Seed')).not.toHaveText('CLOUD-MOSAIC');
  await expect(page.locator('#road-period-value')).toHaveText('7.5 km');
  await expect(page.locator('#region-size-value')).toHaveText('4 km');
  await expect(page.locator('#terrain-relief-value')).toHaveText('85%');
  await expect(page.locator('#road-swing-value')).toHaveText('1700 m');
  await expect(page.locator('#valley-width-value')).toHaveText('1700 m');
  await expect(page.locator('#road-north-value')).toHaveText('4.6 km');
  expect(errors).toEqual([]);
});
