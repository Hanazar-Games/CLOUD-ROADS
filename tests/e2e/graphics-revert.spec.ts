import { expect, test } from '@playwright/test';
import { control } from './settings';

test('keeps a reopened settings dialog and its new search active after the previous close event', async ({ page }) => {
  await page.goto('/?seed=SETTINGS-REOPEN');
  await page.locator('#controls-toggle').click();
  await page.evaluate(async () => {
    const dialog = document.querySelector<HTMLDialogElement>('#explorer')!;
    const closed = new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
    document.getElementById('settings-close')!.click();
    document.getElementById('controls-toggle')!.click();
    const search = document.querySelector<HTMLInputElement>('#settings-search')!;
    search.focus(); search.value = 'FPS'; search.dispatchEvent(new Event('input'));
    await closed;
  });
  await expect(page.locator('#settings-search')).toHaveValue('FPS');
  await expect(page.locator('#settings-search')).toBeFocused();
  await expect(page.locator('#settings-search-results')).toBeVisible();
  await expect(page.locator('#controls-toggle')).toHaveAttribute('aria-expanded', 'true');
});

test('resets one graphics control or restores its opening value without replacing the comparison', async ({ page }) => {
  await page.goto('/?seed=GRAPHICS-REVERT');
  const exposure = await control(page, page.locator('#film-exposure'));
  await page.locator('#color-grade').fill('2');
  await exposure.fill('85');
  const help = page.locator('#film-exposure-parameter-help').locator('..');
  await help.locator('summary').click();
  const reference = help.locator('canvas').first();
  await expect.poll(() => reference.evaluate(el => (el as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, 1, 1).data[3])).toBeGreaterThan(0);
  const snapshot = () => reference.evaluate(el => (el as HTMLCanvasElement).toDataURL());
  const original = await snapshot();
  await page.waitForTimeout(300);
  expect(await help.locator('canvas').evaluateAll(nodes => new Set(nodes.map(n => (n as HTMLCanvasElement).width)).size)).toBe(1);
  const reset = help.getByRole('button', { name: '恢复此项默认值' });
  const revert = help.getByRole('button', { name: '恢复展开时的数值' });
  await exposure.fill('140');
  await expect(reset).toContainText('110%');
  await expect(revert).toContainText('85%');
  await reset.click();
  await expect(page.locator('#film-exposure-number')).toHaveValue('110');
  await expect(page.locator('[data-metric="ACES exposure"]')).toHaveText('1.10');
  await revert.click();
  await expect(exposure).toHaveValue('85');
  await expect(page.locator('[data-metric="ACES exposure"]')).toHaveText('0.85');
  await expect(page.locator('#color-grade')).toHaveValue('2');
  expect(await snapshot() === original).toBe(true);
  await help.locator('summary').click();
  await exposure.fill('120');
  await help.locator('summary').click();
  await expect(revert).toContainText('120%');
  await reset.click();
  await revert.click();
  await expect(exposure).toHaveValue('120');
});

test('opens a keyboard and touch friendly wipe comparison without replacing the selected setting', async ({ page }) => {
  await page.goto('/?seed=GRAPHICS-WIPE');
  await expect(page.locator('[data-metric="Road ready"]')).toHaveText('yes', { timeout: 25000 });
  const grade = await control(page, page.locator('#color-grade'));
  const help = page.locator('#color-grade-parameter-help').locator('..');
  await help.locator('summary').click();
  await grade.fill('4');
  const enlarge = help.getByRole('button', { name: '放大对比' });
  await expect(enlarge).toBeVisible();
  await enlarge.click();
  const dialog = page.getByRole('dialog', { name: '放大对比' });
  const divider = dialog.getByRole('slider');
  await expect(divider).toBeFocused();
  await expect(divider).toHaveValue('50');
  await divider.press('ArrowRight');
  await expect(divider).toHaveValue('51');
  await expect(dialog).toHaveCSS('--split', '51%');
  const ratios = () => dialog.locator('canvas').evaluateAll(nodes =>
    nodes.map(node => (node as HTMLCanvasElement).width / (node as HTMLCanvasElement).height));
  await expect.poll(async () => Math.abs((await ratios())[1] - 1.6)).toBeLessThan(.005);
  for (const [width, height] of [[1440, 900], [390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await expect(dialog).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button')).toBeInViewport({ ratio: 1 });
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await expect(dialog.locator('canvas')).toHaveCount(2);
    await page.waitForTimeout(280);
    const [opening, current] = await ratios();
    expect(current).toBeCloseTo(opening, 2);
  }
  await divider.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(enlarge).toBeFocused();
  await expect(grade).toHaveValue('4');
  await expect(help.locator('canvas')).toHaveCount(2);
  await enlarge.click();
  await page.evaluate(() => {
    document.querySelector<HTMLDialogElement>('.graphics-zoom')!.close();
    document.querySelector<HTMLButtonElement>('.graphics-comparison > button')!.click();
  });
  await expect(divider).toBeVisible();
  await dialog.getByRole('button').click();
  await expect(enlarge).toBeFocused();
  await page.locator('#settings-close').click();
  await expect(page.locator('.graphics-comparison')).toHaveCount(0);
});

test('captures the committed precision value when opening help immediately on blur', async ({ page }) => {
  await page.goto('/?seed=GRAPHICS-COMMIT');
  await expect(page.locator('[data-metric="Road ready"]')).toHaveText('yes', { timeout: 25000 });
  await control(page, page.locator('#film-saturation'));
  await page.locator('#film-saturation-number').fill('0');
  await page.locator('#film-saturation-parameter-help').locator('..').locator('summary').click();
  const original = page.locator('.graphics-comparison canvas').first();
  await expect.poll(() => original.evaluate(node => {
    const canvas = node as HTMLCanvasElement;
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let color = 0, light = 0;
    for (let i = 0; i < pixels.length; i += 32) {
      color += Math.abs(pixels[i] - pixels[i + 2]);
      light += pixels[i + 1];
    }
    return light ? color / light : -1;
  })).toBeCloseTo(0, 2);
});

test('supports discrete settings without a preview and keeps restore controls out of search', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/?seed=GRAPHICS-DISCRETE');
  const cap = await control(page, page.locator('#frame-limit'));
  await cap.fill('0');
  const help = page.locator('#frame-limit-parameter-help').locator('..');
  await help.locator('summary').click();
  await help.getByRole('button', { name: '恢复此项默认值' }).click();
  await expect(page.locator('#frame-limit-value')).toHaveText('60 FPS');
  await help.getByRole('button', { name: '恢复展开时的数值' }).click();
  await expect(page.locator('#frame-limit-value')).toHaveText('30 FPS');
  await expect(help.locator('canvas')).toHaveCount(0);
  expect(await page.locator('#settings-content').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  const search = page.locator('#settings-search');
  await search.fill('恢复此项默认值');
  await expect(page.locator('#settings-search-results button')).toHaveCount(0);
  await search.fill('动态分辨率 FPS');
  await search.press('Enter');
  await expect(page.locator('#adaptive-target')).toBeFocused();
});
