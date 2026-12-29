import { expect, it } from 'vitest';
import { RoadSpine } from '../src/road/RoadSpine';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { DEFAULT_OPTIONS, WORLD_TRIPS } from '../src/world/WorldOptions';
import { RoadNetwork } from '../src/road/RoadNetwork';
import { DrivingSurface } from '../src/vehicle/DrivingSurface';
import { roadProfile } from '../src/road/RoadProfile';
import { roadFrame } from '../src/road/RoadFrame';
import { VehiclePhysics } from '../src/vehicle/VehiclePhysics';

const flat = { sample: () => 100 };
const options = { ...DEFAULT_OPTIONS, terrain: 'meadow' as const, routeStyle: 1 as const };

function visit(network: RoadNetwork, distance = 20000): void {
  const road = network.active.road;
  while (!road.advanceToDistance(distance + 4000)) { /* Stream to the next exit. */ }
  const point = road.segments.find(s => s.start.distance <= distance && s.end.distance >= distance)!.atDistance(distance).position;
  for (let i = 0; i < 180; i++) network.update(point.x, point.z, point.y + 1, 4000);
}

it('creates one interchange with three directions at each 20 km milestone without duplicate branches', () => {
  const settings = { ...options, routeStyle: 0 as const };
  const road = new RoadSpine('milestones', flat, settings), network = new RoadNetwork('milestones', flat, settings, road);
  for (let i = 0; i < 160; i++) network.update(128, 128, 101, 4000);
  expect(network.junctions).toHaveLength(0);
  expect(network.routes).toHaveLength(2);
  const ids: string[][] = [];
  for (const distance of [20000, 40000, 60000]) {
    visit(network, distance);
    const junctions = network.junctions.filter(j => j.route === 'root');
    expect(junctions).toHaveLength(1);
    expect(junctions[0].distance).toBeCloseTo(distance, 4);
    expect(junctions[0].exits).toHaveLength(3);
    expect(junctions[0].ramps.map(r => r.direction)).toEqual(['left', 'right', 'return']);
    ids.push(junctions[0].exits);
  }
  expect(new Set(ids.flat()).size).toBe(9);
  const replay = road.fork();
  while (!replay.advanceToDistance(24000)) { /* Recreate a discarded exit window. */ }
  const p = replay.segments.find(s => s.start.distance <= 20000 && s.end.distance >= 20000)!.atDistance(20000).position;
  for (let i = 0; i < 300; i++) network.update(p.x, p.z, p.y + 1, 4000);
  expect(network.junctions.find(j => j.route === 'root')?.exits).toEqual(ids[0]);
});

it.each(['mountain', 'highway'] as const)('can disable %s junctions while retaining the continuous road in both directions', roadType => {
  const settings = { ...options, roadType, junctions: false, interchanges: false };
  const root = new RoadSpine('optional', flat, settings), network = new RoadNetwork('optional', flat, settings, root);
  for (let i = 0; i < 160; i++) network.update(128, 128, 101, 4000);
  expect(network.junctions).toHaveLength(0);
  expect(network.routes.map(route => route.id).sort()).toEqual(['back', 'root']);
  expect(root.openings).toHaveLength(0);
  expect(network.nearest(128, 400)!.sample.position.z).toBeGreaterThan(300);
});

it('extends an oriented road east or south and replays its geometry after returning', () => {
  const base = new RoadSpine('axis', flat, options);
  for (const heading of [Math.PI / 2, Math.PI]) {
    const road = new RoadSpine('axis', flat, options, { ...base.generator.start, heading });
    const x = 128 + Math.sin(heading) * 18000, z = 128 - Math.cos(heading) * 18000;
    for (let i = 0; i < 1000 && !road.update(road.coordinate(x, z)); i++) { /* Stream in bounded steps. */ }
    expect(road.segments.at(-1)!.end.distance).toBeGreaterThan(18000);
    const sample = road.nearest(x, z)!;
    expect(Math.abs(sample.heading - heading)).toBeLessThan(1.1);
    for (let i = 0; i < 1000 && !road.update(road.coordinate(128, 128)); i++) { /* Return to the origin. */ }
    expect(road.segments[0].start.position).toEqual(base.generator.start.position);
  }
});

