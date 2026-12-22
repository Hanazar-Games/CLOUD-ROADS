import type { AirportPlacement } from '../aviation/AirportPlacement';
import type { MainRoadCourse } from '../road/MainRoadCourse';
import type { RoadCorridor } from '../road/RoadCorridor';
import type { WorldOptions } from '../world/WorldOptions';
import { hashSeed } from '../world/WorldSeed';
import { Noise } from './Noise';

export class WaterField {
  private readonly noise: Noise;
  readonly level: number;
  private readonly coverage: number;
  private readonly tide: number;
  private readonly islandThreshold: number;

  constructor(seed: string, readonly kind: 'lakes' | 'coast' | 'ocean', private readonly airports: readonly AirportPlacement[],
    options: Readonly<WorldOptions>, private readonly course?: MainRoadCourse) {
    this.noise = new Noise(hashSeed(seed + ':water'));
    this.level = airports[0].elevation + options.waterLevel;
    this.coverage = options.waterCoverage;
    // Approximate the quantiles of the combined reef and beach noise at mean tide.
    const t = this.coverage / 50 - 1;
    this.islandThreshold = .267 * t / Math.sqrt(1 - .63 * t * t);
    this.tide = (options.waterLevel + 4) * 2.5;
  }

  // Negative values lie offshore. Signed distances also drive sand, shallows and vegetation.
  distance(x: number, z: number, corridor?: RoadCorridor): number {
    let d = this.kind === 'ocean' ? this.ocean(x, z) : this.shore(x, z);
    if (d >= 96) return d;
    for (const site of this.airports) {
      const dx = Math.max(0, Math.abs(x - site.x - site.terrainOffsetX) - site.halfWidth);
      const dz = Math.max(0, Math.abs(z - site.z + 400) - site.halfLength);
      if (dx < 400 && dz < 400) d = Math.max(d, 205 - Math.hypot(dx, dz) + this.noise.sample(x / 340, z / 340) * 68);
    }
    if (!corridor) return d;
    if (corridor.services.sites.length) d = Math.max(d, (20 - corridor.services.shoreClearance(x, z)) * 8);
    if (!corridor.edges.length) return d;
    const clearance = corridor.distance(x, z, 64) - corridor.roadHalfWidth;
    return Math.max(d, (28 - clearance) * 6);
  }

  private ocean(x: number, z: number): number {
    const noise = this.noise;
    const reef = this.coverage === 100 ? -300 : 420 * (noise.fractal(x / 960, z / 960, 3) * .85
      + noise.sample(x / 165, z / 165) * .12 - this.islandThreshold);
    const beach = noise.sample(x / 185, z / 185) * 21 - this.tide;
    const peninsula = 132 + noise.sample(z / 590, 73) * 68 - Math.abs(x - 128 + noise.sample(z / 470, 19) * 42)
      - Math.max(0, z - 80, this.course ? -z - 3200 : 0);
    // Leave the east-west rail network and the airport access road on the same island.
    const rail = 236 + noise.sample(x / 450, 17) * 64 - Math.max(-1320 - x, 100 - z, z - 920);
    return Math.max(reef, peninsula, rail) + beach;
  }

  private shore(x: number, z: number): number {
    const east = x > 8192 && this.course;
    if (!east && (x > 440 || z > 150 && x >= -1580)) return 128;
    const u = east ? z - east.center(x) + 200 : x - 65;
    const v = east ? x - 9600 : z + 475;
    if (u > 370 || east && x < 8650) return 128;
    const bend = this.noise.sample(v / 300, 7) * 32 + this.noise.sample(x / 90, z / 90) * 13
      + this.noise.sample(x / 39, z / 39) * 4;
    let d: number;
    if (this.kind === 'lakes') {
      if (east ? v < -740 : v > 620) return 128;
      const index = Math.round((v + 60) / 1540);
      const radius = 330 + this.noise.sample(index, 86) * 53 + (this.coverage - 50) * 1.65;
      const along = v + 60 - index * 1540;
      const inlet = this.noise.sample(u / 165, v / 220);
      d = Math.hypot(u + 330 + inlet * 45, along * (.76 + (this.coverage - 50) * .0016)) - radius + bend - this.tide;
    } else {
      d = u + bend + this.noise.sample(v / 800, 3) * 31 - (this.coverage - 50) * 2.6 - this.tide;
      const mouth = east ? 9000 - x + this.noise.sample(z / 210, 3) * 68
        : z + 110 - Math.min(108, Math.max(0, -u * .22)) + this.noise.sample(x / 220, 19) * 34 + Math.min(0, x + 1580);
      const blend = Math.max(0, 1 - Math.abs(mouth - d) / 290);
      d = Math.max(d, mouth) + 72.5 * blend * blend;
      if (u < -200 && u > -850) {
        const index = Math.round(v / 1220);
        const along = v - index * 1220 + this.noise.sample(index, 45) * 84;
        const radius = 92 + this.noise.sample(index, 10) * 28 - (this.coverage - 50) * 1.4 - this.tide;
        const island = radius - Math.hypot(u + 510 + bend * 1.5, along * .61);
        d = Math.max(d, Math.min(14 + bend * .06, island));
      }
    }
    return east ? d : Math.max(d, z - 42 + Math.min(0, x + 1580));
  }

  constrain(point: { x: number; z: number }, previousX: number, previousZ: number, corridor: RoadCorridor): boolean {
    const distance = this.distance(point.x, point.z, corridor);
    if (distance >= -1.8 || distance >= this.distance(previousX, previousZ, corridor)) return false;
    point.x = previousX; point.z = previousZ;
    return true;
  }

  bed(distance: number, ground: number): number {
    if (distance >= 96) return ground;
    if (distance <= 0) return this.level + Math.max(-18, distance * .14);
    const t = Math.min(1, Math.max(0, (distance - 16) / 80));
    const beach = this.level + distance * .105;
    return beach + (ground - beach) * t * t * (3 - 2 * t);
  }
}
