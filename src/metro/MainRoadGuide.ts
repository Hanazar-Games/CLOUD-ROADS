import type { RoadGenerator } from '../road/RoadGenerator';
import type { RoadControlPoint } from '../road/RoadSegment';
import { roadProfile } from '../road/RoadProfile';
import type { WorldOptions } from '../world/WorldOptions';
import { METRO_GAP_MIN, platformLevelHalf, RAIL_GEOMETRY_RANGES, type RailGeometry } from './MetroConfig';
import { createRng } from '../world/WorldSeed';
import { Noise } from '../terrain/Noise';
import { RAIL_ORIGIN } from './RailFrame';

const CELL = 64;
const LOOKAHEAD = 6400;
const SLOPE = .36;
const CACHE_SIZE = 8192;
const HEIGHT_WINDOW = LOOKAHEAD / CELL - 4;

// Ease changes of pitch over several bogie spans, including the ends of long trains.
const easeRun = (track: RailGeometry) => track.tracks >= 6 ? 60 : Math.min(36, (METRO_GAP_MIN - 2 * platformLevelHalf(track.platformLength)) / 4);
const PLATFORM_HALF = RAIL_GEOMETRY_RANGES.platformLength[1] / 2;
function ramp(d: number, run: number) {
  if (d <= -run || d >= run) return Math.max(0, d);
  const t = (d + run) / (2 * run);
  return run * t ** 3 * (2 - t);
}

interface GradeCell {
  from: number; to: number; up: number; down: number; y?: number;
}

interface RoadCell extends GradeCell {
  east: number; west: number; low: number; high: number; roadY: number; covered?: boolean; variation: number; goal: number;
}

function profileHeight(cells: ReadonlyMap<number, GradeCell>, i: number, x: number, ease: number) {
  let y = cells.get(i - 1)?.y ?? 0;
  for (let j = Math.max(1, i); j <= i + 2; j++) {
    const cell = cells.get(j)!;
    if (x >= cell.to + ease) { y = cell.y!; continue; }
    if (x <= cell.from - ease) break;
    if (cell.to > cell.from) y += (cell.y! - (cells.get(j - 1)?.y ?? 0)) *
      (ramp(x - cell.from, ease) - ramp(x - cell.to, ease)) / (cell.to - cell.from);
  }
  return y;
}

function spline(t: number, a: number, b: number, c: number, d: number): number {
  return (a * (1 - t) ** 3 + b * (4 - 6 * t * t + 3 * t ** 3)
    + c * (1 + 3 * t + 3 * t * t - 3 * t ** 3) + d * t ** 3) / 6;
}

interface RollingProfile { start: number; split: number; end: number; peak: number }

