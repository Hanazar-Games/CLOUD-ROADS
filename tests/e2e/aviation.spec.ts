import { expect, test, type Page } from '@playwright/test';

async function openFlightSettings(page: Page) {
  await page.locator('#aircraft-toggle').click();
  await expect(page.locator('#airport-board')).toBeEnabled();
  await page.locator('#airport-board').click();
  await expect(page.locator('#aviation')).toHaveClass(/av-cockpit/);
  await page.locator('[data-action="pause"]').click();
  await page.locator('[data-action="hangar"]').click();
}

async function supportsPointerLock(page: Page): Promise<boolean> {
  await page.setContent('<button>Pointer lock probe</button>');
  const probe = page.getByRole('button', { name: 'Pointer lock probe' });
  await probe.evaluate(button => button.addEventListener('click', async () => {
    try {
      await button.requestPointerLock();
      button.dataset.result = document.pointerLockElement === button ? 'locked' : 'unavailable';
    } catch { button.dataset.result = 'unavailable'; }
  }));
  await probe.click();
  await expect(probe).toHaveAttribute('data-result', /locked|unavailable/);
  const supported = await probe.getAttribute('data-result') === 'locked';
  if (supported) await page.evaluate(() => document.exitPointerLock());
  return supported;
}

test('cockpit pointer lock looks around, uses the centered switch and releases for other views', async ({ page }, info) => {
  const canLock = await supportsPointerLock(page);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-COCKPIT-LOOK');
  await page.locator('#aircraft-toggle').click();
  await page.locator('#airport-board').click();
  const flight = page.locator('#aviation'), canvas = flight.locator('#world');
  await expect(flight).toHaveClass(/av-cockpit/);
  await expect(flight.locator('.av-notice')).toContainText('机坪已登机');
  const locked = () => page.evaluate(() => document.pointerLockElement?.id ?? null);
  const aim = flight.locator('.av-aim'), reticle = flight.locator('.av-look-reticle');
  await canvas.dblclick({ position: { x: 720, y: 389 } });
  if (!canLock) {
    info.annotations.push({ type: 'pointer-lock-unavailable', description: 'Verified the right-drag fallback.' });
    await expect(flight.locator('.av-notice')).toContainText('右键拖动仍可观察');
    await expect(reticle).toBeHidden();
    await page.mouse.move(720, 389);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(850, 390, { steps: 4 });
    await page.mouse.up({ button: 'right' });
    await page.keyboard.press('KeyV');
    await expect(flight).not.toHaveClass(/av-cockpit/);
    await expect.poll(locked).toBeNull();
    expect(errors).toEqual([]);
    return;
  }
  await expect.poll(locked).toBe('world');
  await expect(reticle).toBeVisible();
  await expect(aim).toBeHidden();
  await expect(canvas).toHaveCSS('cursor', 'none');
  await expect(flight.locator('[data-action="look-free"]')).toHaveAttribute('aria-pressed', 'true');
  const move = (movementX: number, movementY: number) => canvas.evaluate((element, motion) => {
    element.dispatchEvent(new MouseEvent('mousemove', { ...motion, bubbles: true }));
  }, { movementX, movementY });
  const attitude = flight.locator('[data-value="bank"]');
  const before = await attitude.textContent();
  await move(190, 30);
  await expect(attitude).toHaveText(before!);
  await page.screenshot({ path: info.outputPath('locked-cockpit-look.png') });
  await page.keyboard.press('KeyR');
  await move(0, 29);
  await expect.poll(async () => {
    const notice = flight.locator('.av-notice');
    if ((await notice.textContent())?.includes('自动刹车：低档')) return true;
    await canvas.dispatchEvent('click', { button: 0, clientX: 12, clientY: 18 });
    return false;
  }, { intervals: [200, 300, 500] }).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(locked).toBeNull();
  await expect(reticle).toBeHidden();
  await expect(canvas).not.toHaveCSS('cursor', 'none');

  await flight.locator('[data-action="mouse-flight"]').click();
  await expect.poll(locked).toBe('world');
  await expect(aim).toBeVisible();
  await expect(reticle).toBeHidden();
  await page.keyboard.press('KeyP');
  await expect(flight.locator('.av-panel')).toBeVisible();
  await expect.poll(locked).toBeNull();
  await flight.locator('[data-action="resume"]').click();
  await flight.locator('[data-action="look-free"]').click();
  await expect.poll(locked).toBe('world');
  await page.keyboard.press('KeyV');
  await expect(flight).not.toHaveClass(/av-cockpit/);
  await expect.poll(locked).toBeNull();
  expect(errors).toEqual([]);
});

