import { ROAD_START } from '../../src/road/RoadSegment';
import { expect, test, type Page } from '@playwright/test';
import { ignite, control, toggleSettings } from './settings';

const metric = (page: Page, name: string) => page.locator(`[data-metric="${name}"]`);
async function start(page: Page) {
  await expect(page.locator('#drive-toggle')).toBeEnabled({ timeout: 25_000 });
  await (await control(page, page.locator('#drive-toggle'))).click(); await ignite(page);
  await expect(metric(page, 'Travel mode')).toHaveText('driving');
  await expect(page.locator('#world')).toBeFocused();
  await expect(page.locator('#vehicle-gear')).toHaveText('P');
}

test('slides along the highway divider, brakes and reverses away after contact', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/?seed=COLLISION-HIGHWAY');
  await (await control(page, page.locator('#terrain-kind'))).selectOption('meadow');
  await (await control(page, page.locator('#road-type'))).selectOption('highway');
  await (await control(page, page.locator('#route-style'))).selectOption('0');
  await (await control(page, page.locator('#max-grade'))).fill('0');
  await (await control(page, page.getByRole('button', { includeHidden: true, name: '应用并返回起点' }))).click();
  await start(page);
  await page.keyboard.down('KeyW');
  await expect.poll(async () => Number(await page.locator('#vehicle-speed').textContent())).toBeGreaterThan(30);
  await page.keyboard.down('KeyA');
  await expect(page.locator('#vehicle-status')).toContainText('注意整车转弯空间', { timeout: 15000 });
  await page.keyboard.up('KeyA');
  const contact = (await metric(page, 'Vehicle position').textContent())!.split(',').map(Number);
  await expect.poll(async () => {
    const next = (await metric(page, 'Vehicle position').textContent())!.split(',').map(Number);
    expect(Math.abs(next[1] - contact[1])).toBeLessThan(2);
    return Math.hypot(next[0] - contact[0], next[2] - contact[2]);
  }).toBeGreaterThan(6);
  await expect.poll(async () => Number(await page.locator('#vehicle-speed').textContent())).toBeGreaterThan(10);
  const brakingSpeed = Number(await page.locator('#vehicle-speed').textContent());
  await page.keyboard.up('KeyW'); await page.keyboard.down('Space');
  await expect.poll(async () => Number(await page.locator('#vehicle-speed').textContent())).toBeLessThan(brakingSpeed * 0.75);
  await expect(page.locator('#vehicle-speed')).toHaveText('0', { timeout: 8000 });
  await page.keyboard.up('Space'); await page.keyboard.down('KeyS');
  await expect(page.locator('#vehicle-gear')).toHaveText('R');
  await page.keyboard.up('KeyS'); await page.keyboard.press('KeyR');
  await expect(page.locator('#vehicle-gear')).toHaveText('P');
  expect(errors).toEqual([]);
});

