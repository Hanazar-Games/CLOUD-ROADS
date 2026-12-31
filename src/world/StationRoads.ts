import { stationStreetOffset, type MetroLine, type MetroStation } from '../metro/MetroLine';
import { railLocal, railWorld, RAIL_ORIGIN } from '../metro/RailFrame';
import type { RoadCorridor } from '../road/RoadCorridor';
import { accessInterchange, approachGrade } from '../road/AccessInterchange';
import { exposedBarriers, roadBarrierQuads } from '../road/RampBarrier';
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

function approach(sample: RoadSample, side: number, halfWidth: number, end: ServicePoint,
  compact: boolean, blocked: (point: ServiceAccessPoint, joining: boolean) => boolean) {
  const { right, normal } = roadFrame(sample), offset = side * (halfWidth - 2.45);
  const start = { x: sample.position.x + right.x * offset, y: sample.position.y + right.y * offset,
    z: sample.position.z + right.z * offset };
  const length = distance(start, end), handle = compact ? Math.min(56, length * .32) : Math.min(130, length * .35);
  const sin = Math.sin(sample.heading), cos = Math.cos(sample.heading);
  const direction = Math.sign((end.x - start.x) * sin - (end.z - start.z) * cos) || 1;
  const tangentX = .56 * right.x * side + .83 * direction * sin;
  const tangentZ = .56 * right.z * side - .83 * direction * cos;
  const count = Math.ceil(length / 6), points: ServiceAccessPoint[] = [];
  const slopeX = -normal.x / normal.y, slopeZ = -normal.z / normal.y;
  // Probe across the whole approach first, then fill every gap before computing grades.
  const stride = 16;
  for (let phase = 0; phase < stride; phase++) for (let i = phase; i <= count; i += stride) {
    const t = i / count, u = 1 - t, blend = smooth(t);
    const x = start.x + (end.x - start.x) * blend + 3 * t * u * handle * (u * tangentX - t);
    const z = start.z + (end.z - start.z) * blend + 3 * t * u * u * handle * tangentZ;
    const point = { x, z, y: 0, slopeX: 0, slopeZ: 0, halfWidth: WIDTH };
    if (i < count && blocked(point, distance(point, sample.position) <= halfWidth + 14)) return;
    points[i] = point;
  }
  const lengths = [0];
  for (let i = 1; i <= count; i++) lengths.push(lengths[i - 1] + distance(points[i - 1], points[i]));
  const total = lengths[count];
  for (const [i, p] of points.entries()) {
    const d = lengths[i], flat = Math.min(12, total * .18);
    const blend = approachGrade(Math.max(0, d - flat) / (total - flat));
    const bank = 1 - smooth(Math.max(0, Math.min(1, (d - flat) / 22)));
    p.halfWidth = 2.2 + (WIDTH - 2.2) * smooth(Math.min(1, d / 12));
    p.merge = d < flat;
    p.side = side;
    p.slopeX = slopeX * bank;
    p.slopeZ = slopeZ * bank;
    p.y = start.y + (end.y - start.y) * blend + (p.x - start.x) * p.slopeX + (p.z - start.z) * p.slopeZ;
    if (i && Math.abs(p.y - points[i - 1].y) > (lengths[i] - lengths[i - 1]) * MAX_GRADE) return;
  }
  points[count].cutRadius = 22;
  return edges(points);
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
  const along = RAIL_ORIGIN.z - z, sites: ServiceArea[] = [], occupied: RoadIndex[] = [];
  const stations = [...line.stationsIn(along - 2400, along + 2400)];
  if (!stations.length || !samples.length) return [];
  const streets = new Map<number, ServiceAccessPoint[][]>();
  const add = (station: MetroStation, sample: RoadSample, access: ServiceGround['access'], side?: number,
    bridge?: { barriers: ServiceGround['barriers']; windows: NonNullable<ServiceArea['accessWindows']> }) => {
    let barriers = bridge?.barriers ?? [];
    const extent = bridge ? 310 : 16;
    if (!bridge) {
      const rims = accessQuads(access, .3);
      barriers = rims.slice(side ? 0 : 1, -2).flatMap(q => [{ a: q.leftA, b: q.leftB }, { a: q.rightA, b: q.rightB }]);
      if (side) {
        const main = roadBarrierQuads(samples.filter(s => s.routeId === sample.routeId
          && Math.abs(s.distance - sample.distance) <= extent + 4), halfWidth + .3);
        for (const q of main) barriers.push(side < 0 ? { a: q.leftA, b: q.leftB } : { a: q.rightA, b: q.rightB });
        barriers = exposedBarriers(barriers, [...main, ...rims], .35);
      }
    }
    const paths = streets.get(station.id)!;
    const endPoint = access.at(-1)!.b;
    for (const path of paths) access.push(...edges(path.at(-1) === endPoint ? [...path].reverse() : path));
    const court = line.stationForecourt(station);
    const apron = (across: number) => ({ ...railWorld(station.x, across), y: elevation + court.startY,
      slopeX: 0, slopeZ: 0, halfWidth: 6, cutRadius: 22, junction: true });
    access.push({ a: apron(court.startZ), b: apron(court.endZ + .5) });
    const ground: ServiceGround = { pads: [], access, barriers, elevated: !!bridge };
    const start = sample.distance - extent, end = sample.distance + extent;
    sites.push({ id: -5 - station.id, stationId: station.id, stationName: station.name, sample, start, end,
      accessWindows: bridge?.windows ?? (side ? [{ start, end, side }] : []), ground });
    occupied.push(new RoadIndex(access));
  };
  const blocked = (p: ServiceAccessPoint, joining = false, setback = 25) => {
    if (!joining && corridor.distance(p.x, p.z, halfWidth + 6) < halfWidth + 6) return true;
    if (occupied.some(index => index.nearest(p.x, p.z, 12))) return true;
    if (corridor.services.overlapsFootprint({ minX: p.x, maxX: p.x, minZ: p.z, maxZ: p.z }, 8, -Infinity, Infinity)) return true;
    const local = railLocal(p.x, p.z), clearance = line.centerZ(local.x) - local.z;
    p.cutRadius = Math.max(22, Math.min(96, clearance - 14));
    if (line.inTunnel(local.x) && local.x > line.underpass.end) {
      const gap = Math.abs(local.x - line.nearestStation(local.x).x);
      if (gap > 67 && clearance < stationStreetOffset(gap) - 2) return true;
    }
    return clearance < setback;
  };
  const available = samples.filter((s, i) => {
    if (s.distance % 12 >= 2.1 || s.distance <= 48 || i < 8 || i >= samples.length - 8
      || s.routeId && s.routeId !== 'back' || Math.abs(s.curvature) >= .008 || Math.abs(s.grade) >= .14) return false;
    for (let j = i - 8; j <= i + 8; j++) {
      if (samples[j].routeId !== s.routeId || samples[j].opening !== undefined) return false;
    }
    return !tunnels.some(t => t.start.routeId === s.routeId && s.distance > t.start.distance - 24 && s.distance < t.end.distance + 24);
  });
  for (const station of stations) {
    const paths = frontage(line, station, elevation);
    if (paths.some(path => path.some(p => blocked(p, false, 17)))) continue;
    streets.set(station.id, paths);
    const court = line.stationForecourt(station);
    const end = { ...railWorld(station.x, court.startZ), y: elevation + court.startY };
    const candidates = available.flatMap(sample => {
      const dx = end.x - sample.position.x, dz = end.z - sample.position.z;
      const length = Math.hypot(dx, dz), rise = Math.abs(end.y - sample.position.y);
      if (dx < halfWidth + 26 || length > 1850 || rise > length * .145) return [];
      const lateral = dx * Math.cos(sample.heading) + dz * Math.sin(sample.heading);
      if (Math.abs(lateral) < halfWidth + 16) return [];
      return [{ sample, lateral, side: Math.sign(lateral), score: length + rise * 3 + .35 * Math.abs(dz) }];
    }).sort((a, b) => a.score - b.score);
    if (height.stationInterchanges) {
      let attempts = 0;
      for (const { sample, lateral } of candidates) {
        if (sample.routeId && sample.routeId !== 'root' || Math.abs(sample.heading) > .55 || lateral < 125
          || Math.abs(sample.grade) > .08 || Math.abs(end.y - sample.position.y - 10) > .143 * Math.hypot(lateral - 72, end.z - sample.position.z)
          || Math.abs(end.z - sample.position.z) > Math.min(lateral * 1.5, 360)
          || tunnels.some(t => t.start.routeId === sample.routeId && sample.distance >= t.start.distance - 390 && sample.distance <= t.end.distance + 390)) continue;
        if (attempts >= 3) break;
        const road = samples.filter(s => s.routeId === sample.routeId && Math.abs(s.distance - sample.distance) <= 400);
        if (!road.length || road[0].distance > sample.distance - 310 || road.at(-1)!.distance < sample.distance + 310
          || road.some((s, i) => s.junction || s.structure || s.opening !== undefined || Math.abs(s.grade) > .085
            || Math.abs(s.heading - sample.heading) > .36 || i && s.distance - road[i - 1].distance > 10)) continue;
        attempts++;
        const plan = accessInterchange(end, sample, road, halfWidth, 'station', (p, merging) => !blocked(p, true, 18)
          && (merging || !corridor.overlapsFootprint({ minX: p.x, maxX: p.x, minZ: p.z, maxZ: p.z },
            p.halfWidth ?? WIDTH, p.y - 7, p.y + 7)));
        if (!plan.ground) continue;
        add(station, sample, plan.ground.access, undefined, { barriers: plan.ground.barriers, windows: plan.accessWindows });
        break;
      }
      if (sites.at(-1)?.stationId === station.id) continue;
    }
    for (const { sample, side } of candidates) {
      const access = approach(sample, side, halfWidth, end, true, blocked)
        ?? approach(sample, side, halfWidth, end, false, blocked);
      if (!access) continue;
      add(station, sample, access, side);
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
      add(station, host.sample, access);
      break;
    }
  }
  return sites;
}