test('Chengdu J-20 loads with its own engine readout, performance and cockpit', async ({ page }, info) => {
  await page.goto('/?seed=CLOUD-J20');
  await openFlightSettings(page);
  await page.locator('[data-aircraft="j20"]').click();
  await expect(page.locator('[data-aircraft="j20"]')).toHaveText(/Chengdu J-20/);
  await expect(page.locator('.av-load-status')).toHaveAttribute('data-state', 'ready', { timeout: 30000 });
  await expect(page.locator('[data-value="specs"]')).toContainText('2 × WS-15 峨眉');
  await expect(page.locator('[data-value="specs"]')).toContainText('2515 km/h');
  await expect(page.locator('[data-setting="flight-mode"]')).toHaveValue('maneuver');
  await expect(page.locator('[data-setting="mouse-aim"]')).toHaveValue('off');
  await page.locator('#av-aero summary').click();
  const stall = page.getByRole('checkbox', { name: '模拟失速' });
  await expect(stall).toBeChecked();
  await stall.uncheck();
  await expect(page.locator('[data-value="tuning-name"]')).toContainText('自定义调校');
  await page.locator('[data-flight-preset="standard"]').click();
  await expect(stall).toBeChecked();
  await expect(page.locator('[data-setting="flight-mode"]')).toHaveValue('maneuver');
  await page.locator('[data-action="airborne"]').click();
  await expect(page.locator('.av-panel')).toBeHidden();
  await expect(page.locator('[data-value="engine-model"]')).toBeVisible();
  await page.screenshot({ path: info.outputPath('j20-exterior.png') });
  await page.locator('[data-throttle="1"]').click();
  const engine = page.locator('[data-value="engine"]');
  await expect.poll(async () => Number.parseInt(await engine.textContent() ?? '0', 10), { timeout: 10000 }).toBeGreaterThan(90);
  await page.keyboard.press('KeyV');
  await expect(page.locator('#aviation')).toHaveClass(/av-cockpit/);
  await page.screenshot({ path: info.outputPath('j20-cockpit.png') });
  await page.getByRole('button', { name: '驾驶舱向左看' }).click();
  await page.waitForTimeout(750); // Wait for the cockpit camera to finish moving before clicking a 3D switch.
  await page.screenshot({ path: info.outputPath('j20-left-console.png') });
  await page.locator('.av-viewport canvas').click({ position: { x: 712, y: 350 } });
  await expect(page.locator('.av-notice')).toContainText('自动刹车：低档');
  await page.getByRole('button', { name: '驾驶舱查看头顶开关' }).click();
  await page.waitForTimeout(750);
  await page.screenshot({ path: info.outputPath('j20-overhead.png') });
  await page.getByRole('button', { name: '驾驶舱视线回正' }).click();
});

