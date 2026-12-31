import { expect, it } from 'vitest';
import { Matrix4, Scene, Vector3 } from 'three';
import { barrierMatrix } from '../src/road/RoadHardwareGeometry';
import { destinationBoards } from '../src/road/DestinationBoards';
import { RoadSigns } from '../src/road/RoadSigns';
import { signLabels } from '../src/road/SignAtlas';
import { DEFAULT_OPTIONS, validWorldOptions } from '../src/world/WorldOptions';
import { RoadGenerator } from '../src/road/RoadGenerator';
import { RoadSegment } from '../src/road/RoadSegment';
import { RoadSpine } from '../src/road/RoadSpine';
import { RoadNetwork } from '../src/road/RoadNetwork';
import { hasRoadBarrier } from '../src/road/RoadProtection';
import { highwayInterchange } from '../src/road/HighwayInterchange';
import { junctionTarget } from '../src/road/JunctionSchedule';
import { serviceTarget } from '../src/service/ServiceSchedule';
import { serviceMerge } from '../src/service/ServiceMerge';

const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const, routeStyle: 0 as const, maxGrade: 0,
  interchangeInterval: 12000, interchangeLayout: 'mixed' as const, rampCount: 6, rampRadius: 260 };
const terrain = { sample: () => 100 };
const center = new RoadSegment(new RoadGenerator('layout', terrain, options).start, 0, 0).sample(0);

it('joins barrier endpoints across a sharp banked curve on both shoulders', () => {
  const segment = new RoadSegment(center, .9, .12);
  for (const side of [-14, -1.8, 1.8, 14]) {
    const end = (i: number, z: number) => new Vector3(0, 0, z).applyMatrix4(barrierMatrix(new Matrix4(),
      segment.sample(i / 48), segment.sample((i + 1) / 48), side, .85, .16, .28, 0, 0));
    for (let i = 0; i < 47; i++) expect(end(i, -.5).distanceTo(end(i + 1, .5))).toBeLessThan(.09);
  }
});

it('mounts one speed camera per lane, skipping junctions and tunnels', () => {
  const signs = new RoadSigns(new Scene(), options);
  const samples = Array.from({ length: 1601 }, (_, i) => ({ ...center, distance: 2 * i, position: { ...center.position, z: -2 * i } }));
  signs.update(samples, [], [], 1, 0, 0);
  expect(signs.cameras.count).toBe(options.roadLanes * 2 * 4 + 6);
  const tiles = signs.boards.geometry.getAttribute('signTile');
  expect(Array.from({ length: signs.boards.count }, (_, i) => signLabels[tiles.getX(i)])).toContain('测速监控');
  signs.update(samples.map(s => ({ ...s, junction: true })), [], [], 2, 0, 0);
  expect(signs.cameras.count).toBe(0);
  signs.update(samples, [{ start: samples[0], end: samples.at(-1)!, samples, openStart: true, openEnd: true }], [], 3, 0, 0);
  expect(signs.cameras.count).toBe(0);
  signs.dispose();
});

it('places both service previews 500 m before their deceleration lanes', () => {
  const signs = new RoadSigns(new Scene(), options);
  const samples = Array.from({ length: 1601 }, (_, i) => ({ ...center, distance: 2 * i, position: { x: 0, y: 100, z: -2 * i } }));
  const sample = samples[833], pads = [-1, 1].map(side => ({ ...sample.position, side, heading: 0, grade: 0, halfWidth: 90, halfLength: 120 }));
  signs.update(samples, [], [{ id: 1, sample, start: 1421, end: 1911, mergeEnd: 650,
    ground: { pads, barriers: [], access: [], elevated: false } }], 1, 0, 0);
  const tiles = signs.boards.geometry.getAttribute('signTile'), distances: number[] = [];
  for (let i = 0; i < signs.boards.count; i++) if (tiles.getX(i) === signLabels.indexOf('SERVICE\n500 M')) {
    const matrix = new Matrix4();
    signs.boards.getMatrixAt(i, matrix);
    distances.push(Math.abs(matrix.elements[14] - sample.position.z) - 650);
  }
  expect(distances).toEqual([500, 500]);
  expect(signs.cameras.count).toBe(0);
  signs.dispose();
});

