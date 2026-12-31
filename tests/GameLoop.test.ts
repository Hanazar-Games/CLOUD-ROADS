import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameLoop } from '../src/game/GameLoop';

afterEach(() => vi.unstubAllGlobals());

describe('GameLoop', () => {
  it.each([90, 120, 144, 165, 240, 0])('supports a %i fps cap without changing elapsed simulation time', fps => {
    let callback: FrameRequestCallback = () => {};
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { callback = cb; return 1; });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const update = vi.fn(), loop = new GameLoop(update);
    loop.setFrameLimit(fps); loop.start();
    for (let frame = 0; frame <= 720; frame++) callback(frame * 1000 / 720);
    expect(update.mock.calls.length).toBeGreaterThanOrEqual((fps || 720));
    expect(update.mock.calls.length).toBeLessThanOrEqual((fps || 720) + 1);
    expect(update.mock.calls.reduce((sum, [dt]) => sum + dt, 0)).toBeCloseTo(1, 2);
    loop.stop();
  });
  it('caps work at 30 fps without slowing simulation and resets when the cap changes', () => {
    let callback: FrameRequestCallback = () => {};
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { callback = cb; return 1; });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const update = vi.fn(), loop = new GameLoop(update);
    loop.setFrameLimit(30);
    loop.start();
    for (let frame = 0; frame <= 120; frame++) callback(frame * 1000 / 120);
    expect(update).toHaveBeenCalledTimes(31);
    expect(update.mock.calls.reduce((sum, [dt]) => sum + dt, 0)).toBeCloseTo(1);
    loop.setFrameLimit(0);
    callback(1010); callback(1020);
    expect(update).toHaveBeenCalledTimes(33);
    loop.stop();
  });

  it('limits idle menus to 30 FPS and immediately resumes the configured cadence', () => {
    let callback: FrameRequestCallback = () => {}, idle = true;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { callback = cb; return 1; });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const update = vi.fn(), loop = new GameLoop(update, () => .05, () => idle);
    loop.setFrameLimit(120); loop.start();
    for (let frame = 0; frame <= 240; frame++) callback(frame * 1000 / 240);
    expect(update).toHaveBeenCalledTimes(31);
    idle = false;
    callback(1004);
    expect(update).toHaveBeenCalledTimes(32);
    for (let frame = 1; frame <= 240; frame++) callback(1004 + frame * 1000 / 240);
    expect(update).toHaveBeenCalledTimes(152);
    expect(update.mock.calls.reduce((sum, [dt]) => sum + dt, 0)).toBeCloseTo(2.004);
    loop.stop();
  });

  it('starts once, clamps background-tab gaps, and resets timing after restart', () => {
    let callback: FrameRequestCallback = () => {};
    const request = vi.fn((cb: FrameRequestCallback) => { callback = cb; return 1; });
    const cancel = vi.fn();
    vi.stubGlobal('requestAnimationFrame', request);
    vi.stubGlobal('cancelAnimationFrame', cancel);
    const update = vi.fn();
    const loop = new GameLoop(update);
    loop.start();
    loop.start();
    expect(request).toHaveBeenCalledTimes(1);
    callback(1000);
    callback(1016);
    callback(61016);
    expect(update.mock.calls.map(([dt]) => dt)).toEqual([0, 0.016, 0.05]);
    loop.stop();
    callback(62000);
    expect(update).toHaveBeenCalledTimes(3);
    expect(cancel).toHaveBeenCalledWith(1);
    loop.start();
    callback(70000);
    expect(update).toHaveBeenLastCalledWith(0);
    loop.stop();
  });
});
