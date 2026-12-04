import { expect, test } from '@playwright/test';

test('boards the metro from the road, drives, then boards beneath the city at another station', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-METRO');
  await page.locator('#metro-toggle').click();
  const board = page.locator('#metro-board');
  await expect(board).toBeEnabled({ timeout: 20000 });
  await expect(page.locator('#metro-dock')).toHaveAttribute('data-metro-model', 'glb', { timeout: 15000 });
  await expect(page.locator('#metro-departure')).toHaveValue('0');
  await board.click();
  const hud = page.locator('#metro-hud');
  const action = (name: string) => hud.locator(`[data-metro-action="${name}"]`);
  const value = (name: string) => hud.locator(`[data-metro-value="${name}"]`);
  await expect(hud).toBeVisible();
  await expect(value('next')).toContainText('山路口站');
  await page.screenshot({ path: info.outputPath('metro-line.png') });
  await action('passengers').click();
  await expect(action('passengers')).toHaveAttribute('aria-pressed', 'true');
  await expect(action('center')).toBeVisible();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await page.screenshot({ path: info.outputPath('metro-passengers.png') });
  await action('passengers').click();
  await action('doors').click();
  await expect(action('up')).toBeDisabled();
  await expect(action('exit')).toBeEnabled();
  await action('doors').click();
  await expect(action('up')).toBeEnabled();
  await page.keyboard.press('KeyW');
  await page.keyboard.press('KeyW');
  await page.keyboard.press('KeyW');
  await page.keyboard.press('KeyW');
  await expect(value('notch')).toHaveText('牵引 4');
  await expect.poll(async () => Number(await value('speed').textContent()), { timeout: 15000 }).toBeGreaterThan(4);
  await expect(value('stopping')).toHaveText(/\d+ m/);
  await page.keyboard.press('KeyX');
  await expect(value('notch')).toHaveText('滑行');
  await page.keyboard.press('KeyD');
  await expect(value('status')).toContainText('停车标记');
  await page.keyboard.press('Space');
  await expect(action('emergency')).toHaveAttribute('aria-pressed', 'true');
  await expect(value('speed')).toHaveText('0', { timeout: 10000 });
  await action('return').click();
  await expect(hud).toHaveCount(0);
  await page.locator('#metro-departure').selectOption('1');
  const walkingPosition = async () => (await page.locator('[data-metric="Walking position"]').textContent())!.split(',').map(Number);
  await expect.poll(async () => (await walkingPosition())[2]).toBeCloseTo(148, 0);
  const streetY = (await walkingPosition())[1];
  await board.click();
  await expect(value('next')).toContainText('云海中央站');
  await expect(value('limit')).toHaveText('60');
  await action('view').click();
  await expect(action('view')).toHaveText(/跟随视角/);
  await expect(action('center')).toBeVisible();
  await expect(value('permitted')).toHaveText('60');
  await page.mouse.move(640, 330);
  await page.mouse.down();
  await page.mouse.move(715, 370, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.press('KeyC');
  await page.screenshot({ path: info.outputPath('metro-underground.png') });
  await action('doors').click();
  await action('exit').click();
  await expect(hud).toHaveCount(0);
  await expect(page.locator('#metro-departure')).toHaveValue('1');
  await expect.poll(async () => (await walkingPosition())[1]).toBeLessThan(streetY - 6);
  const platform = await walkingPosition();
  await page.keyboard.down('KeyE');
  await page.keyboard.down('KeyW');
  try {
    await expect.poll(async () => (await walkingPosition())[1], { timeout: 20000 }).toBeGreaterThan(streetY - .5);
    await expect.poll(async () => (await walkingPosition())[0]).toBeGreaterThan(platform[0] + 33);
  } finally { await page.keyboard.up('KeyW'); await page.keyboard.up('KeyE'); }
  await page.keyboard.down('KeyA');
  try { await expect.poll(async () => (await walkingPosition())[2]).toBeLessThan(platform[2] - 3.3); }
  finally { await page.keyboard.up('KeyA'); }
  await page.keyboard.down('KeyE');
  await page.keyboard.down('KeyS');
  try { await expect.poll(async () => (await walkingPosition())[0], { timeout: 15000 }).toBeLessThan(platform[0] + 1); }
  finally { await page.keyboard.up('KeyS'); await page.keyboard.up('KeyE'); }
  await page.keyboard.down('KeyA');
  try { await expect.poll(async () => (await walkingPosition())[2], { timeout: 15000 }).toBeLessThan(150); }
  finally { await page.keyboard.up('KeyA'); }
  await expect.poll(async () => (await walkingPosition())[1]).toBeCloseTo(streetY, 0);
  await expect(page.locator('#seed')).toHaveValue('CLOUD-METRO');
  expect(errors).toEqual([]);
});

