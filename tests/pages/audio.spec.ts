import { expect, test, type Page } from '@playwright/test';
import { control } from '../e2e/settings';

function installAudioMeter(page: Page, rail: boolean) {
  return page.addInitScript(rail => {
    // Audio checks need a live game loop, but not GPU-heavy scenery on a CPU-only runner.
    document.addEventListener('DOMContentLoaded', () => {
      const preset = document.querySelector<HTMLSelectElement>('#graphics-preset')!;
      preset.value = 'minimal'; preset.dispatchEvent(new Event('change', { bubbles: true }));
      if (rail) return;
      for (const id of ['music', 'weather', 'nature', 'cabin', 'npc-horn', 'nearby-engine']) {
        const input = document.querySelector<HTMLInputElement>(`#${id}-volume`)!;
        input.value = '0'; input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }, { once: true });
    const Native = AudioContext, contexts: AudioContext[] = [];
    Reflect.set(window, 'pagesAudioContexts', contexts);
    Reflect.set(window, 'pagesAudioPeak', 0);
    let generation = 0, meter: AudioWorkletNode | undefined;
    Reflect.set(window, 'resetPagesAudio', () => {
      generation++; Reflect.set(window, 'pagesAudioPeak', 0); meter?.port.postMessage(generation);
    });
    const module = URL.createObjectURL(new Blob([`
      registerProcessor('pages-audio-meter', class extends AudioWorkletProcessor {
        constructor(options) {
          super(); this.generation = options.processorOptions.generation; this.rail = options.processorOptions.rail; this.peak = 0;
          this.port.onmessage = event => { this.generation = event.data; this.peak = 0; };
        }
        process(inputs) {
          const samples = inputs[0][0];
          if (samples) {
            const peak = this.rail ? samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0)
              : Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
            if (peak > this.peak) { this.peak = peak; this.port.postMessage({ generation: this.generation, peak }); }
          }
          return true;
        }
      });
    `], { type: 'text/javascript' }));
    window.AudioContext = class extends Native {
      constructor() { super(); contexts.push(this); }
      createDynamicsCompressor() {
        const limiter = super.createDynamicsCompressor();
        if (rail) {
          const analyser = this.createAnalyser();
          limiter.connect(analyser);
          Reflect.set(window, 'railAudioPeak', () => {
            const samples = new Float32Array(analyser.fftSize);
            analyser.getFloatTimeDomainData(samples);
            return Math.max(...samples.map(Math.abs));
          });
        }
        Reflect.set(window, 'pagesAudioMeterReady', this.audioWorklet.addModule(module).then(() => {
          if (this.state === 'closed') return;
          meter = new AudioWorkletNode(this, 'pages-audio-meter', { processorOptions: { generation, rail } });
          meter.port.onmessage = event => {
            if (event.data.generation === generation) Reflect.set(window, 'pagesAudioPeak', event.data.peak);
          };
          limiter.connect(meter); meter.connect(this.destination);
        }));
        return limiter;
      }
    };
  }, rail);
}

test('built audio previews, recovery and the independent test tone emit sound', async ({ page }) => {
  const errors: string[] = [], warnings: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.text().includes('AudioContext was not allowed')) warnings.push(message.text()); });
  await installAudioMeter(page, false);
  await page.goto('./?seed=PAGES-AUDIO');
  await expect(page.locator('#graphics-preset')).toHaveValue('minimal');
  const states = () => page.evaluate(() => (Reflect.get(window, 'pagesAudioContexts') as AudioContext[]).map(c => c.state));
  const peak = () => page.evaluate(() => Reflect.get(window, 'pagesAudioPeak') as number);
  const resetPeak = () => page.evaluate(() => { (Reflect.get(window, 'resetPagesAudio') as () => void)(); });
  await control(page, page.locator('#preview-engine'));
  await expect(page.locator('#audio-toggle')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#audio-toggle').click();
  for (const kind of ['engine', 'shift', 'horn']) {
    await expect(page.locator('#audio-toggle')).toHaveAttribute('aria-pressed', 'false');
    await resetPeak();
    await page.locator(`#preview-${kind}`).click();
    await page.evaluate(() => Reflect.get(window, 'pagesAudioMeterReady') as Promise<void>);
    await expect.poll(states).toEqual(['running']);
    await expect.poll(peak).toBeGreaterThan(kind === 'shift' ? 0.0001 : 0.003);
    await expect(page.locator('#audio-preview-status')).toContainText('试听已结束');
    await page.locator('#audio-toggle').click();
    await expect.poll(states).toEqual(['suspended']);
  }
  await page.locator('#audio-recover').click();
  await expect.poll(states).toEqual(['closed', 'running']);
  await page.evaluate(() => Reflect.get(window, 'pagesAudioMeterReady') as Promise<void>);
  for (const id of ['music', 'sfx']) await page.locator(`#${id}-volume`).fill('0');
  await expect.poll(states).toEqual(['closed', 'suspended']);
  await resetPeak();
  await page.locator('#audio-test').click();
  await expect.poll(peak).toBeGreaterThan(0.015);
  await expect.poll(states).toEqual(['closed', 'suspended']);
  await expect(page.locator('#sfx-volume')).toHaveValue('0');
  await expect(page.locator('#music-volume')).toHaveValue('0');
  expect(warnings).toEqual([]); expect(errors).toEqual([]);
});

test('rail horn and music independently produce sound and stop when the page is hidden', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await installAudioMeter(page, true);
  await page.goto('./?seed=PAGES-RAIL-AUDIO');
  await page.locator('#metro-toggle').click();
  await page.locator('#metro-board').click();
  const action = (name: string) => page.locator(`[data-metro-action="${name}"]`);
  await expect(action('sound')).toHaveAttribute('aria-pressed', 'true');
  await expect(action('music')).toHaveAttribute('aria-pressed', 'false');
  const peak = () => page.evaluate(() => (Reflect.get(window, 'railAudioPeak') as () => number)());
  // Capture short sounds between rendered frames, but check silence on the live analyser.
  const expectSound = async (name: string, threshold: number) => {
    await page.evaluate(async () => {
      await Reflect.get(window, 'pagesAudioMeterReady');
      (Reflect.get(window, 'resetPagesAudio') as () => void)();
    });
    await action(name).click();
    await expect.poll(() => page.evaluate(() => Reflect.get(window, 'pagesAudioPeak') as number)).toBeGreaterThan(threshold);
  };
  await expectSound('music', .0005);
  await expect(action('music')).toHaveAttribute('aria-pressed', 'true');
  await action('music').click();
  await expect.poll(peak).toBeLessThan(.00015);
  await expectSound('horn', .004);
  await action('pause').click();
  await expect(action('horn')).toBeDisabled();
  await expect.poll(peak).toBeLessThan(.00015);
  await action('music').click();
  await expect.poll(peak).toBeLessThan(.00015);
  await expectSound('pause', .0005);
  const hidden = (value: boolean) => page.evaluate(hidden => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, value);
  await hidden(true);
  await expect(action('pause')).toHaveText('继续 · P');
  await expect.poll(peak).toBeLessThan(.00015);
  await hidden(false);
  await expect(action('horn')).toBeDisabled();
  await expectSound('pause', .0005);
  expect(errors).toEqual([]);
});
