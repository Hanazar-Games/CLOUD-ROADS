import { RoadGenerator, type RoadTerrain } from './RoadGenerator';
import { DEFAULT_OPTIONS, type WorldOptions } from '../world/WorldOptions';
import { ROAD_SAMPLES, type RoadControlPoint, type RoadSample, type RoadSegment } from './RoadSegment';
import { RoadIndex } from './RoadIndex';

export const MAX_ROAD_SEGMENTS = 256;
export const ROAD_HALO = 4000;

export class RoadSpine {
  readonly generator: RoadGenerator;
  readonly segments: RoadSegment[] = [];
  version = 0;
  generated = 0;
  private sampleVersion = -1;
  private readonly sampleCache: RoadSample[] = [];
  private index = new RoadIndex([]);
  private readonly checkpoints = new Map<number, RoadControlPoint>();
  private resume: RoadControlPoint;
  private readonly backfill: RoadSegment[] = [];
  openStart = false;
  readonly openings: { start: number; end: number; side: number; interchange?: string }[] = [];

  constructor(seed: string | RoadGenerator, terrain?: RoadTerrain, options: Readonly<WorldOptions> = DEFAULT_OPTIONS,
    origin?: RoadControlPoint, private readonly prefix: readonly RoadSegment[] = []) {
    this.generator = typeof seed === 'string' ? new RoadGenerator(seed, terrain, options, origin) : seed;
    this.resume = this.generator.start;
    this.segments.push(...prefix);
  }

  coordinate(x: number, z: number): number {
    if (this.generator.course) return this.generator.course.coordinate(x, z);
    const start = this.generator.start;
    return start.position.z + (z - start.position.z) * Math.cos(start.heading) - (x - start.position.x) * Math.sin(start.heading);
  }

  get checkpointCount(): number { return this.checkpoints.size; }

  fork(): RoadSpine {
    const road = new RoadSpine(this.generator, undefined, undefined, undefined, this.prefix);
    for (const [key, point] of this.checkpoints) road.checkpoints.set(key, point);
    return road;
  }

  private checkpoint(before: (point: RoadControlPoint) => boolean): RoadControlPoint {
    let best = this.generator.start;
    for (const point of this.checkpoints.values()) if (before(point) && point.distance > best.distance) best = point;
    return best;
  }

  private generate(end: RoadControlPoint): RoadSegment {
    const segment = this.generator.next({ ...end, elevated: undefined }), key = Math.floor(segment.end.distance / 2048);
    this.generated++;
    if (Math.floor(end.distance / 2048) !== key && !this.checkpoints.has(key)) {
      this.checkpoints.set(key, segment.end);
      if (this.checkpoints.size > 64) {
        // Thin out closely spaced checkpoints instead of losing the entire return route.
        const keys = [...this.checkpoints.keys()].sort((a, b) => a - b);
        let drop = 1;
        for (let i = 2; i < keys.length - 1; i++)
          if (keys[i + 1] - keys[i - 1] < keys[drop + 1] - keys[drop - 1]) drop = i;
        this.checkpoints.delete(keys[drop]);
      }
    }
    return segment;
  }

  private append(end: RoadControlPoint): void {
    this.segments.push(this.generate(end)); this.version++;
    if (this.segments.length > MAX_ROAD_SEGMENTS) {
      this.segments.shift();
      this.backfill.length = 0;
    }
  }

  get samples(): readonly RoadSample[] {
    if (this.sampleVersion !== this.version) {
      this.sampleVersion = this.version;
      this.sampleCache.length = 0;
      for (const segment of this.segments) {
        for (let i = 0; i < ROAD_SAMPLES; i++) this.sampleCache.push(segment.sample(i / ROAD_SAMPLES));
      }
      const last = this.segments.at(-1);
      if (last) this.sampleCache.push(last.sample(1));
      for (const point of this.sampleCache) {
        const opening = this.openings.filter(range => point.distance >= range.start && point.distance <= range.end);
        if (opening.length) point.opening = new Set(opening.map(range => range.side)).size > 1 ? 0 : opening[0].side;
      }
      this.index = new RoadIndex(this.sampleCache.slice(1).map((b, i) => ({ a: this.sampleCache[i].position, b: b.position })));
    }
    return this.sampleCache;
  }

