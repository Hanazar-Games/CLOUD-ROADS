import { expect, test } from '@playwright/test';
import { control, toggleSettings } from './settings';
import { BiomeSystem } from '../../src/biome/BiomeSystem';
import { HeightFunction } from '../../src/terrain/HeightFunction';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };
const releaseTitle = readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8').match(/^## 当前版本：[^—]+— (.+)$/m)![1];

test('stops held movement when focus leaves the canvas and consumes flight shortcuts', async ({ page }) => {
  await page.goto('/?seed=CLOUD-ROAD-001');
  await expect(page.locator('#fps')).not.toHaveText('—');
  await expect(page.locator('[data-metric="Pending / queued"]')).toHaveText('0 / 0', { timeout: 20000 });
  await (await control(page, page.locator('#world'))).focus();
  await page.keyboard.down('KeyW');
  await (await control(page, page.locator('#seed'))).click();
  await expect(page.locator('#seed')).toBeFocused();
  await page.waitForTimeout(350);
  const position = await page.locator('#position').textContent();
  await page.waitForTimeout(450);
  await page.keyboard.up('KeyW');
  await expect(page.locator('#position')).toHaveText(position!);
  const handled = await page.locator('#world').evaluate((canvas) => {
    (canvas as HTMLElement).focus();
    return !canvas.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'KeyD', ctrlKey: true }));
  });
  expect(handled).toBe(true);
  await page.keyboard.up('KeyD');
});

test('keeps ground readings aligned with the displayed coordinates during fast flight', async ({ page }) => {
  const terrain = new HeightFunction('CLOUD-ROAD-001'), biomes = new BiomeSystem('CLOUD-ROAD-001');
  await page.goto('/?seed=CLOUD-ROAD-001');
  await expect(page.locator('[data-metric="Road ready"]')).toHaveText('yes', { timeout: 20_000 });
  await (await control(page, page.locator('#speed'))).fill('1200');
  await (await control(page, page.locator('#world'))).focus();
  await page.keyboard.down('ControlLeft');
  await page.keyboard.down('KeyD');
  await expect.poll(async () => Number((await page.locator('[data-metric="Coordinates"]').textContent())!.split(',')[0])).toBeGreaterThan(8000);
  try {
    for (let i = 0; i < 8; i++) {
      const metrics = await page.locator('[data-metric]').evaluateAll((nodes) => Object.fromEntries(nodes.map((node) => [(node as HTMLElement).dataset.metric, node.textContent!])));
      const [x, , z] = metrics.Coordinates.split(',').map(Number);
      const ground = terrain.sample(x, z);
      const normalY = 4 / Math.hypot(terrain.sample(x - 2, z) - terrain.sample(x + 2, z), 4, terrain.sample(x, z - 2) - terrain.sample(x, z + 2));
      expect(Math.abs(parseFloat(metrics['Ground altitude']) - ground)).toBeLessThan(2);
      expect(Math.abs(parseFloat(metrics['Snow line']) - biomes.sample(x, z, ground, normalY).snowLine)).toBeLessThan(2);
      await page.waitForTimeout(270);
    }
  } finally { await page.keyboard.up('KeyD'); await page.keyboard.up('ControlLeft'); }
});

test('keeps all controls reachable in a short desktop window', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 450 });
  await page.goto('/?seed=CLOUD-ROAD-001');
  await (await control(page, page.locator('#terrain-kind'))).selectOption('forest');
  await (await control(page, page.getByRole('button', { includeHidden: true, name: '应用并返回起点' }))).click();
  for (const id of ['sun-view', 'shadows', 'bridge-view', 'cloud-view', 'cloud-toggle', 'pause']) {
    const button = page.locator(`#${id}`);
    await expect(button).toBeEnabled({ timeout: 20_000 });
    await (await control(page, button)).scrollIntoViewIfNeeded();
    const bounds = await button.boundingBox();
    expect(bounds!.y + bounds!.height).toBeLessThan(450);
    await (await control(page, button)).click({ timeout: 3000 });
  }
});