// Reserve the flat part of either station, then spend the remaining slope on the guide.
function gradeBudget(x: number, track: RailGeometry, lift: (x: number) => number, station: (x: number) => number, roll?: RollingProfile): GradeCell {
  const ease = easeRun(track), half = platformLevelHalf(track.platformLength) + ease;
  const start = x - CELL, a = station(start), b = station(x);
  const from = a <= x ? Math.min(x, Math.max(start, a + half)) : start;
  const to = b >= start ? Math.max(from, Math.min(x, b - half)) : x;
  if (from === to) return { from, to, up: 0, down: 0 };
  const approach = Math.min(Math.abs(a - start), Math.abs(b - x)) < PLATFORM_HALF + ease;
  const limit = track.tracks >= 6 && track.syncRoadGrade && track.altitudeMode === 'relative' ? 3.2 : approach ? 5 : Infinity;
  const levelCrossing = track.structure === 'underground' && track.roadCrossings && track.tracks >= 6;
  let up = levelCrossing ? 0 : -Infinity, down = up;
  const startX = from - ease - 2, endX = to + ease + 2;
  const step = track.platformLength && (track.structure === 'ground' || track.structure === 'underground') ? 1 : 2;
  let previous = lift(startX);
  for (let s = startX + step; s <= endX; s += step) {
    const y = lift(s), slope = (y - previous) / step;
    previous = y;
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
  // Ignore tiny counter-slopes near the level join of two ramps.
  if (up < 0 && up > -.0025) up = 0;
  if (down < 0 && down > -.0025) down = 0;
  return { from, to, up: (to - from) * Math.max(0, Math.min(limit, track.grade) / 100 - up - .0003),
    down: (to - from) * Math.max(0, Math.min(limit, track.downhillGrade) / 100 - down - .0003) };
}

// Plan the independent profile in the same 64 m cells as the road guide.
export class RailElevation {
  private readonly knots = new Map<number, GradeCell>();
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
      const y = this.knots.get(n - 1)?.y ?? 0;
      const cell = n > 2 ? gradeBudget(at, this.track, this.lift, this.station) : { from: at, to: at, up: 0, down: 0 };
      if (cell.to > cell.from && y === this.goal && this.knots.get(n - 3)?.y === y) this.goal = this.target(++this.cycle);
      this.knots.set(n, { ...cell, y: Math.max(y - cell.down, Math.min(y + cell.up, this.goal)) });
      if (this.knots.size > CACHE_SIZE) this.knots.delete(n - CACHE_SIZE);
      if (deadline !== Infinity && performance.now() >= deadline) return false;
    }
    return true;
  }

  height(x: number) {
    if (x <= this.start) return 0;
    this.prepare(x);
    return profileHeight(this.knots, Math.floor((x - this.start) / CELL), x, easeRun(this.track));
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
  readonly minimumRadius: number;
  readonly radius: number;
  readonly curvature: number;
  readonly inwardLimit: number;
  private readonly shoulder: number;
  private readonly meander: Noise;

  constructor(private readonly road: RoadGenerator, options: Readonly<WorldOptions>, private readonly track: RailGeometry,
    readonly start: number, private readonly heightStart: number, seed: number,
    private readonly elevation: number, private readonly lift: (x: number) => number,
    private readonly station: (x: number) => number,
    private readonly rolling: (x: number, margin: number) => RollingProfile | undefined, turnoutCurvature: number) {
    this.cursor = { point: road.start, cells: new Map() };
    this.meander = new Noise(seed ^ 0x24ad8e19);
    this.straight = !options.routeStyle;
    this.followHeight = track.altitudeMode === 'relative';
    const shoulder = this.shoulder = roadProfile(options).outerHalfWidth;
    this.offset = Math.max(track.roadOffset, shoulder + 78);
    // Leave room for the station forecourt and road shoulder on the inside of a bend.
    this.inwardLimit = this.offset - shoulder - 56;
    const radius = this.minimumRadius = options.roadType === 'highway' ? Math.max(track.radius, options.highwayRadius) : track.radius;
    // Keep room for the station arc even where a turnout bends in the same direction.
    const minStep = 2 * SLOPE / (.94 / track.radius - turnoutCurvature);
    this.step = Math.max(320, Math.ceil(Math.max(radius, minStep) / CELL) * CELL);
    this.curvature = 2 * SLOPE / this.step;
    this.radius = 1 / (1 / radius - this.curvature);
  }

  private gradeBudget(x: number) {
    if (!this.followHeight || x <= this.heightStart + CELL + easeRun(this.track)) return { from: x, to: x, up: 0, down: 0 };
    return gradeBudget(x, this.track, this.lift, this.station, this.rolling(x, 2 * CELL));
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
    if (x <= this.start || this.straight && this.track.tracks < 6 && !this.followHeight) return true;
    if (cells.size === CACHE_SIZE && x - LOOKAHEAD - this.step * 2 < cells.keys().next().value! * CELL) {
      cells.clear();
      cursor.point = this.road.start;
    }
    const until = x + LOOKAHEAD + this.step * 2;
    while (RAIL_ORIGIN.z - cursor.point.position.z < until) {
      const segment = this.road.next(cursor.point);
      cursor.point = segment.end;
      const point = segment.start.position;
      const service = this.track.tracks >= 6 && this.road.serviceApproach(segment.start.distance)
        && this.road.terrain.sample(point.x, point.z) <= point.y + 11;
      const n = Math.ceil(segment.length / 16);
      for (let i = 0; i < n; i++) {
        const p = segment.sample(i / n).position;
        const cell = Math.round((RAIL_ORIGIN.z - p.z) / CELL);
        const current = cells.get(cell);
        const blocked = service || segment.start.junction || segment.start.structure?.landmark;
        const low = blocked ? -Infinity : p.y, high = blocked ? Infinity : p.y;
        const goal = (p.y - this.elevation - .38) * this.track.roadRelief / 100;
        if (current) {
          current.west = Math.min(current.west, p.x);
          current.low = Math.min(current.low, low);
          current.high = Math.max(current.high, high);
          if (p.x > current.east) cells.set(cell, { ...current, east: p.x, roadY: p.y, goal });
        } else {
          const u = (cell * CELL - this.start) / this.step;
          const variation = service ? 200 : this.straight ? 0 : this.track.roadVariation *
            Math.max(0, Math.min(1, .32 + .75 * this.meander.sample(u / 4, 17) + .38 * this.meander.sample(u / 11, 33)));
          cells.set(cell, { east: p.x, west: p.x, low, high, roadY: p.y, variation, goal, ...this.gradeBudget(cell * CELL) });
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
    // Even an entirely straight road needs room for its service areas.
    if (!this.straight || this.track.tracks >= 6) {
      this.prepare(x);
      east = -Infinity;
      // Bound the combined offset and road bends so the two cannot steepen each other.
      for (let j = Math.ceil((x - LOOKAHEAD) / CELL); j <= (x + LOOKAHEAD) / CELL; j++) {
        const edge = this.cells.get(j);
        if (edge === undefined) continue;
        east = Math.max(east, edge.east + edge.variation - SLOPE * Math.max(0, Math.abs(j * CELL - x) - this.step / 2 - CELL / 2));
      }
      if (!this.straight) east += SLOPE * this.step / 6 + 9;
    }
    const target = east + this.offset - RAIL_ORIGIN.x;
    const value = Math.max(target, this.home - SLOPE * this.step * (i - 1));
    if (this.knots.size >= 512) this.knots.delete(this.knots.keys().next().value!);
    this.knots.set(i, value);
    return value;
  }

  westBound(x: number): number {
    // The spline is a convex combination. Its last knot is at most two steps ahead.
    return this.home - SLOPE * Math.max(0, x - this.start + this.step);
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

  allowsOpenCut(start: number, end: number) {
    for (let x = start; x <= end; x += CELL) {
      const road = this.roadAt(x);
      if (!road || this.road.terrain.sample(road.x, RAIL_ORIGIN.z - x) > road.y + 11) return false;
    }
    return true;
  }

  // Include both sides of a switchback and the full carriageway, not just the road center.
  clearsCrossing(x: number, west: number, east: number, y: number, above: boolean): boolean {
    const cell = this.cells.get(Math.round(x / CELL));
    if (!cell) return false;
    const margin = this.shoulder + 24;
    if (cell.east + margin < west || cell.west - margin > east) return true;
    if (!above) return cell.low > this.elevation + y + 12;
    const clearance = this.elevation + y - cell.high;
    if (clearance <= 10) return false;
    if (clearance >= 19) return true;
    cell.covered ??= this.road.terrain.sample(cell.east, RAIL_ORIGIN.z - Math.round(x / CELL) * CELL) > cell.roadY + 8;
    return !cell.covered;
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
    const i = Math.floor(x / CELL);
    if (this.cells.get(i + 2)?.y === undefined || !this.cells.has(i - 1)) this.prepare(x);
    return profileHeight(this.cells, i, x, easeRun(this.track));
  }
}