test('drives, steers, brakes, reverses and recovers safely without losing trip distance', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-ROAD-001'); await start(page);
  await expect(page.locator('#explorer')).toBeHidden();
  await expect(page.locator('#drive-hud')).toBeVisible();
  const home = await metric(page, 'Vehicle position').textContent();
  await page.keyboard.down('KeyW');
  await expect.poll(async () => Number(await page.locator('#vehicle-speed').textContent())).toBeGreaterThan(30);
  await page.keyboard.down('KeyD'); await page.waitForTimeout(300); await page.keyboard.up('KeyD');
  await page.keyboard.up('KeyW');
  await expect(metric(page, 'Vehicle position')).not.toHaveText(home!);
  await page.keyboard.down('Space');
  await expect(page.locator('#vehicle-speed')).toHaveText('0');
  await expect(page.locator('#vehicle-status')).toHaveText('手刹驻车');
  await page.keyboard.up('Space');
  await page.keyboard.down('KeyS');
  await expect(page.locator('#vehicle-gear')).toHaveText('R');
  await page.keyboard.up('KeyS');
  await page.keyboard.press('KeyR');
  await expect(page.locator('#vehicle-speed')).toHaveText('0');
  await expect(page.locator('#vehicle-gear')).toHaveText('P');
  await expect(metric(page, 'Vehicle speed')).toHaveText('0.0 km/h');
  await page.waitForTimeout(300);
  const reset = (await metric(page, 'Vehicle position').textContent())!.split(',').map(Number);
  await page.waitForTimeout(600);
  const settled = (await metric(page, 'Vehicle position').textContent())!.split(',').map(Number);
  expect(settled[0]).toBe(reset[0]); expect(settled[2]).toBe(reset[2]);
  expect(Math.abs(settled[1] - reset[1])).toBeLessThan(.05);
  expect(Number(await page.locator('#vehicle-trip').textContent())).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('switches views and tuning, isolates settings and announcements, and resumes with fresh keys', async ({ page }) => {
  await page.goto('/?seed=CLOUD-ROAD-001'); await start(page);
  for (const view of ['cockpit', 'hood', 'chase']) {
    await page.keyboard.press('KeyC');
    await expect(metric(page, 'Driving camera')).toHaveText(view);
  }
  await page.keyboard.down('KeyW');
  await expect.poll(async () => Number(await page.locator('#vehicle-speed').textContent())).toBeGreaterThan(15);
  await toggleSettings(page);
  await page.waitForTimeout(350);
  const held = await metric(page, 'Vehicle position').textContent();
  await (await control(page, page.locator('#driving-view'))).selectOption('cockpit');
  await (await control(page, page.locator('#driving-fov'))).fill('85');
  await (await control(page, page.locator('#camera-distance'))).fill('10');
  await (await control(page, page.locator('#camera-height'))).fill('0.25');
  await (await control(page, page.locator('#suspension'))).selectOption('1');
  await expect(page.locator('#driving-fov-value')).toHaveText('85°');
  await expect(page.locator('#camera-distance-value')).toHaveText('10 m');
  await expect(page.locator('#camera-height-value')).toHaveText('+25 cm');
  await expect(metric(page, 'Camera FOV')).toHaveText('85°');
  await expect(metric(page, 'Camera height')).toHaveText('25 cm');
  await expect(metric(page, 'Vehicle position')).toHaveText(held!);
  await (await control(page, page.locator('#release-open'))).click();
  await page.waitForTimeout(250);
  const reading = await metric(page, 'Vehicle position').textContent();
  await page.keyboard.press('KeyR'); await page.keyboard.press('KeyC');
  await page.waitForTimeout(350);
  await expect(metric(page, 'Vehicle position')).toHaveText(reading!);
  await expect(page.locator('#driving-view')).toHaveValue('cockpit');
  await page.keyboard.press('Escape');
  await page.keyboard.up('KeyW');
  await (await control(page, page.locator('#world'))).focus();
  await page.keyboard.press('KeyR');
  await expect(page.locator('#vehicle-gear')).toHaveText('P');
  await page.keyboard.press('Slash');
  await page.keyboard.down('KeyW'); await page.keyboard.press('Slash');
  await page.keyboard.down('KeyW'); await page.waitForTimeout(400);
  await expect(page.locator('#vehicle-speed')).toHaveText('0');
  await page.keyboard.up('KeyW'); await page.keyboard.down('KeyW');
  await expect(page.locator('#vehicle-speed')).not.toHaveText('0');
  await page.keyboard.up('KeyW');
  await (await control(page, page.locator('#seed'))).fill('DRIVING-RELOAD');
  await (await control(page, page.getByRole('button', { includeHidden: true, name: '加载种子' }))).click();
  await expect(page.locator('#drive-hud')).toBeHidden();
  await expect(metric(page, 'Travel mode')).toHaveText('flight');
  await expect(page.locator('#suspension')).toHaveValue('1');
  await start(page);
  await expect(page.locator('#vehicle-trip')).toHaveText('0.00');
  await expect(metric(page, 'Vehicle suspension')).toContainText('1 ·');
});

test('drives into a lit tunnel and keeps all camera modes inside the bore', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-ROAD-001');
  await expect(page.locator('#tunnel-view')).toBeEnabled({ timeout: 25_000 });
  await (await control(page, page.locator('#tunnel-view'))).click();
  await (await control(page, page.locator('#weather-rain'))).check();
  await start(page);
  await page.keyboard.down('KeyW');
  await expect(metric(page, 'Tunnel shelter')).toHaveText('100%', { timeout: 15_000 });
  await page.keyboard.up('KeyW'); await page.keyboard.down('Space');
  await expect(page.locator('#vehicle-speed')).toHaveText('0', { timeout: 8000 });
  await page.keyboard.up('Space');
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('KeyC');
    await expect(metric(page, 'Tunnel shelter')).toHaveText('100%');
    await expect(metric(page, 'Rain visible')).toHaveText('no');
  }
  await page.locator('#world').evaluate(canvas => {
    const ext = (canvas as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    ext.loseContext(); setTimeout(() => ext.restoreContext(), 800);
  });
  await expect(page.locator('#error')).toBeVisible();
  await expect(page.locator('#drive-toggle')).toBeDisabled();
  await expect(page.locator('#error')).toBeHidden({ timeout: 10_000 });
  await expect(metric(page, 'Travel mode')).toHaveText('driving');
  expect(errors).toEqual([]);
});