test('continues a new world when an old tab can no longer fetch its terrain script', async ({ page }) => {
  await page.goto('/?seed=CLOUD-ROAD-001');
  await expect(page.locator('[data-metric="Active chunks"]')).toHaveText('289', { timeout: 20_000 });
  let blocked = 0;
  await page.route('**/TerrainWorker-*.js', route => {
    blocked++;
    return route.fulfill({ status: 404, contentType: 'text/html', body: 'Missing worker' });
  });
  await (await control(page, page.locator('#seed'))).fill('MISSING-WORKER');
  await (await control(page, page.getByRole('button', { includeHidden: true, name: '加载种子' }))).click();
  await expect(page.locator('[data-metric="Seed"]')).toHaveText('MISSING-WORKER');
  await expect.poll(() => blocked).toBeGreaterThan(0);
  await expect(page.locator('[data-metric="Pending / queued"]')).toHaveText('0 / 0', { timeout: 35_000 });
  await expect(page.locator('[data-metric="Active chunks"]')).toHaveText('289');
  await expect(page.locator('#error')).toBeHidden();
  await expect(page.locator('#drive-toggle')).toBeEnabled();
});

test('starts a playable world when the browser denies worker creation', async ({ page }) => {
  await page.addInitScript(() => {
    window.Worker = new Proxy(window.Worker, {
      construct() { throw new DOMException('Worker creation blocked', 'SecurityError'); },
    });
  });
  await page.goto('/?seed=LOCAL-TERRAIN');
  await expect(page.locator('#error')).toBeHidden();
  await expect(page.locator('[data-metric="Active chunks"]')).toHaveText('289', { timeout: 35_000 });
  await expect(page.locator('[data-metric="Pending / queued"]')).toHaveText('0 / 0', { timeout: 35_000 });
  await expect(page.locator('#drive-toggle')).toBeEnabled();
});

test('recovers from a failed terrain worker without reloading the page', async ({ page }) => {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    let fail = true;
    window.Worker = class extends NativeWorker {
      postMessage(message: unknown, options?: StructuredSerializeOptions | Transferable[]) {
        if (fail) { fail = false; throw new Error('Injected worker failure'); }
        if (Array.isArray(options)) super.postMessage(message, options);
        else super.postMessage(message, options);
      }
    };
  });
  await page.goto('/?seed=CLOUD-ROAD-001');
  await expect(page.locator('#error')).toContainText('Injected worker failure');
  const download = page.waitForEvent('download');
  await page.locator('#error-export-log').click();
  const log = JSON.parse(readFileSync((await (await download).path())!, 'utf8'));
  expect(log.metrics).toMatchObject({ Seed: 'CLOUD-ROAD-001', 'Active chunks': 0, 'World link': expect.stringContaining('seed=CLOUD-ROAD-001') });
  expect(log.entries).toContainEqual(expect.objectContaining({ source: 'terrain', message: expect.stringContaining('Injected worker failure') }));
  await (await control(page, page.getByRole('button', { includeHidden: true, name: '重试当前世界' }))).click();
  await expect(page.locator('#error')).toBeHidden();
  await expect(page.locator('[data-metric="Road ready"]')).toHaveText('yes', { timeout: 20_000 });
  await expect(page.locator('[data-metric="Pending / queued"]')).toHaveText('0 / 0', { timeout: 20_000 });
});

