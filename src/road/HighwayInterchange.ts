import type { Junction } from './RoadNetwork';
import type { RoadSample } from './RoadSegment';
import { roadProfile } from './RoadProfile';
import type { WorldOptions } from '../world/WorldOptions';
import type { ServiceAccessPoint, ServiceGround } from '../service/ServiceTerrain';
import { accessQuads } from './SurfaceRibbon';
import { exposedBarriers } from './RampBarrier';
import { INTERCHANGE_EXTENT } from './JunctionSchedule';

export interface InterchangePort { u: number; v: number; direction: number; start: number; end: number }
export interface InterchangeRamp {
  from: number; to: number; turn: 'left' | 'right'; points: ServiceAccessPoint[]; entry: InterchangePort; exit: InterchangePort;
  entryEnd: number; exitStart: number;
}
export interface HighwayInterchange {
  id: string; center: RoadSample; upperHeight: number; upperHalfWidth: number; upperStart: number; ramps: InterchangeRamp[]; ground: ServiceGround;
}

export function rampApproach(junction: Junction, ramp: InterchangeRamp) {
  if (ramp.from % 2 === 0)
    return { route: junction.route, side: ramp.from === 0 ? 1 : -1, distance: junction.distance + ramp.entry.v };
  // Each cross-road arm starts at the split and is sampled away from the interchange.
  return { route: junction.exits[ramp.from === 1 ? 1 : 0], side: -1,
    distance: Math.abs(ramp.entry.u) - Math.max(0, junction.interchange!.upperStart) };
}

function deckEdgeDistance(plans: readonly HighwayInterchange[], x: number, y: number, z: number, margin: number): number {
  let nearest = Infinity;
  for (const plan of plans) {
    if (y >= plan.upperHeight - 2) continue;
    const { position, heading } = plan.center, sin = Math.sin(heading), cos = Math.cos(heading);
    const dx = x - position.x, dz = z - position.z;
    const distance = Math.abs(dx * sin - dz * cos) - plan.upperHalfWidth;
    if (distance > margin) continue;
    const along = dx * cos + dz * sin;
    if (along < plan.upperStart || along > INTERCHANGE_EXTENT) continue;
    if (distance <= -margin) return distance;
    nearest = Math.min(nearest, distance);
  }
  return nearest;
}

export function underInterchange(plans: readonly HighwayInterchange[], x: number, y: number, z: number): boolean {
  return deckEdgeDistance(plans, x, y, z, 0) <= 0;
}

export function interchangeExposure(plans: readonly HighwayInterchange[], x: number, y: number, z: number): number {
  const fade = 8;
  return Math.max(0, Math.min(1, .5 + deckEdgeDistance(plans, x, y, z, fade / 2) / fade));
}

