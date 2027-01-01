import { Matrix4, MeshStandardMaterial, Raycaster, Scene, Vector3, type InstancedMesh } from 'three';
import { expect, it } from 'vitest';
import { BridgeDeck } from '../src/bridge/BridgeDeck';
import { BridgeDetector } from '../src/bridge/BridgeDetector';
import { roadFrame } from '../src/road/RoadFrame';
import { roadProfile } from '../src/road/RoadProfile';
import { RoadSegment, type RoadSample } from '../src/road/RoadSegment';
import { RoadSigns } from '../src/road/RoadSigns';
import { destinationBoards } from '../src/road/DestinationBoards';
import { RoadSpine } from '../src/road/RoadSpine';
import { signLabels } from '../src/road/SignAtlas';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { DrivingSurface } from '../src/vehicle/DrivingSurface';
import { VehiclePhysics } from '../src/vehicle/VehiclePhysics';
import { DEFAULT_OPTIONS, WORLD_TRIPS, type WorldOptions } from '../src/world/WorldOptions';

const highway = { ...DEFAULT_OPTIONS, roadType: 'highway' as const, roadWidth: 12, maxGrade: .24,
  highwayRadius: 50, routeStyle: 5 as const, landmarkBridges: false };

it.each(['mountain', 'avenue', 'highway'] as const)('faces one-way %s direction signs towards approaching drivers only', roadType => {
  const options = { ...DEFAULT_OPTIONS, roadType, oneWay: true };
  const start = new RoadSpine('one-way', { sample: () => 0 }, options).generator.start;
  for (const back of [false, true]) {
    const piece = new RoadSegment({ ...start, distance: 990, routeId: back ? 'back' : undefined }, 0, 0);
    const samples = [piece.sample(0), piece.sample(.12)];
    const signs = new RoadSigns(new Scene(), options);
    signs.update(samples, [], [], 1, 0, 0);
    expect(signs.posts.count).toBe(1);
    const matrix = new Matrix4();
    signs.boards.getMatrixAt(0, matrix);
    expect(Math.sign(matrix.elements[10])).toBe(back ? -1 : 1);
    signs.dispose();
  }
});

it('marks a nearby garage exit before the first long-range preview fits', () => {
  const road = new RoadSpine('nearby', { sample: () => 100 }, { ...highway, routeStyle: 0 });
  while (!road.advanceToDistance(1000)) { /* load */ }
  const samples = road.samples;
  const garage = { id: -2, sample: samples[300], start: 100, end: 1100, ground: { pads: [], access: [], barriers: [], elevated: true },
    accessWindows: [{ start: 180, end: 265, side: 1 }] };
  const signs = destinationBoards(samples, [garage], [], [], [], false);
  expect(signs).toHaveLength(1);
  expect(signs[0]).toMatchObject({ label: '停车场出口', side: 1, km: '0.1' });
  expect(signs[0].sample.distance).toBeLessThan(130);
  expect(Math.abs(signs[0].sample.distance - 80)).toBeGreaterThan(15);
});

it('counts down to station exits and landmarks on the correct carriageway and route', () => {
  const road = new RoadSpine('signs', { sample: () => 100 }, { ...highway, routeStyle: 0 });
  while (!road.advanceToDistance(6000)) { /* load both approaches */ }
  const samples = road.samples, sample = samples[1200];
  const station = { id: -10, stationId: 5, stationName: '云海006', sample, start: 2000, end: 2800,
    ground: { pads: [], access: [], barriers: [], elevated: true },
    accessWindows: [{ start: 2100, end: 2150, side: 1 }, { start: 2650, end: 2700, side: -1 }] };
  const bridge = { start: samples[2100], end: samples[2300], openStart: false, openEnd: false, samples: [], depth: 80 };
  const boards = destinationBoards(samples, [station, { ...station, sample: { ...sample, routeId: 'side' }, stationName: '其他' }], [], [bridge], [], false);
  for (const side of [1, -1]) {
    const approach = boards.filter(b => b.side === side && b.label.includes('云海006站'));
    expect(approach.length).toBeGreaterThanOrEqual(2);
    for (const b of approach) expect(b.km).toBe(((side > 0 ? 2100 - b.sample.distance : b.sample.distance - 2700) / 1000).toFixed(1));
  }
  expect(boards.some(b => b.label.includes('其他'))).toBe(false);
  expect(boards.some(b => b.label.includes('桥'))).toBe(true);
});

