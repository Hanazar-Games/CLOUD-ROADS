import { expect, test, type Locator } from '@playwright/test';
import { closeSettings, control, openSettings } from './settings';

const chroma = (preview: Locator) => preview.evaluate(node => {
  const canvas = node as HTMLCanvasElement;
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
  let chroma = 0, brightness = 0;
  for (let i = 0; i < pixels.length; i += 32) {
    chroma += Math.abs(pixels[i] - pixels[i + 2]);
    brightness += pixels[i + 1];
  }
  return brightness ? chroma / brightness : -1;
});

test('previews the rendered scene beside graphics help and applies lens settings without rebuilding the world', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' || /GL_INVALID|feedback loop/i.test(m.text())) errors.push(m.text()); });
  await page.goto('/?seed=VISUAL-GUIDE');
  const metric = (name: string) => page.locator(`[data-metric="${name}"]`);
  await expect(metric('Road ready')).toHaveText('yes', { timeout: 25000 });
  await openSettings(page);
  const search = page.locator('#settings-search');
  await search.fill('丁达尔');
  await search.press('Enter');
  await expect(page.locator('#sun-shafts')).toBeFocused();
  const grade = await control(page, page.locator('#color-grade'));
  await page.locator('#color-grade-parameter-help').locator('..').locator('summary').click();
  const preview = page.locator('#graphics-preview');
  await expect(preview).toBeVisible();
  await expect.poll(() => chroma(preview)).toBeGreaterThan(.01);
  const copies = () => page.evaluate(() => Reflect.get(window, 'copiedFrames'));
  await page.evaluate(() => {
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    Reflect.set(window, 'copiedFrames', 0);
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...args: Parameters<typeof draw>) {
      if (this.canvas.id === 'graphics-preview') Reflect.set(window, 'copiedFrames', Reflect.get(window, 'copiedFrames') + 1);
      Reflect.apply(draw, this, args);
    } as typeof draw;
  });
  await expect.poll(copies).toBeGreaterThan(0);
  await page.locator('#settings-content').evaluate(el => el.scrollTop = el.scrollHeight);
  await expect(preview).not.toBeInViewport();
  await page.waitForTimeout(300);
  const hidden = await copies();
  await page.waitForTimeout(450);
  expect(await copies()).toBe(hidden);
  await preview.scrollIntoViewIfNeeded();
  await grade.scrollIntoViewIfNeeded();
  const unrelatedUpdates = await grade.evaluate(node => {
    const observer = new MutationObserver(() => {});
    const label = document.getElementById('tree-density-value')!;
    const numeric = document.getElementById('tree-density-number')!;
    observer.observe(label, { childList: true });
    observer.observe(numeric, { attributes: true });
    for (const value of ['1', '2', '3']) {
      (node as HTMLInputElement).value = value;
      node.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const count = observer.takeRecords().length;
    observer.disconnect();
    return count;
  });
  expect(unrelatedUpdates).toBe(0);
  await grade.fill('4');
  await expect(metric('Film grade')).toHaveText('4');
  await expect.poll(() => chroma(preview)).toBeGreaterThanOrEqual(0);
  await expect.poll(() => chroma(preview)).toBeLessThan(.005);
  expect(await page.locator('.graphics-comparison canvas').first().evaluate(node => (node as HTMLCanvasElement).width)).toBeGreaterThan(0);
  await page.locator('#film-exposure').fill('85');
  await expect(metric('ACES exposure')).toHaveText('0.85');
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(preview).toBeVisible();
  expect(await page.locator('#settings-content').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await closeSettings(page);
  await expect(preview).toHaveCount(0);
  await (await control(page, page.locator('#graphics-preset'))).selectOption('minimal');
  await expect(metric('AO / bloom')).toHaveText('0 / 0');
  await expect(metric('Water reflection')).toHaveText('sky');
  await expect(metric('Seed')).toHaveText('VISUAL-GUIDE');
  expect(errors).toEqual([]);
});