test('J-20 power and altitude presets keep full rotations available to the mouse', async ({ page }) => {
  await page.goto('/?seed=CLOUD-J20-FREE-ROLL');
  await openFlightSettings(page);
  await page.locator('[data-aircraft="j20"]').click();
  const mode = page.locator('[data-setting="flight-mode"]');
  for (const preset of ['power', 'cruise', 'altitude', 'standard']) {
    await page.locator(`[data-flight-preset="${preset}"]`).click();
    await expect(mode).toHaveValue('maneuver');
    await expect(page.locator('[data-flight-preset="' + preset + '"]')).toHaveAttribute('aria-pressed', 'true');
  }
  await page.locator('.av-help summary').filter({ hasText: /^操作与键位$/ }).click();
  await page.locator('[data-setting="mouse-aim"]').selectOption('on');
  await page.locator('[data-action="airborne"]').click();
  await expect(page.locator('.av-panel')).toBeHidden();
  await page.mouse.move(315, 535);
  await page.mouse.move(980, 535, { steps: 8 });
  const flight = page.locator('#aviation');
  await expect(flight).toHaveClass(/av-mouse-stick/);
  const bank = page.locator('[data-value="bank"]');
  const roll = async () => Number((await bank.textContent())?.match(/滚转 (-?\d+)°/)?.[1]);
  const poll = { timeout: 10000, intervals: [50, 80, 100] };
  await expect.poll(roll, poll).toBeGreaterThan(105);
  await expect.poll(roll, poll).toBeLessThan(-95);
  await expect.poll(roll, poll).toBeGreaterThan(105);
  await page.keyboard.press('KeyR');
  await expect.poll(async () => {
    const bounds = (await page.locator('.av-aim-target').boundingBox())!;
    return Math.abs(bounds.x + bounds.width / 2 - page.viewportSize()!.width / 2);
  }).toBeLessThan(2);
});

test('free flight supports orbit, zoom, airport overview, recovery and repeat departures', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-FREE-FLIGHT');
  await openFlightSettings(page);
  await page.locator('[data-aircraft="t6"]').click();
  await expect(page.locator('[data-action="runway"]')).toBeEnabled();
  await page.locator('[data-setting="runway-strip"]').selectOption('1');
  await page.locator('[data-action="runway"]').click();
  await expect(page.locator('.av-panel')).toBeHidden();
  await page.mouse.move(700, 400); await page.mouse.down({ button: 'right' });
  await page.mouse.move(900, 460, { steps: 8 }); await page.mouse.up({ button: 'right' });
  await page.mouse.wheel(0, 500);
  await expect(page.locator('[data-view="orbitAngle"]')).not.toHaveValue('0');
  expect(Number(await page.locator('[data-view="chaseDistance"]').inputValue())).toBeGreaterThan(100);
  await page.locator('[data-action="camera"]').click();
  await expect(page.locator('[data-camera]')).toHaveCount(9);
  await page.locator('[data-camera="8"]').click();
  await expect(page.locator('[data-action="camera"]')).toContainText('机场总览');
  await page.locator('[data-action="camera"]').click();
  await page.locator('[data-action="recover"]').click();
  await expect(page.locator('[data-value="phase"]')).toContainText('AIRBORNE');
  await expect(page.locator('.av-panel')).toBeHidden();
  await expect(page.locator('[data-value="guide"]')).toContainText('自由探索');
  await page.locator('[data-action="airport"]').click();
  await expect(page.locator('[data-value="phase"]')).toContainText('TAXI');
  await expect(page.locator('#aviation')).toHaveClass(/av-cockpit/);
  await expect(page.locator('.av-panel')).toBeHidden();
  await page.locator('[data-action="exit"]').click();
  await expect(page.locator('[data-metric="Seed"]')).toHaveText('CLOUD-FREE-FLIGHT');
  await expect(page.locator('#airport-dock')).toBeVisible();
  expect(errors).toEqual([]);
});