test('restores rendering after context loss and clears held flight keys', async ({ page }) => {
  await page.goto('/?seed=CLOUD-ROAD-001');
  await expect(page.locator('[data-metric="Road ready"]')).toHaveText('yes', { timeout: 20_000 });
  await expect(page.locator('[data-metric="Pending / queued"]')).toHaveText('0 / 0', { timeout: 20_000 });
  await (await control(page, page.locator('#world'))).focus();
  await page.keyboard.down('KeyW');
  await page.locator('#world').evaluate((canvas) => {
    const extension = (canvas as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    extension.loseContext();
    setTimeout(() => extension.restoreContext(), 1000);
  });
  await expect(page.locator('#error')).toBeVisible();
  await expect(page.locator('#explorer')).toHaveAttribute('inert', '');
  await expect(page.locator('#controls-toggle')).toBeDisabled();
  await expect(page.locator('#error')).toBeHidden();
  await expect(page.locator('#explorer')).not.toHaveAttribute('inert', '');
  await page.waitForTimeout(350);
  const position = await page.locator('#position').textContent();
  await page.waitForTimeout(450);
  await page.keyboard.up('KeyW');
  await expect(page.locator('#position')).toHaveText(position!);
  await expect(page.locator('[data-metric="Draw calls"]')).not.toHaveText('0');
});

test('shows the current release, archives the previous baseline and isolates dialog controls', async ({ page }) => {
  await page.goto('/?seed=CLOUD-ROAD-001');
  await expect(page.locator('#fps')).not.toHaveText('—');
  await (await control(page, page.getByRole('button', { includeHidden: true, name: '版本公告' }))).click();
  const dialog = page.getByRole('dialog', { name: '版本公告' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-release="current"]')).toContainText(version);
  await expect(dialog.locator('[data-release="current"]')).toContainText(releaseTitle);
  await expect(dialog.locator('#release-history article').first()).toContainText('v5.13.2 · 站台双语站名牌、邻站里程与出站指引');
  await expect(dialog.locator('#release-history')).not.toContainText('v' + version + ' ·');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.3.1');
  await expect(dialog.locator('[data-release="history"]')).toContainText('机场精修 · 连续滑行与机坪引导');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.3.0');
  await expect(dialog.locator('[data-release="history"]')).toContainText('双跑道枢纽 · 同世界自由飞行');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.62');
  await expect(dialog.locator('[data-release="history"]')).toContainText('行驶与声场 · 道路细节回归');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.61');
  await expect(dialog.locator('[data-release="history"]')).toContainText('细节精修 · 地被分级与渲染减负');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.60');
  await expect(dialog.locator('[data-release="history"]')).toContainText('车内漫步 · 新手快捷键与照明');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.59');
  await expect(dialog.locator('[data-release="history"]')).toContainText('层次雾气 · 密封座舱与车载冷藏');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.58');
  await expect(dialog.locator('[data-release="history"]')).toContainText('夜行反光 · 雾灯与洒水作业');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.57');
  await expect(dialog.locator('[data-release="history"]')).toContainText('连续穿山 · 隧道照明与车道指示');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.56');
  await expect(dialog.locator('[data-release="history"]')).toContainText('车队精修 · 天气卡片与设置动效');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.55');
  await expect(dialog.locator('[data-release="history"]')).toContainText('直坡入库 · 分层加载与明亮车位');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.54');
  await expect(dialog.locator('[data-release="history"]')).toContainText('贴山选线 · 双塔地标与本机启动');
  await expect(dialog.locator('[data-release="history"]')).toContainText('油门与转速 · 驾驶反馈调校');
  await expect(dialog.locator('[data-release="history"]')).toContainText('星际公路 · 电动动力与三节列车');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.50');
  await expect(dialog.locator('[data-release="history"]')).toContainText('多样驿站 · 渐缩汇入与十款新车');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.49');
  await expect(dialog.locator('[data-release="history"]')).toContainText('地下车库 · 五层泊车与可调车流');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.48');
  await expect(dialog.locator('[data-release="history"]')).toContainText('弯中侧滑 · 手刹漂移与抓地调校');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.47');
  await expect(dialog.locator('[data-release="history"]')).toContainText('启程有序 · 车门动画与山路植被');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.46');
  await expect(dialog.locator('[data-release="history"]')).toContainText('近景细化 · 车身结构与服务驿站');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.45');
  await expect(dialog.locator('[data-release="history"]')).toContainText('行程复检 · 输入响应与音频状态');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.44');
  await expect(dialog.locator('[data-release="history"]')).toContainText('旅程检修 · 声音过渡与交互一致性');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.43');
  await expect(dialog.locator('[data-release="history"]')).toContainText('双向驿站 · 沿线设施与高桥细节');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.42');
  await expect(dialog.locator('[data-release="history"]')).toContainText('巡航助手 · 自定义快捷键与匝道细节');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.41');
  await expect(dialog.locator('[data-release="history"]')).toContainText('车流变道 · 自定义车道与灯光大道');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.40');
  await expect(dialog.locator('[data-release="history"]')).toContainText('NPC 车流 · 实体载具与点火交互');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.39');
  await expect(dialog.locator('[data-release="history"]')).toContainText('多向立交 · 多彩驿站与十款新车');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.38');
  await expect(dialog.locator('[data-release="history"]')).toContainText('护栏接触 · 碰撞与侧滑修正');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.37');
  await expect(dialog.locator('[data-release="history"]')).toContainText('近景精修 · 轮毂与驿站立面');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.36');
  await expect(dialog.locator('[data-release="history"]')).toContainText('服务驿站 · 分类停车与自由换车');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.35');
  await expect(dialog.locator('[data-release="history"]')).toContainText('车队焕新 · 双层客车与极速旅程');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.34');
  await expect(dialog.locator('[data-release="history"]')).toContainText('山路定制 · 地形区间与旅程预设');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.33');
  await expect(dialog.locator('[data-release="history"]')).toContainText('弯道调校 · 自选极速与天气菜单修复');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.32');
  await expect(dialog.locator('[data-release="history"]')).toContainText('随席而行 · 车内交互与吊车操作');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.31');
  await expect(dialog.locator('[data-release="history"]')).toContainText('座舱电台 · 分类设置与车载设备');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.30');
  await expect(dialog.locator('[data-release="history"]')).toContainText('旅途检修 · 上下车与声画修复');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.29');
  await expect(dialog.locator('[data-release="history"]')).toContainText('雨雾漫行 · 雨刮清水与下车探索');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.28');
  await expect(dialog.locator('[data-release="history"]')).toContainText('跨谷云行 · 混凝土桥头与斜拉长跨');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.27');
  await expect(dialog.locator('[data-release="history"]')).toContainText('重装山行 · 工程车队与超采样画质');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.26');
  await expect(dialog.locator('[data-release="history"]')).toContainText('依山而行 · 实心高墩与谷间拱桥');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.25');
  await expect(dialog.locator('[data-release="history"]')).toContainText('单出口山行 · 二十公里环形立交');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.24');
  await expect(dialog.locator('[data-release="history"]')).toContainText('越岭通途 · 直线大桥与连续长隧道');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.23');
  await expect(dialog.locator('[data-release="history"]')).toContainText('四季山行 · 花林霜雪与季节路况');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.22');
  await expect(dialog.locator('[data-release="history"]')).toContainText('谷间交响 · 画质选项与跨谷交通');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.21');
  await expect(dialog.locator('[data-release="history"]')).toContainText('近景拾光 · 模型细化与渲染优化');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.20');
  await expect(dialog.locator('[data-release="history"]')).toContainText('岔路星途 · 双向路网与夜行灯光');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.19');
  await expect(dialog.locator('[data-release="history"]')).toContainText('雨行秋野 · 车灯雨刮与悬挂调校');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.18');
  await expect(dialog.locator('[data-release="history"]')).toContainText('百变旅途 · 载具车队与雨雾');
  await dialog.getByText('历史公告', { exact: true }).click();
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.0');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.1');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.2');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.3');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.4');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.5');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.6');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.7');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.8');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.9');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.10');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.11');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.12');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.13');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.14');
  await expect(dialog.locator('[data-release="history"]')).toContainText('1.1.15');
  const position = await page.locator('#position').textContent();
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(450);
  await page.keyboard.up('KeyW');
  await expect(page.locator('#position')).toHaveText(position!);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('button', { includeHidden: true, name: '版本公告' })).toBeFocused();
});

