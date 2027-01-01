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
  private readonly allowChannel: boolean;
  private readonly islandThreshold: number;
  private readonly islandDensity: number;
  private readonly shoreReach: number;
  private readonly bends = new Map<number, number>();
  private readonly basins = new Map<string, { x: number; z: number }>();

  constructor(private readonly terrain: HeightFunction, readonly kind: Exclude<WorldOptions['water'], 'off'> | 'ocean', options: Readonly<WorldOptions>) {
    this.noise = new Noise(hashSeed(terrain.seed + ':water'));
    this.level = terrain.airports[0].elevation + options.waterLevel;
    this.coverage = options.waterCoverage;
    this.islandDensity = options.mountainDensity;
    // Approximate the quantiles of the combined reef and beach noise at mean tide.
    const t = this.coverage / 50 - 1;
    this.islandThreshold = .267 * t / Math.sqrt(1 - .63 * t * t);
    const base = terrain.airports[0].elevation;
    this.shoreReach = kind === 'ocean' && options.mountainHeight === 'range'
      ? Math.max(96, ...terrain.airports.map(site => 16 + Math.abs(site.elevation - base))) : 96;
    this.tide = (options.waterLevel + 4) * 2.5;
    // Leave room for the lower rail girders, the sloping bank and the submerged channel.
    this.allowChannel = kind === 'ocean' && options.mountainHeight === 'natural' && options.waterLevel <= -4
      && options.landmarkClearance + options.waterLevel >= 36;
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
    }
    if (d < 96 && this.kind !== 'ocean') {
      const relief = (natural ?? this.terrain.sample(x, z)) - this.level;
      // Terraces have broad, level shelves. On hills, taper to untouched ground within 38 m of the waterline.
      d = Math.max(d, this.terrain.terrain === 'terraces' ? (relief - 28) * 5 : (relief - 14) * 4);
      if (this.inland) {
        // Keep depth in the channel, then blend back to deep gullies over a longer slope.
        const hollow = -relief - 24;
        d = Math.max(d, Math.min(hollow * 4, hollow + 12));
      }
    }
    const channel = this.allowChannel && this.terrain.metroLine.sharedBridge;
    let belowBridge = false;
    if (channel) {
      const along = Math.abs(RAIL_ORIGIN.z - z - (channel.start + channel.end) / 2);
      const tower = (channel.end - channel.start) / 4;
      const across = Math.abs(x - RAIL_ORIGIN.x - channel.z);
      // A coarse tile can join a 32 m interior cell to a boundary vertex over 70 m away.
      const shelf = Math.max(0, Math.min(1, (tower + 240 - along) / 160, (800 - across) / 160));
      d -= Math.min(80, Math.max(0, d) * (80 / 96)) * shelf;
      // Reserve open water in the middle and a dry footing at each tower.
      const run = Math.min(tower - 42, Math.max(176, channel.depth + 96));
      // In open ocean the outlet must reach past the rail embankment even at low tide.
      const outlet = 460 - (this.coverage === 100 ? this.tide : 0);
      if (along < tower && across < outlet + 40 + run) {
        const bank = along - tower + run + this.noise.sample(x / 190, z / 230) * 10;
        const end = across - outlet + this.noise.sample(x / 240, z / 156) * 40;
        const bend = Math.max(0, 1 - Math.abs(bank - end) / 96);
        const shore = Math.max(bank, end) + 24 * bend * bend;
        // The first 80 m are shallow. Blend back to the original ground 16 m before the tower.
        d = Math.min(d, shore < 0 ? shore : shore <= 80 ? shore / 5 : 16 + (shore - 80) * 80 / (run - 96));
        belowBridge = true;
      }
    }
    if (d >= this.shoreReach) return d;
    if (this.kind !== 'ocean') d = Math.max(d, 75 - this.railDistance(x, z));
    for (const site of this.terrain.airports) {
      const dx = Math.max(0, Math.abs(x - site.x - site.terrainOffsetX) - site.halfWidth);
      const dz = Math.max(0, Math.abs(z - site.z + 400) - site.halfLength);
      // Extend the bank outside remote airfields, leaving their full footprints level.
      if (this.shoreReach > 96 && site.id !== 'coast') d = Math.max(d, this.shoreReach - Math.hypot(dx, dz) * 1.25);
      if (dx < 400 && dz < 400) d = Math.max(d, 205 - Math.hypot(dx, dz) + this.noise.sample(x / 340, z / 340) * 68);
    }
    if (!corridor) return d;
    if (corridor.services.sites.length) d = Math.max(d, (20 - corridor.services.shoreClearance(x, z)) * 8);
    if (!corridor.edges.length) return d;
    const distance = corridor.shoreDistance(x, z, belowBridge, this.level);
    if (distance >= 64) return d;
    const clearance = distance - corridor.roadHalfWidth;
    const bank = this.inland ? (44 - clearance) * 3 : (28 - clearance) * 6;
    // Reach the full 18 m bed depth before the road drops out of the tile query.
    return Math.max(d, bank - .5 * Math.max(0, distance - 48) ** 2);
  }

  private ocean(x: number, z: number): number {
    const noise = this.noise;
    const sx = 128 + (x - 128) * this.islandDensity, sz = 128 + (z - 128) * this.islandDensity;
    const reef = this.coverage === 100 ? -300 : 420 * (noise.fractal((sx - 64) / 480, (sz - 64) / 480, 3) * .85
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
    if (rail.x > line.openStart - 400) {
      const main = line.centerZ(rail.x);
      edge = Math.max(line.openStart - rail.x, main - rail.z - 60, rail.z - line.outerTrackZ(rail.x, main) - 90);
      // Extend the dry bank one terrain cell diagonal beyond each branch's graded apron.
      const clearance = 96 - 75 + 4 * Math.SQRT2;
      if (this.kind !== 'ocean' && !line.geometry.mainOnly && line.geometry.yardOffset + 17 + clearance > 90
        && rail.x >= line.yardStart - 400 && rail.x <= line.turnout + 400) {
        const yard = Math.max(line.yardStart - rail.x, rail.x - line.turnout, Math.abs(rail.z - line.centerZ(rail.x, 'yard')));
        edge = Math.min(edge, yard - 17 - clearance);
      }
      if (rail.x >= line.airport.start - 400 && rail.x <= line.airport.join + 400) {
        const margin = this.kind === 'ocean' ? 0 : 12 + clearance;
        edge = Math.min(edge, Math.max(line.airport.start - rail.x, rail.x - line.airport.join,
          line.centerZ(rail.x, 'airport') - rail.z, rail.z - line.centerZ(rail.x, 'airport', AIRPORT_PLATFORM_COUNT - 1)) - margin);
      }
    }
    const link = line.link.nearby(rail.x, rail.z, 400);
    if (link) {
      const dy = this.level - this.terrain.airports[0].elevation - link.y;
      const side = Math.hypot(rail.x - link.x, rail.z - link.z);
      edge = Math.min(edge, side - 35 + Math.max(0, dy - 8, -dy - 3) * 55);
    }
    return edge;
  }

  private riverAxis(along: number): number {
    const sweep = Math.min(1, Math.abs(along + 420) / 2000);
    return -245 + (110 + 320 * sweep) * this.noise.sample(along / 1480, 13) + 64 * this.noise.sample(along / 475, 17);
  }

  // Search across the valley for a low, gently sloping bed independent of tile order and road streaming.
  private valleyOffset(z: number): number {
    const cached = this.bends.get(z);
    if (cached !== undefined) return cached;
    const axis = this.riverAxis(z);
    const delta = (dx: number) => Math.abs(this.terrain.roadTerrain.sample(axis + dx, z) - this.level);
    let best = Infinity, shift = 0, left = delta(-288), center = delta(-240);
    for (let dx = -240; dx <= 240; dx += 48) {
      const right = delta(dx + 48);
      const cost = center + (left + right) * .5 + Math.abs(dx) * .045;
      if (cost < best) { best = cost; shift = dx; }
      left = center; center = right;
    }
    if (this.bends.size >= 512) this.bends.delete(this.bends.keys().next().value!);
    this.bends.set(z, shift);
    return shift;
  }

  private river(x: number, z: number): number {
    const east = x > 8192 && this.terrain.roadTerrain.course;
    if (!this.reaches(x, x)) return 128;
    const along = east ? x - 9600 : z;
    const across = east ? z - east.center(x) : x;
    const n = this.noise;
    let axis = this.riverAxis(along);
    if (!east) {
      const base = Math.round(z / 256) * 256, t = (z - base) / 256;
      axis += this.valleyOffset(base - 256) * .5 * (.5 - t) ** 2 + this.valleyOffset(base) * (.75 - t * t)
        + this.valleyOffset(base + 256) * .5 * (.5 + t) ** 2;
      const track = RAIL_ORIGIN.x + this.terrain.metroLine.centerZ(RAIL_ORIGIN.z - z);
      axis = Math.max(-970, Math.min(320, axis, track - 270));
    }
    const width = Math.max(50, 67 + this.coverage * 1.43 + this.tide * .52 + 39 * n.sample(along / 730, 41));
    const u = across - axis;
    const bank = Math.abs(u) - width + 12 * n.sample(across / 130, along / 158) + 3 * n.sample(across / 42, along / 55);
    // Elongated gravel bars divide the current into two channels in wider reaches.
    const bar = Math.min(32, 65 * n.sample(along / 540, 65) - 6 - this.tide) - Math.abs(u + 39 * n.sample(along / 340, 93));
    return Math.max(bank, Math.min(18, bar), east ? 8750 - x : -Infinity);
  }

  private basin(i: number, j: number) {
    const key = `${i},${j}`;
    const cached = this.basins.get(key);
    if (cached) return cached;
    const u = 355 * this.noise.sample(i + 17, j), v = 180 * this.noise.sample(i, j + 91);
    let best = Infinity, center = { x: u, z: v };
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const x = u + a * 172, z = v + b * 155;
      const delta = this.terrain.roadTerrain.sample(i * 2520 - 265 + x, j * 2160 - 535 + z) - this.level;
      const cost = Math.abs(delta) + (a * a + b * b) * 1.5;
      if (cost < best) { best = cost; center = { x, z }; }
    }
    if (this.basins.size >= 256) this.basins.delete(this.basins.keys().next().value!);
    this.basins.set(key, center);
    return center;
  }

  private lake(x: number, z: number): number {
    const east = x > 8192 && this.terrain.roadTerrain.course;
    const across = (east ? z - east.center(x) + 200 : x) + 265;
    const along = (east ? x - 9600 : z) + 535;
    const i = Math.round(across / 2520), j = Math.round(along / 2160);
    const dx = across - i * 2520, dz = along - j * 2160;
    if (Math.abs(dx) > 1190 || Math.abs(dz) > 1060) return 128;
    const n = this.noise, first = i === 0 && j === 0;
    const center = first || east ? undefined : this.basin(i, j);
    const u = dx - (first ? 0 : center?.x ?? 355 * n.sample(i + 17, j));
    const v = dz - (first ? 0 : center?.z ?? 180 * n.sample(i, j + 91));
    const radius = 330 + 80 * n.sample(i + 86, j) + (this.coverage - 50) * 1.65 + this.tide + (center ? this.coverage * 2.85 : 0);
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

  constrain(point: { x: number; y?: number; z: number }, previousX: number, previousZ: number, corridor: RoadCorridor): boolean {
    const distance = this.distance(point.x, point.z, corridor);
    if (distance >= -1.8 || distance >= this.distance(previousX, previousZ, corridor)) return false;
    const bridge = this.allowChannel && this.terrain.metroLine.sharedBridge;
    if (bridge && point.y !== undefined && point.y > this.level + 2) {
      const rail = railLocal(point.x, point.z);
      if (rail.x >= bridge.start && rail.x <= bridge.end) {
        if (point.y >= this.terrain.mainRoad.firstBridge!.position.y - .5 && Math.abs(rail.z - bridge.z) <= corridor.roadHalfWidth + 1) return false;
        const { point: track, center, width } = this.terrain.metroLine.bridgeSection(rail.x);
        if (point.y >= this.terrain.airports[0].elevation + track.y - 1 && Math.abs(rail.z - track.z - center) <= width / 2) return false;
      }
    }
    point.x = previousX; point.z = previousZ;
    return true;
  }

  bed(distance: number, ground: number, natural = ground): number {
    if (distance >= this.shoreReach) return ground;
    if (distance <= 0) return this.level + Math.max(-18, distance * .14);
    if (this.shoreReach > 96 && distance > 16) {
      // Keep local relief at the start airport. Only the excess needs a longer bank.
      const t = (distance - 16) / (this.shoreReach - 16), base = this.terrain.airports[0].elevation;
      const excess = ground - Math.max(base - 16, Math.min(base + 16, ground));
      ground -= excess * (1 - t * t * (3 - 2 * t));
      if (distance >= 96) return ground;
    }
    const beach = this.level + distance * .105;
    if (distance <= 16) return beach;
    const t = (distance - 16) / 80;
    const bank = this.inland ? Math.min(beach, natural + 30) : beach;
    return bank + (ground - bank) * t * t * (3 - 2 * t);
  }
}