test('captures the original scene even when the comparison opens below the fold', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/?seed=FRAME-GUIDE');
  await expect(page.locator('[data-metric="Road ready"]')).toHaveText('yes', { timeout: 25000 });
  const grade = await control(page, page.locator('#color-grade'));
  const summary = page.locator('#color-grade-parameter-help').locator('..').locator('summary');
  await summary.evaluate(node => node.scrollIntoView({ block: 'end' }));
  await summary.click();
  const current = page.locator('#graphics-preview');
  await expect(current).toBeAttached();
  await expect(current).not.toBeInViewport();
  const original = page.locator('.graphics-comparison canvas').first();
  await expect.poll(() => chroma(original)).toBeGreaterThan(.01);
  await grade.fill('4');
  await expect(page.locator('[data-metric="Film grade"]')).toHaveText('4');
  await current.scrollIntoViewIfNeeded();
  await expect.poll(() => chroma(current)).toBeCloseTo(0, 2);
  expect(await chroma(original)).toBeGreaterThan(.01);
});

test('adapts only while running, respects the minimum and restores the manual scale', async ({ page }) => {
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = cb => raf(function tick(now) {
      if (Reflect.get(window, 'slowFrames') && now % 60 > 20) raf(tick);
      else cb(now);
    });
  });
  await page.goto('/?seed=ADAPT-SCALE');
  await expect(page.locator('[data-metric="Road ready"]')).toHaveText('yes', { timeout: 25000 });
  const canvas = page.locator('#world');
  const target = await control(page, page.locator('#adaptive-target'));
  const range = page.locator('#adaptive-range');
  await expect(range).toBeHidden();
  await page.locator('#render-scale').fill('80');
  await target.fill('3');
  await expect(range).toContainText('80% · 1152 × 720');
  await expect(range).toContainText('56% · 806 × 504');
  await page.locator('#adaptive-floor').fill('90');
  await expect(range).toContainText('72% · 1036 × 648');
  await expect(page.locator('#graphics-status')).toContainText('自适应目标帧率 60 FPS');
  await expect(canvas).toHaveAttribute('width', '1152');
  await page.evaluate(() => Reflect.set(window, 'slowFrames', true));
  await page.waitForTimeout(2500);
  await expect(canvas).toHaveAttribute('width', '1152');
  await closeSettings(page);
  await expect(canvas).toHaveAttribute('width', '1036', { timeout: 9500 });
  await control(page, target);
  await expect(page.locator('#render-scale')).toHaveValue('80');
  await expect(page.locator('#graphics-status')).toContainText('72%');
  await page.locator('#frame-limit').fill('0');
  await expect(page.locator('#graphics-status')).toContainText('自适应目标帧率 30 FPS');
  await target.fill('0');
  await expect(range).toBeHidden();
  await expect(canvas).toHaveAttribute('width', '1152');
  await expect(page.locator('#graphics-status')).not.toContainText('自适应');
});

test('adjusts white balance, edge shading and saturation in the actual paused frame', async ({ page }) => {
  await page.goto('/?seed=FILM-DIALS');
  await expect(page.locator('[data-metric="Road ready"]')).toHaveText('yes', { timeout: 25000 });
  await (await control(page, page.locator('#road-view'))).click();
  const temperature = await control(page, page.locator('#film-temperature'));
  await page.locator('#film-temperature-parameter-help').locator('..').locator('summary').click();
  const preview = page.locator('#graphics-preview');
  await preview.scrollIntoViewIfNeeded();
  const sample = () => preview.evaluate(element => {
    const canvas = element as HTMLCanvasElement;
    const { width, height } = canvas;
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
    let warmth = 0, corner = 0, center = 0;
    for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
      const i = 4 * (y * width + x);
      warmth += pixels[i] - pixels[i + 2];
      corner += pixels[i + 1];
      center += pixels[4 * ((Math.floor(height / 2) + y) * width + Math.floor(width / 2) + x) + 1];
    }
    return { warmth, corner, center };
  });
  await expect.poll(async () => (await sample()).corner).toBeGreaterThan(5000);
  const initial = await sample();
  await temperature.fill('0');
  await expect.poll(async () => (await sample()).warmth).toBeLessThan(initial.warmth - 1000);
  await temperature.fill('200');
  await expect.poll(async () => (await sample()).warmth).toBeGreaterThan(initial.warmth + 1000);
  const warm = await sample();
  await page.locator('#vignette').fill('100');
  await preview.scrollIntoViewIfNeeded();
  await expect.poll(async () => (await sample()).corner).toBeLessThan(warm.corner * .8);
  expect(Math.abs((await sample()).center - warm.center)).toBeLessThan(warm.center * .02);
  await page.locator('#film-saturation').fill('0');
  await preview.scrollIntoViewIfNeeded();
  await expect.poll(() => chroma(preview)).toBeCloseTo(0, 2);
});

