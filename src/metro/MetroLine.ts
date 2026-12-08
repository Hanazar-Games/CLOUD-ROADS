import { DEFAULT_METRO_LAYOUT, DEFAULT_RAIL_GEOMETRY, type MetroLayout, type RailDeparture, type RailRoute } from './MetroConfig';
import { HUB_LAYOUT } from '../aviation/airport-layout.js';

const smooth = (t: number) => {
  const n = Math.min(1, Math.max(0, t));
  return n * n * (3 - 2 * n);
};

export const TUNNEL_HALF_WIDTH = 12.3;
export const TUNNEL_ROOF = .345;
export const ROAD_EDGE = 138;
export const PLATFORM_HEIGHT = 1.04;
export const PLATFORM_OFFSET = 4.05;
export const PLATFORM_WIDTH = 4.8;
const TERRAIN_START_BLEND = 280;
export const PARALLEL_TRACK_SPACING = 5.4;
export const SIDING_HALF_LENGTH = 195;
export const AIRPORT_PLATFORM_COUNT = 10;
export const AIRPORT_PLATFORM_SPACING = 9;
export const AIRPORT_RAIL_OFFSET = 348;

export interface MetroStation {
  readonly id: number;
  readonly name: string;
  readonly x: number;
  readonly roadEnd: number;
}

export class MetroLine {
  readonly start = 830;
  readonly railStart = -1300;
  readonly yardStart = 480;
  readonly yardSpawn = 625;
  readonly turnout = 885;
  readonly parallelStart = this.turnout + 8;
  readonly yardSpeed = 25;
  readonly airport = Object.freeze({ start: -120, platformStart: HUB_LAYOUT.worldX - 1080,
    platformEnd: HUB_LAYOUT.worldX - 620, join: HUB_LAYOUT.worldX - 110,
    tunnelStart: HUB_LAYOUT.worldX - 300, tunnelEnd: HUB_LAYOUT.worldX + HUB_LAYOUT.eastRunwayX + 185 });
  readonly firstSectionEnd: number;
  readonly tunnelStart: number;
  readonly tunnelEnd: number;
  readonly stations: readonly [MetroStation, MetroStation, MetroStation];
  readonly ramp: { start: number; end: number; z: number; halfWidth: number; highY: number; lowY: number };
  private readonly first = 956;
  private readonly middle: number;
  private readonly interval: number;
  readonly geometry;
  readonly tunnelDepth: number;
  private readonly exitRun: number;
  private readonly curveOffset: number;

  constructor(readonly layout: MetroLayout = DEFAULT_METRO_LAYOUT) {
    this.geometry = layout.track ?? DEFAULT_RAIL_GEOMETRY;
    this.trackCount = this.geometry.tracks ?? DEFAULT_RAIL_GEOMETRY.tracks;
    this.interval = layout.firstGap + layout.secondGap;
    this.middle = this.first + layout.firstGap;
    const last = this.middle + layout.secondGap;
    const half = this.geometry.tunnelLength / 2;
    const curveRun = layout.secondGap - 510;
    this.curveOffset = Math.min(this.geometry.curve, curveRun ** 2 / (6 * this.geometry.radius));
    this.exitRun = Math.min(370, layout.secondGap - half - 150);
    this.tunnelDepth = Math.min(this.geometry.depth, this.geometry.grade / 150 * Math.min(320, this.exitRun));
    this.stations = [this.createStation(0), this.createStation(1), this.createStation(2)];
    this.firstSectionEnd = last + 175;
    this.tunnelStart = this.middle - half;
    this.tunnelEnd = this.middle + half;
    this.ramp = this.stationRamp(this.stations[1]);
  }

  readonly trackCount: number;
  get extraWidth(): number { return (Math.max(2, this.trackCount) - 1) * this.geometry.separation; }

  stationX(id: number): number {
    return this.first + Math.floor(id / 2) * this.interval + (id % 2 ? this.layout.firstGap : 0);
  }

  private createStation(id: number): MetroStation {
    return { id, name: `云海${String(id + 1).padStart(3, '0')}`, x: this.stationX(id),
      roadEnd: (id % 2 ? 151 : 162) + (id >= 2 ? this.curveOffset : 0) };
  }

  stationAt(id: number): MetroStation {
    return this.stations[id] ?? this.createStation(id);
  }

  private previousStationId(x: number): number {
    const fromStart = x - this.first, cycle = Math.floor(fromStart / this.interval);
    return cycle * 2 + Number(fromStart - cycle * this.interval >= this.layout.firstGap);
  }

