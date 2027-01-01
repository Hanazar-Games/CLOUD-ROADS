import { AIRPORT_INTERCHANGE_EXTENT } from '../aviation/AirportInterchange';
import { stationStreetOffset, type MetroLine, type MetroStation } from '../metro/MetroLine';
import { railLocal, railWorld, RAIL_ORIGIN } from '../metro/RailFrame';
import type { RoadCorridor } from '../road/RoadCorridor';
import { addAccessMedian, approachGrade, distancesAlong, rampGround } from '../road/AccessInterchange';
import { roadFrame } from '../road/RoadFrame';
import { RoadIndex } from '../road/RoadIndex';
import type { RoadSample } from '../road/RoadSegment';
import { accessQuads } from '../road/SurfaceRibbon';
import type { ServiceArea } from '../service/ServicePlanner';
import type { ServiceAccessPoint, ServiceGround, ServicePoint } from '../service/ServiceTerrain';
import type { HeightFunction } from '../terrain/HeightFunction';
import type { TunnelSpan } from '../tunnel/TunnelDetector';

const WIDTH = 4;
const MAX_GRADE = .16;
const smooth = (t: number) => t * t * (3 - 2 * t);
const distance = (a: ServicePoint, b: ServicePoint) => Math.hypot(a.x - b.x, a.z - b.z);
const edges = (points: ServiceAccessPoint[]) => points.slice(1).map((b, i) => ({ a: points[i], b }));

function frontage(line: MetroLine, station: MetroStation, elevation: number) {
  const plan = line.hallPlan(station), center = line.centerZ(station.x);
  return [-1, 1].map(side => {
    const points: ServiceAccessPoint[] = [];
    for (let d = 6; d <= 70; d += 4) {
      const along = station.x + side * d;
      const t = Math.min(1, (d - 6) / 32);
      const shift = (line.centerZ(along) - center) * t * (2 - t);
      const taxi = 3 * smooth(Math.min(1, (d - 6) / 16, (70 - d) / 16));
      const halfWidth = WIDTH + taxi / 2;
      const p = railWorld(along, plan.path - 1.5 - halfWidth + shift);
      points.push({ ...p, y: elevation + plan.street, slopeX: 0, slopeZ: 0, halfWidth, taxi });
    }
    return points;
  });
}

function approach(sample: RoadSample, side: number, mainWidth: number, start: ServiceAccessPoint, end: ServicePoint,
  width: number, compact: boolean, blocked: (point: ServiceAccessPoint, joining: boolean) => boolean) {
  const length = distance(start, end), handle = compact ? Math.min(56, length * .32) : Math.min(130, length * .35);
  const tangentX = Math.cos(sample.heading) * side, tangentZ = Math.sin(sample.heading) * side;
  const count = Math.ceil(length / 6), points: ServiceAccessPoint[] = [];
  // Probe across the whole approach first, then fill every gap before computing grades.
  const stride = 16;
  for (let phase = 0; phase < stride; phase++) for (let i = phase; i <= count; i += stride) {
    const t = i / count, u = 1 - t, blend = smooth(t);
    const x = start.x + (end.x - start.x) * blend + 3 * t * u * handle * (u * tangentX - t);
    const z = start.z + (end.z - start.z) * blend + 3 * t * u * u * handle * tangentZ;
    const run = Math.min(Math.hypot(x - start.x, z - start.z), Math.hypot(x - end.x, z - end.z));
    const taper = smooth(Math.min(1, Math.max(0, (run - 18) / Math.min(112, length * .32))));
    const halfWidth = WIDTH + (width - WIDTH) * taper;
    const point = i ? { x, z, y: 0, slopeX: 0, slopeZ: 0, halfWidth, widening: width > WIDTH ? taper : undefined } : start;
    if (i < count && blocked(point, distance(point, sample.position) <= mainWidth + 14)) return;
    points[i] = point;
  }
  const lengths = distancesAlong(points);
  const total = lengths[count];
  for (const [i, p] of points.entries()) {
    const d = lengths[i], flat = Math.min(6, total * .1);
    const blend = approachGrade(Math.max(0, d - flat) / (total - flat));
    const bank = 1 - smooth(Math.max(0, Math.min(1, (d - flat) / 22)));
    p.slopeX = start.slopeX * bank;
    p.slopeZ = start.slopeZ * bank;
    p.y = start.y + (end.y - start.y) * blend + (p.x - start.x) * p.slopeX + (p.z - start.z) * p.slopeZ;
    if (i && Math.abs(p.y - points[i - 1].y) > (lengths[i] - lengths[i - 1]) * MAX_GRADE) return;
  }
  points[count].cutRadius = 22;
  return edges(points);
}