it.each([
  ['mountain', true, false, 0.06, 'fork'], ['mountain', false, true, 0.06, undefined],
  ['highway', false, true, 0.06, 'stack'], ['highway', true, false, 0.06, undefined],
  ['highway', false, true, 0, 'stack'], ['mountain', true, true, 0.06, 'stack'],
] as const)('independently configures %s forks %s and interchanges %s with grade %s', (roadType, junctions, interchanges, maxGrade, kind) => {
  const settings = { ...options, roadType, junctions, interchanges, maxGrade, routeStyle: 0 as const };
  const root = new RoadSpine('stack', flat, settings), network = new RoadNetwork('stack', flat, settings, root);
  visit(network);
  expect(network.junctions[0]?.kind).toBe(kind);
  if (!kind) { expect(root.openings).toHaveLength(0); expect(network.routes).toHaveLength(2); }
});

it('separates interchange crossings vertically and samples the selected deck', () => {
  const highway = { ...options, roadType: 'highway' as const, routeStyle: 0 as const, maxGrade: 0.06 };
  const root = new RoadSpine('stack', flat, highway), network = new RoadNetwork('stack', flat, highway, root);
  visit(network);
  const junction = network.junctions[0]; expect(junction.kind).toBe('stack');
  const branch = network.routes.find(route => route.id === junction.exits[0])!;
  const point = branch.road.samples[0];
  expect(point.position.y - junction.sample.position.y).toBeCloseTo(12);
  expect(Math.abs(point.heading - junction.sample.heading)).toBeCloseTo(Math.PI / 2);
  const surface = new DrivingSurface({ seed: 'stack', options: highway, road: root, network, bridges: network.active.bridges, tunnels: [], services: [], groundHeight: () => 100 });
  const x = point.position.x + roadProfile(highway).centers[1], z = point.position.z + roadProfile(highway).centers[1];
  surface.level = junction.sample.position.y;
  expect(surface.sample(x, z).height).toBeCloseTo(junction.sample.position.y, 1);
  expect(surface.ceiling(x, z, junction.sample.position.y)).toBeLessThan(point.position.y);
  surface.level = point.position.y;
  expect(surface.sample(x, z).height).toBeCloseTo(point.position.y, 1);
});

it('stays on the through lane across all three Harbor exits and retains the deck when returning from a ramp', () => {
  const seed = 'CLOUD-HARBOR', settings = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) };
  const height = new HeightFunction(seed, settings.terrain, settings.roadType, settings);
  const road = new RoadSpine(height.mainRoad), network = new RoadNetwork(seed, height, settings, road);
  visit(network);
  const junction = network.junctions[0], lane = roadProfile(settings).lanes.at(-1)!.offset;
  expect(junction.ramps).toHaveLength(3);
  const ramps = junction.ramps.map(({ sample, id }) => ({
    entry: sample.distance, branch: network.routes.find(r => r.id === id)!,
  }));
  const follow = (spine: RoadSpine, distance: number) => {
    const p = spine.segments.find(s => s.start.distance <= distance && s.end.distance >= distance)!.atDistance(distance);
    const x = p.position.x + lane * Math.cos(p.heading), z = p.position.z + lane * Math.sin(p.heading);
    network.update(x, z, p.position.y + 1, 4000);
    return Math.abs(spine.nearest(x, z)!.distance - distance);
  };
  for (const { entry } of ramps) {
    for (let d = 0; d <= 200; d += 4) {
      expect(follow(road, entry + d)).toBeLessThan(.1);
      expect(network.active.id).toBe('root');
    }
  }
  const { entry, branch } = ramps.at(-1)!;
  for (let i = 0; i < 30; i++) follow(branch.road, 180);
  expect(network.active.id).toBe(branch.id);
  for (let d = 180; d >= 0; d -= 4) follow(branch.road, d);
  for (let d = 4; d <= 180; d += 4) {
    expect(follow(road, entry - d)).toBeLessThan(.1);
    expect(network.active.id).toBe('root');
  }
});

