import { expect, test } from '@playwright/test';
import { ignite, control, toggleSettings, sceneShot } from './settings';

test('renders continuous concrete bridges and elevated services through distant streaming and context recovery', async ({ page }) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const metric = (name: string) => page.locator(`[data-metric="${name}"]`);
  const ready = async () => {
    await expect(metric('Road ready')).toHaveText('yes', { timeout: 45000 });
    await expect(metric('Pending / queued')).toHaveText('0 / 0', { timeout: 45000 });
  };
  await page.goto('/?seed=CLOUD-ROAD-001');
  await (await control(page, page.locator('#seed'))).fill('ROAD-TEST-002');
  await (await control(page, page.getByRole('button', { includeHidden: true, name: '加载种子' }))).click();
  await expect(metric('Seed')).toHaveText('ROAD-TEST-002'); await ready();
  await (await control(page, page.locator('#terrain-kind'))).selectOption('desert');
  await (await control(page, page.locator('#road-type'))).selectOption('highway');
  await (await control(page, page.locator('#route-style'))).selectOption('5');
  await (await control(page, page.locator('#road-eastbound'))).uncheck();
  await (await control(page, page.locator('#view-distance'))).fill('5');
  await (await control(page, page.getByRole('button', { includeHidden: true, name: '应用并返回起点' }))).click();
  await expect(metric('Route style')).toHaveText('5 档 · 连续发卡弯'); await ready();
  await expect(metric('Active chunks')).toHaveText('1089');
  expect(parseFloat((await metric('Tallest bridge').textContent())!)).toBeGreaterThan(100);
  await (await control(page, page.locator('#bridge-view'))).click();
  await (await control(page, page.locator('#walk-toggle'))).click();
  await expect(metric('Travel mode')).toHaveText('walking');
  await page.keyboard.down('KeyW'); await page.keyboard.down('KeyE');
  await expect.poll(async () => parseFloat((await metric('Walking speed').textContent())!)).toBeGreaterThan(25);
  await page.keyboard.up('KeyW'); await page.keyboard.up('KeyE');
  await toggleSettings(page);
  await (await control(page, page.locator('#service-view'))).click();
  await expect.poll(async () => Number((await metric('Coordinates').textContent())!.split(',')[2]), { timeout: 45000 }).toBeLessThan(-5000);
  await ready();
  await expect.poll(async () => Number(await metric('Elevated services').textContent())).toBeGreaterThan(0);
  await expect.poll(async () => Number(await metric('Origin rebases').textContent())).toBeGreaterThan(0);
  const scenePixels = async () => {
    const image = await sceneShot(page, { style: '#app > :not(#world) { visibility: hidden !important; }' });
    return page.evaluate(async data => {
      const image = new Image(); image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = 32; canvas.height = 20;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      return Array.from(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
    }, image.toString('base64'));
  };
  const before = await scenePixels();
  const textures = Number(await metric('GPU textures').textContent());
  await page.locator('#world').evaluate(canvas => {
    const extension = (canvas as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    extension.loseContext(); setTimeout(() => extension.restoreContext(), 800);
  });
  await expect(page.locator('#error')).toBeVisible();
  await expect(page.locator('#error')).toBeHidden({ timeout: 20000 }); await ready();
  const after = await scenePixels();
  const delta = after.reduce((sum, value, index) => sum + Math.abs(value - before[index]), 0) / (after.length * 255);
  expect(delta).toBeLessThan(.08);
  const restoredTextures = Number(await metric('GPU textures').textContent());
  expect(restoredTextures).toBeGreaterThan(0);
  expect(restoredTextures).toBeLessThanOrEqual(textures);
  await (await control(page, page.locator('#walk-toggle'))).click();
  await expect(metric('Walking grounded')).toHaveText('yes');
  await (await control(page, page.locator('#drive-toggle'))).click(); await ignite(page);
  await expect(metric('Travel mode')).toHaveText('driving');
  expect(errors).toEqual([]);
});
