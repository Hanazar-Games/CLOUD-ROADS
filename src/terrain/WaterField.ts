import type { AirportPlacement } from '../aviation/AirportPlacement';
import type { MainRoadCourse } from '../road/MainRoadCourse';
import type { RoadCorridor } from '../road/RoadCorridor';
import { hashSeed } from '../world/WorldSeed';
import { Noise } from './Noise';

export class WaterField {
  private readonly noise: Noise;
  readonly level: number;

  constructor(seed: string, readonly kind: 'lakes' | 'coast', private readonly airports: readonly AirportPlacement[],
    private readonly course?: MainRoadCourse) {
    this.noise = new Noise(hashSeed(seed + ':water'));
    this.level = airports[0].elevation - 4;
  }

  // Negative values lie offshore. Signed distances also drive sand, shallows and vegetation.
  distance(x: number, z: number, corridor: RoadCorridor): number {
    const east = x > 8192 && this.course;
    if (!east && (x > 260 || z > 150 && x >= -1580)) return 128;
    const u = east ? z - east.center(x) + 200 : x - 65;
    const v = east ? x - 9600 : z + 475;
    if (u > 190 || east && x < 8650) return 128;
    const bend = this.noise.sample(v / 300, 7) * 32 + this.noise.sample(x / 90, z / 90) * 13
      + this.noise.sample(x / 39, z / 39) * 4;
    let d: number;
    if (this.kind === 'lakes') {
      if (east ? v < -740 : v > 620) return 128;
      const index = Math.round((v + 60) / 1540);
      const radius = 330 + this.noise.sample(index, 86) * 85;
      const along = v + 60 - index * 1540;
      const inlet = this.noise.sample(u / 165, v / 220);
      d = Math.hypot(u + radius + inlet * 45, along * .76) - radius + bend;
    } else {
      d = u + bend + this.noise.sample(v / 800, 3) * 31;
      const mouth = east ? 9000 - x + this.noise.sample(z / 210, 3) * 68
        : z + 110 - Math.min(108, Math.max(0, -u * .22)) + this.noise.sample(x / 220, 19) * 34 + Math.min(0, x + 1580);
      const blend = Math.max(0, 1 - Math.abs(mouth - d) / 290);
      d = Math.max(d, mouth) + 72.5 * blend * blend;
      if (u < -200 && u > -850) {
        const index = Math.round(v / 1220);
        const along = v - index * 1220 + this.noise.sample(index, 45) * 84;
        const radius = 92 + this.noise.sample(index, 10) * 28;
        const island = radius - Math.hypot(u + 510 + bend * 1.5, along * .61);
        d = Math.max(d, Math.min(14 + bend * .06, island));
      }
    }
    if (!east) d = Math.max(d, z - 42 + Math.min(0, x + 1580));
    if (d >= 96) return d;
    for (const site of this.airports) {
      const outside = Math.max(Math.abs(x - site.x - site.terrainOffsetX) - site.halfWidth, Math.abs(z - site.z + 400) - site.halfLength);
      d = Math.max(d, 160 - outside);
    }
    if (corridor.services.sites.length) d = Math.max(d, (20 - corridor.services.shoreClearance(x, z)) * 8);
    if (!corridor.edges.length) return d;
    const clearance = corridor.distance(x, z, 64) - corridor.roadHalfWidth;
    return Math.max(d, (28 - clearance) * 6);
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
