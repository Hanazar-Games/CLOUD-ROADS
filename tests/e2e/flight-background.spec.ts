import { expect, test } from '@playwright/test';

test('can cancel initial boarding while the cockpit graphics prepare', async ({ page }) => {
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      if (document.querySelector('.av-load-status')?.getAttribute('data-stage') !== 'graphics') return;
      const button = document.querySelector<HTMLButtonElement>('[data-action="cancel-departure"]')!;
      Reflect.set(window, 'graphicsCancelVisible', button.checkVisibility()); observer.disconnect();
      if (button.checkVisibility()) button.click();
    });
    observer.observe(document, { subtree: true, attributes: true, attributeFilter: ['data-stage'] });
  });
  await page.goto('/?seed=CLOUD-GRAPHICS-CANCEL');
  await page.locator('#aircraft-toggle').click();
  await page.locator('#airport-board').click();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'graphicsCancelVisible'))).toBe(true);
  await expect(page.locator('.av-load-status')).toHaveAttribute('data-state', 'ready', { timeout: 20000 });
  await expect(page.locator('.av-panel')).toBeVisible();
  await expect(page.locator('#av-panel-title')).toBeFocused();
  await expect(page.locator('[data-action="cancel-departure"]')).toBeHidden();
  await page.locator('[data-action="apron"]').click();
  await expect(page.locator('.av-panel')).toBeHidden();
  await page.locator('[data-action="exit"]').click();
  await expect(page.locator('#airport-board')).toBeEnabled();
});

const aircraftModule = /\/(?:assets\/AviationSession-[^/]+\.js|src\/aviation\/AviationSession\.ts)(?:\?.*)?$/;

test('discards delayed boarding if the player selects another aircraft', async ({ page }) => {
  await page.route(aircraftModule, async route => {
    await page.locator('#airport-aircraft').selectOption('j20');
    await route.continue();
  });
  await page.goto('/?seed=FLIGHT-CHANGE');
  await page.locator('#aircraft-toggle').click();
  await page.locator('#airport-board').click();
  await expect(page.locator('#airport-aircraft')).toHaveValue('j20');
  await expect(page.locator('#aircraft-toggle')).toBeEnabled();
  await expect(page.locator('#aviation')).toBeHidden();
  await page.locator('#airport-board').click();
  await expect(page.locator('#aviation')).toHaveClass(/av-cockpit/);
});

test('allows boarding again after losing the graphics context during aircraft loading', async ({ page }) => {
  const button = page.locator('#aircraft-toggle');
  await page.route(aircraftModule, async route => {
    await page.locator('#world').evaluate(canvas => {
      const ext = (canvas as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
      Reflect.set(window, 'lostContext', ext);
      ext.loseContext();
    });
    await expect(page.locator('#error')).toBeVisible();
    await route.continue();
  });
  await page.goto('/?seed=FLIGHT-RESTORE');
  await button.click();
  await page.locator('#airport-board').click();
  await expect(page.locator('#error')).toBeVisible();
  await expect(button).not.toHaveAttribute('aria-busy', 'true');
  await page.evaluate(() => Reflect.get(window, 'lostContext').restoreContext());
  await expect(page.locator('#error')).toBeHidden();
  await expect(button).toBeEnabled();
  await button.click();
  await page.locator('#airport-board').click();
  await expect(page.locator('#aviation')).toBeVisible();
});

for (const event of ['visibility', 'focus']) test(`backgrounding during module loading cancels boarding (${event})`, async ({ page }) => {
  await page.route(aircraftModule, async route => {
    await page.evaluate(event => {
      if (event === 'visibility') {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        document.dispatchEvent(new Event('visibilitychange'));
      } else {
        Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false });
        window.dispatchEvent(new Event('blur'));
      }
      Reflect.set(window, 'backgroundedDuringModuleLoad', true);
    }, event);
    await route.continue();
  });
  await page.goto(`/?seed=CLOUD-MODULE-${event}`);
  await page.locator('#aircraft-toggle').click();
  await page.locator('#airport-board').click();
  await expect(page.locator('#aviation')).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, 'backgroundedDuringModuleLoad'))).toBe(true);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden'); Reflect.deleteProperty(document, 'hasFocus');
    document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus'));
  });
  await expect(page.locator('.av-load-status')).toHaveAttribute('data-state', 'ready', { timeout: 20000 });
  await expect(page.locator('.av-panel')).toBeVisible();
  await expect(page.locator('[data-action="cancel-departure"]')).toBeHidden();
  await page.locator('[data-action="apron"]').click();
  await expect(page.locator('.av-panel')).toBeHidden();
  await page.locator('[data-action="exit"]').click();
  await expect(page.locator('#airport-board')).toBeEnabled();
});
