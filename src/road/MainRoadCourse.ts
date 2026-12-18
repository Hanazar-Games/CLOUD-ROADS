import { Noise } from '../terrain/Noise';
import type { WorldOptions } from '../world/WorldOptions';
import { hashSeed } from '../world/WorldSeed';
import { HUB_LAYOUT } from '../aviation/airport-layout.js';
import { ROAD_START } from './RoadSegment';

export const TURN_Z = -HUB_LAYOUT.halfLength - 500;
const TURN_X = 1800;
const BYPASS_Z = TURN_Z - 1000;
const BYPASS_END = 8400;

export class MainRoadCourse {
  private readonly noise: Noise;

  constructor(seed: string, private readonly options: Readonly<WorldOptions>) {
    this.noise = new Noise(hashSeed(seed + ':main-road'));
  }

  // Use the north approach and the eastbound leg as a single streaming axis.
  coordinate(x: number, z: number) {
    if (z > -500 || x <= TURN_X) return Math.max(z, TURN_Z);
    return this.eastCoordinate(x);
  }

  eastCoordinate(x: number) {
    return TURN_Z - Math.max(0, x - TURN_X);
  }

  center(x: number): number {
    const t = Math.max(0, Math.min(1, (x - BYPASS_END) / 16500));
    if (!t) return BYPASS_Z;
    const { roadNorth, roadSwing, roadPeriod } = this.options;
    const wave = this.noise.fractal(x / roadPeriod, 7, 2);
    const target = Math.min(-1800, -roadNorth + roadSwing * wave);
    return BYPASS_Z + t * t * (3 - 2 * t) * (target - BYPASS_Z);
  }

  aim(x: number, ahead: number): number {
    return this.center(x + Math.min(ahead, Math.max(0, x - BYPASS_END)));
  }

  valleyDistance(x: number, z: number): number {
    const dx = x - ROAD_START.x;
    const approach = Math.hypot(dx, Math.max(0, BYPASS_Z - z, z - ROAD_START.z));
    return Math.min(approach, Math.hypot(Math.min(0, dx), z - this.center(x)));
  }
}