function fixture(seed: string, options: Readonly<WorldOptions>, distance: number, pass = false) {
  const terrain = new HeightFunction(seed, options.terrain, options.roadType, options);
  const road = new RoadSpine(terrain.mainRoad);
  while (!road.advanceToDistance(distance + 100)) { /* Load the full span. */ }
  const at = road.samples.findIndex(sample => sample.distance >= distance), sample = road.samples[at];
  const bridges = new BridgeDetector(terrain, options).detect(road.samples);
  const scene = new Scene(), signs = new RoadSigns(scene, options);
  signs.update(road.samples.slice(at - 1, at + 1), [], [], 1, 0, 0, pass ? [{ ...sample }] : [], [], bridges);
  scene.updateMatrixWorld(true);
  const tiles = signs.boards.geometry.getAttribute('signTile');
  const labels = Array.from({ length: signs.boards.count }, (_, i) => signLabels[tiles.getX(i)]);
  return { signs, sample, bridges, labels, road };
}

function frame(sample: RoadSample) {
  const { right, normal } = roadFrame(sample);
  return new Matrix4().makeBasis(new Vector3().copy(right), new Vector3().copy(normal), new Vector3().copy(sample.tangent).negate())
    .setPosition(new Vector3().copy(sample.position));
}

function instances(mesh: InstancedMesh, inverse?: Matrix4) {
  return Array.from({ length: mesh.count }, (_, i) => {
    const matrix = new Matrix4();
    mesh.getMatrixAt(i, matrix);
    matrix.setPosition(new Vector3().setFromMatrixPosition(matrix).add(mesh.position));
    if (inverse) matrix.premultiply(inverse);
    const center = new Vector3().setFromMatrixPosition(matrix);
    const width = Math.abs(matrix.elements[0]) + Math.abs(matrix.elements[4]) + Math.abs(matrix.elements[8]);
    return { center, width,
      low: center.y - matrix.elements[5] / 2, high: center.y + matrix.elements[5] / 2 };
  });
}

function checkCollision(surface: DrivingSurface, sample: RoadSample, center: Vector3) {
  const local = frame(sample), side = Math.sign(center.x);
  const inside = (gap: number) => new Vector3(center.x - side * gap, 0, center.z).applyMatrix4(local);
  const previous = inside(2), walker = inside(.32);
  expect(surface.constrainWalker(walker, previous.x, previous.z)).toBe(true);
  const car = new VehiclePhysics('sedan');
  car.reset(previous.x, previous.z, sample.heading, surface.sample);
  const target = inside(car.profile.width / 2);
  car.x = target.x; car.z = target.z;
  expect(surface.constrain(car, previous.x, previous.z)).toBe(true);
}

it.each([
  ['CLOUD-ROAD-001', DEFAULT_OPTIONS, 2000, '40'],
  ['CLOUD-RIDGE', highway, 6000, '20'],
] as const)('anchors marker stacks in the banked bridge deck at %s and supports the speed limits', (seed, options, distance, limit) => {
  const { signs, sample, bridges, labels, road } = fixture(seed, options, distance);
  const surface = new DrivingSurface({ seed, road, options, bridges, services: [], tunnels: [], groundHeight: () => -50 });
  const deck = new BridgeDeck(new MeshStandardMaterial(), options);
  deck.rebuild(bridges, 0, 0);
  const ray = new Raycaster();
  const local = frame(sample), inverse = local.clone().invert();
  ray.ray.direction.copy(roadFrame(sample).normal).negate();
  expect(labels).toContain(limit);
  expect(signs.posts.count).toBe(2);
  const edge = roadProfile(options).outerHalfWidth;
  for (const post of instances(signs.posts, inverse)) {
    const offset = Math.abs(post.center.x);
    expect(Math.abs(offset - edge - .25) + post.width / 2).toBeLessThan(.175);
    ray.ray.origin.copy(post.center).applyMatrix4(local);
    const hit = ray.intersectObject(deck)[0];
    const depth = hit.point.applyMatrix4(inverse).y - post.low;
    expect(depth).toBeGreaterThan(0);
    expect(depth).toBeLessThan(.35);
    const boards = instances(signs.backs, inverse).filter(b => Math.hypot(b.center.x - post.center.x, b.center.z - post.center.z) < .3);
    expect(boards.length).toBeGreaterThanOrEqual(3);
    expect(post.high).toBeGreaterThan(Math.max(...boards.map(b => b.low)));
    expect(Math.min(...boards.map(b => b.low))).toBeGreaterThan(5);
    checkCollision(surface, sample, post.center);
  }
  for (const [i, board] of instances(signs.boards).entries()) {
    const matrix = new Matrix4();
    signs.boards.getMatrixAt(i, matrix);
    ray.ray.direction.setFromMatrixColumn(matrix, 2).negate();
    ray.ray.origin.copy(board.center).sub(ray.ray.direction);
    expect(ray.intersectObjects([signs.boards, signs.backs, signs.posts])[0].object === signs.boards).toBe(true);
  }
  deck.geometry.dispose(); deck.material.dispose(); signs.dispose();
});

