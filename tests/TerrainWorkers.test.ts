import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TerrainWorkers } from '../src/terrain/TerrainWorkers';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { runtimeLog } from '../src/debug/RuntimeLog';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';

class FakeWorker {
  static instances: FakeWorker[] = [];
  static failAt = -1;
  onmessage?: (event: MessageEvent) => void;
  onerror?: (event: ErrorEvent) => void;
  onmessageerror?: () => void;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() {
    if (FakeWorker.instances.length === FakeWorker.failAt) throw new Error('Worker unavailable');
    FakeWorker.instances.push(this);
  }
}
const request = { key: '0,0', x: 0, z: 0, cells: 8 as const };

beforeEach(() => {
  runtimeLog.clear();
  FakeWorker.instances = [];
  FakeWorker.failAt = -1;
  vi.useFakeTimers();
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('navigator', { hardwareConcurrency: 4 });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('ignores mismatched replies, resolves the correct job and clears its timer', async () => {
  const metroLayout = { firstGap: 800, secondGap: 1600 };
  const workers = new TerrainWorkers(DEFAULT_OPTIONS, metroLayout);
  const data = { positions: new Float32Array(), normals: new Float32Array(), colors: new Float32Array() };
  const result = workers.generate(request, 'test', []);
  const worker = FakeWorker.instances[0];
  expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ metroLayout }));
  worker.onmessage!({ data: { id: 99, data } } as MessageEvent);
  expect(vi.getTimerCount()).toBe(1);
  worker.onmessage!({ data: { id: 0, data } } as MessageEvent);
  await expect(result).resolves.toBe(data);
  expect(vi.getTimerCount()).toBe(0);
  workers.dispose();
});

it('terminates failed workers and rejects all pending jobs on timeout', async () => {
  const workers = new TerrainWorkers();
  const first = expect(workers.generate(request, 'test', [])).rejects.toThrow('timed out');
  const second = expect(workers.generate(request, 'test', [])).rejects.toThrow('timed out');
  await vi.advanceTimersByTimeAsync(299_999);
  expect(FakeWorker.instances.every(worker => !worker.terminate.mock.calls.length)).toBe(true);
  await vi.advanceTimersByTimeAsync(1);
  await Promise.all([first, second]);
  expect(FakeWorker.instances.every((worker) => worker.terminate.mock.calls.length === 1)).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  await expect(workers.generate(request, 'test', [])).rejects.toThrow('timed out');
  workers.dispose();
});

it('allows a slow cold start and reuses the initialized worker for the same world', async () => {
  const workers = new TerrainWorkers(), worker = FakeWorker.instances[0];
  for (const id of [0, 1]) {
    const job = workers.generate(request, 'test', []);
    await vi.advanceTimersByTimeAsync(20_000);
    worker.onmessage!({ data: { id, data: {} } } as MessageEvent);
    await expect(job).resolves.toEqual({});
  }
  expect(worker.postMessage.mock.calls[1][0]).not.toHaveProperty('options');
  workers.dispose();
});

it('cleans up synchronous message failures instead of leaking a pending timer', async () => {
  const workers = new TerrainWorkers();
  FakeWorker.instances[0].postMessage.mockImplementation(() => { throw new Error('Cannot clone payload'); });
  await expect(workers.generate(request, 'test', [])).rejects.toThrow('Cannot clone payload');
  expect(vi.getTimerCount()).toBe(0);
  expect(FakeWorker.instances.every((worker) => worker.terminate.mock.calls.length === 1)).toBe(true);
  workers.dispose();
});

it('remembers a startup error even before a job is submitted', async () => {
  const workers = new TerrainWorkers();
  FakeWorker.instances[0].onerror!({ message: 'Module failed' } as ErrorEvent);
  const result = workers.generate(request, 'test', []).catch((error: Error) => error);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(await result).toEqual(new Error('Module failed'));
  workers.dispose();
});

it('replays a lost first job on a healthy worker without changing the world', async () => {
  const workers = new TerrainWorkers(), [lost, healthy] = FakeWorker.instances;
  const first = workers.generate(request, 'one', []), second = workers.generate(request, 'two', []);
  const results = Promise.allSettled([first, second]);
  lost.onerror!({} as ErrorEvent);
  expect(workers.capacity).toBe(1);
  expect(lost.terminate).toHaveBeenCalledOnce();
  expect(healthy.terminate).not.toHaveBeenCalled();
  healthy.onmessage!({ data: { id: 1, data: 'second' } } as MessageEvent);
  expect(healthy.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ id: 0, seed: 'one', options: DEFAULT_OPTIONS }));
  healthy.onmessage!({ data: { id: 0, data: 'first' } } as MessageEvent);
  expect(await results).toEqual([{ status: 'fulfilled', value: 'first' }, { status: 'fulfilled', value: 'second' }]);
  expect(vi.getTimerCount()).toBe(0);
  workers.dispose();
});

