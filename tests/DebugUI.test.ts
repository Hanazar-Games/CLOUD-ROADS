import { expect, it, vi } from 'vitest';
import { DebugUI } from '../src/debug/DebugUI';

it('captures pause and resume immediately without resetting the FPS sample window', () => {
  const panel = { hidden: true, addEventListener() {}, append() {} };
  vi.stubGlobal('document', { getElementById: () => panel, createElement: () => ({ dataset: {} }) });
  const now = vi.spyOn(performance, 'now').mockReturnValue(0);
  const debug = new DebugUI(() => '', () => '');
  try {
    const sample = vi.fn(() => ({ position: performance.now() }));
    const frame = (ms: number, paused: boolean) => {
      now.mockReturnValue(ms);
      debug.update(sample, paused);
    };
    frame(250, false);
    frame(300, false);
    frame(350, true);
    frame(400, true);
    frame(450, false);
    frame(500, false);
    expect(sample.mock.results.map(result => result.value.position)).toEqual([250, 350, 450, 500]);
    expect(debug.fps).toBe(20);
  } finally { debug.dispose(); now.mockRestore(); vi.unstubAllGlobals(); }
});
