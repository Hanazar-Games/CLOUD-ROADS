import type { RoadGenerator } from '../road/RoadGenerator';
import type { RoadControlPoint } from '../road/RoadSegment';
import { roadProfile } from '../road/RoadProfile';
import type { WorldOptions } from '../world/WorldOptions';
import type { RailGeometry } from './MetroConfig';
import { createRng } from '../world/WorldSeed';
import { RAIL_ORIGIN } from './RailFrame';

const CELL = 64;
const LOOKAHEAD = 6400;
const SLOPE = .36;
const CACHE_SIZE = 8192;
const HEIGHT_WINDOW = LOOKAHEAD / CELL - 4;

// Average the linear grade over 20 m to join level landings without a pitch step.
const ramp = (d: number) => d <= -10 ? 0 : d >= 10 ? d : (d + 10) ** 2 / 40;

interface RoadCell {
  east: number; roadY: number; variation: number; goal: number; from: number; to: number; up: number; down: number; y?: number;
}

function spline(t: number, a: number, b: number, c: number, d: number): number {
  return (a * (1 - t) ** 3 + b * (4 - 6 * t * t + 3 * t ** 3)
    + c * (1 + 3 * t + 3 * t * t - 3 * t ** 3) + d * t ** 3) / 6;
}

interface RollingProfile { start: number; split: number; end: number; peak: number }

function gradeBudget(x: number, track: RailGeometry, lift: (x: number) => number, roll?: RollingProfile, margin = CELL) {
  let up = -Infinity, down = -Infinity;
  const startX = x - CELL - margin, endX = x + margin;
  const step = margin === CELL ? 16 : 4;
  for (let s = startX; s <= endX; s += step) {
    const slope = (lift(s + 1) - lift(s - 1)) / 2;
    up = Math.max(up, slope);
    down = Math.max(down, -slope);
  }
  // A short quintic ramp can reach its steepest point between two samples.
  if (roll) {
    const { start, split, end, peak } = roll;
    if ([start, split, end].some(at => at >= startX && at <= endX)) {
      up = Math.max(0, up);
      down = Math.max(0, down);
    }
    for (const [a, b, rise] of [[start, split, peak], [split, end, -peak]]) {
      if (b <= startX || a >= endX) continue;
      const at = Math.max(startX, Math.min(endX, (a + b) / 2));
      const t = (at - a) / (b - a);
      const slope = 30 * t ** 2 * (1 - t) ** 2 * rise / (b - a);
      up = Math.max(up, slope);
      down = Math.max(down, -slope);
    }
  }
  return { up: CELL * Math.max(0, track.grade / 100 - up - .0003),
    down: CELL * Math.max(0, track.downhillGrade / 100 - down - .0003) };
}

// Plan the independent profile in the same 64 m cells as the road guide.
export class RailElevation {
  private readonly knots = new Map<number, number>();
  private last = 0;
  private cycle = -1;
  private goal = 0;

  constructor(private readonly track: RailGeometry, private readonly start: number, private readonly base: number,
    private readonly seed: number, private readonly lift: (x: number) => number, private readonly station: (x: number) => number) {}

  private target(cycle: number) {
    const { altitudeMode, altitudeMin, altitudeMax, climbMin, climbMax, elevationDirection } = this.track;
    const random = createRng(this.seed ^ Math.imul(cycle + 3, 0x9e3779b1))();
    if (altitudeMode === 'cycles') return cycle % 2 ? 0 : climbMin + random * (climbMax - climbMin);
    const up = elevationDirection === 'random' ? (this.seed & 1) === 0 : elevationDirection === 'up';
    const variation = altitudeMode === 'random' && cycle >= 0 ? random * (altitudeMax - altitudeMin) * .35 : 0;
    return (up === (cycle % 2 === 0) ? altitudeMax - variation : altitudeMin + variation) - this.base;
  }

  fork() {
    const next = new RailElevation(this.track, this.start, this.base, this.seed, this.lift, this.station);
    next.last = this.last;
    next.cycle = this.cycle;
    next.goal = this.goal;
    for (const [i, y] of this.knots) next.knots.set(i, y);
    return next;
  }

  prepare(x: number, deadline = Infinity): boolean {
    if (x <= this.start) return true;
    const i = Math.floor((x - this.start) / CELL);
    if (this.last >= Math.max(1, i - 1) + CACHE_SIZE) {
      this.knots.clear();
      this.last = 0;
    }
    if (!this.last) {
      this.cycle = -1;
      this.goal = this.target(this.cycle);
    }
    while (this.last < i + 2) {
      const n = ++this.last, at = this.start + n * CELL;
      let y = this.knots.get(n - 1) ?? 0;
      if (n > 2 && Math.abs(at - this.station(at)) > 2 * CELL + 70) {
        if (y === this.goal && this.knots.get(n - 3) === y) this.goal = this.target(++this.cycle);
        const { up, down } = gradeBudget(at, this.track, this.lift);
        y = Math.max(y - down, Math.min(y + up, this.goal));
      }
      this.knots.set(n, y);
      if (this.knots.size > CACHE_SIZE) this.knots.delete(n - CACHE_SIZE);
      if (deadline !== Infinity && performance.now() >= deadline) return false;
    }
    return true;
  }