test('all aircraft and airports load after teleporting within the road world', async ({ page }) => {
  test.setTimeout(120000);
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-FLIGHT-FLEET');
  await page.locator('#drive-toggle').click();
  await expect(page.locator('body')).toHaveClass(/driving/);
  await openFlightSettings(page);
  await expect(page.locator('#aviation')).toBeVisible();
  await expect(page.locator('#aviation #world')).toHaveCount(1);
  await expect(page.locator('#app')).toHaveAttribute('inert');
  const choices = page.locator('[data-aircraft]');
  await expect(choices).toHaveCount(13);
  for (let i = 0; i < 12; i++) {
    await choices.nth(i).click();
    await expect(page.locator('.av-load-status')).toHaveAttribute('data-state', 'ready', { timeout: 30000 });
    await expect(page.locator('[data-action="runway"]')).toBeEnabled();
  }
  for (const airport of ['coast', 'alpine', 'desert']) {
    await page.locator('[data-setting="airport"]').selectOption(airport);
    await expect(page.locator('[data-value="airport-description"]')).toContainText('Cloud Roads');
  }
  await page.locator('[data-setting="runway"]').selectOption('18');
  await page.locator('[data-action="runway"]').click();
  await expect(page.locator('[data-value="heading"]')).toHaveText('180');
  await page.locator('[data-action="exit"]').click();
  await expect(page.locator('#aviation')).toHaveCount(0);
  await expect(page.locator('#app > #world')).toHaveCount(1);
  await expect(page.locator('#app')).not.toHaveAttribute('inert');
  await expect(page.locator('body')).toHaveClass(/walking/);
  await expect(page.locator('[data-metric="Seed"]')).toHaveText('CLOUD-FLIGHT-FLEET');
  await expect(page.locator('#error')).toBeHidden();
  expect(errors).toEqual([]);
});