test('touch controls can start and stop the metro in a narrow viewport', async ({ browser }, info) => {
  const context = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    await page.goto('/?seed=CLOUD-METRO-TOUCH');
    await page.locator('#metro-toggle').tap();
    await page.locator('#metro-config').tap();
    await expect(page.locator('#metro-editor-apply')).toBeInViewport({ ratio: 1 });
    await page.locator('#metro-editor-close').tap();
    await page.locator('#metro-board').tap();
    const hud = page.locator('#metro-hud');
    const up = hud.locator('[data-metro-action="up"]');
    const emergency = hud.locator('[data-metro-action="emergency"]');
    await expect(up).toBeInViewport({ ratio: 1 });
    await up.tap();
    await expect(hud.locator('[data-metro-value="notch"]')).toHaveText('牵引 1');
    await expect(emergency).toBeInViewport({ ratio: 1 });
    await emergency.tap();
    await expect(emergency).toHaveAttribute('aria-pressed', 'true');
    await hud.locator('[data-metro-action="return"]').tap();
    await expect(page.locator('#metro-board')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  } finally { await context.close(); }
});

test('changes both station gaps and the train formation, then restores them on reload', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-METRO-CUSTOM');
  await page.locator('#metro-toggle').click();
  await page.locator('#metro-departure').selectOption('1');
  await page.locator('#metro-config').click();
  const editor = page.locator('#metro-editor');
  const preview = page.locator('#metro-editor-preview');
  const fields = { 'car-length': '24', cars: '8', doors: '5', 'first-gap': '800', 'second-gap': '1600' };
  await page.locator('#metro-first-gap').fill('1600');
  await page.locator('#metro-second-gap').fill('1600');
  await expect(preview).toContainText('2884 m');
  await page.locator('#metro-editor-apply').click();
  await expect(editor).toBeVisible();
  for (const [name, value] of Object.entries(fields)) await page.locator(`#metro-${name}`).fill(value);
  await expect(preview).toHaveText('整列 197.6 m · 每侧共 40 组车门 · 站间共 2400 m');
  await page.screenshot({ path: info.outputPath('metro-custom-editor.png') });
  await page.locator('#metro-editor-apply').click();
  await expect(editor).toBeHidden();
  await expect(page.locator('#metro-departure')).toHaveValue('1');
  await expect(page.locator('#metro-dock')).toHaveAttribute('data-metro-model', 'glb', { timeout: 15000 });
  await page.locator('#metro-board').click({ timeout: 30000 });
  const hud = page.locator('#metro-hud');
  await expect(hud.locator('.metro-consist')).toHaveText('8 节 · 197.6 m · 每节每侧 5 组门');
  const progress = hud.locator('progress');
  await expect(progress).toHaveAttribute('max', '2701');
  await expect(progress).toHaveAttribute('value', '926');
  await expect(hud.locator('[data-metro-value="limit"]')).toHaveText('60');
  await hud.locator('[data-metro-action="view"]').click();
  await page.screenshot({ path: info.outputPath('metro-custom-underground.png') });
  await hud.locator('[data-metro-action="doors"]').click();
  await expect(hud.locator('[data-metro-action="up"]')).toBeDisabled();
  await page.reload();
  await page.locator('#metro-toggle').click();
  await page.locator('#metro-config').click();
  for (const [name, value] of Object.entries(fields)) await expect(page.locator(`#metro-${name}`)).toHaveValue(value);
  expect(errors).toEqual([]);
});

test('the train remains drivable when the local GLB cannot be loaded', async ({ page }) => {
  await page.route('**/metro-car-kit*.glb', route => route.abort());
  await page.goto('/?seed=CLOUD-METRO-FALLBACK');
  await page.locator('#metro-toggle').click();
  await expect(page.locator('#metro-dock')).toHaveAttribute('data-metro-model', 'basic');
  await page.locator('#metro-board').click();
  const hud = page.locator('#metro-hud');
  await expect(hud.locator('[data-metro-action="passengers"]')).toBeDisabled();
  await page.keyboard.press('KeyW');
  await expect(hud.locator('[data-metro-value="notch"]')).toHaveText('牵引 1');
  await expect.poll(async () => Number(await hud.locator('[data-metro-value="speed"]').textContent())).toBeGreaterThan(0);
});

test('localizes the train editor, validation and room controls', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cloud-roads.language', 'en'));
  await page.goto('/?seed=CLOUD-METRO-LOCALE');
  await page.getByRole('button', { name: 'Metro station' }).click();
  await page.getByRole('button', { name: 'Train and station spacing' }).click();
  await expect(page.getByRole('dialog', { name: 'Metro train and station spacing' })).toBeVisible();
  await page.locator('#metro-first-gap').fill('1600');
  await page.locator('#metro-second-gap').fill('1600');
  await expect(page.locator('#metro-editor-preview')).toHaveText('Maximum combined station spacing 2884 m');
  expect(await page.locator('#metro-second-gap').evaluate((field: HTMLInputElement) => field.validationMessage)).toBe('Maximum combined station spacing 2884 m');
  await page.getByRole('button', { name: 'Return to station' }).click();
  await page.getByRole('button', { name: 'Multiplayer', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Multiplayer world' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create a room with this world' })).toBeVisible();
});
