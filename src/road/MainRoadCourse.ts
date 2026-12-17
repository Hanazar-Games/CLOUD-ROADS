import { Noise } from '../terrain/Noise';
import type { WorldOptions } from '../world/WorldOptions';
import { hashSeed } from '../world/WorldSeed';
import { HUB_LAYOUT } from '../aviation/airport-layout.js';

export const TURN_Z = -HUB_LAYOUT.halfLength - 500;
const TURN_X = 1800;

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
    const t = Math.max(0, Math.min(1, (x - 8400) / 16500));
    if (!t) return TURN_Z - 1000;
    const wave = this.noise.fractal(x / this.options.roadPeriod, 7, 2);
    return TURN_Z - 1000 + t * t * (3 - 2 * t) * (2400 + this.options.roadSwing * wave);
  }
}