it('restores a trimmed interchange approach when turning around just beyond the preload radius', () => {
  const settings = { ...options, routeStyle: 0 as const };
  const root = new RoadSpine('turnaround', flat, settings), network = new RoadNetwork('turnaround', flat, settings, root);
  visit(network);
  for (const id of network.junctions[0].exits) {
    const { road, definition } = network.routes.find(r => r.id === id)!;
    const origin = road.generator.start.position.z;
    for (let i = 0; i < 200 && !road.update(origin - 4001); i++) { /* Clear the ramp. */ }
    expect(road.segments[0].start.distance).toBeGreaterThan(0);
    for (let i = 0; i < 200 && !road.update(origin); i++) { /* Return to the ramp. */ }
    expect(road.segments[0]).toBe(definition.prefix[0]);
    expect(road.segments[definition.prefix.length].start.distance).toBe(road.generator.start.distance);
  }
});

it.each([
  ['mountain', 'parent'], ['highway', 'parent'], ['highway', 'opposite'], ['highway', 'branch'], ['mountain', 'branch'],
] as const)('restores a cached %s ramp when returning via the %s road', (roadType, via) => {
  const settings = { ...options, roadType, routeStyle: 0 as const, maxGrade: .06 };
  const root = new RoadSpine('full-interchange', flat, settings), network = new RoadNetwork('full-interchange', flat, settings, root);
  visit(network);
  const junction = network.junctions[0], id = junction.exits[0];
  const branch = network.routes.find(r => r.id === id)!.road.fork();
  const opposite = network.routes.find(r => r.id === junction.exits[1]);
  while (!branch.advanceToDistance(12500)) { /* Locate a distant point on the child road. */ }
  const go = (p: { x: number; y: number; z: number }) => {
    for (let i = 0; i < 80; i++) network.update(p.x, p.z, p.y + 1, 4000);
  };
  const at = (d: number) => branch.segments.find(s => s.start.distance <= d && s.end.distance >= d)!.atDistance(d).position;
  if (via === 'branch') {
    while (!root.advanceToDistance(33000)) { /* Travel past the junction. */ }
    go(root.segments.find(s => s.end.distance >= 32000)!.atDistance(32000).position);
    go(at(900));
    expect(network.active.id).toBe(id);
    expect(network.junctions.find(j => j.id === junction.id)).toBeDefined();
    go(root.segments.find(s => s.end.distance >= 19960)!.atDistance(19960).position);
    expect(network.active.id).toBe('root');
    return;
  }
  go(at(900)); go(at(12000));
  expect(network.active.id).toBe(id);
  expect(network.active.road.segments[0].start.distance).toBeGreaterThan(4000);
  go(via === 'opposite' ? opposite!.road.segments.find(s => s.end.distance >= 900)!.atDistance(900).position : junction.sample.position);
  expect(network.active.id).toBe(via === 'opposite' ? opposite!.id : 'root');
  expect(network.routes.find(r => r.id === id)!.road.segments[0].start.distance).toBe(0);
  go(at(900));
  expect(network.active.id).toBe(id);
});

it('restores the opposite half of the airport road after jumping across the origin', () => {
  const settings = { ...options, routeStyle: 0 as const, landmarkBridges: false };
  const root = new RoadSpine('airport-return', flat, settings), network = new RoadNetwork('airport-return', flat, settings, root);
  for (const z of [128, -11872, 1028, 128, -772]) {
    for (let i = 0; i < 80; i++) network.update(128, z, 102, 4000);
    expect(network.nearest(128, z, 102)!.error).toBeLessThan(.01);
  }
  expect(network.active.id).toBe('root');
});

it('returns through the start and bounds cached branches across repeated choices', () => {
  const root = new RoadSpine('journey', flat, options), network = new RoadNetwork('journey', flat, options, root);
  const settle = (p: {x:number; y:number; z:number}) => { for (let i = 0; i < 200; i++) network.update(p.x, p.z, p.y + 1, 4000); };
  settle({ x:128, y:100, z:128 });
  const back = network.routes.find(route => route.id === 'back')!;
  settle(back.road.samples[200].position);
  expect(network.active.id).toBe('back');
  settle(root.samples[200].position);
  expect(network.active.id).toBe('root');
  for (let choice = 0; choice < 8; choice++) {
    visit(network);
    const junction = network.junctions.find(j => j.route === network.active.id)!;
    expect(junction).toBeDefined();
    const branch = network.routes.find(route => route.id === junction.exits[0])!;
    const samplePosition = { ...branch.road.samples.at(-5)!.position };
    settle(samplePosition);
    expect(network.active.id).toBe(branch.id);
    expect(network.routes.length).toBeLessThanOrEqual(11);
    const version = network.version;
    for (let i = 0; i < 20; i++) network.update(samplePosition.x, samplePosition.z, samplePosition.y + 1, 4000);
    expect(network.version).toBe(version);
  }
});