test('airborne cockpit controls, precision input and pause remain isolated from road bindings', async ({ page }, info) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-FLIGHT-CONTROLS');
  await openFlightSettings(page); await page.locator('[data-aircraft="su30"]').click();
  await expect(page.locator('.av-load-status')).toHaveAttribute('data-state', 'ready');
  await page.locator('[data-action="airborne"]').click(); await expect(page.locator('.av-panel')).toBeHidden(); await page.keyboard.press('KeyV');
  await expect(page.locator('#aviation')).toHaveClass(/av-cockpit/);
  await page.keyboard.press('KeyI');
  const panel = page.locator('#av-systems-panel'); await expect(panel).toBeVisible();
  await panel.locator('[data-system-action="ap-level"]').click();
  await expect(panel.locator('[data-system-action="ap-level"]')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Backspace'); await page.keyboard.down('Shift');
  await expect(page.locator('[data-action="precision"]')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.up('Shift'); await expect(page.locator('[data-action="precision"]')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('[data-action="pause"]').click();
  await expect(page.locator('[data-action="resume"]')).toBeVisible();
  const altitude = await page.locator('[data-value="altitude"]').textContent();
  await page.waitForTimeout(350); await expect(page.locator('[data-value="altitude"]')).toHaveText(altitude!);
  await page.locator('[data-action="resume"]').click();
  await page.screenshot({ path: info.outputPath('cloud-roads-cockpit.png') });
  await page.locator('[data-action="exit"]').click();
  await openFlightSettings(page);
  await expect(page.locator('.av-load-status')).toHaveAttribute('data-state', 'ready');
  await page.locator('[data-action="exit"]').click();
  await expect(page.locator('#world')).toBeFocused();
  expect(errors).toEqual([]);
});

test('mouse aim steers the flight path, hides the cursor and releases it for settings', async ({ page }, info) => {
  const canLock = await supportsPointerLock(page);
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?seed=CLOUD-MOUSE-AIM');
  await openFlightSettings(page);
  await page.locator('[data-aircraft="su30"]').click();
  await page.locator('[data-action="airborne"]').click();
  await expect(page.locator('.av-panel')).toBeHidden();
  const aim = page.locator('.av-aim'), canvas = page.locator('#aviation #world');
  const heading = page.locator('[data-value="heading"]'), vertical = page.locator('[data-value="vertical"]');
  await page.mouse.move(700, 480);
  await expect(aim).toBeVisible();
  await expect(canvas).toHaveCSS('cursor', 'none');
  await expect(page.locator('[data-value="keyhint"]')).toContainText('移动鼠标瞄准');
  const before = (await page.locator('.av-aim-target').boundingBox())!;
  await page.mouse.move(870, 400, { steps: 6 });
  await expect.poll(async () => (await page.locator('.av-aim-target').boundingBox())!.x).toBeGreaterThan(before.x + 50);
  await expect.poll(async () => Number(await heading.textContent()), { timeout: 10000 }).toBeGreaterThan(5);
  await expect.poll(async () => Number(await vertical.textContent())).toBeGreaterThan(2);
  await page.screenshot({ path: info.outputPath('flight-mouse-aim.png') });

  const bank = page.locator('[data-value="bank"]');
  const rollDegrees = async () => Number((await bank.textContent())?.match(/滚转 (-?\d+)°/)?.[1]);
  await page.keyboard.down('ArrowRight');
  try {
    await expect.poll(async () => Math.abs(await rollDegrees()), { timeout: 10000 }).toBeGreaterThan(120);
  } finally {
    await page.keyboard.up('ArrowRight');
  }
  await expect.poll(async () => Math.abs(await rollDegrees()), { timeout: 10000 }).toBeLessThan(5);

  await page.mouse.click(870, 400);
  if (canLock) {
    await expect.poll(() => page.evaluate(() => document.pointerLockElement?.id)).toBe('world');
    await expect(page.locator('[data-value="keyhint"]')).toContainText('Esc 释放鼠标');
  } else {
    info.annotations.push({ type: 'pointer-lock-unavailable', description: 'Verified unlocked mouse aiming.' });
    await expect(page.locator('.av-notice')).toContainText('鼠标锁定不可用');
    await expect(aim).toBeVisible();
  }
  await page.keyboard.press('KeyP');
  await expect(page.locator('.av-panel')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.pointerLockElement)).toBeNull();
  await expect(aim).toBeHidden();
  await expect(canvas).not.toHaveCSS('cursor', 'none');

  await page.locator('[data-setting="flight-mode"]').selectOption('limited');
  await expect(page.locator('[data-physics="bankLimit"]')).toBeEnabled();
  await expect(page.locator('[data-value="physics-help"]')).toContainText('限角机动');
  await page.getByText(/^气动与失速 ·/).click();
  await page.locator('[data-physics-number="stallRecovery"]').fill('150');
  await expect(page.locator('[data-physics="stallRecovery"]')).toHaveValue('150');
  await expect(page.locator('[data-value="aero-snapshot"]')).toContainText('气流分离');
  await page.locator('[data-setting="flight-mode"]').selectOption('maneuver');
  await expect(page.locator('[data-physics="bankLimit"]')).toBeDisabled();

  await page.locator('.av-help summary').filter({ hasText: /^操作与键位$/ }).click();
  await page.locator('[data-setting="mouse-aim"]').selectOption('off');
  await page.locator('[data-action="resume"]').click();
  await page.mouse.move(700, 480);
  await expect(aim).toBeHidden();
  await expect(canvas).not.toHaveCSS('cursor', 'none');
  await page.locator('[data-action="exit"]').click();
  expect(errors).toEqual([]);
});

test('high-altitude tuning displays true and equivalent airspeed separately', async ({ page }) => {
  await page.goto('/?seed=CLOUD-AIRSPEED');
  await openFlightSettings(page);
  await page.locator('[data-aircraft="su30"]').click();
  await page.locator('[data-flight-preset="altitude"]').click();
  await page.locator('[data-action="airborne"]').click();
  await expect(page.locator('.av-panel')).toBeHidden();
  const eas = page.locator('[data-value="equivalent-speed"]');
  await expect(eas).toBeVisible();
  const equivalent = Number((await eas.textContent())?.match(/EAS (\d+)/)?.[1]);
  expect(equivalent).toBeGreaterThan(0);
  expect(equivalent).toBeLessThan(Number(await page.locator('[data-value="speed"]').textContent()));
});

test('touch flight fits a phone and keeps the exit and throttle reachable', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  try {
    await page.goto('/?seed=CLOUD-TOUCH-FLIGHT');
    await openFlightSettings(page); await page.locator('[data-aircraft="t6"]').tap();
    await expect(page.locator('.av-load-status')).toHaveAttribute('data-state', 'ready');
    await page.locator('[data-action="airborne"]').tap();
    await expect(page.locator('[data-action="exit"]')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.av-stick-pad')).toBeVisible();
    const header = await page.locator('.av-header').boundingBox(), instruments = await page.locator('.av-instruments').boundingBox();
    expect(instruments!.y).toBeGreaterThan(header!.y + header!.height);
    const notice = page.locator('.av-notice.visible');
    await expect(notice).toBeVisible();
    const navigation = await page.locator('.av-navigation').boundingBox();
    expect((await notice.boundingBox())!.y).toBeGreaterThanOrEqual(navigation!.y + navigation!.height);
    await page.locator('[data-throttle="1"]').tap();
    await expect(page.locator('[data-value="throttle"]')).toHaveText('100%');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.screenshot({ path: test.info().outputPath('flight-phone.png') });
    await page.locator('[data-action="exit"]').tap();
    await expect(page.locator('#error')).toBeHidden();
  } finally { await context.close(); }
});

test('J-20 cockpit inspection lets a phone tap the 3D switches behind the flight tools', async ({ browser }, info) => {
  const context = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    await page.goto('/?seed=CLOUD-J20-TOUCH');
    await openFlightSettings(page);
    await page.locator('[data-aircraft="j20"]').tap();
    await expect(page.locator('.av-load-status')).toHaveAttribute('data-state', 'ready', { timeout: 30000 });
    await page.locator('[data-action="airborne"]').tap();
    await page.locator('[data-action="camera"]').tap();
    await page.locator('[data-camera="2"]').tap();

    const inspection = page.getByRole('button', { name: '开关视图' });
    const throttle = page.locator('[data-control="throttle"]');
    const stick = page.locator('.av-stick-pad');
    await expect(throttle).toBeVisible();
    await expect(stick).toBeVisible();
    await inspection.tap();
    await expect(inspection).toHaveAttribute('aria-pressed', 'true');
    await expect(throttle).toBeHidden();
    await expect(stick).toBeHidden();
    await expect(page.getByRole('button', { name: '驾驶舱查看头顶开关' })).toBeInViewport({ ratio: 1 });
    await page.locator('.av-viewport canvas').tap({ position: { x: 355, y: 550 } });
    await expect(page.locator('.av-notice')).toContainText('减速板展开');
    await page.screenshot({ path: info.outputPath('j20-phone-cockpit-inspection.png') });

    await inspection.tap();
    await expect(throttle).toBeVisible();
    await expect(stick).toBeVisible();
    await expect(page.locator('[data-action="speed-brake"]')).toHaveAttribute('aria-pressed', 'true');
    await inspection.tap();
    await page.locator('[data-action="camera"]').tap();
    await page.locator('[data-camera="0"]').tap();
    await expect(inspection).toBeHidden();
    await expect(throttle).toBeVisible();
    await expect(stick).toBeVisible();
  } finally { await context.close(); }
});

test('returns the shared canvas safely when WebGL is lost during flight', async ({ page }) => {
  await page.goto('/?seed=CLOUD-FLIGHT-CONTEXT');
  await openFlightSettings(page); await page.locator('[data-aircraft="su30"]').click();
  await expect(page.locator('.av-load-status')).toHaveAttribute('data-state', 'ready');
  await page.locator('[data-action="airborne"]').click();
  const extension = await page.locator('#world').evaluateHandle(canvas => (canvas as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!);
  await extension.evaluate(ext => ext.loseContext());
  await expect(page.locator('#aviation')).toHaveCount(0); await expect(page.locator('#error')).toBeVisible();
  await page.waitForTimeout(200); await extension.evaluate(ext => ext.restoreContext());
  await expect(page.locator('#error')).toBeHidden(); await expect(page.locator('#app > #world')).toHaveCount(1);
  await openFlightSettings(page);
  await expect(page.locator('.av-load-status')).toHaveAttribute('data-state', 'ready');
  await page.locator('[data-action="exit"]').click();
});