test('keeps driving controls and instruments reachable in small windows', async ({ page }) => {
  await page.goto('/?seed=CLOUD-ROAD-001'); await start(page);
  for (const size of [{ width: 390, height: 844 }, { width: 1024, height: 450 }]) {
    await page.setViewportSize(size);
    await expect(page.locator('#drive-toggle')).toBeInViewport();
    await expect(page.locator('#drive-hud')).toBeInViewport();
    await toggleSettings(page);
    await (await control(page, page.locator('#suspension'))).scrollIntoViewIfNeeded();
    await (await control(page, page.locator('#suspension'))).selectOption('5');
    await expect(page.locator('#suspension')).toBeInViewport();
    const panel = await page.locator('#explorer').boundingBox();
    expect(panel!.y).toBeGreaterThanOrEqual(0);
    expect(panel!.y + panel!.height).toBeLessThanOrEqual(size.height);
    await expect(page.locator('#settings-close')).toBeInViewport();
    await toggleSettings(page);
  }
  await (await control(page, page.locator('#drive-toggle'))).click(); await ignite(page);
  await expect(page.locator('#drive-hud')).toBeHidden();
  await expect(metric(page, 'Travel mode')).toHaveText('flight');
});

test('boards on a bridge and a distant highway service area after origin rebasing', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-ROAD-001');
  await (await control(page, page.locator('#terrain-kind'))).selectOption('forest');
  await (await control(page, page.getByRole('button', { includeHidden: true, name: '应用并返回起点' }))).click();
  await expect(page.locator('#bridge-view')).toBeEnabled({ timeout: 30_000 });
  await (await control(page, page.locator('#bridge-view'))).click(); await start(page);
  await expect(metric(page, 'Carriageway width')).toHaveText('8 m');
  await page.keyboard.down('KeyW');
  await expect.poll(async () => Number(await page.locator('#vehicle-speed').textContent())).toBeGreaterThan(20);
  await page.keyboard.up('KeyW'); await page.keyboard.press('KeyR');
  await expect(page.locator('#vehicle-gear')).toHaveText('P');
  await toggleSettings(page);
  await (await control(page, page.locator('#road-type'))).selectOption('highway');
  await (await control(page, page.getByRole('button', { includeHidden: true, name: '应用并返回起点' }))).click();
  await expect(metric(page, 'Road ready')).toHaveText('yes', { timeout: 30_000 });
  await (await control(page, page.locator('#service-view'))).click();
  await expect(metric(page, 'Travel mode')).toHaveText('flight');
  await expect(page.locator('#drive-hud')).toBeHidden();
  await expect(page.locator('#service-view')).toHaveText('下一服务区', { timeout: 30_000 });
  await expect(metric(page, 'Road ready')).toHaveText('yes', { timeout: 30_000 });
  await expect.poll(async () => Number(await metric(page, 'Origin rebases').textContent())).toBeGreaterThan(0);
  await start(page);
  await expect(metric(page, 'Pending / queued')).toHaveText('0 / 0', { timeout: 30_000 });
  const position = await metric(page, 'Vehicle position').textContent();
  const [x, , z] = position!.split(',').map(Number);
  expect(Math.hypot(x - ROAD_START.x, z - ROAD_START.z)).toBeGreaterThan(5000);
  await expect(metric(page, 'Service areas')).toHaveText('1');
  await page.keyboard.down('KeyW');
  await expect(metric(page, 'Vehicle position')).not.toHaveText(position!);
  await page.keyboard.up('KeyW');
  await expect(page.locator('#error')).toBeHidden(); expect(errors).toEqual([]);
});