test('applies train detail on every switch between graphics presets', async ({ page }) => {
  await page.goto('/?seed=DETAIL-CHOICE');
  const preset = await control(page, page.locator('#graphics-preset'));
  for (const [choice, detail] of [['minimal', '0'], ['quality', '1'], ['economy', '0'], ['balanced', '1']]) {
    await preset.selectOption(choice);
    await expect(page.locator('#train-detail')).toHaveValue(detail);
  }
});

test('applies monochrome film controls to aircraft cockpit and scenery together', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/?seed=COCKPIT-COLOR');
  await (await control(page, page.locator('#film-saturation'))).fill('0');
  await page.locator('#film-temperature').fill('140');
  await closeSettings(page);
  await page.locator('#aircraft-toggle').click();
  await page.locator('#airport-board').click();
  await expect(page.locator('#aviation')).toHaveClass(/av-cockpit/, { timeout: 25000 });
  const image = await page.evaluate(async () => {
    const source = document.querySelector<HTMLCanvasElement>('#world')!;
    const sample = document.createElement('canvas'), ctx = sample.getContext('2d')!;
    // The flight frame limiter can skip rAF callbacks after WebGL discarded the previous buffer.
    for (let frame = 0; frame < 20; frame++) {
      await new Promise(requestAnimationFrame);
      ctx.drawImage(source, 0, 0, 300, 150);
      const pixels = ctx.getImageData(0, 0, 300, 150).data;
      let color = 0, light = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        color += Math.abs(pixels[i] - pixels[i + 2]);
        light += pixels[i + 1];
      }
      if (light) return { color, light };
    }
    throw new Error('No rendered cockpit frame');
  });
  expect(image.light).toBeGreaterThan(100000);
  expect(image.color / image.light).toBeLessThan(.005);
  expect(errors).toEqual([]);
});

test('shows live frame pacing and the actual canvas size only in graphics settings', async ({ page }) => {
  await page.goto('/?seed=FRAME-GUIDE');
  await (await control(page, page.locator('#render-scale'))).fill('75');
  const live = page.locator('#graphics-live');
  await expect(live).toHaveText(/\d+ FPS.*\d+\.\d ms.*1080 × 675/);
  await expect(live.locator('polyline')).toHaveAttribute('points', /\d+,\d+ \d+,\d+/);
  await page.setViewportSize({ width: 360, height: 740 });
  await expect(live).toContainText('270 × 555');
  await expect(live).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#settings-presets-shortcut')).toBeInViewport({ ratio: 1 });
  await page.locator('#settings-presets-shortcut').click();
  await expect(live).toBeHidden();
});

test('rail slider explanations keep the following numeric fields aligned on desktop and phones', async ({ page }) => {
  await page.goto('/?seed=RAIL-GUIDE');
  await control(page, page.locator('#rail-radius'));
  await page.locator('#rail-radius-slider-parameter-help').locator('..').locator('summary').click();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 860 });
    for (const id of ['rail-curve', 'rail-curveBends', 'rail-roadRelief']) {
      const field = (await page.locator('#' + id).boundingBox())!;
      const label = (await page.locator(`label[for="${id}"]`).boundingBox())!;
      expect(Math.abs(field.y + field.height / 2 - label.y - label.height / 2), id).toBeLessThan(2);
    }
    expect(await page.locator('#settings-content').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
});

test('draws water reflections at road height, returns to sky shading and preserves the main view', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' || /GL_INVALID|feedback loop/i.test(m.text())) errors.push(m.text()); });
  await page.goto('/?seed=CLOUD-ROAD-001');
  const metric = (name: string) => page.locator(`[data-metric="${name}"]`);
  await expect(metric('Road ready')).toHaveText('yes', { timeout: 25000 });
  await (await control(page, page.locator('#road-view'))).click();
  await (await control(page, page.locator('#water-reflections'))).fill('1');
  await expect(metric('Water reflection')).toHaveText('active');
  await page.locator('#reflection-interval').fill('5');
  await page.locator('#water-reflections').fill('2');
  await page.locator('#shadow-quality').fill('1');
  await expect(metric('Water reflection')).toHaveText('active');
  await page.locator('#water-reflections').fill('0');
  await expect(metric('Water reflection')).toHaveText('sky');
  await expect(metric('Road ready')).toHaveText('yes');
  expect(errors).toEqual([]);
});