test('retains release access and a reload action when WebGL cannot start', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null }));
  await page.goto('/?seed=CLOUD-ROAD-001');
  await expect(page.locator('#error')).toContainText('无法启动 3D 世界');
  await expect(page.locator('#explorer')).toHaveAttribute('inert', '');
  await expect(page.locator('#controls-toggle')).toBeDisabled();
  await expect(page.getByRole('button', { includeHidden: true, name: '重新加载页面' })).toBeVisible();
  await (await control(page, page.getByRole('button', { includeHidden: true, name: '版本公告' }))).click();
  await expect(page.getByRole('dialog', { name: '版本公告' })).toBeVisible();
});

test('releases workers through repeated seed changes and keeps display preferences', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const NativeWorker = window.Worker, live = new Set<Worker>();
    Object.defineProperty(window, 'activeTerrainWorkers', { get: () => live.size });
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) { super(url, options); live.add(this); }
      terminate() { live.delete(this); super.terminate(); }
    };
  });
  await page.goto('/?seed=CLOUD-ROAD-001');
  await expect(page.locator('#fps')).not.toHaveText('—');
  const workerCount = await page.evaluate(() => Reflect.get(window, 'activeTerrainWorkers'));
  await expect(page.locator('#airport-dock')).toBeHidden();
  await expect(page.locator('[data-metric="Pending / queued"]')).toHaveText('0 / 0', { timeout: 20_000 });
  const textureCount = await page.locator('[data-metric="GPU textures"]').textContent();
  await (await control(page, page.locator('#wireframe'))).click();
  await (await control(page, page.locator('#road-debug'))).click();
  // The garage sign atlas is resident only when the garage is visible. Compare the same scene.
  for (const seed of [...Array.from({ length: 10 }, (_, i) => `AUDIT-${i}`), 'CLOUD-ROAD-001']) {
    await (await control(page, page.locator('#seed'))).fill(seed);
    await (await control(page, page.getByRole('button', { includeHidden: true, name: '加载种子' }))).click();
    await expect(page.locator('[data-metric="Seed"]')).toHaveText(seed);
    expect(await page.evaluate(() => Reflect.get(window, 'activeTerrainWorkers'))).toBe(workerCount);
  }
  await expect(page.locator('[data-metric="Road ready"]')).toHaveText('yes', { timeout: 20_000 });
  await expect(page.locator('[data-metric="Pending / queued"]')).toHaveText('0 / 0', { timeout: 20_000 });
  await expect(page.locator('#wireframe')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#road-debug')).toHaveAttribute('aria-pressed', 'true');
  expect(Number(await page.locator('[data-metric="Allocated meshes"]').textContent())).toBe(289);
  await expect(page.locator('#airport-dock')).toBeHidden();
  await expect(page.locator('[data-metric="GPU textures"]')).toHaveText(textureCount!);
  expect(errors).toEqual([]);
});