  nearestStationId(x: number): number {
    const id = this.previousStationId(x);
    if (id < 0) return 0;
    return x - this.stationX(id) <= this.stationX(id + 1) - x ? id : id + 1;
  }

  nearestStation(x: number): MetroStation { return this.stationAt(this.nearestStationId(x)); }

  nextStation(x: number, direction: 1 | -1): MetroStation | undefined {
    const edge = x + direction * 4;
    let id = this.previousStationId(edge);
    if (direction > 0) id = Math.max(0, id + 1);
    else if (this.stationX(id) >= edge) id--;
    return id >= 0 ? this.stationAt(id) : undefined;
  }

  *stationsIn(minX: number, maxX: number): Iterable<MetroStation> {
    for (let id = Math.max(0, this.previousStationId(minX)); this.stationX(id) <= maxX; id++) {
      if (this.stationX(id) >= minX) yield this.stationAt(id);
    }
  }

  stationRamp(station: MetroStation) {
    const platform = this.platform(station);
    return { start: station.x + 3, end: station.x + 33, z: platform.z, halfWidth: 1.6, highY: TUNNEL_ROOF, lowY: platform.y };
  }

  rampAt(x: number) {
    const id = this.nearestStationId(x);
    if (!this.inTunnel(this.stationX(id)) || x <= this.stationX(id) + 3 || x >= this.stationX(id) + 33) return;
    return id === 1 ? this.ramp : this.stationRamp(this.stationAt(id));
  }

  private nearestTunnelOffset(x: number): number {
    return Math.max(0, Math.round((x - this.middle) / this.interval)) * this.interval;
  }

  tunnelOverlaps(minX: number, maxX: number): boolean {
    if (maxX >= this.airport.tunnelStart && minX <= this.airport.tunnelEnd) return true;
    const offset = this.nearestTunnelOffset((minX + maxX) / 2);
    return maxX >= this.tunnelStart + offset && minX <= this.tunnelEnd + offset;
  }

  tunnelApproach(x: number, direction: 1 | -1): number {
    const portal = direction > 0 ? this.tunnelStart : this.tunnelEnd;
    const cycle = direction > 0 ? Math.max(0, Math.ceil((x - portal) / this.interval)) : Math.floor((x - portal) / this.interval);
    const repeated = cycle < 0 ? Infinity : ((portal + cycle * this.interval) - x) * direction;
    const airport = ((direction > 0 ? this.airport.tunnelStart : this.airport.tunnelEnd) - x) * direction;
    return airport >= 0 ? Math.min(repeated, airport) : repeated;
  }

  centerZ(x: number, route: RailRoute = 'main', lane = 0): number {
    const curveStart = this.middle + 380, curveEnd = this.stations[2].x - 130;
    const yard = route === 'yard' ? this.geometry.yardOffset * (1 - smooth((x - (this.turnout - 204)) / 204)) : 0;
    const siding = route === 'main' && lane > 0 && this.trackCount === 1
      ? smooth((x - this.parallelStart) / 54) * (1 - smooth((Math.abs(x - this.stationX(this.nearestStationId(x))) - 106) / (SIDING_HALF_LENGTH - 106))) : 1;
    const initial = this.curveOffset * smooth((x - curveStart) / (curveEnd - curveStart));
    const cycle = Math.max(0, Math.floor((x - this.middle) / this.interval));
    const start = Math.max(curveStart + cycle * this.interval, this.airport.tunnelEnd + 400);
    const end = curveEnd + cycle * this.interval;
    const sweep = cycle && x > start && x < end
      ? Math.min(this.geometry.curve, (end - start) ** 2 / (2 * Math.PI ** 2 * this.geometry.radius)) * Math.sin(Math.PI * (x - start) / (end - start)) ** 2
      : 0;
    const branch = route === 'airport' ? (AIRPORT_RAIL_OFFSET + lane * AIRPORT_PLATFORM_SPACING)
      * (1 - smooth((x - this.airport.platformEnd) / (this.airport.join - this.airport.platformEnd))) : lane * this.geometry.separation * siding;
    return 173 + initial + sweep + yard + branch;
  }

