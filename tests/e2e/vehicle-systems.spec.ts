import { expect, test } from '@playwright/test';
import { ignite, control, toggleSettings, nextDebugSample } from './settings';

test('updates the driving HUD when signals change and skips unchanged readings in settings', async ({ page }) => {
  await page.goto('/?seed=HUD-IDLE');
  await page.locator('#drive-toggle').click();
  await ignite(page);
  const left = page.locator('#turn-left');
  await page.keyboard.press('KeyQ');
  await expect(left).toHaveAttribute('aria-label', '左转灯亮');
  await page.keyboard.press('KeyQ');
  await expect(left).toHaveAttribute('aria-label', '左转灯灭');
  await toggleSettings(page);
  await expect(page.locator('#vehicle-status')).toHaveText('已暂停');
  await nextDebugSample(page);
  const changes = await page.evaluate(async () => {
    const changed = new Set<string>();
    const observer = new MutationObserver(records => records.forEach(r => changed.add((r.target as Element).id)));
    for (const id of ['terminal-down', 'turn-left', 'turn-right', 'vehicle-lights-status', 'vehicle-wipers-status',
      'vehicle-status', 'rpm-meter', 'engine-load-status', 'vehicle-trip', 'hud-autopilot', 'dial-needle', 'altitude', 'position'])
      observer.observe(document.getElementById(id)!, { attributes: true, childList: true });
    await new Promise(resolve => setTimeout(resolve, 600));
    observer.disconnect();
    return [...changed];
  });
  expect(changes).toEqual([]);
});

test('operates headlights and wipers, freezes controls in dialogs and adapts to motorcycles', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const metric = (name: string) => page.locator(`[data-metric="${name}"]`);
  await page.goto('/?seed=CLOUD-ROAD-001');
  await (await control(page, page.locator('#vehicle-kind'))).selectOption('sedan');
  await (await control(page, page.locator('#driving-view'))).selectOption('cockpit');
  await (await control(page, page.locator('#weather-storm'))).check();
  await (await control(page, page.locator('#vehicle-lights'))).selectOption('off');
  await (await control(page, page.locator('#suspension-damping'))).fill('130');
  await expect(page.locator('#drive-toggle')).toBeEnabled({ timeout: 30000 });
  await (await control(page, page.locator('#drive-toggle'))).click(); await ignite(page);
  await expect(metric('Vehicle lights')).toHaveText('off');
  await expect(metric('Wiper rate')).toHaveText('1.6');
  await expect.poll(async () => Number(await metric('Wiper sweep').textContent())).toBeGreaterThan(0.2);
  await page.keyboard.press('KeyL'); await expect(metric('Vehicle lights')).toHaveText('low');
  await page.keyboard.press('KeyL'); await expect(metric('Vehicle lights')).toHaveText('high');
  await page.keyboard.press('KeyB'); await expect(metric('Wiper sweep')).toHaveText('0.000');
  await page.keyboard.press('KeyB'); await expect(page.locator('#vehicle-wipers-status')).toHaveText('雨刮 · 间歇');
  await page.keyboard.press('Slash');
  await nextDebugSample(page);
  const sweep = await metric('Wiper sweep').textContent();
  await page.keyboard.press('KeyL'); await expect(metric('Vehicle lights')).toHaveText('high');
  await (await control(page, page.locator('#release-open'))).click(); await page.keyboard.press('KeyB');
  await expect(metric('Wiper sweep')).toHaveText(sweep!);
  await (await control(page, page.getByRole('button', { includeHidden: true, name: '关闭公告', exact: true }))).click();
  await toggleSettings(page);
  await (await control(page, page.locator('#vehicle-kind'))).selectOption('motorcycle');
  await expect(page.locator('#vehicle-wipers')).toBeDisabled();
  await expect(metric('Wiper rate')).toHaveText('0.0');
  await expect(metric('Suspension damping')).toHaveText('130%');
  await (await control(page, page.locator('#vehicle-kind'))).selectOption('coach');
  await expect(page.locator('#vehicle-wipers')).toBeEnabled();
  await expect(page.locator('#vehicle-lights')).toHaveValue('high');
  await expect(page.locator('#vehicle-wipers')).toHaveValue('intermittent');
  await expect(page.locator('#suspension-damping-value')).toHaveText('130%');
  await (await control(page, page.locator('#vehicle-wipers'))).selectOption('high');
  await toggleSettings(page); await (await control(page, page.locator('#world'))).focus(); await page.keyboard.press('Slash');
  await expect.poll(async () => Number(await metric('Wiper sweep').textContent())).toBeGreaterThan(0.2);
  expect(errors).toEqual([]);
});
