import { expect, test } from '@playwright/test';
import { closeSettings, control, ignite } from './settings';
import type { RoomMessage } from '../../src/multiplayer/protocol';

test('two browsers join the same world and exchange driving and flight positions', async ({ browser, page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('cloud-roads.metro.v1', JSON.stringify({ layout: { firstGap: 900, secondGap: 1500 } })));
  await page.goto('/?seed=CLOUD-ROOM-HOST');
  await page.locator('#multiplayer-toggle').click();
  await page.locator('#multiplayer-create').click();
  await expect(page.locator('#multiplayer-count')).toHaveText('1 / 8');
  const invite = await page.locator('#multiplayer-invite').inputValue();

  const guestContext = await browser.newContext({ baseURL: info.project.use.baseURL });
  try {
    const guest = await guestContext.newPage();
    guest.on('pageerror', error => errors.push(error.message));
    const carPositions: number[][] = [];
    let trailerCount = 0, aircraft: string | undefined;
    guest.on('websocket', connection => {
      if (!new URL(connection.url()).pathname.endsWith('/multiplayer')) return;
      connection.on('framereceived', ({ payload }) => {
        const message: RoomMessage = JSON.parse(payload.toString());
        if (message.type !== 'players') return;
        const pose = message.players.find(player => player.number === 1)?.pose;
        if (pose?.kind === 'car') carPositions.push([pose.x, pose.z]);
        if (pose?.model === 'roadTrain') trailerCount = pose.trailers?.length ?? 0;
        if (pose?.kind === 'plane') aircraft = pose.model;
      });
    });
    await guest.goto(invite);
    await expect(guest.locator('#multiplayer-dialog')).toBeVisible();
    await guest.locator('#multiplayer-submit').click();
    await expect(guest.locator('#multiplayer-count')).toHaveText('2 / 8');
    await expect(guest.locator('#multiplayer-world')).toHaveText('CLOUD-ROOM-HOST');
    await expect(guest.locator('#seed')).toHaveValue('CLOUD-ROOM-HOST');
    await expect(page.locator('#multiplayer-count')).toHaveText('2 / 8');
    await guest.getByRole('button', { name: '关闭联机面板' }).click();

    await page.bringToFront();
    await page.getByRole('button', { name: '关闭联机面板' }).click();
    await (await control(page, page.locator('#vehicle-kind'))).selectOption('roadTrain');
    await closeSettings(page);
    await page.locator('#drive-toggle').click();
    await ignite(page);
    await expect.poll(() => trailerCount).toBe(3);
    await expect.poll(() => carPositions.length).toBeGreaterThan(0);
    const [startX, startZ] = carPositions.at(-1)!;
    await page.keyboard.down('KeyW');
    try {
      await expect.poll(() => carPositions.some(([x, z]) => Math.hypot(x - startX, z - startZ) > 1)).toBe(true);
    } finally { await page.keyboard.up('KeyW'); }

    await guest.bringToFront();
    await guest.locator('#multiplayer-toggle').click();
    await expect(guest.locator('#multiplayer-players')).toContainText('玩家 1 · 驾车');
    await guest.screenshot({ path: info.outputPath('two-player-world.png') });
    await page.bringToFront();
    await page.locator('#aircraft-toggle').click();
    await expect(page.locator('#airport-board')).toBeVisible();
    await page.locator('#airport-board').click();
    await expect.poll(() => aircraft, { timeout: 30000 }).toBe('a380');
    await expect(guest.locator('#multiplayer-players')).toContainText('玩家 1 · 飞行');
    await guest.bringToFront();
    await guest.getByRole('button', { name: '关闭联机面板' }).click();
    await guest.locator('#metro-toggle').click();
    await guest.locator('#metro-config').click();
    await expect(guest.locator('#metro-first-gap')).toHaveValue('900');
    await expect(guest.locator('#metro-second-gap')).toHaveValue('1500');
    await expect(guest.locator('#metro-first-gap')).toBeDisabled();
    await expect(guest.locator('#metro-second-gap')).toBeDisabled();
    await expect(guest.locator('#metro-cars')).toBeEnabled();
    await guest.locator('#metro-editor-close').click();
    await guest.locator('#multiplayer-toggle').click();
    await guest.locator('#multiplayer-leave').click();
    await page.bringToFront();
    await page.locator('[data-action="exit"]').click();
    await expect(page.locator('#multiplayer-toggle')).toHaveText('联机 · 1');
    expect(errors).toEqual([]);
  } finally { await guestContext.close(); }
});