  railY(x: number, route: RailRoute = 'main'): number {
    const { tunnelStart, tunnelEnd, platformEnd, join } = this.airport;
    const airportDepth = this.tunnelDepth * smooth((x - (tunnelStart - 345)) / 325)
      * (1 - smooth((x - tunnelEnd - 15) / 350));
    const repeated = x - this.nearestTunnelOffset(x);
    const sectionDepth = this.tunnelDepth * smooth((repeated - (this.tunnelStart - 340)) / 320) * (1 - smooth((repeated - (this.tunnelEnd + 20)) / this.exitRun));
    const accessRamp = route === 'airport' ? smooth((x - platformEnd) / (join - platformEnd)) : 1;
    return .38 - Math.max(airportDepth, sectionDepth) * accessRamp;
  }

  inTunnel(x: number): boolean { return this.tunnelOverlaps(x, x); }

  grade(x: number, route: RailRoute = 'main', lane = 0): number {
    return (this.railY(x + .5, route) - this.railY(x - .5, route)) / Math.hypot(1, this.centerZ(x + .5, route, lane) - this.centerZ(x - .5, route, lane));
  }

  track(x: number, route: RailRoute = 'main', lane = 0) {
    const dz = this.centerZ(x + .5, route, lane) - this.centerZ(x - .5, route, lane);
    const dy = this.railY(x + .5, route) - this.railY(x - .5, route);
    return { x, y: this.railY(x, route), z: this.centerZ(x, route, lane), heading: Math.atan2(1, -dz), pitch: Math.atan2(dy, Math.hypot(1, dz)) };
  }

  curvature(x: number, route: RailRoute, lane: number): number {
    const step = 2.5, left = this.centerZ(x - step, route, lane), center = this.centerZ(x, route, lane), right = this.centerZ(x + step, route, lane);
    return (right + left - 2 * center) / (step * step * (1 + ((right - left) / (2 * step)) ** 2) ** 1.5);
  }

  departure(place: RailDeparture, station = this.stations[0], direction: 1 | -1 = 1, lane = 0, length = 0) {
    if (place === 'airport') {
      const stop = this.airport.platformEnd - 26, x = stop - length / 2;
      return { x, y: .35, z: this.centerZ(stop, 'airport', lane) - 4.45, route: 'airport' as const, heading: Math.PI, direction, accessX: stop };
    }
    if (place === 'station') return { x: station.x, y: .3, z: station.roadEnd - 3, route: 'main' as const, heading: Math.PI,
      direction, accessX: station.x };
    const x = place === 'yard' ? Math.max(this.yardSpawn, this.yardStart + length / 2 + 3)
      : station.x + (station.id % 2 ? this.geometry.tunnelLength / 2 + this.exitRun + 45 : 166);
    const route = place === 'yard' ? 'yard' as const : 'main' as const;
    const track = this.track(x, route);
    return { x, y: place === 'yard' ? .22 : track.y - .65, z: (place === 'yard' ? this.centerZ(this.yardSpawn, route) : track.z) - 8,
      route, heading: Math.PI, direction, accessX: place === 'yard' ? this.yardSpawn : x };
  }

  terrainHeight(x: number, z: number, elevation: number, ground: number): number {
    if (x < this.railStart - 280 || z < ROAD_EDGE || z > 1260) return ground;
    const nearEdge = this.centerZ(x) + 12, edge = nearEdge + this.extraWidth;
    const blendWidth = 140 + Math.min(680, Math.abs(ground - elevation));
    const endBlend = 1 - smooth((this.railStart - x) / TERRAIN_START_BLEND);
    const sideBlend = 1 - smooth((z - edge) / blendWidth);
    const bench = elevation + (this.railY(x) - .65) * smooth((z - 145) / (nearEdge - 24 - 145));
    const yardZ = this.centerZ(x, 'yard');
    const yardWeight = x <= this.turnout + 230
      ? (1 - smooth(Math.max(this.yardStart - x, x - this.turnout) / 230)) * (1 - smooth((Math.abs(z - yardZ) - 17) / blendWidth)) : 0;
    const weight = Math.max(endBlend * sideBlend, yardWeight * smooth((z - 150) / 18));
    let height = ground + (bench - ground) * weight;
    if (x >= this.airport.start - 130 && x <= this.airport.join) {
      const left = this.centerZ(x, 'airport'), right = this.centerZ(x, 'airport', AIRPORT_PLATFORM_COUNT - 1);
      const edge = Math.max(left - z - 12, z - right - 12);
      if (edge < 120) {
        const strength = (1 - smooth(edge / 120)) * smooth((x - this.airport.start + 130) / 130);
        height += (elevation + this.railY(x, 'airport') - .65 - height) * strength;
      }
    }
    const stationId = this.nearestStationId(x);
    if (Math.abs(x - this.stationX(stationId)) <= 16) {
      const station = this.stationAt(stationId);
      const reach = Math.max(Math.abs(x - station.x) - 7, ROAD_EDGE - z, z - station.roadEnd);
      if (reach < 9) height += (elevation - height) * (1 - smooth(reach / 9));
      if (Math.abs(x - station.x) < 5 && z > station.roadEnd) {
        const access = this.stationAccess(station);
        if (z <= access.endZ + 1) height -= Math.max(0, height - elevation - access.startY + .12)
          * (1 - smooth((Math.abs(x - station.x) - access.halfWidth) / 2)) * (1 - smooth(z - access.endZ));
      }
    }
    return height;
  }