it.each([
  ['CLOUD-ROAD-001', highway, 6000],
  ['CLOUD-RIDGE', highway, 6000],
  ['CLOUD-RIDGE', { ...highway, ...WORLD_TRIPS.get('CLOUD-RIDGE'), routeStyle: 5 as const, maxGrade: .24 }, 1152],
] as const)('separates simultaneous panels at %s', (seed, options, distance) => {
  const { signs, sample, labels } = fixture(seed, options, distance);
  expect(labels.some(label => label === '<' || label === '>')).toBe(true);
  expect(labels).toContain(distance === 6000 ? 'KM' : 'STEEP');
  const posts = instances(signs.posts), boards = instances(signs.backs, frame(sample).invert());
  expect(posts).toHaveLength(2);
  for (const [i, a] of boards.entries()) for (const b of boards.slice(i + 1)) {
    const gap = Math.abs(a.center.x - b.center.x) - (a.width + b.width) / 2;
    expect(Math.max(gap, a.low - b.high, b.low - a.high)).toBeGreaterThanOrEqual(-.001);
  }
  signs.dispose();
});

it('moves the bridge sign away from a lamp across a long steep sample', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'avenue' as const, maxGrade: .4, routeStyle: 2 as const, landmarkBridges: false,
    elevationMode: 'fixed' as const, altitudeMin: 2300, altitudeMax: 2300 };
  const { signs, sample, labels, road } = fixture('LAMP-0', options, 5000);
  expect(labels).toContain('KM');
  const i = road.samples.indexOf(sample);
  expect(road.samples[i - 1].distance).toBeLessThan(5000);
  expect(sample.distance).toBeGreaterThan(5006);
  for (const post of instances(signs.posts, frame(sample).invert())) expect(Math.abs(post.center.z)).toBeGreaterThan(.45);
  signs.dispose();
});

it('combines pass labels and a bend warning at the same bridge sample', () => {
  const options = { ...DEFAULT_OPTIONS, routeStyle: 5 as const, maxGrade: .24, landmarkBridges: false, mountainDensity: 2 };
  const { signs, sample, labels } = fixture('PASS-28', options, 13152, true);
  expect(sample.distance).toBeCloseTo(13155.191, 2);
  expect(labels).toContain('PASS');
  expect(labels).toContain('>');
  expect(signs.posts.count).toBe(2);
  const boards = instances(signs.backs, frame(sample).invert());
  for (const side of [-1, 1]) {
    const rows = boards.filter(b => Math.sign(b.center.x) === side).sort((a, b) => a.low - b.low);
    expect(rows[1].low).toBeGreaterThan(rows[0].high);
  }
  signs.dispose();
});

it('keeps the camera gantry in the bridge guardrails with its signs in front of the crossbar', () => {
  const start = new HeightFunction('CLOUD-RIDGE', 'alpine', 'highway', highway).mainRoad.start;
  const bend = new RoadSegment({ ...start, distance: 466 }, .65, .22, 100);
  const road = new RoadSpine('CLOUD-RIDGE', undefined, highway, undefined, [bend]);
  const samples = road.samples;
  const at = samples.findIndex(s => s.distance >= 516), sample = samples[at];
  const scene = new Scene(), signs = new RoadSigns(scene, highway);
  const bridges = new BridgeDetector({ sample: () => -1000 }, highway).detect(samples);
  const surface = new DrivingSurface({ seed: 'CLOUD-RIDGE', road, options: highway, bridges, services: [], tunnels: [], groundHeight: () => -1000 });
  signs.update(samples.slice(at - 1, at + 1), [], [], 1, 0, 0, [], [], bridges);
  scene.updateMatrixWorld(true);
  const edge = roadProfile(highway).outerHalfWidth;
  const feet = instances(signs.cameras, frame(sample).invert()).filter(c => c.high - c.low > 7);
  expect(feet).toHaveLength(2);
  for (const foot of feet) {
    expect(Math.abs(Math.abs(foot.center.x) - edge - .25) + foot.width / 2).toBeLessThan(.175);
    checkCollision(surface, sample, foot.center);
  }
  const ray = new Raycaster(), matrix = new Matrix4();
  for (let i = 0; i < signs.boards.count; i++) {
    signs.boards.getMatrixAt(i, matrix);
    ray.ray.direction.setFromMatrixColumn(matrix, 2).negate();
    ray.ray.origin.set(0, -.47, 0).applyMatrix4(matrix).add(signs.boards.position).sub(ray.ray.direction);
    expect(ray.intersectObjects([signs.boards, signs.cameras])[0].object === signs.boards).toBe(true);
  }
  signs.dispose();
});