  height(x: number) {
    if (x <= this.start) return 0;
    this.prepare(x);
    const u = (x - this.start) / CELL, i = Math.floor(u);
    return spline(u - i, this.knots.get(i - 1) ?? 0, this.knots.get(i) ?? 0, this.knots.get(i + 1)!, this.knots.get(i + 2)!);
  }
}

// Project the driving route onto the railway's northbound axis. Keep the outer
// edge of each switchback, not the chord joining its two ends.
export class MainRoadGuide {
  private cursor: { cells: Map<number, RoadCell>; point: RoadControlPoint };
  private get cells() { return this.cursor.cells; }
  private readonly followHeight: boolean;
  private readonly knots = new Map<number, number>();
  private readonly offset: number;
  private readonly step: number;
  private readonly straight: boolean;
  private readonly home = 173;
  readonly radius: number;
  readonly inwardLimit: number;

  constructor(private readonly road: RoadGenerator, options: Readonly<WorldOptions>, private readonly track: RailGeometry,
    readonly start: number, private readonly heightStart: number, private readonly seed: number,
    private readonly elevation: number, private readonly lift: (x: number) => number,
    private readonly station: (x: number) => number,
    private readonly rolling: (x: number, margin: number) => RollingProfile | undefined) {
    this.cursor = { point: road.start, cells: new Map() };
    this.straight = !options.routeStyle;
    this.followHeight = track.altitudeMode === 'relative';
    const shoulder = roadProfile(options).outerHalfWidth;
    this.offset = Math.max(track.roadOffset, shoulder + 78);
    // Leave room for the station forecourt and road shoulder on the inside of a bend.
    this.inwardLimit = this.offset - shoulder - 56;
    const radius = options.roadType === 'highway' ? Math.max(track.radius, options.highwayRadius) : track.radius;
    this.step = Math.max(320, Math.ceil(radius / CELL) * CELL);
    // Reserve curvature for the guide before adding local rail bends.
    this.radius = 1 / (1 / radius - 2 * SLOPE / this.step);
  }

  // Spend only the part of each cell outside the station on climbing.
  private gradeBudget(x: number) {
    const stop = this.station(x), half = 62;
    const from = Math.max(x - CELL, Math.min(x, stop <= x ? stop + half : x - CELL));
    const to = Math.max(from, Math.min(x, stop > x ? stop - half : x));
    if (!this.followHeight || x <= this.heightStart + CELL + 12 || from === to) return { from, to, up: 0, down: 0 };
    const { up, down } = gradeBudget(x, this.track, this.lift, this.rolling(x, 2 * CELL), 12);
    const ratio = (to - from) / CELL;
    return { from, to, up: up * ratio, down: down * ratio };
  }

  // Project the upcoming climbs and descents back to this knot. Give
  // upcoming grade conflicts more weight than the current sample to avoid lag.
  private planHeight(cells: Map<number, RoadCell>, i: number) {
    const current = cells.get(i);
    if (!current) return;
    let low = current.goal, high = current.goal, up = 0, down = 0;
    for (let j = 1; j < HEIGHT_WINDOW; j++) {
      const next = cells.get(i + j)!;
      up += next.up;
      down += next.down;
      low = Math.max(low, next.goal - up);
      high = Math.min(high, next.goal + down);
    }
    const previous = cells.get(i - 1)?.y ?? 0;
    const target = current.goal + (low + high - 2 * current.goal) * .8;
    const y = Math.max(previous - current.down, Math.min(previous + current.up, target));
    cells.set(i, { ...current, y });
  }

  // Keep the current station available during a cancellable long-distance jump.
  jump(x: number): (deadline: number) => boolean {
    const cursor = { point: this.cursor.point, cells: new Map(this.cells) };
    return deadline => {
      if (!this.prepare(x, deadline, cursor)) return false;
      this.cursor = cursor;
      return true;
    };
  }