it('validates layout limits and separates service merges from configured exits', () => {
  expect(validWorldOptions(options)).toBe(true);
  for (const field of [{ interchangeInterval: 11000 }, { rampRadius: 255 }, { rampCount: 5 }, { interchangeLayout: 'none' }])
    expect(validWorldOptions({ ...options, ...field })).toBe(false);
  expect(junctionTarget(11000, options)).toBe(12000);
  for (const interchangeInterval of [12000, 13000, 17000, 33000]) {
    let last = 0;
    for (let i = 1; i < 80; i++) {
      const d = serviceTarget('layout', i, { ...options, interchangeInterval });
      expect(Math.abs(d - Math.round(d / interchangeInterval) * interchangeInterval)).toBeGreaterThanOrEqual(4500);
      expect(d - last).toBeGreaterThan(2400);
      last = d;
    }
  }
});

it.each([4, 6, 8])('builds %i compact ramps on alternating four-way sites with safe grades', rampCount => {
  const plan = highwayInterchange('four', { ...center, distance: 24000 }, { ...options, rampCount });
  expect(plan.ramps).toHaveLength(rampCount);
  expect(Math.max(...plan.ramps.map(r => Math.abs(r.entry.v)))).toBeLessThan(2000);
  for (const [index, ramp] of plan.ramps.entries()) {
    for (const [i, p] of ramp.points.slice(1).entries()) {
      const a = ramp.points[i];
      expect(Math.abs(p.y - a.y) / Math.hypot(p.x - a.x, p.z - a.z)).toBeLessThan(.06);
    }
    for (const other of plan.ramps.slice(index + 1)) for (const p of ramp.points) for (const q of other.points)
      if (Math.hypot(p.x - q.x, p.z - q.z) < 10) expect(Math.abs(p.y - q.y)).toBeGreaterThan(7);
  }
});

it('opens both halves of the upper carriageway when a compact merge crosses its origin', () => {
  const settings = { ...options, interchangeLayout: 'four' as const, rampCount: 8 };
  const road = new RoadSpine('four', terrain, settings), network = new RoadNetwork('four', terrain, settings, road);
  while (!road.advanceToDistance(16000)) { /* load the approach */ }
  const p = road.samples.find(p => p.distance >= 12000)!.position;
  for (let i = 0; i < 25; i++) network.update(p.x, p.z, p.y + 1, 4000);
  const junction = network.junctions[0];
  for (const ramp of junction.interchange!.ramps) for (const port of [ramp.entry, ramp.exit]) {
    if (!(port.direction % 2)) continue;
    for (let u = port.start + 1; u < port.end; u += 5) {
      const branch = network.routes.find(r => r.id === junction.exits[u < 0 ? 1 : 0])!;
      expect(branch.road.openings.some(o => o.start <= Math.abs(u) && o.end >= Math.abs(u)
        && o.side === -Math.sign(port.v) * Math.sign(u))).toBe(true);
    }
  }
});

it('connects the three-way upper road to both mainline directions without a fourth branch', () => {
  const road = new RoadSpine('three', terrain, options), network = new RoadNetwork('three', terrain, options, road);
  while (!road.advanceToDistance(16000)) { /* load the approach */ }
  const p = road.samples.find(p => p.distance >= 12000)!.position;
  for (let i = 0; i < 25; i++) network.update(p.x, p.z, p.y + 1, 4000);
  const junction = network.junctions[0];
  expect(junction.exits).toHaveLength(1);
  const plan = junction.interchange!;
  expect(plan.ground.access.length).toBe(plan.ramps.reduce((n, r) => n + r.points.length - 1, 0));
  expect(plan.upperStart).toBeGreaterThan(0);
  expect(junction.interchange!.ramps.map(r => [r.from, r.to])).toEqual([[0, 1], [2, 1], [3, 0], [3, 2]]);
  const branch = network.routes.find(r => r.id === junction.exits[0])!;
  expect(branch.road.openings).toHaveLength(4);
  const start = branch.road.samples[0];
  const split = junction.interchange!.ramps.filter(r => r.turn === 'right');
  for (const r of split) {
    const p = r.from === 3 ? r.points[0] : r.points.at(-1)!;
    expect(Math.hypot(p.x - start.position.x, p.z - start.position.z)).toBeLessThan(40);
    expect(p.halfWidth).toBeGreaterThan(4);
  }
  for (const ramp of junction.interchange!.ramps) {
    const p = ramp.from === 3 ? ramp.points[0] : ramp.points.at(-1)!;
    expect(branch.road.nearest(p.x, p.z)?.opening).toBeDefined();
  }
});