export function highwayInterchange(id: string, center: RoadSample, options: Readonly<WorldOptions>): HighwayInterchange {
  const profile = roadProfile(options), c = profile.outerHalfWidth + 3, radius = options.rampRadius, reach = radius + c;
  const three = options.interchangeLayout === 'three' || options.interchangeLayout === 'mixed'
    && Math.round(center.distance / options.interchangeInterval) % 2 === 1;
  const upperStart = three ? reach + 216 : -INTERCHANGE_EXTENT;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const upperHeight = center.position.y + 12, ramps: InterchangeRamp[] = [];
  const ground: ServiceGround = { pads: [], access: [], barriers: [], elevated: true };
  for (let from = 0; from < 4; from++) for (const turn of ['right', 'left'] as const) {
    const to = (from + (turn === 'right' ? 1 : 3)) % 4, angle = from * Math.PI / 2;
    if (three ? from === 1 || to === 3 : turn === 'left' && (options.rampCount === 4 || options.rampCount === 6 && from % 2)) continue;
    const rotate = (u: number, v: number) => ({ u: u * Math.cos(angle) + v * Math.sin(angle), v: v * Math.cos(angle) - u * Math.sin(angle) });
    const curve: { u: number; v: number }[] = [];
    // Separate opposing left turns on the inside of the diagonal. Each crosses the
    // other axis on its own level, after climbing clear of the right-hand exit.
    const entryLength = 240, exitLength = three && from === 0 ? 240 : 300;
    const left = turn === 'left', inset = radius / Math.SQRT2 + 11;
    const run = Math.ceil((radius + 688 - inset) / 6);
    if (left) for (let i = 0; i < run; i++) {
      curve.push(rotate(c + (radius - inset - c) * smooth(i / run), -inset - (run - i) * 6));
    }
    const steps = Math.ceil(radius * Math.PI / 12);
    for (let i = 0; i <= steps; i++) {
      const a = i / steps * Math.PI / 2;
      const u = radius * Math.cos(a), v = radius * Math.sin(a);
      curve.push(left ? rotate(u - inset, v - inset) : rotate(reach - u, v - reach));
    }
    if (left) for (let i = 1; i <= run; i++) {
      curve.push(rotate(-inset - i * 6, c + (radius - inset - c) * smooth(1 - i / run)));
    }
    const first = curve[0], last = curve.at(-1)!;
    const extend = (p: typeof first, direction: number, distance: number, length: number) => {
      const angle = direction * Math.PI / 2, t = Math.abs(distance) / length, shift = three && !left && direction % 2
        ? (c - profile.centers[1]) * smooth(Math.min(1, Math.abs(distance) / 216)) : 5.4 * smooth(t);
      return { u: p.u + Math.sin(angle) * distance - Math.cos(angle) * shift,
        v: p.v + Math.cos(angle) * distance + Math.sin(angle) * shift };
    };
    for (let d = 6; d <= entryLength; d += 6) curve.unshift(extend(first, from, -d, entryLength));
    for (let d = 6; d <= exitLength; d += 6) curve.push(extend(last, to, d, exitLength));
    const distances = [0];
    for (let i = 1; i < curve.length; i++) distances.push(distances[i - 1] + Math.hypot(curve[i].u - curve[i - 1].u, curve[i].v - curve[i - 1].v));
    const entryEnd = curve.findIndex(p => Math.abs(from % 2 ? p.v : p.u) > profile.outerHalfWidth + 4.3);
    let exitStart = curve.length - 1;
    while (exitStart > entryEnd && Math.abs(to % 2 ? curve[exitStart].v : curve[exitStart].u) <= profile.outerHalfWidth + 4.3) exitStart--;
    const climbStart = distances[entryEnd], length = distances[exitStart] - climbStart;
    const low = from % 2 ? upperHeight : center.position.y, high = to % 2 ? upperHeight : center.position.y;
    const top = center.position.y + (from % 2 ? 32 : 22);
    const ascent = left ? distances[entryLength / 6 + run] - climbStart : 0;
    const plateau = left ? distances[entryLength / 6 + run + steps] - climbStart - ascent : 0;
    const points = curve.map((point, i): ServiceAccessPoint => {
      const d = distances[i] - climbStart;
      const descending = d > ascent + plateau;
      const span = turn === 'right' ? length : descending ? length - ascent - plateau : ascent;
      const start = turn === 'right' || !descending ? low : top;
      const end = turn === 'right' || descending ? high : top;
      const t = Math.max(0, Math.min(1, (d - (turn === 'left' && descending ? ascent + plateau : 0)) / span));
      // Ease into a constant grade so compact ramps stay below 6%.
      const ease = .12, k = Math.min(t, 1 - t);
      const rise = (k < ease ? k * k / (2 * ease) : k - ease / 2) / (1 - ease);
      const grade = (end - start) * Math.min(1, k / ease) / ((1 - ease) * span);
      const before = curve[Math.max(0, i - 1)], after = curve[Math.min(curve.length - 1, i + 1)];
      const du = after.u - before.u, dv = after.v - before.v, scale = Math.hypot(du, dv);
      const x = center.position.x + Math.cos(center.heading) * point.u + Math.sin(center.heading) * point.v;
      const z = center.position.z + Math.sin(center.heading) * point.u - Math.cos(center.heading) * point.v;
      const taper = Math.min(1, distances[i] / entryLength, (distances.at(-1)! - distances[i]) / exitLength);
      const fork = three && !left && point.u > reach;
      const halfWidth = fork ? 3.7 + (profile.halfWidth - 3.7) * smooth(Math.min(1, (point.u - reach) / 216)) : 2.2 + 1.5 * smooth(taper);
      return { x, z, y: start + (end - start) * (t < .5 ? rise : 1 - rise), halfWidth,
        slopeX: grade * (Math.cos(center.heading) * du + Math.sin(center.heading) * dv) / scale,
        slopeZ: grade * (Math.sin(center.heading) * du - Math.cos(center.heading) * dv) / scale };
    });
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      ground.access.push({ a, b });
    }
    const port = (index: number, clear: number, direction: number): InterchangePort => {
      const along = direction % 2 ? 'u' : 'v', a = curve[index][along], b = curve[clear][along];
      return { ...curve[index], direction, start: Math.min(a, b) - 24, end: Math.max(a, b) + 24 };
    };
    ramps.push({ from, to, turn, points, entryEnd, exitStart, entry: port(0, entryEnd, from), exit: port(curve.length - 1, exitStart, to) });
  }
  const rims = accessQuads(ground.access, 0.2), rails = rims.flatMap(q => [{ a: q.leftA, b: q.leftB }, { a: q.rightA, b: q.rightB }]);
  let edge = 0;
  for (const ramp of ramps) {
    const first = rims[edge]; edge += ramp.points.length - 1;
    const last = rims[edge - 1];
    rails.push({ a: first.leftA, b: first.rightA }, { a: last.leftB, b: last.rightB });
  }
  const point = (u: number, v: number, y: number): ServiceAccessPoint => ({
    x: center.position.x + Math.cos(center.heading) * u + Math.sin(center.heading) * v,
    z: center.position.z + Math.sin(center.heading) * u - Math.cos(center.heading) * v,
    y, halfWidth: profile.outerHalfWidth + 0.3, slopeX: 0, slopeZ: 0,
  });
  const main = accessQuads([
    { a: point(0, -INTERCHANGE_EXTENT, center.position.y), b: point(0, INTERCHANGE_EXTENT, center.position.y) },
    { a: point(upperStart, 0, upperHeight), b: point(INTERCHANGE_EXTENT, 0, upperHeight) },
  ]);
  // Replace the removed main-road rail only outside the actual merge pavement.
  for (const ramp of ramps) for (const port of [ramp.entry, ramp.exit]) {
    const upper = port.direction % 2, offset = Math.sign(upper ? port.v : port.u) * (profile.outerHalfWidth + 0.3);
    const p = (d: number) => upper ? point(d, offset, upperHeight) : point(offset, d, center.position.y);
    rails.push({ a: p(upper ? Math.max(upperStart, port.start - 6) : port.start - 6), b: p(port.end + 6) });
  }
  ground.barriers = exposedBarriers(rails, [...rims, ...main]);
  return { id, center, upperHeight, upperHalfWidth: profile.outerHalfWidth + .3, upperStart, ramps, ground };
}