it.each([['mountain', false, 'roadster', 0], ['mountain', true, 'roadster', 0]] as const)('drives through a %s exit (interchange %s) with %s on ramp %s and continues streaming', (roadType, interchanges, kind, exit) => {
  const settings = { ...options, roadType, interchanges, routeStyle: 0 as const };
  const root = new RoadSpine('drive-fork', flat, settings), network = new RoadNetwork('drive-fork', flat, settings, root);
  visit(network);
  const junction = network.junctions[0], branch = network.routes.find(route => route.id === junction.exits[exit])!;
  const surface = new DrivingSurface({ seed:'drive-fork', options:settings, network, road:root, bridges:[], tunnels:[], services:[], groundHeight:()=>100 });
  const car = new VehiclePhysics(kind), lane = roadProfile(settings).centers.at(-1)! + settings.roadWidth / 4;
  const start = branch.road.samples[0], r = roadFrame(start).right;
  car.reset(start.position.x + r.x * lane, start.position.z + r.z * lane, start.heading, surface.sample);
  car.ignition = 'running'; car.parked = false; car.speed = 10;
  let reached = 0;
  const finish = branch.definition.prefix.at(-1)!.end.distance + 160;
  for (let frame = 0; frame < 24000 && reached < finish; frame++) {
    const near = branch.road.nearest(car.x, car.z)!, targetDistance = near.distance + 20;
    const target = branch.road.samples.find(p => p.distance >= targetDistance)!;
    const { right } = roadFrame(target);
    const dx = target.position.x + right.x * lane - car.x, dz = target.position.z + right.z * lane - car.z;
    const error = Math.atan2(Math.sin(Math.atan2(dx, -dz) - car.heading), Math.cos(Math.atan2(dx, -dz) - car.heading));
    const steering = Math.atan(2 * car.wheelbase * Math.sin(error) / Math.hypot(dx, dz)) * (1 + Math.abs(car.speed) / 28) / car.profile.steer;
    const x = car.x, z = car.z; surface.level = car.y - car.profile.radius - car.profile.rest;
    car.update(1 / 60, { throttle:car.speed < 12 ? 0.4 : 0, steer:steering, handbrake:false }, surface.sample);
    surface.constrain(car, x, z);
    if (frame % 20 === 0) network.update(car.x, car.z, car.y, 4000);
    reached = branch.road.nearest(car.x, car.z)!.distance;
    expect(Number.isFinite(car.y)).toBe(true);
    expect(car.y).toBeGreaterThan(99);
    expect(Math.abs(car.y - branch.road.nearest(car.x, car.z)!.position.y)).toBeLessThan(3);
  }
  expect(reached).toBeGreaterThan(finish);
  expect(network.active.id).toBe(branch.id);
  expect(branch.road.samples.at(-1)!.distance).toBeGreaterThan(4000);
}, 60000);

it('starts with connected roads in both directions and activates a driven branch', () => {
  const road = new RoadSpine('network', flat, options), network = new RoadNetwork('network', flat, options, road);
  for (let i = 0; i < 500 && !network.update(128, 128, 101, 4000); i++) { /* Initial streaming. */ }
  expect(network.nearest(128, 400)!.sample.position.z).toBeGreaterThan(300);
  visit(network);
  const fork = network.junctions[0]; expect(fork).toBeDefined();
  const branch = network.routes.find(route => route.id === fork.exits[0])!;
  const sample = branch.road.samples.at(-20)!;
  for (let i = 0; i < 500 && !network.update(sample.position.x, sample.position.z, sample.position.y + 1, 4000); i++) { /* Choose by position. */ }
  expect(network.active.id).toBe(branch.id);
  expect(network.active.road.samples.at(-1)!.distance).toBeGreaterThan(sample.distance + 1500);
});