  roadSurface(x: number, z: number): number | undefined {
    if (z < ROAD_EDGE) return;
    if (x >= this.yardStart + 10 && x <= this.yardSpawn + 49 && z <= this.centerZ(this.yardSpawn, 'yard') - 5
      && z >= this.centerZ(this.yardSpawn, 'yard') - 18) return .22;
    if (x >= this.airport.platformStart && x <= this.airport.platformEnd + 14
      && z >= this.centerZ(this.airport.platformEnd, 'airport') - 8
      && z <= this.centerZ(this.airport.platformEnd, 'airport', AIRPORT_PLATFORM_COUNT - 1) + 4) return .35;
    const station = this.nearestStation(x);
    return z <= station.roadEnd && Math.abs(station.x - x) <= 6 ? .3 : undefined;
  }

  roofSurface(x: number, z: number): number | undefined {
    if (!this.inTunnel(x)) return;
    const relative = z - this.centerZ(x);
    if (relative >= -TUNNEL_HALF_WIDTH && relative <= TUNNEL_HALF_WIDTH + this.extraWidth && !this.inRampOpening(x, z)) return TUNNEL_ROOF;
  }

  platform(station: MetroStation) {
    return { y: this.railY(station.x) + PLATFORM_HEIGHT, z: this.centerZ(station.x) - PLATFORM_OFFSET };
  }

  inRampOpening(x: number, z: number): boolean {
    const ramp = this.rampAt(x);
    return !!ramp && Math.abs(z - ramp.z) < ramp.halfWidth;
  }

  rampHeight(x: number, { start, end, highY, lowY } = this.rampAt(x) ?? this.ramp): number {
    return lowY + (highY - lowY) * (x - start) / (end - start);
  }

  stationAccess(station: MetroStation) {
    const underground = this.inTunnel(station.x);
    const platform = this.platform(station);
    return { startZ: station.roadEnd - 3, endZ: platform.z, halfWidth: 3, startY: .3, endY: underground ? TUNNEL_ROOF : platform.y };
  }

  pedestrianSurface(x: number, z: number, trainLength: number, ceiling: number): number | undefined {
    let highest = -Infinity;
    const offer = (y: number) => { if (y <= ceiling && y > highest) highest = y; };
    if (this.inRampOpening(x, z)) offer(this.rampHeight(x));
    const halfLength = stationPlatformLength(trainLength) / 2;
    const id = this.nearestStationId(x), distance = Math.abs(x - this.stationX(id));
    if (distance <= halfLength) {
      const station = this.stationAt(id);
      const platform = this.platform(station);
      if (Math.abs(z - platform.z) <= PLATFORM_WIDTH / 2) offer(platform.y);
      const access = this.stationAccess(station);
      if (distance <= access.halfWidth && z >= access.startZ && z <= access.endZ) {
        offer(access.startY + (access.endY - access.startY) * (z - access.startZ) / (access.endZ - access.startZ));
      }
    }
    return highest === -Infinity ? undefined : highest;
  }

  clearsVegetation(x: number, z: number): boolean {
    const side = z - this.centerZ(x);
    if (x >= this.railStart - 8 && side > -20 && side < 20 + this.extraWidth) return true;
    if (x >= this.airport.start - 8 && x <= this.airport.join && z >= this.centerZ(x, 'airport') - 13
      && z <= this.centerZ(x, 'airport', AIRPORT_PLATFORM_COUNT - 1) + 13) return true;
    if (x >= this.yardStart - 12 && x <= this.turnout && Math.abs(z - this.centerZ(x, 'yard')) < 29) return true;
    const id = this.nearestStationId(x);
    return Math.abs(x - this.stationX(id)) <= 7 && z >= ROAD_EDGE && z <= this.centerZ(x) - PLATFORM_OFFSET + 3;
  }
}

export const stationPlatformLength = (trainLength: number): number => Math.min(440, Math.max(102, trainLength + 24));
