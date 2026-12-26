import type { RoadGenerator } from '../road/RoadGenerator';
import type { RoadControlPoint } from '../road/RoadSegment';
import { roadProfile } from '../road/RoadProfile';
import type { WorldOptions } from '../world/WorldOptions';
import type { RailGeometry } from './MetroConfig';
import { RAIL_ORIGIN } from './RailFrame';

const CELL = 64;
const LOOKAHEAD = 6400;
const SLOPE = .36;
const CACHE_SIZE = 8192;

function spline(t: number, a: number, b: number, c: number, d: number): number {
  return (a * (1 - t) ** 3 + b * (4 - 6 * t * t + 3 * t ** 3)
    + c * (1 + 3 * t + 3 * t * t - 3 * t ** 3) + d * t ** 3) / 6;
}

// Project the driving route onto the railway's northbound axis. Keep the outer
// edge of each switchback, not the chord joining its two ends.
export class MainRoadGuide {
  private cursor: { cells: Map<number, { east: number; variation: number; y: number }>; point: RoadControlPoint };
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
    private readonly elevation: number, private readonly lift: (x: number) => number) {
    this.cursor = { point: road.start, cells: new Map() };
    this.straight = !options.routeStyle;
    this.followHeight = track.altitudeMode === 'relative' && !track.rise && !track.fall;
    const shoulder = roadProfile(options).outerHalfWidth;
    this.offset = Math.max(track.roadOffset, shoulder + 78);
    // Leave room for the station forecourt and road shoulder on the inside of a bend.
    this.inwardLimit = this.offset - shoulder - 56;
    const radius = options.roadType === 'highway' ? Math.max(track.radius, options.highwayRadius) : track.radius;
    this.step = Math.max(320, Math.ceil(radius / CELL) * CELL);
    // Reserve curvature for the guide before adding local rail bends.
    this.radius = 1 / (1 / radius - 2 * SLOPE / this.step);
  }

  // Adjacent height differences bound the derivative of a cubic B-spline.
  // Leave enough grade for the existing tunnel ramps and flyovers.
  private nextHeight(x: number, previous: number, goal: number): number {
    if (!this.followHeight || x <= this.heightStart + CELL * 2) return 0;
    let up = 0, down = 0;
    for (let s = x - 2 * CELL; s <= x + CELL; s += 16) {
      const slope = (this.lift(s + 1) - this.lift(s - 1)) / 2;
      up = Math.max(up, slope);
      down = Math.max(down, -slope);
    }
    return previous + Math.min(CELL * Math.max(0, this.track.grade / 100 - up - .0003),
      Math.max(-CELL * Math.max(0, this.track.downhillGrade / 100 - down - .0003), goal - previous));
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
        if (current) current.east = Math.max(current.east, p.x);
        else {
          const y = this.nextHeight(cell * CELL, cells.get(cell - 1)?.y ?? 0, p.y - this.elevation - 1);
          const u = (cell * CELL - this.start) / this.step;
          const variation = this.straight ? 0 : this.track.roadVariation *
            (.5 + .32 * Math.sin(.67 * u + this.seed) + .18 * Math.sin(.31 * u - this.seed));
          cells.set(cell, { east: p.x, variation, y });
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
    if (!this.cells.has(i + 2) || !this.cells.has(i - 1)) this.prepare(x);
    return spline(u - i, this.cells.get(i - 1)!.y, this.cells.get(i)!.y, this.cells.get(i + 1)!.y, this.cells.get(i + 2)!.y);
  }
}
