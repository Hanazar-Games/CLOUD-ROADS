import { RoadSpine, MAX_ROAD_SEGMENTS } from '../road/RoadSpine';
import { RoadSegment, type RoadSample } from '../road/RoadSegment';
import type { RoadTerrain } from '../road/RoadGenerator';
import { roadProfile } from '../road/RoadProfile';
import { DEFAULT_OPTIONS, type WorldOptions } from '../world/WorldOptions';
import type { MetroLine } from './MetroLine';

const STEP = 128;
export const RAIL_ROAD_ID = 'rail-corridor';

function sample(line: MetroLine, elevation: number, width: number, offset: number, x: number): RoadSample {
  const track = line.track(x), grade = Math.tan(track.pitch), speed = Math.hypot(1, grade);
  return { routeId: RAIL_ROAD_ID, position: { x, y: elevation + track.y - .08, z: track.z - offset },
    heading: track.heading, grade, distance: x - line.railStart, width, bank: 0, nextMountain: Infinity,
    tangent: { x: Math.sin(track.heading) / speed, y: grade / speed, z: -Math.cos(track.heading) / speed },
    curvature: line.curvature(x, 'main', 0), elevated: line.bridgeLift(x) > 3 };
}

class CorridorSegment extends RoadSegment {
  constructor(private readonly line: MetroLine, private readonly elevation: number, private readonly width: number,
    private readonly offset: number, private readonly x: number) {
    const start = sample(line, elevation, width, offset, x);
    super(start, start.heading, start.grade, STEP);
    Object.assign(this.end, sample(line, elevation, width, offset, x + STEP));
  }

  override sample(t: number): RoadSample {
    return sample(this.line, this.elevation, this.width, this.offset, this.x + Math.max(0, Math.min(1, t)) * STEP);
  }

  override atDistance(distance: number): RoadSample { return this.sample((distance - this.start.distance) / STEP); }
}

export class RailRoadSpine extends RoadSpine {
  readonly offset: number;
  private window = '';

  constructor(private readonly corridorSeed: string, readonly line: MetroLine, private readonly elevation: number,
    private readonly corridorOptions: Readonly<WorldOptions> = DEFAULT_OPTIONS,
    private readonly corridorTerrain: RoadTerrain = { sample: () => elevation }) {
    const { separation, sidingInterval, sidingOffset, bedWidth } = line.geometry;
    const verge = Math.max(18 + separation, sidingInterval ? sidingOffset + bedWidth / 2 + 4.2 : 0);
    const offset = roadProfile(corridorOptions).outerHalfWidth + verge;
    super(corridorSeed, corridorTerrain, corridorOptions, sample(line, elevation, corridorOptions.roadWidth, offset, line.railStart));
    this.offset = offset;
    this.openStart = true;
  }

  override coordinate(x: number): number { return x; }

  override update(x: number, budget = 4, halo = 4000): boolean {
    const first = Math.max(0, Math.floor((x - halo - this.line.railStart) / STEP));
    const last = Math.min(first + MAX_ROAD_SEGMENTS - 1, Math.max(first, Math.ceil((x + halo - this.line.railStart) / STEP)));
    const key = `${first}:${last}`;
    if (key === this.window) return true;
    if (budget <= 0) return false;
    const previous = new Map(this.segments.map(segment => [segment.start.position.x, segment]));
    this.segments.length = 0;
    for (let index = first; index <= last; index++) {
      const start = this.line.railStart + index * STEP;
      const segment = previous.get(start) ?? new CorridorSegment(this.line, this.elevation, this.corridorOptions.roadWidth, this.offset, start);
      if (!previous.has(start)) this.generated++;
      this.segments.push(segment);
    }
    this.window = key; this.version++;
    return true;
  }

  override advanceToDistance(distance: number): boolean { return this.update(this.line.railStart + distance); }

  override fork(): RailRoadSpine {
    return new RailRoadSpine(this.corridorSeed, this.line, this.elevation, this.corridorOptions, this.corridorTerrain);
  }
}