it.each(['three', 'four'] as const)('previews every directional exit from the correct arm of a %s-way interchange', interchangeLayout => {
  const settings = { ...options, interchangeLayout, rampCount: 8 };
  const road = new RoadSpine('previews', terrain, settings), network = new RoadNetwork('previews', terrain, settings, road);
  while (!road.advanceToDistance(16000)) { /* load the approach */ }
  const p = road.samples.find(p => p.distance >= 12000)!.position;
  for (let i = 0; i < 30; i++) network.update(p.x, p.z, p.y + 1, 4000);
  const samples = network.routes.flatMap(r => r.road.samples);
  const j = network.junctions[0], plan = j.interchange!;
  const boards = destinationBoards(samples, [], [], [], [j], false);
  for (const ramp of plan.ramps) {
    const start = ramp.points[0];
    const label = ramp.turn === 'left' ? '互通左转' : '互通右转';
    const match = boards.find(b => b.label === label && Math.hypot(b.sample.position.x - start.x, b.sample.position.z - start.z) < 400);
    expect(match, `${ramp.from} → ${ramp.to}`).toBeDefined();
    const travel = match!.sample.heading + (match!.side === 1 ? 0 : Math.PI);
    expect(Math.cos(travel - j.sample.heading - ramp.from * Math.PI / 2)).toBeCloseTo(1);
  }
  const signs = new RoadSigns(new Scene(), settings);
  signs.update(samples, [], [], 1, 0, 0, [], [j]);
  const tiles = signs.boards.geometry.getAttribute('signTile');
  const labels = Array.from({ length: signs.boards.count }, (_, i) => signLabels[tiles.getX(i)]);
  for (const turn of ['LEFT', 'RIGHT'])
    expect(labels.filter(label => label === turn + ' >\n200 M')).toHaveLength(plan.ramps.length / 2);
  const markers: { at: Vector3; facing: Vector3; label: string }[] = [];
  labels.forEach((label, i) => {
    if (label !== '<' && label !== '>') return;
    const matrix = new Matrix4();
    signs.boards.getMatrixAt(i, matrix);
    markers.push({ at: new Vector3().setFromMatrixPosition(matrix).add(signs.boards.position),
      facing: new Vector3().setFromMatrixColumn(matrix, 2), label });
  });
  for (const ramp of plan.ramps) {
    const side = ramp.turn === 'left' ? 1 : -1;
    const matches = markers.filter(({ at, facing, label }) => ramp.points.some((p, i) => {
      if (i <= ramp.entryEnd || i >= ramp.exitStart || Math.abs(at.y - p.y - 1.85) > .05) return false;
      const a = ramp.points[i - 1], b = ramp.points[i + 1], angle = Math.atan2(b.x - a.x, a.z - b.z);
      return label === (side > 0 ? '<' : '>') && facing.z * Math.cos(angle) - facing.x * Math.sin(angle) > .95
        && Math.hypot(at.x - p.x - side * Math.cos(angle) * 3.9, at.z - p.z - side * Math.sin(angle) * 3.9) < .1;
    }));
    expect(matches.length).toBeGreaterThanOrEqual(4);
  }
  signs.dispose();
});

it('keeps highway shoulders protected and joins merge rails beyond both access boundaries', () => {
  const context = { seed: 'shoulders', options, bridges: [], tunnels: [], services: [] };
  for (let distance = 0; distance < 5000; distance += 160)
    expect(hasRoadBarrier(context, { ...center, distance }, 1)).toBe(true);
  expect(hasRoadBarrier(context, { ...center, opening: 1 }, 1)).toBe(false);
  const samples = Array.from({ length: 701 }, (_, i) => ({ ...center, distance: 2 * i + .5, position: { ...center.position, z: 700 - 2 * i - .5 } }));
  const { barriers } = serviceMerge(samples, 700, options);
  for (const sign of [-1, 1]) for (const edge of [155, 650])
    expect(barriers.some(({ a, b }) => (a.z - edge * sign) * (b.z - edge * sign) <= 0)).toBe(true);
});