  update(z: number, budget = 4, halo = ROAD_HALO): boolean {
    const origin = this.generator.start, pending = this.backfill;
    z = Math.min(z, origin.position.z);
    const first = this.segments[0]?.start, last = this.segments.at(-1)?.end;
    const q = (point: RoadControlPoint) => this.coordinate(point.position.x, point.position.z);
    const needsApproach = (point: RoadControlPoint) => point.distance > origin.distance && q(point) < Math.min(origin.position.z, z + halo) - .001;
    const missingBehind = first && needsApproach(first);
    const deadline = performance.now() + 2;
    if (missingBehind && q(first) >= z) {
      // Keep the drivable window indexed while replaying the missing approach.
      while (this.segments.length > 1 && q(this.segments.at(-1)!.start) <= z - halo) {
        this.segments.pop();
        this.version++;
      }
      let end = pending.at(-1)?.end ?? this.checkpoint(p => p.distance < first.distance && q(p) >= z + halo);
      while (end.distance < first.distance && budget > 0) {
        const segment = this.generate(end);
        pending.push(segment);
        budget--;
        end = segment.end;
        if (pending.length + this.segments.length > MAX_ROAD_SEGMENTS) pending.shift();
        if (performance.now() >= deadline) break;
      }
      if (end.distance < first.distance) return false;
      while (pending.length && q(pending.at(-1)!.end) <= z + halo) this.segments.unshift(pending.pop()!);
      this.segments.length = Math.min(this.segments.length, MAX_ROAD_SEGMENTS);
      this.version++;
    } else if (!last || missingBehind || q(last) > z + halo) {
      const resume = this.checkpoint(point => q(point) >= z + halo);
      if (!last || missingBehind || resume.distance > last.distance) {
        this.segments.length = 0;
        this.resume = resume;
        pending.length = 0;
        this.version++;
      }
    }
    if (pending.length && pending.at(-1)!.end.distance !== this.segments[0]?.start.distance) pending.length = 0;
    for (let i = 0; i < budget; i++) {
      const end = this.segments.at(-1)?.end ?? this.resume;
      if (q(end) <= z - halo) break;
      if (i > 0 && performance.now() >= deadline) break;
      this.append(end);
    }
    while (this.segments.length > 1 && z + halo < origin.position.z) {
      const segment = this.segments[0];
      if (segment.start.distance >= origin.distance) {
        if (q(segment.end) <= z + halo) break;
        pending.push(segment);
      }
      this.segments.shift();
      this.version++;
    }
    if (this.prefix.length && z + halo >= origin.position.z && this.segments[0]?.start.distance === origin.distance) {
      this.segments.unshift(...this.prefix);
      this.segments.length = Math.min(this.segments.length, MAX_ROAD_SEGMENTS);
      this.version++;
    }
    const keep = Math.min(64, MAX_ROAD_SEGMENTS - this.segments.length);
    if (pending.length > keep) pending.splice(0, pending.length - keep);
    return !!this.segments.length && !needsApproach(this.segments[0].start) && q(this.segments.at(-1)!.end) <= z - halo;
  }

  nearest(x: number, z: number): RoadSample | undefined {
    if (!this.samples.length) return undefined;
    const nearest = this.index.nearest(x, z)!;
    const sample = this.segments[Math.floor(nearest.index / ROAD_SAMPLES)].sample((nearest.index % ROAD_SAMPLES + nearest.t) / ROAD_SAMPLES);
    const openings = this.openings.filter(range => sample.distance >= range.start && sample.distance <= range.end);
    if (openings.length) sample.opening = new Set(openings.map(range => range.side)).size > 1 ? 0 : openings[0].side;
    return sample;
  }

  advanceToDistance(distance: number): boolean {
    if (!this.segments.length) this.resume = this.checkpoint(point => point.distance <= distance - ROAD_HALO);
    const deadline = performance.now() + 2;
    for (let i = 0; i < 4; i++) {
      const end = this.segments.at(-1)?.end ?? this.resume;
      if (end.distance >= distance) return true;
      if (i > 0 && performance.now() >= deadline) break;
      this.append(end);
    }
    return (this.segments.at(-1)?.end.distance ?? 0) >= distance;
  }
}
