import { expect, test } from '@playwright/test';
import { closeSettings, control } from './settings';

test('boarding respects muted global music layers without erasing the master music level on exit', async ({ page }) => {
  await page.goto('/?seed=CLOUD-READY-AUDIO');
  await (await control(page, page.locator('#music-volume'))).fill('47');
  for (const layer of ['harmony', 'bass', 'melody', 'rhythm'])
    await (await control(page, page.locator(`#music-${layer}-volume`))).fill('0');
  await closeSettings(page);
  await page.locator('#aircraft-toggle').click();
  await page.locator('#airport-board').click();
  await expect(page.locator('.av-panel')).toBeHidden();
  await page.locator('[data-action="pause"]').click();
  await page.locator('[data-action="hangar"]').click();
  await page.locator('.av-audio-settings summary').click();
  await expect(page.locator('[data-volume="music"]')).toHaveValue('0');
  await page.locator('[data-action="exit"]').click();
  await expect(page.locator('#airport-board')).toBeEnabled();
  await expect(page.locator('#music-volume')).toHaveValue('47');
});

test('backgrounding the ready panel silences music even after the game loop stops', async ({ page }) => {
  await page.addInitScript(() => {
    const Native = AudioContext;
    window.AudioContext = class extends Native {
      createDynamicsCompressor() {
        const limiter = super.createDynamicsCompressor(), meter = this.createAnalyser();
        limiter.connect(meter); Reflect.set(window, 'readyAudioMeter', meter); return limiter;
      }
    };
  });
  await page.goto('/?seed=CLOUD-READY-AUDIO');
  await (await control(page, page.locator('#master-volume'))).fill('0');
  await closeSettings(page);
  await page.locator('#aircraft-toggle').click();
  await page.locator('#airport-board').click();
  await expect(page.locator('.av-panel')).toBeHidden();
  await page.locator('[data-action="pause"]').click();
  await page.locator('[data-action="hangar"]').click();
  await page.locator('.av-audio-settings summary').click();
  const master = page.locator('[data-volume="master"]'), status = page.locator('[data-value="audio-status"]');
  await expect(master).toHaveValue('0');
  await expect(status).toHaveText('总音量为零');
  await expect(page.locator('[data-volume="music"]')).toHaveValue('0');
  await page.locator('[data-volume="music"]').fill('100');
  await page.locator('[data-volume="sfx"]').fill('0');
  const level = () => page.evaluate(() => {
    const meter = Reflect.get(window, 'readyAudioMeter') as AnalyserNode, samples = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(samples);
    return Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
  });
  await master.fill('83');
  await expect(status).toContainText('总音量 83%');
  await expect.poll(level).toBeGreaterThan(.001);
  await master.fill('0');
  await expect.poll(level).toBeLessThan(.00001);
  await master.fill('83');
  await expect.poll(level).toBeGreaterThan(.001);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(200);
  expect(await level()).toBeLessThan(.00001);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden'); document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(level).toBeGreaterThan(.001);
  await expect(page.locator('.av-panel')).toBeVisible();
  await page.locator('[data-volume="music"]').fill('2');
  await page.locator('[data-volume="sfx"]').fill('1');
  await page.locator('[data-action="exit"]').click();
  await expect(page.locator('#airport-board')).toBeEnabled();
  for (const [bus, value] of [['master', '83'], ['music', '2'], ['sfx', '1']]) {
    await expect(page.locator(`#${bus}-volume`)).toHaveValue(value);
    await expect(page.locator(`#${bus}-volume-value`)).toHaveText(`${value}%`);
  }
});

test('flight mixer emits sound, isolates layers, pauses and releases its continuous sources', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const Native = AudioContext;
    const contexts: AudioContext[] = [], sources: { node: AudioBufferSourceNode; stopped: boolean }[] = [];
    Reflect.set(window, 'flightAudioContexts', contexts); Reflect.set(window, 'flightAudioSources', sources);
    window.AudioContext = class extends Native {
      constructor() { super(); contexts.push(this); }
      createDynamicsCompressor() {
        const limiter = super.createDynamicsCompressor(), meter = this.createAnalyser();
        limiter.connect(meter); Reflect.set(window, 'flightAudioMeter', meter); return limiter;
      }
      createBufferSource() {
        const node = super.createBufferSource(), record = { node, stopped: false }, stop = node.stop.bind(node);
        node.stop = (when?: number) => { record.stopped = true; stop(when); }; sources.push(record); return node;
      }
    };
  });
  await page.goto('/?seed=CLOUD-FLIGHT-AUDIO');
  await page.locator('#aircraft-toggle').click();
  await expect(page.locator('#airport-board')).toBeEnabled(); await page.locator('#airport-board').click();
  await expect(page.locator('.av-panel')).toBeHidden();
  await expect(page.locator('[data-action="sound"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-action="pause"]').click(); await page.locator('[data-action="hangar"]').click();
  await page.locator('[data-settings-section="av-audio"]').click();
  await expect(page.locator('.av-audio-settings summary')).toBeFocused();
  await page.locator('[data-setting="music-style"]').selectOption('calm');
  for (const [key, value] of [['music', '0'], ['sfx', '100']]) await page.locator(`[data-volume="${key}"]`).fill(value);
  for (const key of ['engine', 'wind', 'runway', 'mechanical']) {
    await page.locator(`[data-sound="${key}"]`).fill('100');
    await expect(page.locator(`[data-sound-value="${key}"]`)).toHaveText('100%');
  }
  const level = () => page.evaluate(() => {
    const meter = Reflect.get(window, 'flightAudioMeter') as AnalyserNode, samples = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(samples);
    return Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
  });
  const loops = () => page.evaluate(() => (Reflect.get(window, 'flightAudioSources') as { node: AudioBufferSourceNode; stopped: boolean }[]).filter(s => s.node.loop && !s.stopped && s.node.context.state === 'running').length);
  await page.locator('[data-action="airborne"]').click();
  await expect(page.locator('.av-panel')).toBeHidden();
  await expect.poll(level).toBeGreaterThan(.001); expect(await level()).toBeLessThan(.3);
  expect(await loops()).toBe(1);
  await page.locator('[data-action="pause"]').click();
  await expect.poll(level).toBeLessThan(.00001);
  for (const key of ['engine', 'wind', 'runway', 'mechanical']) await page.locator(`[data-sound="${key}"]`).fill('0');
  await page.locator('[data-action="pause"]').click();
  await expect(page.locator('.av-panel')).toBeHidden();
  await page.waitForTimeout(300); expect(await level()).toBeLessThan(.00001);
  await page.locator('[data-action="pause"]').click();
  await expect(page.locator('[data-setting="music-style"]')).toHaveValue('calm');
  await page.locator('[data-volume="music"]').fill('100');
  await page.evaluate(() => (Reflect.get(window, 'flightAudioContexts') as AudioContext[]).at(-1)!.suspend());
  await page.locator('[data-action="pause"]').click();
  await expect.poll(level).toBeGreaterThan(.001);
  expect(await loops()).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.locator('.av-panel')).toBeVisible(); await expect.poll(level).toBeLessThan(.00001);
  await page.locator('[data-action="exit"]').click();
  expect(await page.evaluate(() => (Reflect.get(window, 'flightAudioContexts') as AudioContext[]).at(-1)!.state)).toBe('closed');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(loops).toBe(1); // The resumed road mixer owns its own noise source.
  expect(errors).toEqual([]);
});
