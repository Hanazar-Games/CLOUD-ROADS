import type { ChunkRequest } from '../world/ChunkPlanner';
import { TerrainGenerator, type TerrainData } from './TerrainGenerator';
import { runtimeLog } from '../debug/RuntimeLog';
import type { CorridorEdge } from '../road/RoadCorridor';
import { DEFAULT_OPTIONS, type WorldOptions } from '../world/WorldOptions';
import type { ServiceGround } from '../service/ServiceTerrain';
import type { MetroLayout } from '../metro/MetroConfig';

export interface TerrainBackend {
  readonly capacity: number;
  generate(request: ChunkRequest, seed: string, road: readonly CorridorEdge[], services: readonly ServiceGround[]): Promise<TerrainData>;
  dispose(): void;
}
export interface TerrainJob { id: number; seed: string; request: ChunkRequest; road: readonly CorridorEdge[]; services: readonly ServiceGround[]; options?: Readonly<WorldOptions>; metroLayout?: MetroLayout }
export type TerrainReply = { id: number; data: TerrainData } | { id: number; error: string };
interface PendingJob {
  job: TerrainJob;
  resolve: (data: TerrainData) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
}
interface WorkerSlot { worker: Worker; pending?: PendingJob; seed?: string }
const TERRAIN_TIMEOUT_MS = 5 * 60_000;

export class TerrainWorkers implements TerrainBackend {
  private readonly slots: WorkerSlot[] = [];
  private readonly waiting: PendingJob[] = [];
  private local?: TerrainGenerator;
  private localTimer?: ReturnType<typeof setTimeout>;
  private nextId = 0;
  private error: Error | undefined;

  get capacity() { return Math.max(1, this.slots.length); }

  constructor(private readonly options: Readonly<WorldOptions> = DEFAULT_OPTIONS, private readonly metroLayout?: MetroLayout) {
    const count = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 4) - 2));
    try {
      for (let i = 0; i < count; i++) {
        const worker = new Worker(new URL('./TerrainWorker.ts', import.meta.url), { type: 'module' });
        const slot: WorkerSlot = { worker };
        worker.onmessage = (event: MessageEvent<TerrainReply>) => {
          const pending = slot.pending;
          if (!pending || pending.job.id !== event.data.id) return;
          if ('error' in event.data) { this.fail(new Error(event.data.error), pending.job); return; }
          clearTimeout(pending.timeout);
          slot.seed = pending.job.seed;
          slot.pending = undefined;
          pending.resolve(event.data.data);
          this.dispatch();
        };
        worker.onerror = (event) => {
          if (!this.slots.includes(slot)) return;
          if (event.message || slot.seed !== undefined) {
            this.fail(new Error(event.message || 'Terrain worker failed'), slot.pending?.job);
            return;
          }
          // A missing module can dispatch a bare Event before the first reply.
          worker.terminate();
          this.slots.splice(this.slots.indexOf(slot), 1);
          if (slot.pending) this.waiting.push(slot.pending);
          slot.pending = undefined;
          this.reportStartupFailure();
          this.dispatch();
        };
        worker.onmessageerror = () => this.fail(new Error('Invalid terrain worker response'), slot.pending?.job);
        this.slots.push(slot);
      }
    } catch (error) {
      if (typeof Worker !== 'function' || error instanceof DOMException && error.name === 'SecurityError') {
        this.reportStartupFailure();
        return;
      }
      this.dispose();
      throw error;
    }
  }

  private reportStartupFailure() {
    runtimeLog.write('warn', 'terrain', `Terrain worker startup failed. ${this.slots.length
      ? `${this.slots.length} workers remaining.` : 'Using local generation.'}`);
  }

  generate(request: ChunkRequest, seed: string, road: readonly CorridorEdge[], services: readonly ServiceGround[] = []): Promise<TerrainData> {
    if (this.error) return Promise.reject(this.error);
    if (this.waiting.length || this.slots.length && this.slots.every(slot => slot.pending))
      return Promise.reject(new Error('Terrain worker capacity exceeded'));
    return new Promise((resolve, reject) => {
      const job = { id: this.nextId++, seed, request, road, services };
      const timeout = setTimeout(() => this.fail(new Error(`Terrain worker timed out after 300s (${request.key}, ${request.cells} cells)`), job), TERRAIN_TIMEOUT_MS);
      this.waiting.push({ job, resolve, reject, timeout });
      this.dispatch();
    });
  }

  private dispatch(): void {
    if (!this.waiting.length) return;
    if (!this.slots.length) {
      // Yield to input and rendering between tiles, including displaced in-flight jobs.
      this.localTimer ??= setTimeout(() => this.generateLocal(), 0);
      return;
    }
    for (const slot of this.slots) {
      if (slot.pending) continue;
      slot.pending = this.waiting.shift()!;
      const { job } = slot.pending;
      try {
        slot.worker.postMessage(slot.seed === job.seed ? job : { ...job, options: this.options, metroLayout: this.metroLayout });
      } catch (error) { this.fail(error, job); return; }
      if (!this.waiting.length) return;
    }
  }

  private generateLocal(): void {
    this.localTimer = undefined;
    const pending = this.waiting[0], { seed, request, road, services } = pending.job;
    try {
      if (this.local?.height.seed !== seed) this.local = new TerrainGenerator(seed, this.options, this.metroLayout);
      const data = this.local.generate(request.x, request.z, request.cells, road, services, request.vegetation);
      this.waiting.shift();
      clearTimeout(pending.timeout);
      pending.resolve(data);
    } catch (error) { this.fail(error, pending.job); return; }
    this.dispatch();
  }

  private fail(error: unknown, job?: TerrainJob): void {
    if (this.error) return;
    this.error = error instanceof Error ? error : new Error(String(error));
    if (job) runtimeLog.write('error', 'terrain', `Chunk ${job.request.key} (${job.request.cells} cells): ${this.error.message}`);
    clearTimeout(this.localTimer);
    this.local = undefined;
    for (const slot of this.slots) {
      slot.worker.terminate();
      if (slot.pending) this.waiting.push(slot.pending);
      slot.pending = undefined;
    }
    this.slots.length = 0;
    for (const pending of this.waiting) {
      clearTimeout(pending.timeout);
      pending.reject(this.error);
    }
    this.waiting.length = 0;
  }

  dispose(): void { this.fail(new Error('Terrain worker stopped')); }
}
