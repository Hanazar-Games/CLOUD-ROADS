import { addAccessMedian, approachGrade, distancesAlong, rampGround } from '../road/AccessInterchange';
import { roadFrame } from '../road/RoadFrame';
import type { NetworkRoute } from '../road/RoadNetwork';
import { accessRoadProfile, roadProfile } from '../road/RoadProfile';
import { accessQuads } from '../road/SurfaceRibbon';
import type { ServiceArea } from '../service/ServicePlanner';
import type { ServiceAccessPoint } from '../service/ServiceTerrain';
import type { WorldOptions } from '../world/WorldOptions';
import { AIRPORT_ACCESS, airportAccessHeight } from './AirportAccess';
import { HUB_LAYOUT } from './airport-layout.js';

// Clockwise travel directions, starting north.
const axes = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const clamp = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t));
export const AIRPORT_INTERCHANGE_EXTENT = 480;

export function airportInterchange(routes: readonly NetworkRoute[], options: Readonly<WorldOptions>): ServiceArea[] {
  const approach = (id: string) => {
    const road = routes.find(r => r.id === id)?.road;
    if (road?.samples[0]?.distance === 0 && road.samples.at(-1)!.distance >= AIRPORT_INTERCHANGE_EXTENT) return road;
  };
  const front = approach('root'), back = approach('back');
  if (!front || !back) return [];
  const center = front.samples[0].position, width = roadProfile(options).outerHalfWidth;
  const link = accessRoadProfile(options), east = HUB_LAYOUT.worldX + AIRPORT_ACCESS.west - center.x;
  const drop = 10.015 - airportAccessHeight(AIRPORT_ACCESS.west);
  const deck = (d: number) => center.y + 9 - drop * approachGrade(clamp(1 + (d - east) / 144));
  const west = -560, step = 4;
  const cross: ServiceAccessPoint[] = [], paths = [cross];
  const windows: NonNullable<ServiceArea['accessWindows']> = [];
  for (let d = west; d <= east; d += step) {
    cross.push({ x: center.x + d, z: center.z, y: deck(d), slopeX: 0, slopeZ: 0,
      halfWidth: link.halfWidth + (19 - link.halfWidth) * smooth((-480 - d) / 40) });
  }

  // Bend the north/south arms onto the original, banked road without moving the seeded route.
  const point = (x: number, z: number): ServiceAccessPoint => {
    const p = { x: center.x + x, z: center.z + z, y: deck(x), slopeX: 0, slopeZ: 0, direction: 1 };
    const t = smooth((Math.abs(z) - 36) / 56);
    if (!t) return p;
    const spine = z < 0 ? front : back, d = Math.abs(z);
    const sample = spine.segments.find(s => s.end.distance >= d)!.atDistance(d);
    const { right, normal } = roadFrame(sample), offset = z < 0 ? x : -x;
    p.x += (sample.position.x + right.x * offset - p.x) * t;
    p.z += (sample.position.z + right.z * offset - p.z) * t;
    p.y = sample.position.y + right.y * offset - .015;
    p.slopeX = -normal.x / normal.y; p.slopeZ = -normal.z / normal.y;
    return p;
  };
  // Each turn leaves and rejoins the outside lane. Opposing left turns share a flyover level.
  for (let from = 0; from < 4; from++) for (const left of [false, true]) {
    const to = (from + (left ? 3 : 1)) % 4;
    if (options.oneWay && (from === 2 || to === 2)) continue;
    const reach = left ? 124 : 92, outside = left ? 36 : 23;
    const arm = (axis: number, flow: number) => {
      const [fx, fz] = axes[axis], half = axis % 2 ? link.halfWidth : width;
      const run = left ? axis % 2 ? 416 : 464 : 236;
      const path: ServiceAccessPoint[] = [];
      if (!(axis % 2)) {
        const d = -fz * flow * run;
        windows.push({ side: -fz, terminal: flow < 0 && to === 1,
          start: d > 0 ? d - 64 : d, end: d > 0 ? d : d + 64 });
      }
      for (let d = run; d >= reach; d -= step) {
        const s = run - d, flare = smooth(s / 68);
        const offset = half - 2 + 9 * flare + (outside - half - 7) * smooth((s - 68) / (run - reach - 68));
        const p = point(fx * d * flow - fz * offset, fz * d * flow + fx * offset);
        if (axis % 2 && s <= 48) {
          const join = cross[(fx * d * flow - west) / step];
          join.opening = join.opening === undefined ? fx : 0;
        }
        p.merge = s <= 56; p.halfWidth = 1.9 + 1.75 * flare;
        path.push(p);
      }
      return path;
    };
    const entry = arm(from, -1), exit = arm(to, 1);
    entry[6].destination = ['主路北向', '机场航站楼', '主路南向', '西侧停车区'][to];
    const [fx, fz] = axes[from], radius = left ? reach + outside : reach - outside;
    const steps = Math.ceil(radius * Math.PI / 8), path = [...entry];
    for (let i = 1; i < steps; i++) {
      const angle = i * Math.PI / (2 * steps);
      const u = (left ? 1 : -1) * (radius * Math.cos(angle) - reach), v = radius * Math.sin(angle) - reach;
      path.push({ ...point(fx * v - fz * u, fz * v + fx * u), halfWidth: 3.65 });
    }
    path.push(...exit.reverse());
    const distances = distancesAlong(path);
    const first = 15, last = path.length - 1 - first;
    const rise = (i: number, a: number, b: number, y: number) => {
      const t = clamp((distances[i] - distances[a]) / (distances[b] - distances[a]));
      const p = path[i];
      p.y = path[a].y + (y - path[a].y) * approachGrade(t);
      p.slopeX = path[a].slopeX * (1 - smooth(t * 4)); p.slopeZ = path[a].slopeZ * (1 - smooth(t * 4));
    };
    // Even on a steep approach the low turn must drop below the flyovers before it crosses them.
    const top = center.y + (left ? from % 2 ? 26.6 : 17.8 : 9);
    const levelTurn = left || Math.max(path[first].y, path[last].y) > top;
    const inset = left ? Math.floor(steps / 5) : 0;
    for (let i = first + 1; i < last; i++) {
      if (!levelTurn) rise(i, first, last, path[last].y);
      else if (i < entry.length + steps / 2) rise(i, first, entry.length + inset - 1, top);
      else rise(i, last, path.length - exit.length - inset, top);
    }
    paths.push(path);
  }

  const road = back.samples.filter(p => p.distance > 0 && p.distance <= AIRPORT_INTERCHANGE_EXTENT).reverse().map(p => ({
    ...p, distance: -p.distance, heading: p.heading - Math.PI, grade: -p.grade, bank: -p.bank,
  })).concat(front.samples.filter(p => p.distance <= AIRPORT_INTERCHANGE_EXTENT));
  const access = paths.flatMap(path => path.slice(1).map((b, i) => ({ a: path[i], b })));
  const ground = rampGround(access, road, width, windows);
  const cap = accessQuads(access.slice(0, 1))[0];
  ground.barriers.push({ a: cap.leftA, b: cap.rightA });
  if (link.divided) addAccessMedian(ground, access.slice(0, cross.length - 1).filter(e => e.a.x >= center.x - 480), link.halfWidth);
  // Both route distances grow away from the origin. Only the root owns the shared deck.
  return [front, back].map(({ samples: [sample] }, i) => ({
    id: -1000001 - i, airport: true, sample, start: 0, end: AIRPORT_INTERCHANGE_EXTENT,
    ground: i ? { pads: [], access: [], barriers: [], elevated: true } : ground,
    accessWindows: windows.filter(w => i ? w.end < 0 : w.start > 0)
      .map(w => i ? { ...w, side: -w.side, start: -w.end, end: -w.start } : w),
  }));
}
