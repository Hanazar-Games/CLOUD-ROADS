import { expect, it, vi } from 'vitest';
import { Scene } from 'three';
import { airportInterchange } from '../src/aviation/AirportInterchange';
import { destinationBoards } from '../src/road/DestinationBoards';
import { RoadNetwork } from '../src/road/RoadNetwork';
import { RoadSigns } from '../src/road/RoadSigns';
import { roadProfile } from '../src/road/RoadProfile';
import { RoadSpine } from '../src/road/RoadSpine';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { DrivingSurface } from '../src/vehicle/DrivingSurface';
import { VehiclePhysics } from '../src/vehicle/VehiclePhysics';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';

it.each(['mountain', 'highway'] as const)('leaves truck clearance between stacked turns on steep %s approaches', roadType => {
  const seed = 'CHECK7', options = { ...DEFAULT_OPTIONS, roadType, roadWidth: 12, routeStyle: 5 as const, highwayRadius: 50, maxGrade: .4 };
  const h = new HeightFunction(seed, options.terrain, roadType, options);
  const road = new RoadSpine(h.mainRoad), network = new RoadNetwork(seed, h, options, road);
  for (const route of network.routes) while (!route.road.advanceToDistance(800)) { /* load both approaches */ }
  const connections = airportInterchange(network.routes, options);
  const surface = new DrivingSurface({ seed, options, network, road, bridges: [], tunnels: [], services: [], connections,
    groundHeight: () => -1000 });
  for (const { a } of connections[0].ground.access)
    expect(surface.ceiling(a.x, a.z, a.y) - a.y).toBeGreaterThan(6);
});

it.each([
  ['mountain', 5, false], ['avenue', 12, false], ['highway', 12, false], ['highway', 6, true],
] as const)('drives the %s airport ramps at width %i (one way %s)', (roadType, roadWidth, oneWay) => {
  const seed = 'CLOUD-ROAD-001', options = { ...DEFAULT_OPTIONS, roadType, roadWidth, oneWay };
  const h = new HeightFunction(seed, options.terrain, roadType, options);
  const road = new RoadSpine(h.mainRoad), network = new RoadNetwork(seed, h, options, road);
  for (const route of network.routes) while (!route.road.advanceToDistance(1200)) { /* load both approaches */ }
  const connections = airportInterchange(network.routes, options);
  const surface = new DrivingSurface({ seed, options, network, road, bridges: [], tunnels: [], services: [], connections,
    groundHeight: () => -1000 });
  expect(connections).toHaveLength(2);
  const ground = connections[0].ground;
  const splits = ground.access.filter(({ a, b }) => a.direction && !b.merge && a.merge);
  expect(splits).toHaveLength(oneWay ? 4 : 8);
  expect(ground.access.some(({ a }) => a.x < -320 && !a.direction)).toBe(true);
  for (const link of connections) expect(link.accessWindows).toHaveLength(oneWay ? 2 : 4);
  const signs = destinationBoards(network.routes.flatMap(r => r.road.samples), connections, [], [], [], oneWay);
  expect(new Set(signs.map(b => b.sample.routeId ?? 'root'))).toEqual(new Set(oneWay ? ['back'] : ['root', 'back']));
  expect(signs.every(b => b.label === '机场高速' && b.side === -1 && b.sample.distance > 180)).toBe(true);
  const boards = new RoadSigns(new Scene(), options);
  const panels = vi.spyOn(boards.directions, 'place');
  boards.update(road.samples, [], connections, 1, 0, 0);
  const turns = panels.mock.calls.map(([, panel]) => panel).filter(p => p.label === '机场航站楼' && !p.km);
  expect(turns.length).toBeGreaterThanOrEqual(oneWay ? 1 : 2);
  boards.dispose();
  const { position: p } = road.generator.start;
  const x = p.x + roadProfile(options).lanes.at(-1)!.offset;
  expect(surface.sample(x, p.z, p.y + 1).height).toBeCloseTo(p.y, 3);
  if (!oneWay) expect(surface.ceiling(x, p.z, p.y) - p.y).toBeGreaterThan(6);
  const car = new VehiclePhysics('sedan');
  const ramps = connections[0].ground.access.filter(e => e.a.direction);
  expect(Math.max(...ramps.map(e => e.a.y)) - p.y).toBeGreaterThan(24);
  for (const { a, b } of ramps) expect(Math.abs(a.y - b.y)).toBeLessThan(.11 * Math.hypot(a.x - b.x, a.z - b.z));
  for (const { a, b } of ramps) {
    const [from, to] = a.direction! > 0 ? [a, b] : [b, a];
    surface.level = from.y + .015;
    car.reset(from.x, from.z, Math.atan2(to.x - from.x, from.z - to.z), surface.sample);
    car.x = to.x; car.z = to.z;
    expect(surface.constrain(car, from.x, from.z)).toBe(false);
    expect(surface.sample(to.x, to.z).height).toBeCloseTo(to.y, 1);
  }
});
