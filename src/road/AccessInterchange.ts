import type { RoadSample } from './RoadSegment';
import { roadFrame } from './RoadFrame';
import { RoadIndex } from './RoadIndex';
import { accessQuads, ribbonHeight } from './SurfaceRibbon';
import type { ServiceAccessPoint, ServiceGround, ServicePoint } from '../service/ServiceTerrain';
import { exposedBarriers, roadBarrierQuads } from './RampBarrier';

const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
// Ease off the grade over the first and last 10% of the road.
export const approachGrade = (t: number) => t < .1 ? t * t / .18 : t > .9 ? 1 - (1 - t) ** 2 / .18 : (t - .05) / .9;

function distancesAlong(path: ServicePoint[]) {
  const lengths = [0];
  for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z));
  return lengths;
}

export function accessInterchange(end: ServicePoint, center: RoadSample, samples: readonly RoadSample[], halfWidth: number,
  layout: 'garage' | 'oneWay' | 'station', allowed?: (point: ServiceAccessPoint, merging: boolean) => boolean) {
  const station = layout === 'station';
  const sides = layout === 'oneWay' ? [center.routeId === 'back' ? -1 : 1] : [-1, 1];
  const c = Math.cos(center.heading), s = Math.sin(center.heading), upper = center.position.y + (station ? 10 : 14);
  const reach = station ? 64 : 84, run = station ? 300 : 360;
  const roadEdges = samples.slice(1).map((b, i) => ({ a: samples[i].position, b: b.position })), roadIndex = new RoadIndex(roadEdges);
  const point = (x: number, along: number, y = upper, halfWidth = 8): ServiceAccessPoint => ({
    x: center.position.x + c * x + s * along, z: center.position.z + s * x - c * along, y, slopeX: 0, slopeZ: 0, halfWidth,
  });
  const road = (distance: number) => {
    let low = 1, high = samples.length - 1;
    while (low < high) { const mid = (low + high) >>> 1; if (samples[mid].distance < distance) low = mid + 1; else high = mid; }
    const a = samples[low - 1], b = samples[low];
    const t = Math.max(0, Math.min(1, (distance - a.distance) / (b.distance - a.distance)));
    return { ...a, distance, position: { x: a.position.x + (b.position.x - a.position.x) * t,
      y: a.position.y + (b.position.y - a.position.y) * t, z: a.position.z + (b.position.z - a.position.z) * t },
    heading: a.heading + Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading)) * t,
    bank: a.bank + (b.bank - a.bank) * t, grade: a.grade + (b.grade - a.grade) * t };
  };
  const nearest = (x: number, z: number) => {
    const hit = roadIndex.nearest(x, z)!;
    return road(samples[hit.index].distance + (samples[hit.index + 1].distance - samples[hit.index].distance) * hit.t);
  };
  const paths: ServiceAccessPoint[][] = [], accessWindows: { start: number; end: number; side: number }[] = [];
  const endX = (end.x - center.position.x) * c + (end.z - center.position.z) * s;
  const endZ = (end.x - center.position.x) * s - (end.z - center.position.z) * c;
  const cross: ServiceAccessPoint[] = [];
  const start = sides[0] === 1 ? reach : 40, span = endX - reach - 8;
  for (let x = start; x <= reach + 8; x += 4) cross.push(point(x, 0));
  const steps = Math.ceil(Math.hypot(span, endZ) / 5);
  for (let i = 1; i < steps; i++) {
    const t = i / steps, blend = smooth(t);
    cross.push(point(reach + 8 + span * t, endZ * blend, upper + (end.y - upper) * blend,
      station ? 8 - 4 * smooth(t * 3) : 8));
  }
  cross.push({ ...end, slopeX: 0, slopeZ: 0, halfWidth: station ? 4 : 8 }); paths.push(cross);
  if (span < 12) return { paths, accessWindows, valid: false };
  const distances = distancesAlong(cross);
  for (const [i, p] of cross.entries()) p.forkDistance = distances[i] - (reach - start);
  if (station) {
    const begin = cross.length - steps - 1, total = distances.at(-1)! - distances[begin];
    for (let i = begin; i < cross.length; i++) {
      cross[i].y = upper + (end.y - upper) * approachGrade((distances[i] - distances[begin]) / total);
    }
  }
  if (allowed && cross.some(p => !allowed(p, false))) return { paths, accessWindows, valid: false };
  for (const side of sides) for (const flow of [-1, 1]) {
    const startDistance = center.distance + flow * run, offset = side * (halfWidth - 2);
    const far = side < 0, direction = -flow * side;
    const high = far && flow > 0, deck = upper + (high ? 8.4 : 0);
    const radius = far ? 38 : station ? 26 : 38;
    const anchor = far ? -40 : reach, lane = high ? -10 : -direction * 4;
    const along = lane + flow * radius;
    const path: ServiceAccessPoint[] = [];
    for (let i = 0; i <= 80; i++) {
      const t = i / 80, sample = road(center.distance + flow * run * (1 - t) + along * t);
      const right = roadFrame(sample).right, blend = smooth(t);
      const p = point(anchor - radius, flow * run * (1 - t) + along * t, deck, 2 + 1.7 * smooth(t * 3));
      p.x += (sample.position.x + right.x * offset - p.x) * (1 - blend);
      p.z += (sample.position.z + right.z * offset - p.z) * (1 - blend);
      path.push(p);
    }
    const turnSteps = far ? 24 : 48;
    for (let i = 1; i <= turnSteps; i++) {
      const angle = Math.PI / 2 * i / turnSteps;
      const width = 3.7 + (layout === 'oneWay' && !far ? .3 * smooth(i / turnSteps) : 0);
      path.push(point(anchor - radius * Math.cos(angle), along - flow * radius * Math.sin(angle), deck, width));
    }
    // The two far-side turns cross at different heights and join opposite lanes of the connector.
    if (far) for (let i = 1; i <= 24; i++) {
      const t = i / 24;
      path.push(point(anchor + (start - anchor) * t, lane + (-direction * 4 - lane) * smooth(t),
        deck + (upper - deck) * approachGrade(t), 4));
    }
    for (const p of path) p.direction = direction;
    const release = path.slice(0, 81).reduce((last, p, i) => {
      const near = nearest(p.x, p.z);
      return Math.hypot(p.x - near.position.x, p.z - near.position.z) < halfWidth + 5 ? i : last;
    }, 0);
    if (release >= 80) return { paths, accessWindows, valid: false };
    // Both ribbons must be level before their edges touch or the deck guardrail crosses the ramp.
    const liftStart = release + 1, liftEnd = far ? 80 : 92;
    const lengths = distancesAlong(path);
    for (let i = 0; i < path.length; i++) {
      const p = path[i], near = nearest(p.x, p.z), normal = roadFrame(near).normal;
      const plane = near.position.y - (normal.x * (p.x - near.position.x) + normal.z * (p.z - near.position.z)) / normal.y;
      const blend = i <= liftStart ? 0 : i >= liftEnd ? 1
        : approachGrade((lengths[i] - lengths[liftStart]) / (lengths[liftEnd] - lengths[liftStart]));
      p.y = plane + (p.y - plane) * blend; p.slopeX = -normal.x / normal.y * (1 - blend); p.slopeZ = -normal.z / normal.y * (1 - blend);
      const merging = i <= release || i <= 80 && Math.hypot(p.x - near.position.x, p.z - near.position.z) < halfWidth + 6;
      if (merging || i >= (far ? 123 : 102)) { p.merge = true; p.side = side; }
      if (allowed && !allowed(p, merging)) return { paths, accessWindows, valid: false };
    }
    paths.push(path);
    const quads = accessQuads(path.slice(1).map((b, i) => ({ a: path[i], b })));
    const distances: number[] = [];
    for (let d = 0; d <= run; d += 2) {
      const p = road(startDistance - flow * d), right = roadFrame(p).right;
      const rail = { x: p.position.x + right.x * side * (halfWidth + 0.3), y: p.position.y + right.y * side * (halfWidth + 0.3), z: p.position.z + right.z * side * (halfWidth + 0.3) };
      if (quads.some(q => { const height = ribbonHeight(q, rail.x, rail.z); return height !== undefined && Math.abs(height - rail.y) < 0.12; })) distances.push(p.distance);
    }
    if (distances.length) accessWindows.push({ start: Math.min(...distances), end: Math.max(...distances), side });
  }
  const access = paths.flatMap(path => path.slice(1).map((b, i) => ({ a: path[i], b })));
  const valid = accessWindows.length === sides.length * 2 && access.every(({ a, b }) => Number.isFinite(a.y + b.y)
    && Math.abs(b.y - a.y) / Math.hypot(b.x - a.x, b.z - a.z) < (station ? .16 : .18));
  if (!valid) return { paths, accessWindows, valid };
  const ribbons = accessQuads(access), approach = samples.filter(sample => Math.abs(sample.distance - center.distance) < 650);
  const main = roadBarrierQuads(approach, halfWidth + 0.3);
  const ground: ServiceGround = { pads: [], elevated: true, access, barriers: [] };
  const rails = ribbons.flatMap(q => [{ a: q.leftA, b: q.leftB }, { a: q.rightA, b: q.rightB }]);
  for (const [i, q] of main.entries()) for (const window of accessWindows) {
    if (approach[i].distance > window.end + 4 || approach[i + 1].distance < window.start - 4) continue;
    rails.push(window.side < 0 ? { a: q.leftA, b: q.leftB } : { a: q.rightA, b: q.rightB });
  }
  ground.barriers = exposedBarriers(rails, [...ribbons, ...main]);
  return { paths, accessWindows, ground, valid };
}
