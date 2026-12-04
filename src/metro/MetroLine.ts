import { DEFAULT_METRO_LAYOUT, type MetroLayout } from './MetroConfig';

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
const TERRAIN_END_BLEND = 280;

export interface MetroStation {
  readonly id: number;
  readonly name: string;
  readonly x: number;
  readonly roadEnd: number;
}

export class MetroLine {
  readonly start = 830;
  readonly end: number;
  readonly tunnelStart: number;
  readonly tunnelEnd: number;
  readonly stations: readonly [MetroStation, MetroStation, MetroStation];
  readonly ramp: { start: number; end: number; z: number; halfWidth: number; highY: number; lowY: number };
  private readonly middle: number;

  constructor(readonly layout: MetroLayout = DEFAULT_METRO_LAYOUT) {
    const first = 956;
    this.middle = first + layout.firstGap;
    const last = this.middle + layout.secondGap;
    this.stations = [
      { id: 0, name: '山路口', x: first, roadEnd: 162 },
      { id: 1, name: '云海中央', x: this.middle, roadEnd: 151 },
      { id: 2, name: '机场西', x: last, roadEnd: 184 },
    ];
    this.end = last + 175;
    this.tunnelStart = this.middle - 265;
    this.tunnelEnd = this.middle + 265;
    const platform = this.platform(this.stations[1]);
    this.ramp = { start: this.middle + 3, end: this.middle + 33, z: platform.z, halfWidth: 1.6, highY: TUNNEL_ROOF, lowY: platform.y };
  }

  centerZ(x: number): number {
    const curveStart = this.middle + 380, curveEnd = this.stations[2].x - 130;
    return 173 + 22 * smooth((x - curveStart) / (curveEnd - curveStart));
  }

  railY(x: number): number {
    return .38 - 8.4 * smooth((x - (this.tunnelStart - 340)) / 320) * (1 - smooth((x - (this.tunnelEnd + 20)) / 370));
  }

  inTunnel(x: number): boolean { return x >= this.tunnelStart && x <= this.tunnelEnd; }

  grade(x: number): number {
    return (this.railY(x + .5) - this.railY(x - .5)) / Math.hypot(1, this.centerZ(x + .5) - this.centerZ(x - .5));
  }

  track(x: number) {
    const dz = this.centerZ(x + .5) - this.centerZ(x - .5);
    const dy = this.railY(x + .5) - this.railY(x - .5);
    return { x, y: this.railY(x), z: this.centerZ(x), heading: Math.atan2(1, -dz), pitch: Math.atan2(dy, Math.hypot(1, dz)) };
  }

  terrainHeight(x: number, z: number, elevation: number, ground: number): number {
    if (x < this.start - TERRAIN_END_BLEND || x > this.end + TERRAIN_END_BLEND || z < ROAD_EDGE || z > 1060) return ground;
    const edge = this.centerZ(x) + 12;
    const blendWidth = 140 + Math.min(680, Math.abs(ground - elevation));
    const endBlend = 1 - smooth(Math.max(this.start - x, x - this.end) / TERRAIN_END_BLEND);
    const sideBlend = 1 - smooth((z - edge) / blendWidth);
    const bench = elevation + (this.railY(x) - .65) * smooth((z - 145) / (edge - 24 - 145));
    let height = ground + (bench - ground) * endBlend * sideBlend;
    for (const station of this.stations) {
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
    return this.stations.some(station => z <= station.roadEnd && Math.abs(station.x - x) <= 6) ? .3 : undefined;
  }

  roofSurface(x: number, z: number): number | undefined {
    if (this.inTunnel(x) && Math.abs(z - this.centerZ(x)) <= TUNNEL_HALF_WIDTH && !this.inRampOpening(x, z)) return TUNNEL_ROOF;
  }

  platform(station: MetroStation) {
    return { y: this.railY(station.x) + PLATFORM_HEIGHT, z: this.centerZ(station.x) - PLATFORM_OFFSET };
  }

  inRampOpening(x: number, z: number): boolean {
    const { start, end, z: center, halfWidth } = this.ramp;
    return x > start && x < end && Math.abs(z - center) < halfWidth;
  }

  rampHeight(x: number): number {
    const { start, end, highY, lowY } = this.ramp;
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
    for (const station of this.stations) {
      const distance = Math.abs(x - station.x);
      if (distance > halfLength) continue;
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
    if (x >= this.start - 8 && x <= this.end + 8 && Math.abs(z - this.centerZ(x)) < 20) return true;
    return this.stations.some(station => Math.abs(x - station.x) <= 7 && z >= ROAD_EDGE && z <= this.platform(station).z + 3);
  }
}

export const stationPlatformLength = (trainLength: number): number => Math.max(102, trainLength + 24);