function stationCrossroad(sample: RoadSample, side: number, width: number, blocked: (p: ServiceAccessPoint, join: boolean) => boolean) {
  const { normal } = roadFrame(sample);
  const points: ServiceAccessPoint[] = [];
  for (const d of [-48, -40, -32, -26, -20, -14, -9, -4, 0, 4]) {
    const offset = side * (d === 0 ? 0 : d + Math.sign(d) * width);
    const dx = Math.cos(sample.heading) * offset, dz = Math.sin(sample.heading) * offset;
    const blend = smooth(Math.min(1, Math.max(0, (d + 26) / 17)));
    const slopeX = -normal.x / normal.y * blend, slopeZ = -normal.z / normal.y * blend;
    const p = { x: sample.position.x + dx, z: sample.position.z + dz, y: sample.position.y + dx * slopeX + dz * slopeZ,
      halfWidth: d <= -32 ? 10 : d === -26 ? 7 : d === 0 ? 6 : WIDTH, slopeX, slopeZ, merge: d >= -4 && d < 4 };
    const previous = points.at(-1);
    if (previous && Math.abs(p.y - previous.y) > MAX_GRADE * distance(p, previous) || blocked(p, d >= -9)) return;
    points.push(p);
  }
  const access = edges(points), rim = accessQuads(access, .3)[0];
  const accessWindows = [-1, 1].map(side => ({ start: sample.distance - 8, end: sample.distance + 8, side }));
  return { access, end: points.at(-1)!, accessWindows, cap: { a: rim.leftA, b: rim.rightA } };
}

function linkStreets(line: MetroLine, from: ServiceAccessPoint, to: ServiceAccessPoint) {
  const count = Math.ceil(Math.abs(to.z - from.z) / 6), points = [from];
  const offset = (p: ServicePoint) => RAIL_ORIGIN.x + line.centerZ(RAIL_ORIGIN.z - p.z) - p.x;
  const start = offset(from), end = offset(to);
  for (let i = 1; i < count; i++) {
    const t = i / count, z = from.z + (to.z - from.z) * t;
    const gap = stationStreetOffset(70 + Math.min(Math.abs(z - from.z), Math.abs(to.z - z)), t < .5 ? start : end);
    points.push({ x: RAIL_ORIGIN.x + line.centerZ(RAIL_ORIGIN.z - z) - gap, z,
      y: from.y + (to.y - from.y) * approachGrade(t), halfWidth: WIDTH, cutRadius: 22, slopeX: 0, slopeZ: 0 });
  }
  points.push(to);
  return edges(points);
}