  private prepare(x: number, deadline = Infinity, cursor = this.cursor): boolean {
    const { cells } = cursor;
    if (x <= this.start || this.straight && !this.followHeight) return true;
    if (cells.size === CACHE_SIZE && x - LOOKAHEAD - this.step * 2 < cells.keys().next().value! * CELL) {
      cells.clear();
      cursor.point = this.road.start;
    }
    const until = x + LOOKAHEAD + this.step * 2;
    while (RAIL_ORIGIN.z - cursor.point.position.z < until) {
      const segment = this.road.next(cursor.point);
      cursor.point = segment.end;
      const n = Math.ceil(segment.length / 16);
      for (let i = 0; i < n; i++) {
        const p = segment.sample(i / n).position;
        const cell = Math.round((RAIL_ORIGIN.z - p.z) / CELL);
        const current = cells.get(cell);
        const goal = (p.y - this.elevation - .38) * this.track.roadRelief / 100;
        if (current) {
          if (p.x > current.east) cells.set(cell, { ...current, east: p.x, roadY: p.y, goal });
        } else {
          const u = (cell * CELL - this.start) / this.step;
          const variation = this.straight ? 0 : this.track.roadVariation *
            (.5 + .32 * Math.sin(.67 * u + this.seed) + .18 * Math.sin(.31 * u - this.seed));
          cells.set(cell, { east: p.x, roadY: p.y, variation, goal, ...this.gradeBudget(cell * CELL) });
          if (this.followHeight) this.planHeight(cells, cell - HEIGHT_WINDOW);
        }
      }
      while (cells.size > CACHE_SIZE) cells.delete(cells.keys().next().value!);
      if (deadline !== Infinity && performance.now() >= deadline) return false;
    }
    return true;
  }

  private knot(i: number): number {
    if (i <= 1) return this.home;
    const cached = this.knots.get(i);
    if (cached !== undefined) return cached;
    const x = this.start + i * this.step;
    let east = this.road.start.position.x;
    if (!this.straight) {
      this.prepare(x);
      east = -Infinity;
      // Bound the combined offset and road bends so the two cannot steepen each other.
      for (let j = Math.ceil((x - LOOKAHEAD) / CELL); j <= (x + LOOKAHEAD) / CELL; j++) {
        const edge = this.cells.get(j);
        if (edge === undefined) continue;
        east = Math.max(east, edge.east + edge.variation - SLOPE * Math.max(0, Math.abs(j * CELL - x) - this.step / 2 - CELL / 2));
      }
      east += SLOPE * this.step / 6 + 9;
    }
    const target = east + this.offset - RAIL_ORIGIN.x;
    const value = Math.max(target, this.home - SLOPE * this.step * (i - 1));
    if (this.knots.size >= 512) this.knots.delete(this.knots.keys().next().value!);
    this.knots.set(i, value);
    return value;
  }

  lateral(x: number): number {
    if (x <= this.start) return this.home;
    const u = (x - this.start) / this.step, i = Math.floor(u), t = u - i;
    return spline(t, this.knot(i - 1), this.knot(i), this.knot(i + 1), this.knot(i + 2));
  }

  roadAt(x: number) {
    const u = x / CELL, i = Math.floor(u);
    if (!this.cells.has(i) || !this.cells.has(i + 1)) this.prepare(x);
    const a = this.cells.get(i), b = this.cells.get(i + 1);
    if (a && b) return { x: a.east + (b.east - a.east) * (u - i), y: a.roadY + (b.roadY - a.roadY) * (u - i) };
  }

  verge(x: number, west: number): number {
    if (x <= this.start || this.straight) return Math.min(52, this.offset - 43);
    const u = x / CELL, i = Math.floor(u);
    if (x < RAIL_ORIGIN.z) return 450;
    if (!this.cells.has(i) || !this.cells.has(i + 2)) this.prepare(x);
    const edge = (j: number) => Math.max(this.cells.get(j - 1)?.east ?? -Infinity, this.cells.get(j)!.east, this.cells.get(j + 1)?.east ?? -Infinity);
    const road = edge(i) * (i + 1 - u) + edge(i + 1) * (u - i);
    return Math.max(52, Math.min(450, RAIL_ORIGIN.x + west - road - 36));
  }

  height(x: number): number {
    if (!this.followHeight || x <= this.heightStart) return 0;
    const u = x / CELL, i = Math.floor(u);
    if (this.cells.get(i + 2)?.y === undefined || !this.cells.has(i - 1)) this.prepare(x);
    let y = this.cells.get(i - 1)!.y!;
    for (let j = i; j <= i + 2; j++) {
      const cell = this.cells.get(j)!;
      if (x >= cell.to + 10) { y = cell.y!; continue; }
      if (x <= cell.from - 10) break;
      if (cell.to > cell.from) y += (cell.y! - this.cells.get(j - 1)!.y!) *
        (ramp(x - cell.from) - ramp(x - cell.to)) / (cell.to - cell.from);
    }
    return y;
  }
}