it('generates the same tiles one task at a time when the worker scripts cannot load', async () => {
  const options = { ...DEFAULT_OPTIONS, terrain: 'desert' as const }, layout = { firstGap: 800, secondGap: 1600 };
  const workers = new TerrainWorkers(options, layout), [a, b] = FakeWorker.instances;
  const first = workers.generate({ ...request, vegetation: false }, 'cold', []);
  const second = workers.generate({ ...request, key: '1,0', x: 1 }, 'cold', []);
  const results = Promise.allSettled([first, second]);
  const generate = vi.spyOn(TerrainGenerator.prototype, 'generate');
  a.onerror!({} as ErrorEvent);
  b.onerror!({} as ErrorEvent);
  expect(generate).not.toHaveBeenCalled();
  await vi.advanceTimersToNextTimerAsync();
  expect(generate).toHaveBeenCalledTimes(1);
  await vi.runAllTimersAsync();
  const reference = new TerrainGenerator('cold', options, layout);
  expect(await results).toEqual([
    { status: 'fulfilled', value: reference.generate(0, 0, 8, [], [], false) },
    { status: 'fulfilled', value: reference.generate(1, 0, 8) },
  ]);
  expect(runtimeLog.snapshot()).toContainEqual(expect.objectContaining({ level: 'warn', source: 'terrain', message: expect.stringContaining('local') }));
  expect(vi.getTimerCount()).toBe(0);
  workers.dispose();
});

it('handles missing scripts before dispatch and cancels local work on world changes', async () => {
  const workers = new TerrainWorkers();
  for (const worker of FakeWorker.instances) worker.onerror!({} as ErrorEvent);
  const generate = vi.spyOn(TerrainGenerator.prototype, 'generate');
  const result = expect(workers.generate(request, 'old', [])).rejects.toThrow('stopped');
  workers.dispose();
  await result;
  expect(vi.getTimerCount()).toBe(0);
  expect(generate).not.toHaveBeenCalled();
});

it('surfaces local generation failures and clears every waiting job', async () => {
  const workers = new TerrainWorkers();
  vi.spyOn(TerrainGenerator.prototype, 'generate').mockImplementation(() => { throw new Error('Invalid terrain'); });
  const results = Promise.allSettled(FakeWorker.instances.map(() => workers.generate(request, 'test', [])));
  for (const worker of FakeWorker.instances) worker.onerror!({} as ErrorEvent);
  await vi.runAllTimersAsync();
  expect(await results).toEqual(Array(2).fill({ status: 'rejected', reason: new Error('Invalid terrain') }));
  expect(vi.getTimerCount()).toBe(0);
  workers.dispose();
});

it('keeps an opaque crash after a successful reply visible instead of retrying locally', async () => {
  const workers = new TerrainWorkers(), worker = FakeWorker.instances[0];
  const first = workers.generate(request, 'test', []);
  worker.onmessage!({ data: { id: 0, data: {} } } as MessageEvent);
  await first;
  const second = workers.generate(request, 'test', []);
  worker.onerror!({} as ErrorEvent);
  await expect(second).rejects.toThrow('Terrain worker failed');
  expect(vi.getTimerCount()).toBe(0);
  workers.dispose();
});

it.each(['unavailable', 'denied'])('can start a world with workers %s', async mode => {
  vi.stubGlobal('Worker', mode === 'unavailable' ? undefined : class {
    constructor() { throw new DOMException('Worker blocked', 'SecurityError'); }
  });
  const workers = new TerrainWorkers();
  expect(workers.capacity).toBe(1);
  const result = workers.generate(request, 'cold', []);
  await vi.runAllTimersAsync();
  expect(await result).toEqual(new TerrainGenerator('cold', DEFAULT_OPTIONS).generate(0, 0, 8));
  workers.dispose();
});

it('releases already created workers if pool construction fails', () => {
  FakeWorker.failAt = 1;
  expect(() => new TerrainWorkers()).toThrow('Worker unavailable');
  expect(FakeWorker.instances[0].terminate).toHaveBeenCalledOnce();
});

it('settles pending jobs when disposed and refuses new work', async () => {
  const workers = new TerrainWorkers();
  const result = expect(workers.generate(request, 'test', [])).rejects.toThrow('stopped');
  workers.dispose();
  await result;
  expect(vi.getTimerCount()).toBe(0);
  await expect(workers.generate(request, 'test', [])).rejects.toThrow('stopped');
});

it('stops the entire pool when generation reports an error', async () => {
  const workers = new TerrainWorkers();
  const result = expect(workers.generate(request, 'test', [])).rejects.toThrow('Generation failed');
  FakeWorker.instances[0].onmessage!({ data: { id: 0, error: 'Generation failed' } } as MessageEvent);
  await result;
  expect(FakeWorker.instances.every((worker) => worker.terminate.mock.calls.length === 1)).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