export function stationRoads(height: HeightFunction, samples: readonly RoadSample[], tunnels: readonly TunnelSpan[],
  corridor: RoadCorridor, z: number): ServiceArea[] {
  const line = height.metroLine, elevation = height.airports[0].elevation, halfWidth = corridor.roadHalfWidth;
  const width = height.accessRoad.divided ? height.accessRoad.halfWidth : WIDTH;
  const along = RAIL_ORIGIN.z - z, sites: ServiceArea[] = [], occupied: RoadIndex[] = [];
  const stations = [...line.stationsIn(along - 2400, along + 2400)];
  if (!stations.length || !samples.length) return [];
  const streets = new Map<number, ServiceAccessPoint[][]>();
  const add = (station: MetroStation, sample: RoadSample, ground: ServiceGround,
    accessWindows: NonNullable<ServiceArea['accessWindows']>, crossroadSide?: number) => {
    const { access } = ground;
    const paths = streets.get(station.id)!;
    const endPoint = access.at(-1)!.b;
    for (const path of paths) access.push(...edges(path.at(-1) === endPoint ? [...path].reverse() : path));
    const court = line.stationForecourt(station);
    const apron = (across: number) => ({ ...railWorld(station.x, across), y: elevation + court.startY,
      slopeX: 0, slopeZ: 0, halfWidth: 6, cutRadius: 22, junction: true });
    access.push({ a: apron(court.startZ), b: apron(court.endZ + .5) });
    const start = Math.min(sample.distance - 16, ...accessWindows.map(w => w.start));
    const end = Math.max(sample.distance + 16, ...accessWindows.map(w => w.end));
    sites.push({ id: -5 - station.id, stationId: station.id, stationName: station.name, sample, start, end,
      accessWindows, crossroadSide, ground });
    occupied.push(new RoadIndex(access));
  };
  const blocked = (p: ServiceAccessPoint, joining = false, setback = 25) => {
    const extra = Math.max(0, (p.halfWidth ?? WIDTH) - WIDTH);
    if (!joining && corridor.distance(p.x, p.z, halfWidth + 6 + extra) < halfWidth + 6 + extra) return true;
    if (occupied.some(index => index.nearest(p.x, p.z, 12 + extra))) return true;
    if (corridor.services.overlapsFootprint({ minX: p.x, maxX: p.x, minZ: p.z, maxZ: p.z }, 8 + extra, -Infinity, Infinity)) return true;
    const local = railLocal(p.x, p.z), clearance = line.centerZ(local.x) - local.z;
    p.cutRadius = Math.max(22 + (p.widening ? p.halfWidth! : 0), Math.min(96, clearance - 14));
    if (line.inTunnel(local.x) && local.x > line.underpass.end) {
      const gap = Math.abs(local.x - line.nearestStation(local.x).x);
      if (gap > 67 && clearance < stationStreetOffset(gap) - 2) return true;
    }
    return clearance < setback + extra;
  };
  const available: { sample: RoadSample; index: number }[] = [];
  samples.forEach((s, i) => {
    if (s.distance % 12 >= 2.1 || s.distance <= AIRPORT_INTERCHANGE_EXTENT + 80 || i < 8 || i >= samples.length - 8
      || s.routeId && s.routeId !== 'back' || Math.abs(s.curvature) >= .008 || Math.abs(s.grade) >= .14) return;
    for (let j = i - 8; j <= i + 8; j++) {
      if (samples[j].routeId !== s.routeId || samples[j].opening !== undefined) return;
    }
    if (tunnels.some(t => t.start.routeId === s.routeId && s.distance > t.start.distance - 24 && s.distance < t.end.distance + 24)) return;
    available.push({ sample: s, index: i });
  });
  const section = (sample: RoadSample, index: number, extent: number) => {
    const nearby = (p: RoadSample) => p.routeId === sample.routeId && Math.abs(p.distance - sample.distance) <= extent;
    let first = index, last = index;
    while (first && nearby(samples[first - 1])) first--;
    while (last + 1 < samples.length && nearby(samples[last + 1])) last++;
    return samples.slice(first, last + 1);
  };
  for (const station of stations) {
    const paths = frontage(line, station, elevation);
    if (paths.some(path => path.some(p => blocked(p, false, 17)))) continue;
    streets.set(station.id, paths);
    const court = line.stationForecourt(station);
    const end = { ...railWorld(station.x, court.startZ), y: elevation + court.startY };
    const candidates = available.flatMap(({ sample, index }) => {
      const dx = end.x - sample.position.x, dz = end.z - sample.position.z;
      const length = Math.hypot(dx, dz), rise = Math.abs(end.y - sample.position.y);
      if (dx < halfWidth + 26 || length > 1850 || rise > length * .145) return [];
      const lateral = dx * Math.cos(sample.heading) + dz * Math.sin(sample.heading);
      if (Math.abs(lateral) < halfWidth + 16) return [];
      return [{ sample, index, side: Math.sign(lateral), score: length + rise * 3 + .35 * Math.abs(dz) }];
    }).sort((a, b) => a.score - b.score);
    for (const { sample, index, side } of candidates) {
      const nearby = section(sample, index, 12);
      if (nearby.some(p => p.junction || p.structure?.landmark || p.opening !== undefined)) continue;
      const junction = stationCrossroad(sample, side, halfWidth, blocked);
      if (!junction) continue;
      const start = junction.end;
      const feeder = approach(sample, side, halfWidth, start, end, width, true, blocked)
        ?? approach(sample, side, halfWidth, start, end, width, false, blocked);
      if (!feeder) continue;
      const windows = junction.accessWindows;
      const access = [...junction.access, ...feeder];
      const ground = rampGround(access.slice(0, access.length - Math.min(2, feeder.length)), nearby, halfWidth, windows);
      ground.access = access;
      if (width > WIDTH) addAccessMedian(ground, feeder.filter(e => e.a.widening === 1 && e.b.widening === 1), width);
      ground.elevated = false;
      ground.barriers.push(junction.cap);
      add(station, sample, ground, windows, side);
      break;
    }
  }
  // A station beside a long tunnel can share a neighbour's confirmed junction.
  for (const station of stations) {
    const paths = streets.get(station.id);
    if (!paths || sites.some(s => s.stationId === station.id)) continue;
    for (const direction of [-1, 1]) {
      const id = station.id + direction;
      const host = sites.find(s => s.stationId === id && s.accessWindows?.length);
      if (!host || Math.abs(line.stationX(id) - station.x) > 1800) continue;
      const from = streets.get(id)![direction < 0 ? 1 : 0].at(-1)!;
      const to = paths[direction < 0 ? 0 : 1].at(-1)!;
      const access = linkStreets(line, from, to);
      if (access.some(({ a, b }) => Math.abs(a.y - b.y) > distance(a, b) * MAX_GRADE || distance(a, from) > 14 && blocked(a))) continue;
      const barriers = accessQuads(access, .3).slice(1, -2).flatMap(q => [{ a: q.leftA, b: q.leftB }, { a: q.rightA, b: q.rightB }]);
      add(station, host.sample, { pads: [], access, barriers, elevated: false }, []);
      break;
    }
  }
  return sites;
}
