import { expect, test } from '@playwright/test';
import { terrainNames, WORLD_TRIPS } from '../../src/world/WorldOptions';
import { control } from './settings';

test('jumps to the airport stack independently of the next highway exit', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/?seed=CLOUD-MESA');
  await expect(page.locator('#road-type')).toHaveValue('highway');
  await (await control(page, page.locator('#airport-interchange-view'))).click();
  await expect(page.locator('#explorer')).toBeHidden();
  await expect(page.locator('[data-metric="Road ready"]')).toHaveText('yes', { timeout: 25000 });
  await expect.poll(async () => {
    const [x, , z] = (await page.locator('[data-metric="Coordinates"]').innerText()).split(',').map(Number);
    return Math.hypot(x + 107, z - 468);
  }).toBeLessThan(1);
  expect(errors).toEqual([]);
});

test('previews every original landscape and selects a trip without changing the current world', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?seed=CLOUD-PINES');
  const preset = await control(page, page.locator('#world-seed-preset'));
  const gallery = page.locator('#trip-previews');
  await gallery.evaluate(node => { (node as HTMLDetailsElement).open = true; });
  const cards = gallery.locator('button');
  expect(await cards.evaluateAll(nodes => nodes.map(n => (n as HTMLButtonElement).value).sort())).toEqual([...WORLD_TRIPS.keys()].sort());
  await expect(gallery.locator('[aria-pressed=true]')).toHaveAttribute('value', 'CLOUD-PINES');
  const atlas = await cards.first().evaluate(async card => {
    const url = getComputedStyle(card, '::before').backgroundImage.slice(5, -2);
    const image = new Image(); image.src = url; await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  });
  expect(atlas).toEqual([3 * 320, Math.ceil(WORLD_TRIPS.size / 3) * 180]);
  expect(await gallery.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await gallery.locator('button[value=CLOUD-ISLES]').click();
  await expect(preset).toHaveValue('CLOUD-ISLES');
  await expect(page.locator('#terrain-kind')).toHaveValue('forest');
  await page.locator('#load-seed-preset').click();
  await expect(page.locator('#terrain-kind')).toHaveValue('ocean');
  await expect(page.locator('#water-coverage')).toHaveValue('70');
});

test('opens the actual trip terrain from a seed URL or typed preset code', async ({ page }) => {
  await page.goto('/?seed=CLOUD-CALDERA');
  await expect(page.locator('#terrain-kind')).toHaveValue('volcanic');
  const choices = (id: string) => page.locator(id + ' option').evaluateAll(nodes => nodes.map(n => (n as HTMLOptionElement).value).sort());
  expect(await choices('#terrain-kind')).toEqual(Object.keys(terrainNames).sort());
  expect(await choices('#season-kind')).toEqual(['autumn', 'spring', 'summer', 'winter']);
  await expect(page.locator('#world-seed-preset')).toHaveValue('CLOUD-CALDERA');
  await expect(page.locator('#terrain-water')).toHaveValue('off');
  await (await control(page, page.locator('#seed'))).fill('CLOUD-LUNA');
  await page.locator('#seed').press('Enter');
  await expect(page.locator('#terrain-kind')).toHaveValue('moon');
  await expect(page.locator('#weather-rain')).toBeDisabled();
  await expect(page.locator('#season-kind')).toBeDisabled();
  await expect(page.locator('[data-metric="Road ready"]')).toHaveText('yes', { timeout: 25000 });
});

test('loads karst and red rock trips with adjustable valley widths in both directions', async ({ page }) => {
  await page.goto('/?seed=SCENIC-TRIPS');
  const metric = (name: string) => page.locator(`[data-metric="${name}"]`);
  const preset = page.locator('#world-seed-preset'), valley = page.locator('#valley-width');
  for (const [seed, landscape, width, type] of [['CLOUD-KARST', '喀斯特峰林', '1700', 'mountain'], ['CLOUD-MESA', '红岩荒原', '1400', 'highway']]) {
    await (await control(page, preset)).selectOption(seed, { timeout: 5000 });
    await page.locator('#load-seed-preset').click();
    await expect(metric('Seed')).toHaveText(seed);
    await expect(metric('Landscape')).toHaveText(landscape);
    await expect(metric('Road ready')).toHaveText('yes', { timeout: 20000 });
    await expect(page.locator('#road-type')).toHaveValue(type);
    await expect(page.locator('#region-size')).toBeDisabled();
    await expect(valley).toHaveValue(width);
    await expect(valley).toBeEnabled();
    const turn = await control(page, page.locator('#road-eastbound'));
    await expect(turn).not.toBeChecked();
    await expect(page.locator('#road-north')).toBeDisabled();
    await turn.check();
    await expect(valley).toBeEnabled();
    await page.locator('#route-style').selectOption('0');
    await expect(valley).toBeEnabled();
  }
});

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
  await page.locator('#roadbook-open').click();
  await expect(page.locator('#roadbook-context')).toContainText('沙漠峡谷');
  await page.keyboard.press('Escape');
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
