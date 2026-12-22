import { RoadSpine, MAX_ROAD_SEGMENTS } from '../road/RoadSpine';
import { RoadSegment, type RoadControlPoint, type RoadSample } from '../road/RoadSegment';
import type { RoadTerrain } from '../road/RoadGenerator';
import { DEFAULT_OPTIONS, type WorldOptions } from '../world/WorldOptions';
import type { MetroLine } from './MetroLine';
import { railLocal, railWorld, RAIL_ROTATION } from './RailFrame';
import { railRoadAlignment } from './RailRoadAlignment';

const STEP = 128;
export const RAIL_ROAD_ID = 'rail-corridor';

function sampleAlignment(line: MetroLine, elevation: number, options: Readonly<WorldOptions>, connection?: RoadControlPoint) {
  const alignment = railRoadAlignment(line, elevation, options, connection?.position);
  const { startX, settleX, level, pointAt } = alignment;
  const sample = (x: number): RoadSample => {
    const local = pointAt(x), position = { ...railWorld(x, local.z), y: local.y };
    const left = pointAt(x - .5), right = pointAt(x + .5);
    const dz = right.z - left.z, grade = (right.y - left.y) / Math.hypot(1, dz), speed = Math.hypot(1, grade);
    const heading = Math.atan2(1, -dz) - RAIL_ROTATION;
    const curvature = (alignment.lateralAt(x - 2.5) + alignment.lateralAt(x + 2.5) - 2 * local.z) / (6.25 * Math.hypot(1, dz) ** 3);
    return { routeId: RAIL_ROAD_ID, position, heading, grade, distance: x - startX, width: options.roadWidth, bank: 0, nextMountain: Infinity,
      tangent: { x: Math.sin(heading) / speed, y: grade / speed, z: -Math.cos(heading) / speed },
      curvature, elevated: !level && line.bridgeLift(x) > 3 && (!connection || x >= settleX) };
  };
  return { ...alignment, sample };
}

class CorridorSegment extends RoadSegment {
  constructor(private readonly alignment: ReturnType<typeof sampleAlignment>, private readonly x: number) {
    const start = alignment.sample(x);
    super(start, start.heading, start.grade, STEP);
    Object.assign(this.end, alignment.sample(x + STEP));
  }

  override sample(t: number): RoadSample {
    return this.alignment.sample(this.x + Math.max(0, Math.min(1, t)) * STEP);
  }

  override atDistance(distance: number): RoadSample { return this.sample((distance - this.start.distance) / STEP); }
}

export class RailRoadSpine extends RoadSpine {
  readonly offset: number;
  private readonly alignment: ReturnType<typeof sampleAlignment>;
  private window = '';

  constructor(private readonly corridorSeed: string, readonly line: MetroLine, private readonly elevation: number,
    private readonly corridorOptions: Readonly<WorldOptions> = DEFAULT_OPTIONS,
    private readonly corridorTerrain: RoadTerrain = { sample: () => elevation },
    private readonly connection?: RoadControlPoint) {
    const alignment = sampleAlignment(line, elevation, corridorOptions, connection);
    super(corridorSeed, corridorTerrain, corridorOptions, alignment.sample(alignment.startX));
    this.offset = alignment.offset;
    this.alignment = alignment;
    this.openStart = true;
  }

  override coordinate(x: number, z: number): number { return railLocal(x, z).x; }

  atRailX(x: number): RoadSample { return this.alignment.sample(Math.max(x, this.alignment.startX)); }

  nearby(x: number, z: number, halo: number): boolean {
    const local = railLocal(x, z), point = this.alignment.pointAt(Math.max(local.x, this.alignment.startX));
    return Math.hypot(local.x - point.x, local.z - point.z) < halo;
  }

  override update(x: number, budget = 4, halo = 4000): boolean {
    const { startX } = this.alignment;
    const first = Math.max(0, Math.floor((x - halo - startX) / STEP));
    const last = Math.min(first + MAX_ROAD_SEGMENTS - 1, Math.max(first, Math.ceil((x + halo - startX) / STEP)));
    const key = `${first}:${last}`;
    if (key === this.window) return true;
    if (budget <= 0) return false;
    const previous = new Map(this.segments.map(segment => [startX + segment.start.distance, segment]));
    this.segments.length = 0;
    for (let index = first; index <= last; index++) {
      const start = startX + index * STEP;
      const segment = previous.get(start) ?? new CorridorSegment(this.alignment, start);
      if (!previous.has(start)) this.generated++;
      this.segments.push(segment);
    }
    this.openings.splice(0, this.openings.length, ...this.openings.filter(o => o.side === 0));
    for (const station of this.line.stationsIn(startX + first * STEP - 12, startX + (last + 1) * STEP + 12)) {
      const court = this.line.stationForecourt(station), p = this.alignment.pointAt(station.x);
      if (Math.abs(court.startZ - p.z - this.alignment.halfWidth) > 1 || Math.abs(court.startY + this.elevation - p.y) > .3) continue;
      const distance = station.x - startX;
      this.openings.push({ start: distance - 7, end: distance + 7, side: 1 });
    }
    this.window = key; this.version++;
    return true;
  }

  override advanceToDistance(distance: number): boolean { return this.update(this.alignment.startX + distance); }

  override fork(): RailRoadSpine {
    return new RailRoadSpine(this.corridorSeed, this.line, this.elevation, this.corridorOptions, this.corridorTerrain, this.connection);
  }
}
