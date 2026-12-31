import { Raycaster, Scene, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ChunkManager } from '../src/world/ChunkManager';
import { planChunks, type ChunkRequest } from '../src/world/ChunkPlanner';
import { TerrainGenerator, type TerrainData } from '../src/terrain/TerrainGenerator';
import type { TerrainBackend } from '../src/terrain/TerrainWorkers';
import { RoadCorridor } from '../src/road/RoadCorridor';

const emptyCorridor = new RoadCorridor([]);

class DeferredTerrain implements TerrainBackend {
  readonly capacity = 2;
  private readonly terrain = new TerrainGenerator('test');
  disposed = false;
  jobs: { request: ChunkRequest; resolve: (data: TerrainData) => void; reject: (error: Error) => void }[] = [];
  generate(request: ChunkRequest): Promise<TerrainData> {
    return new Promise((resolve, reject) => this.jobs.push({ request, resolve, reject }));
  }
  dispose(): void { this.disposed = true; }
  async complete(): Promise<void> {
    const jobs = this.jobs.splice(0);
    for (const job of jobs) job.resolve(this.terrain.generate(job.request.x, job.request.z, job.request.cells, [], [], job.request.vegetation));
    await Promise.resolve();
    await Promise.resolve();
  }
}

describe('ChunkManager lifecycle', () => {
  it('reserves fine terrain on approaching railway tiles once the road is ready', () => {
    const backend = new DeferredTerrain(), rail = vi.fn((x: number, z: number) => x === 0 && z === -4);
    const manager = new ChunkManager(new Scene(), 'rail', backend, undefined, rail);
    const forward = { x: 0, z: -1 };
    manager.update(128, 128, forward, null);
    expect(backend.jobs).toHaveLength(0);
    expect(rail).not.toHaveBeenCalled();
    manager.update(128, 128, forward, emptyCorridor);
    expect(manager['desired'].get('0,-4')?.cells).toBe(64);
    expect(manager['desired'].get('1,-4')?.cells).toBe(16);
    manager.dispose();
  });

  it('samples only uploaded terrain in world coordinates and keeps its revision stable between uploads', async () => {
    const backend = new DeferredTerrain(), manager = new ChunkManager(new Scene(), 'test', backend);
    const forward = { x: 0, z: -1 }, before = manager.surfaceRevision;
    manager.update(128, -384, forward, emptyCorridor);
    const job = backend.jobs.find(job => job.request.key === '0,-2')!;
    const data = new TerrainGenerator('test').generate(0, -2, job.request.cells);
    const p = data.positions;
    for (let i = 0; i < p.length; i += 3) p[i + 1] = p[i] + 2 * p[i + 2] + 7;
    job.resolve(data);
    await Promise.resolve(); await Promise.resolve();
    expect(manager.renderedHeight(125, -381)).toBeUndefined();
    expect(manager.surfaceRevision).toBe(before);
    manager.pump();
    const uploaded = manager.surfaceRevision;
    expect(uploaded).toBeGreaterThan(before);
    manager.setOrigin(1024, -512);
    expect(manager.renderedHeight(125, -381)).toBeCloseTo(125 + 2 * 131 + 7);
    expect(manager.renderedHeight(125, -125)).toBeUndefined();
    manager.update(128, -384, forward, emptyCorridor);
    expect(manager.surfaceRevision).toBe(uploaded);
    manager.dispose();
  });

  it('reports the nearest terrain grid immediately after rebasing before rendering', async () => {
    const backend = new DeferredTerrain(), manager = new ChunkManager(new Scene(), 'test', backend);
    manager.update(128, -384, { x: 0, z: -1 }, emptyCorridor);
    const cells = backend.jobs.find(job => job.request.key === '0,-2')!.request.cells;
    await backend.complete();
    manager.pump();
    manager.setOrigin(1024, -512);
    const ray = new Raycaster(new Vector3(-896, 10000, 128), new Vector3(0, -1, 0));
    const hit = manager.terrainHit(ray)!;
    expect(hit?.cells).toBe(cells);
    expect(hit.point.y).toBeCloseTo(10000 - hit.distance);
    manager.dispose();
  });

  it('moves a waterfront block with its terrain and drops its collisions when the tile is pooled', async () => {
    const scene = new Scene(), backend = new DeferredTerrain(), manager = new ChunkManager(scene, 'test', backend);
    manager.setViewRadius(3);
    const forward = { x: 0, z: -1 };
    manager.update(128, -384, forward, emptyCorridor);
    const job = backend.jobs.find(job => job.request.key === '0,-2')!;
    const data = new TerrainGenerator('test').generate(0, -2, job.request.cells);
    data.buildings = [{ x: 90, z: -420, base: 3, grade: 4, width: 20, length: 20, height: 17, style: 'hotel', color: 0xdadada }];
    job.resolve(data);
    await Promise.resolve(); await Promise.resolve();
    manager.pump();
    const block = scene.getObjectByName('waterfront-block')!;
    expect(manager.waterfront.count).toBe(1);
    manager.setOrigin(256, -512);
    expect(block.parent!.position.toArray()).toEqual([-256, 0, 0]);
    manager.update(4096, -384, forward, emptyCorridor);
    expect(manager.waterfront.count).toBe(0);
    expect(block.parent).toBeNull();
    expect(manager.waterfront.constrain({ x: 90, z: -420, y: 5 }, 74, -420, .4)).toBe(false);
    manager.dispose();
  });

  it('advances past uploaded tiles between batches without losing work after a view change', async () => {
    const backend = new DeferredTerrain(), manager = new ChunkManager(new Scene(), 'test', backend);
    manager.setViewRadius(3); manager.setPreload(0); manager.uploadBudget = Infinity;
    manager.update(128, 128, { x: 0, z: -1 }, emptyCorridor);
    const reads = vi.spyOn(Reflect.get(manager, 'applied') as Map<string, ChunkRequest>, 'get');
    for (let frame = 0; frame < 20; frame++) { await backend.complete(); manager.pump(); }
    expect(reads.mock.calls.length).toBeLessThan(120);
    expect(manager.stats.queued).toBe(9);
    manager.update(128 + 256, 128, { x: 1, z: 0 }, emptyCorridor);
    for (let frame = 0; frame < 30; frame++) { await backend.complete(); manager.pump(); }
    expect(manager.stats.queued).toBe(0);
    expect(manager.readyAt(384, 128).ready).toBe(true);
    manager.dispose();
  });

  it('does not scan a settled request queue again until the streaming plan changes', async () => {
    const backend = new DeferredTerrain(), manager = new ChunkManager(new Scene(), 'test', backend);
    manager.setViewRadius(3); manager.setPreload(0); manager.uploadBudget = Infinity;
    const forward = { x: 0, z: -1 };
    manager.setFlightStreaming(1700, 180);
    for (let frame = 0; frame < 50; frame++) {
      manager.update(128, 128, forward, emptyCorridor); await backend.complete();
    }
    expect(manager.stats.active).toBe(49);
    expect(backend.jobs).toHaveLength(0);
    const scans = vi.spyOn(Reflect.get(manager, 'applied') as Map<string, ChunkRequest>, 'get');
    expect(manager.streaming).toBe(false);
    for (let frame = 0; frame < 12; frame++) manager.pump();
    expect(scans).not.toHaveBeenCalled();
    manager.update(128 + 6 * 256, 128, forward, emptyCorridor);
    expect(manager.streaming).toBe(true);
    expect(backend.jobs).toHaveLength(backend.capacity);
    manager.dispose();
  });

  it('plans each flight tile surface once and restores the nearest descent tiles first', async () => {
    const backend = new DeferredTerrain(), manager = new ChunkManager(new Scene(), 'test', backend);
    const corridor = new RoadCorridor([]), signature = vi.spyOn(corridor, 'signature');
    const forward = { x: 0, z: -1 };
    manager.setViewRadius(3); manager.uploadBudget = Infinity;
    manager.setFlightStreaming(1800, 230);
    for (let frame = 0; frame < 6; frame++) {
      manager.update(128, 128, forward, corridor); await backend.complete();
    }
    expect(new Set(signature.mock.calls.map(([x, z]) => `${x},${z}`)).size).toBe(signature.mock.calls.length);
    expect(manager.readyAt(128, 128).ready).toBe(true);
    const basicTiles = manager.stats.active;
    manager.setFlightStreaming(120, 200, true);
    const requested: ChunkRequest[] = [];
    for (let frame = 0; frame < 6; frame++) {
      manager.update(128, 128, forward, corridor);
      expect(manager.stats.active).toBeGreaterThanOrEqual(basicTiles);
      requested.push(...backend.jobs.map(job => job.request)); await backend.complete();
    }
    expect(requested.slice(0, 9).every(tile => tile.cells === 64 && Math.max(Math.abs(tile.x), Math.abs(tile.z)) <= 1)).toBe(true);
    expect(manager.readyAt(128, 128).ready).toBe(true);
    manager.dispose();
  });

  it('uses a bounded second batch when ground uploads lag behind the workers', async () => {
    const backend = new DeferredTerrain(), manager = new ChunkManager(new Scene(), 'test', backend);
    manager.uploadLimit = 1; manager.uploadBudget = Infinity;
    manager.update(128, 128, { x: 0, z: -1 }, emptyCorridor);
    await backend.complete();
    manager.pump();
    expect(backend.jobs).toHaveLength(2);
    expect(manager.stats.pending).toBe(3);
    expect(manager.stats.active).toBe(1);
    manager.dispose();
  });

  it('keeps flight terrain workers busy without exceeding the upload or result budget', async () => {
    const backend = new DeferredTerrain(), manager = new ChunkManager(new Scene(), 'test', backend);
    manager.setViewRadius(3); manager.uploadLimit = 1; manager.uploadBudget = Infinity;
    manager.setFlightStreaming(1500, 220);
    manager.update(128, 128, { x: 0, z: -1 }, emptyCorridor);
    for (let frame = 1; frame <= 4; frame++) {
      await backend.complete();
      manager.pump();
      expect(manager.stats.active).toBe(frame);
      expect(manager.stats.pending).toBeLessThanOrEqual(backend.capacity * 2);
      expect(backend.jobs).toHaveLength(frame <= 2 ? backend.capacity : backend.capacity - 1);
    }
    manager.dispose();
  });

  it('uses inexpensive terrain and no vegetation in cruise, with hysteresis before descent', async () => {
    const backend = new DeferredTerrain(), manager = new ChunkManager(new Scene(), 'test', backend);
    manager.setViewRadius(3); manager.uploadBudget = Infinity;
    manager.setFlightStreaming(1500, 220);
    manager.update(128, 128, { x: 0, z: -1 }, emptyCorridor);
    expect(backend.jobs.every(job => job.request.cells === 8 && job.request.vegetation === false)).toBe(true);
    await backend.complete();
    manager.setFlightStreaming(850, 220);
    manager.update(128, 128, { x: 0, z: -1 }, emptyCorridor);
    expect(backend.jobs.every(job => job.request.cells === 8)).toBe(true);
    await backend.complete();
    manager.setFlightStreaming(400, 90);
    manager.update(128, 128, { x: 0, z: -1 }, emptyCorridor);
    await backend.complete();
    manager.update(128, 128, { x: 0, z: -1 }, emptyCorridor);
    expect(backend.jobs.some(job => job.request.cells === 16)).toBe(true);
    manager.dispose();
  });

  it('prefetches a bounded flight corridor eight seconds ahead before finishing distant tiles', async () => {
    const backend = new DeferredTerrain(), manager = new ChunkManager(new Scene(), 'test', backend);
    manager.setViewRadius(4); manager.uploadBudget = Infinity;
    manager.setFlightStreaming(1500, 250);
    for (let i = 0; i < 25; i++) { manager.update(128, 128, { x: 0, z: -1 }, emptyCorridor); await backend.complete(); }
    expect(manager.stats.prefetched).toBeGreaterThan(0);
    for (let i = 0; i < 100; i++) { manager.update(128, 128, { x: 0, z: -1 }, emptyCorridor); await backend.complete(); }
    expect(manager.readyAt(128, -1900).ready).toBe(false);
    expect(manager.stats.prefetched).toBeLessThanOrEqual(128);
    for (let i = 0; i < 12; i++) { manager.update(128, -1900, { x: 0, z: -1 }, emptyCorridor); await backend.complete(); }
    expect(manager.readyAt(128, -1900).ready).toBe(true);
    manager.setFlightStreaming(1500, 1000);
    const diagonal: ChunkRequest[] = [];
    for (let i = 0; i < 100; i++) {
      manager.update(128, 128, { x: Math.SQRT1_2, z: -Math.SQRT1_2 }, emptyCorridor);
      diagonal.push(...backend.jobs.map(job => job.request)); await backend.complete();
    }
    expect(diagonal.every(request => Math.hypot(request.x, request.z) * 256 < 4600)).toBe(true);
    manager.setFlightStreaming();
    manager.update(128, 128, { x: 0, z: -1 }, emptyCorridor);
    expect(manager.readyAt(128, 128).ready).toBe(false);
    expect(backend.jobs.some(job => job.request.cells === 64 && job.request.vegetation !== false)).toBe(true);
    manager.dispose();
  });

  it('prefetches into a sustained turn and keeps the lookahead bounded', async () => {
    const backend = new DeferredTerrain(), manager = new ChunkManager(new Scene(), 'test', backend);
    manager.setViewRadius(3); manager.uploadBudget = Infinity;
    const requests: ChunkRequest[] = [];
    manager.setFlightStreaming(1600, 400, false, .12);
    for (let frame = 0; frame < 86; frame++) {
      manager.update(128, 128, { x: 0, z: -1 }, emptyCorridor);
      requests.push(...backend.jobs.map(job => job.request));
      await backend.complete();
    }
    expect(requests.some(({ x, z }) => x >= 3 && z <= -8)).toBe(true);
    expect(requests.every(({ x, z }) => Math.hypot(x, z) * 256 <= 4352)).toBe(true);
    expect(manager.stats.prefetched).toBeLessThanOrEqual(128);
    manager.dispose();
  });

  it('uploads the highest priority result first even when workers complete out of order', async () => {
    const backend = new DeferredTerrain(), manager = new ChunkManager(new Scene(), 'test', backend);
    manager.uploadLimit = 1; manager.uploadBudget = Infinity;
    const forward = { x: 0, z: -1 };
    manager.update(128, 128, forward, emptyCorridor);
    const jobs = backend.jobs.splice(0), generator = new TerrainGenerator('test');
    for (const job of [...jobs].reverse()) job.resolve(generator.generate(job.request.x, job.request.z, job.request.cells));
    await Promise.resolve(); await Promise.resolve();
    manager.update(128, 128, forward, emptyCorridor);
    expect(manager.stats.completed).toBe(1);
    const active = Reflect.get(manager, 'active') as Map<string, unknown>;
    expect([...active.keys()]).toEqual([jobs[0].request.key]);
    manager.dispose();
  });

  it('can disable forward prefetch and restores it without rebuilding current terrain', async () => {
    const backend = new DeferredTerrain(), manager = new ChunkManager(new Scene(), 'test', backend);
    manager.setViewRadius(3); manager.setPreload(0);
    for (let frame = 0; frame < 90; frame++) { manager.update(128, 128, { x: 0, z: -1 }, emptyCorridor); await backend.complete(); }
    expect(manager.stats.active).toBe(49); expect(manager.stats.prefetched).toBe(0);
    const completed = manager.stats.completed; manager.setPreload(3);
    for (let frame = 0; frame < 90; frame++) { manager.update(128, 128, { x: 0, z: -1 }, emptyCorridor); await backend.complete(); }
    expect(manager.stats.prefetched).toBeGreaterThan(0); expect(manager.stats.prefetched).toBeLessThanOrEqual(128);
    expect(manager.stats.completed).toBe(completed); manager.dispose();
  });
  it('rejects terrain generated before a local road change, even without moving', async () => {
    const backend = new DeferredTerrain(), manager = new ChunkManager(new Scene(), 'test', backend);
    const forward = { x: 0, z: -1 };
    manager.update(128, 128, forward, emptyCorridor);
    const point = { x: 0, y: 20, z: 0, nx: 0, ny: 1, nz: 0, ground: 1 };
    const changed = new RoadCorridor([{ a: point, b: { ...point, x: 256 } }]);
    manager.update(128, 128, forward, changed);
    await backend.complete();
    manager.update(128, 128, forward, changed);
    expect(manager.stats.completed).toBe(0);
    expect(backend.jobs.some(job => job.request.key === '0,0')).toBe(true);
    manager.dispose();
  });

  it('refreshes only affected terrain and reuses equivalent corridor snapshots', async () => {
    const backend = new DeferredTerrain(), manager = new ChunkManager(new Scene(), 'test', backend);
    manager.setViewRadius(6);
    const forward = { x: 0, z: -1 };
    for (let frame = 0; frame < 220; frame++) { manager.update(128, 128, forward, emptyCorridor); await backend.complete(); }
    const completed = manager.stats.completed;
    const point = { x: 100, y: 20, z: 100, nx: 0, ny: 1, nz: 0, ground: 1 };
    const changed = new RoadCorridor([{ a: point, b: { ...point, x: 150 } }]);
    for (let frame = 0; frame < 12; frame++) { manager.update(128, 128, forward, changed); await backend.complete(); }
    expect(manager.stats.completed - completed).toBe(1);
    manager.update(128, 128, forward, new RoadCorridor([...changed.edges]));
    expect(backend.jobs).toHaveLength(0);
    manager.dispose();
  }, 20000);

  it('prepares the next view while stationary and consumes it without regenerating visible terrain', async () => {
    const backend = new DeferredTerrain(), scene = new Scene(), manager = new ChunkManager(scene, 'test', backend);
    manager.setViewRadius(6);
    const forward = { x: 0, z: -1 };
    for (let frame = 0; frame < 220; frame++) {
      manager.update(128, 128, forward, emptyCorridor);
      await backend.complete();
    }
    expect(manager.stats.active).toBe(169);
    expect(manager.stats.prefetched).toBeGreaterThan(0);
    expect(manager.stats.prefetched).toBeLessThanOrEqual(128);
    const next = new Set(planChunks(128, -1, forward, 6).map(request => `${request.key}:${request.cells}`));
    for (let frame = 0; frame < 30; frame++) {
      manager.update(128, -1, forward, emptyCorridor);
      expect(backend.jobs.filter(job => next.has(`${job.request.key}:${job.request.cells}`))).toHaveLength(0);
      await backend.complete();
    }
    expect(manager.stats.active).toBe(169);
    manager.update(100000, 100000, forward, null);
    expect(manager.stats.prefetched).toBe(0);
    manager.dispose(); expect(scene.children).toHaveLength(0);
  }, 20000);

  it('discards old results during road replay and reprioritizes newly faced terrain', async () => {
    const backend = new DeferredTerrain(), manager = new ChunkManager(new Scene(), 'test', backend);
    manager.update(0, 0, { x: 0, z: -1 }, emptyCorridor);
    await backend.complete();
    manager.update(100000, 100000, { x: 0, z: -1 }, null);
    expect(manager.stats.active).toBe(0);
    manager.update(100000, 100000, { x: 0, z: -1 }, emptyCorridor);
    expect(backend.jobs.every(job => job.request.x > 380 && job.request.z > 380)).toBe(true);
    await backend.complete();
    manager.update(100000, 100000, { x: 0, z: 1 }, emptyCorridor);
    expect(backend.jobs.some(job => job.request.x === 390 && job.request.z === 391)).toBe(true);
    manager.dispose();
  });
  it('waits for complete road coverage before issuing terrain jobs', () => {
    const backend = new DeferredTerrain();
    const manager = new ChunkManager(new Scene(), 'test', backend);
    manager.update(0, 0, { x: 0, z: -1 }, null);
    expect(backend.jobs).toHaveLength(0);
    manager.update(0, 0, { x: 0, z: -1 }, emptyCorridor);
    expect(backend.jobs).toHaveLength(2);
    manager.dispose();
  });

  it('discards stale jobs after a teleport and bounds pending work', async () => {
    const backend = new DeferredTerrain();
    const manager = new ChunkManager(new Scene(), 'test', backend);
    manager.update(0, 0, { x: 0, z: -1 }, emptyCorridor);
    expect(backend.jobs).toHaveLength(2);
    manager.update(100_000, 100_000, { x: 0, z: -1 }, emptyCorridor);
    expect(backend.jobs).toHaveLength(2);
    await backend.complete();
    manager.update(100_000, 100_000, { x: 0, z: -1 }, emptyCorridor);
    expect(manager.stats.active).toBe(0);
    expect(backend.jobs.every((job) => job.request.x > 380 && job.request.z > 380)).toBe(true);
    await backend.complete();
    manager.update(100_000, 100_000, { x: 0, z: -1 }, emptyCorridor);
    manager.update(100_000, 100_000, { x: 0, z: -1 }, emptyCorridor);
    expect(manager.stats.active).toBe(2);
    manager.dispose();
    await backend.complete();
    expect(manager.stats.active).toBe(0);
    expect(backend.disposed).toBe(true);
  });

  it('reuses geometry after leaving an area and moves visible chunks during rebasing', async () => {
    const backend = new DeferredTerrain();
    const scene = new Scene();
    const manager = new ChunkManager(scene, 'test', backend);
    manager.update(0, 0, { x: 0, z: -1 }, emptyCorridor);
    await backend.complete();
    manager.update(0, 0, { x: 0, z: -1 }, emptyCorridor);
    manager.update(0, 0, { x: 0, z: -1 }, emptyCorridor);
    const allocated = manager.stats.allocated;
    const visible = scene.children.filter((mesh) => mesh.visible);
    const xBefore = visible[0].position.x;
    manager.setOrigin(5120, -5120);
    expect(visible[0].position.x).toBe(xBefore - 5120);
    manager.update(100_000, 100_000, { x: 0, z: -1 }, emptyCorridor);
    await backend.complete();
    manager.update(100_000, 100_000, { x: 0, z: -1 }, emptyCorridor);
    await backend.complete();
    manager.update(100_000, 100_000, { x: 0, z: -1 }, emptyCorridor);
    manager.update(100_000, 100_000, { x: 0, z: -1 }, emptyCorridor);
    expect(manager.stats.allocated).toBe(allocated);
    expect(manager.stats.active).toBe(2);
    manager.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('reports worker failures and stops scheduling until the world is restarted', async () => {
    const backend = new DeferredTerrain();
    const manager = new ChunkManager(new Scene(), 'test', backend);
    manager.update(0, 0, { x: 0, z: -1 }, emptyCorridor);
    for (const job of backend.jobs.splice(0)) job.reject(new Error('worker failed'));
    await Promise.resolve();
    await Promise.resolve();
    manager.update(0, 0, { x: 0, z: -1 }, emptyCorridor);
    expect(manager.error).toContain('worker failed');
    expect(backend.jobs).toHaveLength(0);
    manager.dispose();
  });
});
