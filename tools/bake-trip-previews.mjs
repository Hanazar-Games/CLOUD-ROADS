import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, logLevel: 'error', server: { host: '127.0.0.1', hmr: false, watch: null } });
const browser = await chromium.launch({ args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : ['--enable-webgl'] });
try {
  await server.listen();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', error => console.error(error));
  await page.goto(server.resolvedUrls.local[0] + '?seed=CLOUD-ROAD-001');
  const ready = seed => page.waitForFunction(seed => {
    const metric = key => document.querySelector('[data-metric="' + key + '"]')?.textContent;
    return metric('Seed') === seed && metric('Road ready') === 'yes' && metric('Pending / queued') === '0 / 0'
      && Number(metric('Active chunks')) > 0;
  }, seed, { timeout: 90000 });
  await ready('CLOUD-ROAD-001');
  const trips = await page.locator('#world-seed-preset option').evaluateAll(nodes => nodes.map(n => n.value).sort());
  const frames = [];
  for (const id of trips) {
    await page.evaluate(id => {
      document.querySelector('#world-seed-preset').value = id;
      document.querySelector('#load-seed-preset').click();
    }, id);
    await ready(id);
    const frame = await page.screenshot({ style: '#app > :not(#world) { visibility: hidden !important }' });
    frames.push(frame.toString('base64'));
    console.log(id);
  }
  const pixels = await page.evaluate(async frames => {
    const canvas = document.createElement('canvas');
    canvas.width = 3 * 320;
    canvas.height = Math.ceil(frames.length / 3) * 180;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    for (const [i, frame] of frames.entries()) {
      const image = new Image();
      image.src = 'data:image/png;base64,' + frame;
      await image.decode();
      ctx.drawImage(image, i % 3 * 320, Math.floor(i / 3) * 180, 320, 180);
    }
    return canvas.toDataURL('image/webp', .86).split(',')[1];
  }, frames);
  writeFileSync(process.argv[2] ?? new URL('../src/settings/trips.webp', import.meta.url), Buffer.from(pixels, 'base64'));
} finally {
  await browser.close();
  await server.close();
}