test('closes modal settings and keeps pause button and keyboard state in sync', async ({ page }) => {
  await page.goto('/?seed=CLOUD-ROAD-001');
  await expect(page.locator('#explorer')).toBeHidden();
  await toggleSettings(page);
  await (await control(page, page.getByRole('button', { includeHidden: true, name: '暂停探索' }))).click();
  await expect(page.locator('#pause')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#notice')).toContainText('已暂停');
  await toggleSettings(page);
  await page.keyboard.press('Slash');
  await expect(page.locator('#pause')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#pause')).toHaveText('暂停探索');
});

test('explains pointer lock rejection and keeps drag controls available', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?seed=CLOUD-ROAD-001');
  await page.locator('#world').evaluate((canvas) => {
    (canvas as HTMLCanvasElement).requestPointerLock = () => Promise.reject(new Error('Pointer lock denied'));
  });
  await page.locator('#world').dblclick({ position: { x: 900, y: 400 } });
  await expect(page.locator('#notice')).toContainText('鼠标锁定不可用', { timeout: 5000 });
  await page.mouse.move(900, 400);
  await page.mouse.down();
  await page.mouse.move(1000, 400);
  await page.mouse.up();
  await page.keyboard.down('KeyW');
  await expect.poll(async () => Number((await page.locator('[data-metric="Coordinates"]').textContent())!.split(',')[0])).toBeGreaterThan(130);
  await page.keyboard.up('KeyW');
  await expect(page.locator('#error')).toBeHidden();
  expect(errors).toEqual([]);
});
