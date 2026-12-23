import { railLocal, RAIL_ORIGIN } from '../metro/RailFrame';
import { AIRPORT_PLATFORM_COUNT } from '../metro/MetroLine';
import { ROAD_START } from '../road/RoadSegment';
import type { HeightFunction } from './HeightFunction';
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

  constructor(private readonly terrain: HeightFunction, readonly kind: Exclude<WorldOptions['water'], 'off'> | 'ocean', options: Readonly<WorldOptions>) {
    this.noise = new Noise(hashSeed(terrain.seed + ':water'));
    this.level = terrain.airports[0].elevation + options.waterLevel;
    this.coverage = options.waterCoverage;
    // Approximate the quantiles of the combined reef and beach noise at mean tide.
    const t = this.coverage / 50 - 1;
    this.islandThreshold = .267 * t / Math.sqrt(1 - .63 * t * t);
    this.tide = (options.waterLevel + 4) * 2.5;
  }

  get inland(): boolean { return this.kind === 'river' || this.kind === 'lakes'; }

  reaches(minX: number, maxX: number): boolean {
    return this.kind !== 'river' || minX <= 700 && maxX >= -1400 || !!this.terrain.roadTerrain.course && maxX > 8192;
  }

  // Negative values lie offshore. Signed distances also drive sand, shallows and vegetation.
  distance(x: number, z: number, corridor?: RoadCorridor, natural?: number): number {
    let d = this.kind === 'ocean' ? this.ocean(x, z) : this.kind === 'river' ? this.river(x, z)
      : this.kind === 'lakes' ? this.lake(x, z) : this.coast(x, z);
    if (d < 96 && this.inland) {
      const access = Math.max(ROAD_START.x - x, x - this.terrain.airports[0].x, Math.abs(z - ROAD_START.z) - 12);
      d = Math.max(d, 128 - access);
      // Let inland shores recede before a fixed water level cuts a ridge or raises a deep valley.
      if (d < 96) {
        const ground = natural ?? this.terrain.sample(x, z);
        d = Math.max(d, (ground - this.level - 54) * 2, (this.terrain.airports[0].elevation - ground - 48) * 2);
      }
    }
    if (d >= 96) return d;
    if (this.kind !== 'ocean') d = Math.max(d, 75 - this.railDistance(x, z));
    for (const site of this.terrain.airports) {
      const dx = Math.max(0, Math.abs(x - site.x - site.terrainOffsetX) - site.halfWidth);
      const dz = Math.max(0, Math.abs(z - site.z + 400) - site.halfLength);
      if (dx < 400 && dz < 400) d = Math.max(d, 205 - Math.hypot(dx, dz) + this.noise.sample(x / 340, z / 340) * 68);
    }
    if (!corridor) return d;
    if (corridor.services.sites.length) d = Math.max(d, (20 - corridor.services.shoreClearance(x, z)) * 8);
    if (!corridor.edges.length) return d;
    const clearance = corridor.distance(x, z, 64) - corridor.roadHalfWidth;
    return Math.max(d, this.inland ? (44 - clearance) * 3 : (28 - clearance) * 6);
  }

  private ocean(x: number, z: number): number {
    const noise = this.noise;
    const reef = this.coverage === 100 ? -300 : 420 * (noise.fractal(x / 960, z / 960, 3) * .85
      + noise.sample(x / 165, z / 165) * .12 - this.islandThreshold);
    const beach = noise.sample(x / 185, z / 185) * 21 - this.tide;
    const peninsula = 132 + noise.sample(z / 590, 73) * 68 - Math.abs(x - 128 + noise.sample(z / 470, 19) * 42)
      - Math.max(0, z - 80, this.terrain.roadTerrain.course ? -z - 3200 : 0);
    const access = 236 + noise.sample(x / 450, 17) * 64 - Math.max(ROAD_START.x - x, x - this.terrain.airports[0].x, Math.abs(z - ROAD_START.z) - 28);
    const rail = 244 + noise.sample(z / 450, 17) * 40 - this.railDistance(x, z);
    return Math.max(reef, peninsula, access, rail) + beach;
  }

  private railDistance(x: number, z: number): number {
    const rail = railLocal(x, z), line = this.terrain.metroLine;
    let edge = Infinity;
    if (rail.x > line.railStart - 400) {
      const main = line.centerZ(rail.x);
      edge = Math.max(line.railStart - rail.x, main - rail.z - 60, rail.z - line.outerTrackZ(rail.x, main) - 90);
      if (rail.x >= line.airport.start - 400 && rail.x <= line.airport.join + 400) {
        edge = Math.min(edge, Math.max(line.airport.start - rail.x, rail.x - line.airport.join,
          line.centerZ(rail.x, 'airport') - rail.z, rail.z - line.centerZ(rail.x, 'airport', AIRPORT_PLATFORM_COUNT - 1)));
      }
    }
    return edge;
  }

  private river(x: number, z: number): number {
    const east = x > 8192 && this.terrain.roadTerrain.course;
    if (!this.reaches(x, x)) return 128;
    const along = east ? x - 9600 : z;
    const across = east ? z - east.center(x) : x;
    const n = this.noise;
    const sweep = Math.min(1, Math.abs(along + 420) / 2000);
    let axis = -245 + (110 + 320 * sweep) * n.sample(along / 1480, 13) + 64 * n.sample(along / 475, 17);
    if (!east) {
      const track = RAIL_ORIGIN.x + this.terrain.metroLine.centerZ(RAIL_ORIGIN.z - z);
      axis = Math.min(axis, Math.max(-970, track - 270));
    }
    const width = Math.max(50, 67 + this.coverage * 1.43 + this.tide * .52 + 39 * n.sample(along / 730, 41));
    const u = across - axis;
    const bank = Math.abs(u) - width + 12 * n.sample(across / 130, along / 158) + 3 * n.sample(across / 42, along / 55);
    // Elongated gravel bars divide the current into two channels in wider reaches.
    const bar = Math.min(32, 65 * n.sample(along / 540, 65) - 6 - this.tide) - Math.abs(u + 39 * n.sample(along / 340, 93));
    return Math.max(bank, Math.min(18, bar), east ? 8750 - x : -Infinity);
  }

  private lake(x: number, z: number): number {
    const east = x > 8192 && this.terrain.roadTerrain.course;
    const across = (east ? z - east.center(x) + 200 : x) + 265;
    const along = (east ? x - 9600 : z) + 535;
    const i = Math.round(across / 2520), j = Math.round(along / 2160);
    const dx = across - i * 2520, dz = along - j * 2160;
    if (Math.abs(dx) > 1190 || Math.abs(dz) > 1060) return 128;
    const n = this.noise, first = i === 0 && j === 0;
    const u = dx - (first ? 0 : 355 * n.sample(i + 17, j));
    const v = dz - (first ? 0 : 180 * n.sample(i, j + 91));
    const radius = 330 + 80 * n.sample(i + 86, j) + (this.coverage - 50) * 1.65 + this.tide;
    const bend = n.sample(x / 250, z / 265) * 55 + n.sample(x / 98, z / 125) * 16 + n.sample(x / 38, z / 43) * 4;
    const basin = Math.hypot(u + v * .23 * n.sample(i, j + 7), v * (.92 + .12 * n.sample(i + 54, j))) - radius + bend;
    const d = Math.max(basin, Math.abs(dx) - 1090, Math.abs(dz) - 960);
    return east ? Math.max(d, 8750 - x) : Math.max(d, this.terrain.roadTerrain.course ? x - 8000 : -Infinity);
  }

  private coast(x: number, z: number): number {
    const east = x > 8192 && this.terrain.roadTerrain.course;
    if (!east && (x > 440 || z > 150 && x >= -1580)) return 128;
    const u = east ? z - east.center(x) + 200 : x - 65;
    const v = east ? x - 9600 : z + 475;
    if (u > 370 || east && x < 8650) return 128;
    const bend = this.noise.sample(v / 300, 7) * 32 + this.noise.sample(x / 90, z / 90) * 13
      + this.noise.sample(x / 39, z / 39) * 4;
    let d = u + bend + this.noise.sample(v / 800, 3) * 31 - (this.coverage - 50) * 2.6 - this.tide;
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
