import { expect, it } from 'vitest';
import { Group, Scene } from 'three';
import { RailDistricts } from '../src/world/RailDistricts';
import { DEFAULT_METRO_SETTINGS, readRailGeometry, serviceLayout } from '../src/metro/MetroConfig';
import { ServiceMesh } from '../src/service/ServiceMesh';
import { ServiceTerrain } from '../src/service/ServiceTerrain';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { RailTunnelLand } from '../src/metro/RailTunnelLand';
import { railLocal, railWorld } from '../src/metro/RailFrame';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { RoadNetwork } from '../src/road/RoadNetwork';
import { hasRoadBarrier } from '../src/road/RoadProtection';
import { destinationBoards } from '../src/road/DestinationBoards';
import { RoadSpine } from '../src/road/RoadSpine';
import { accessQuads, ribbonHeight } from '../src/road/SurfaceRibbon';
import { DrivingSurface } from '../src/vehicle/DrivingSurface';
import { VehiclePhysics } from '../src/vehicle/VehiclePhysics';
import { stationRoads } from '../src/world/StationRoads';
import { DEFAULT_OPTIONS, WORLD_TRIPS } from '../src/world/WorldOptions';

function setup(id: number, straight = false, seed = 'CLOUD-ROAD-001', preset = WORLD_TRIPS.get(seed), buried = false) {
  const options = straight ? { ...DEFAULT_OPTIONS, routeStyle: 0 as const, terrain: 'meadow' as const }
    : { ...DEFAULT_OPTIONS, ...preset };
  const height = new HeightFunction(seed, options.terrain, options.roadType, options, buried
    ? { firstGap: 1359, secondGap: 1425, track: readRailGeometry({ structure: 'buried', tracks: 4, cityDensity: 100 }) } : undefined);
  return stationSetup(height, seed, options, id);
}

function stationSetup(height: HeightFunction, seed: string, options: typeof DEFAULT_OPTIONS, id: number) {
  const line = height.metroLine, station = line.stationAt(id), court = line.stationForecourt(station);
  const target = railWorld(station.x, court.startZ), elevation = height.airports[0].elevation;
  const road = new RoadSpine(height.mainRoad), network = new RoadNetwork(seed, height, options, road);
  for (let i = 0; i < 250 && !network.update(target.x, target.z, elevation + court.startY, 4000); i++) { /* stream */ }
  const routes = network.routes;
  const samples = routes.flatMap(r => r.road.samples), tunnels = routes.flatMap(r => r.tunnels);
  const corridor = new RoadCorridor(routes.flatMap(r => RoadCorridor.fromSamples(r.road.samples, r.bridges, options, r.tunnels).edges),
    options, routes.flatMap(r => r.services.map(s => s.ground)));
  const connections = stationRoads(height, samples, tunnels, corridor, target.z);
  const surface = new DrivingSurface({ seed, options, network, road, bridges: [], tunnels, services: [], connections,
    groundHeight: () => -1000 });
  return { height, samples, target, elevation, line, station, court, corridor, connections, surface, tunnels, options, routes, network };
}

it('keeps the first station feeder clear of the spiral garage wall', () => {
  const seed = 'CLOUD-ROAD-001', options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) };
  const height = new HeightFunction(seed, options.terrain, options.roadType, options, serviceLayout(DEFAULT_METRO_SETTINGS));
  const { line, station, connections } = stationSetup(height, seed, options, 0);
  const { ramp } = line.hallPlan(station);
  const access = connections.find(s => s.stationId === 0)!.ground.access;
  for (const { a } of access) {
    if (a.taxi) continue;
    const p = railLocal(a.x, a.z), x = p.x - station.x - ramp.x;
    if (Math.abs(x) > 30) continue;
    const z = p.z - line.centerZ(p.x) + line.centerZ(station.x) - ramp.z;
    expect(Math.hypot(x, z) - a.halfWidth!).toBeGreaterThan(ramp.outer + .55);
  }
});

it.each([320, 420])('rejects obstructed ocean approaches and keeps all roads clear of %i m ramps', rampRadius => {
  const { height, samples, tunnels, corridor: base, target, options, network, connections } =
    setup(13, false, 'CLOUD-OCEAN', { ...WORLD_TRIPS.get('CLOUD-OCEAN'), rampRadius });
  const grounds = network.junctions.flatMap(j => j.interchange ? [j.interchange.ground] : j.protection ? [j.protection] : []);
  const corridor = new RoadCorridor(base.edges, options, [...base.services.sites, ...grounds]);
  let probes = 0;
  const distance = corridor.distance.bind(corridor);
  corridor.distance = (...args) => { probes++; return distance(...args); };
  const roads = stationRoads(height, samples, tunnels, corridor, target.z);
  expect(connections.map(site => site.stationId).sort()).toEqual([12, 13, 14]);
  expect(roads.map(site => site.stationId)).toEqual([12, 13]);
  expect(roads[0].accessWindows).toHaveLength(2);
  expect(roads[1].sample).toBe(roads[0].sample);
  expect(roads[1].accessWindows).toEqual([]);
  for (const { ground } of roads) {
    expect(ground.access.every(({ a }) => a.cutRadius !== undefined)).toBe(true);
    expect(ground.access.every(({ b }) => b.cutRadius !== undefined)).toBe(true);
    for (const { a: p } of ground.access)
      expect(corridor.services.overlapsFootprint({ minX: p.x, maxX: p.x, minZ: p.z, maxZ: p.z }, 8, -Infinity, Infinity)).toBe(false);
  }
  expect(probes).toBeLessThan(8000);
});

it.each([1, 2, 3])('widens highway station links to %i lanes per direction between the crossing and forecourt', roadLanes => {
  const roadWidth = roadLanes * 3 + 3;
  const { connections, surface } = setup(2, false, 'CLOUD-ROAD-001', { roadType: 'highway', roadWidth, roadLanes });
  const site = connections.find(s => s.stationId === 2)!;
  const wide = site.ground.access.filter(({ a, b }) => a.halfWidth === roadWidth + 4.4 && b.halfWidth === a.halfWidth);
  expect(wide.length).toBeGreaterThan(5);
  const { a, b } = wide[Math.floor(wide.length / 2)];
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const at = (offset: number) => ({ x: a.x + (a.z - b.z) * offset / length, z: a.z + (b.x - a.x) * offset / length, y: a.y + .015 });
  const terrain = new ServiceTerrain([site.ground]);
  for (const side of [-1, 1]) {
    const shoulder = at(side * (a.halfWidth! + 5.5));
    expect(terrain.height(shoulder.x, shoulder.z, a.y + 80, Infinity, 10)).toBeLessThan(a.y);
    const near = at(side * 4);
    expect(surface.constrainWalker(at(0), near.x, near.z)).toBe(true);
    for (let lane = 0; lane < roadLanes; lane++) {
      const p = at(side * (3.2 + roadWidth / roadLanes * (lane + .5)));
      surface.level = p.y;
      expect(surface.sample(p.x, p.z).loose).not.toBe(true);
      expect(surface.constrainWalker(p, near.x, near.z)).toBe(false);
    }
  }
  expect(site.ground.access.find(e => e.a.merge)?.a.halfWidth).toBe(4);
  expect(site.ground.access.some(e => e.a.taxi === 3 && e.a.halfWidth === 5.5)).toBe(true);
});

it.each([[0, false], [1, false], [2, false], [4, false], [14, false], [8, true]] as const)(
  'joins the actual road shoulder to both station approaches at station %i (straight %s)', (id, straight) => {
    const { target, elevation, line, station, court, connections, surface, samples, tunnels, options, routes } = setup(id, straight);
    const site = connections.find(s => s.stationId === id)!;
    expect(site).toBeDefined();
    const { sample, ground, accessWindows } = site;
    expect(samples).toContain(sample);
    expect(tunnels.some(t => t.start.routeId === sample.routeId && sample.distance >= t.start.distance - 12 && sample.distance <= t.end.distance + 12)).toBe(false);
    const route = routes.find(r => (sample.routeId ?? 'root') === r.id)!;
    const context = { seed: route.seed, options, bridges: route.bridges, tunnels: route.tunnels, services: [site] };
    expect(hasRoadBarrier(context, sample, accessWindows![0].side)).toBe(false);
    const ribbons = accessQuads(ground.access);
    expect(site.crossroadSide).toBeDefined();
    expect(accessWindows?.map(w => w.side).sort()).toEqual([-1, 1]);
    const level = (x: number, z: number) => ribbons.map(q => ribbonHeight(q, x, z)).find(h => h !== undefined);
    expect(level(target.x, target.z)).toBeCloseTo(elevation + court.startY, 1);
    const plan = line.hallPlan(station);
    for (let d = -7; d <= 7; d += .25) {
      const p = railWorld(station.x + d, plan.path - 5.5);
      expect(level(p.x, p.z)).toBeCloseTo(elevation + plan.street, 1);
    }
    for (const side of [-1, 1]) {
      const along = station.x + side * 66;
      const p = railWorld(along, line.centerZ(along) + plan.path - line.centerZ(station.x) - 1.65);
      expect(level(p.x, p.z)).toBeCloseTo(elevation + plan.street, 1);
    }
    for (const { a, b } of ground.access) {
      expect(Math.abs(a.y - b.y) / Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(.161);
      const local = railLocal(a.x, a.z);
      expect(local.z).toBeLessThan(line.centerZ(local.x) - 15);
      surface.level = a.y + .015;
      expect(surface.sample(a.x, a.z).height).toBeCloseTo(a.y + .015, 2);
    }
    const { a, b } = ground.access.find(e => e.a.merge)!;
    const body = { x: a.x, z: a.z, y: a.y + .015 };
    expect(surface.constrainWalker(body, b.x, b.z)).toBe(false);
    if (site.crossroadSide) {
      const edge = ground.access[0];
      expect(surface.constrainWalker({ ...edge.a }, edge.b.x, edge.b.z)).toBe(true);
    }
  });

it('uses a level crossroads even when the station has room for a stack', () => {
  const { connections, target, station } = setup(3, true);
  const site = connections.find(s => s.stationId === station.id)!;
  expect(site.accessWindows?.map(w => w.side).sort()).toEqual([-1, 1]);
  expect(site.ground.elevated).toBe(false);
  const deck = accessQuads(site.ground.access);
  const at = (x: number, z: number) => deck.flatMap(q => ribbonHeight(q, x, z) ?? []);
  const center = site.sample.position;
  expect(Math.max(...at(center.x, center.z))).toBeCloseTo(center.y);
  expect(at(target.x, target.z).length).toBeGreaterThan(0);
});

it('reroutes a station approach around another road', () => {
  const { connections, height, samples, tunnels, corridor, target, options } = setup(3, true);
  const site = connections.find(s => s.stationId === 3)!;
  expect(site.accessWindows).toHaveLength(2);
  const center = site.sample.position;
  const p = { x: center.x + 55, z: center.z, y: center.y + 10, nx: 0, ny: 1, nz: 0, ground: 0 };
  const obstacle = { a: { ...p, z: p.z - 45 }, b: { ...p, z: p.z + 45 } };
  const roads = new RoadCorridor([...corridor.edges, obstacle], options, corridor.services.sites);
  const rerouted = stationRoads(height, samples, tunnels, roads, target.z).find(s => s.stationId === 3)!;
  expect(rerouted).toBeDefined();
  for (const { a } of rerouted.ground.access)
    expect(Math.abs(a.x - p.x) > 8 || Math.abs(a.z - p.z) > 48 || Math.abs(a.y - p.y) > 7).toBe(true);
});

it('keeps the city at street level with a continuous road from the underground taxi rank', () => {
  const { height, station, line, connections, corridor, target, options, elevation } = setup(15, false, 'CLOUD-ROAD-001', undefined, true);
  const road = connections.find(s => s.stationId === station.id)!;
  expect(road).toBeDefined();
  const plan = line.hallPlan(station), district = new RailDistricts(new Group(), height.seed, line, height.airports);
  const city = new RoadCorridor(corridor.edges, options, [...corridor.services.sites, road.ground]);
  const ground = (x: number, z: number) => height.sample(x, z);
  district.update(target.x, target.z, { x: 0, z: 0 }, city, ground, true);
  const curb = railWorld(station.x, line.centerZ(station.x) + line.extraWidth + 65.5);
  expect(Math.abs(ground(curb.x, curb.z) - elevation - plan.street)).toBeLessThan(1);
  const land = new RailTunnelLand(line, elevation);
  const approaches = [-1, 1].map(side => {
    const at = station.x + side * 70;
    const taxi = railWorld(at, plan.path - 5.5 + line.centerZ(at) - line.centerZ(station.x));
    for (let x = taxi.x; x <= curb.x; x += .5) {
      const y = district.surface(x, taxi.z - side * 3.5);
      if (y === undefined || Math.abs(y - elevation - plan.street) > 2) return false;
      for (const offset of [-3.6, 0, 3.6]) {
        const p = railLocal(x, taxi.z - side * 3.5 + offset);
        expect(land.surface(p.x, p.z) ?? -Infinity).toBeLessThan(y - elevation);
        const roof = line.roofSurface(p.x, p.z);
        expect(roof ?? -Infinity).toBeLessThan(y - elevation);
        if (roof !== undefined) expect(land.surface(p.x, p.z)).toBeGreaterThan(roof);
      }
    }
    return true;
  });
  expect(approaches).toContain(true);
  district.dispose();
});

it('provides a pair of tapered taxi bays outside the through lanes', () => {
  const { station, line, connections } = setup(5);
  const plan = line.hallPlan(station);
  const access = connections.find(s => s.stationId === 5)!.ground.access;
  for (const side of [-1, 1]) {
    const along = station.x + side * 38;
    const edge = access.find(e => Math.abs(railLocal(e.a.x, e.a.z).x - along) < .001)!;
    expect(edge.a.halfWidth).toBeCloseTo(5.5);
    expect(railLocal(edge.a.x, edge.a.z).z + edge.a.halfWidth!).toBeCloseTo(plan.path - 1.5 + line.centerZ(along) - line.centerZ(station.x));
    expect(edge.a.taxi).toBe(3);
  }
});

it('levels road-following concourses and connects both rear exits across the tracks', () => {
  for (const id of [5, 6]) {
    const { line, station, connections } = setup(id);
    const plan = line.hallPlan(station);
    expect(connections.some(site => site.stationId === id)).toBe(true);
    for (let dx = -39; dx <= 39; dx += 3) {
      expect(line.hallY(station.x + dx)).toBeCloseTo(plan.level, 5);
      expect(line.platform(station, 0, station.x + dx).y).toBeCloseTo(plan.floor, 4);
    }
    for (const exit of plan.exits.slice(2)) {
      const front = plan.exits.find(e => e.side === exit.side)!;
      const at = (d: number, z: number) => line.concourseSurface(station.x + exit.side * d,
        z + line.centerZ(station.x + exit.side * d) - line.centerZ(station.x));
      for (let d = 64; d <= exit.crossing; d += .25) expect(at(d, exit.z)).toBeDefined();
      for (let z = front.z; z < exit.z; z += .25) expect(at(exit.crossing, z)).toBeDefined();
      for (let d = exit.crossing; d >= 66; d -= .25) expect(at(d, front.z)).toBeDefined();
    }
  }
});

it('spreads a mountain station climb over the frontage while meeting the exit sidewalks', () => {
  const { connections, station, line, elevation, options } = setup(6, false, 'CLOUD-RIDGE');
  const road = connections.find(s => s.stationId === station.id)!;
  const plan = line.hallPlan(station);
  for (const { a, b } of road.ground.access) {
    const d = railLocal(a.x, a.z).x - station.x;
    if (Math.abs(d) > 70 || Math.abs(railLocal(a.x, a.z).z - plan.path) > 25) continue;
    expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(Math.hypot(a.x - b.x, a.z - b.z) * options.maxGrade + .001);
    if (Math.abs(d) === 66) expect(a.y).toBeCloseTo(elevation + plan.street);
  }
});

it('reserves the hillside station entrance before choosing a service area', () => {
  const { station, connections, corridor, target } = setup(9, false, 'CLOUD-RIDGE');
  const area = { minX: target.x, maxX: target.x + 12, minZ: target.z - 70, maxZ: target.z + 70 };
  expect(corridor.services.overlapsFootprint(area, 4, -Infinity, Infinity)).toBe(false);
  expect(connections.some(s => s.stationId === station.id)).toBe(true);
});

it.each(['mountain', 'avenue', 'highway'] as const)('opens both sides of a %s station crossroads with a drivable opposite arm', roadType => {
  const { connections, station, samples, surface, options, corridor } = setup(2, false, 'CLOUD-ROAD-001', { roadType });
  const road = connections.find(s => s.stationId === station.id)!;
  const { heading, position } = road.sample;
  expect(road.accessWindows?.map(w => w.side).sort()).toEqual([-1, 1]);
  const signs = destinationBoards(samples, [road], [], [], [], false);
  const car = new VehiclePhysics('sedan');
  for (const side of [-1, 1]) {
    expect(hasRoadBarrier({ seed: '', options, bridges: [], tunnels: [], services: [road] }, road.sample, side)).toBe(false);
    expect(signs.some(b => b.side === side && b.label.includes(station.name))).toBe(true);
    car.reset(position.x, position.z, heading + side * Math.PI / 2, surface.sample);
    for (let d = 1; d <= corridor.roadHalfWidth + 10; d++) {
      const { x, z } = car;
      car.x = position.x + Math.cos(heading) * side * d;
      car.z = position.z + Math.sin(heading) * side * d;
      const contact = surface.sample(car.x, car.z);
      expect(contact.loose).not.toBe(true);
      car.y = contact.height;
      expect(surface.constrain(car, x, z)).toBe(false);
    }
  }
  expect(road.ground.access.some(edge => edge.a.junction)).toBe(true);
});

it.each([false, true])('uses an at-grade highway station junction with one-way traffic set to %s', oneWay => {
  const { connections, station } = setup(1, false, 'CLOUD-ROAD-001', { roadType: 'highway', roadWidth: 12, oneWay, interchanges: false });
  const site = connections.find(s => s.stationId === station.id)!;
  expect(site.ground.elevated).toBe(false);
  expect(site.crossroadSide).toBeDefined();
  expect(site.accessWindows?.map(w => w.side).sort()).toEqual([-1, 1]);
  expect(site.ground.access.some(e => e.a.direction)).toBe(false);
});

it('keeps street lamps out of the Yunhai 005 entrance and overhead signs', () => {
  const { connections, options, height, corridor, target } = setup(4);
  const road = connections.find(s => s.stationId === 4)!;
  const mesh = new ServiceMesh(new Scene(), options, height);
  mesh.update([road], 1, 0, 0, false, corridor);
  const lamps = mesh.lampPositions.filter(p => Math.abs(p.x - target.x) < 12 && Math.abs(p.z - target.z) <= 70);
  expect(lamps.length).toBeGreaterThanOrEqual(2);
  for (const lamp of lamps) expect(Math.abs(lamp.z - target.z)).toBeGreaterThan(14);
  mesh.dispose();
});

it('lights a station road and opens a flared turn into the pickup area', () => {
  const { connections, options, height, corridor, surface } = setup(2);
  const road = connections.find(s => s.stationId === 2)!;
  const { a, b } = road.ground.access.find(e => e.a.merge)!;
  expect(a.halfWidth).toBeLessThan(b.halfWidth!);
  expect(road.ground.access[0].a.halfWidth).toBeCloseTo(10);
  const mesh = new ServiceMesh(new Scene(), options, height);
  mesh.update([road], 1, 0, 0, false, corridor);
  expect(mesh.lampPositions.length).toBeGreaterThan(5);
  const p = road.sample.position;
  for (let t = 0; t <= 1; t += .05) {
    const x = p.x + (a.x - p.x) * t, z = p.z + (a.z - p.z) * t;
    expect(surface.sample(x, z).loose).not.toBe(true);
    expect(surface.constrainWalker({ x, z, y: a.y }, p.x, p.z)).toBe(false);
  }
  mesh.dispose();
});

it('reaches a road through a neighbouring station when a long tunnel blocks the direct turn', () => {
  const { connections: all, station, line, elevation, height, samples, tunnels, corridor, target } = setup(7);
  expect(all.find(s => s.stationId === 7)?.accessWindows).toHaveLength(2);
  const outside = samples.filter(s => Math.abs(s.position.z - target.z) > 1000);
  const connections = stationRoads(height, outside, tunnels, corridor, target.z);
  const road = connections.find(s => s.stationId === station.id)!;
  const host = connections.find(s => s !== road && s.sample === road.sample)!;
  expect(host.accessWindows).toHaveLength(2);
  expect(road.accessWindows).toEqual([]);
  const a = road.ground.access[0].a;
  expect(host.ground.access.some(edge => edge.b === a)).toBe(true);
  for (const { a, b } of road.ground.access) {
    expect(Math.abs(a.y - b.y)).toBeLessThan(.161 * Math.hypot(a.x - b.x, a.z - b.z));
    const local = railLocal(a.x, a.z);
    expect(local.z).toBeLessThan(line.centerZ(local.x) - 15);
  }
  const plan = line.hallPlan(station);
  for (const side of [-1, 1]) {
    const end = road.ground.access.find(({ a, b }) => [a, b].some(p => railLocal(p.x, p.z).x === station.x + side * 70))!;
    const p = [end.a, end.b].find(p => railLocal(p.x, p.z).x === station.x + side * 70)!;
    expect(p.y - elevation).toBeCloseTo(plan.street);
  }
});

it('uses the available run between steep stations without an excessive midspan grade', () => {
  const { connections } = setup(15, false, 'STEEP', { maxGrade: .4 });
  const shared = connections.find(s => s.stationId === 15)!;
  expect(shared.accessWindows).toEqual([]);
  expect(connections.some(s => s.sample === shared.sample && s.accessWindows?.length)).toBe(true);
  for (const { a, b } of shared.ground.access) {
    expect(Math.abs(a.y - b.y)).toBeLessThan(Math.hypot(a.x - b.x, a.z - b.z) * .161);
  }
});

it.each([5, 7, 10])('keeps the tunnel hillside clear of the street at station %i', id => {
  const { connections, line, elevation } = setup(id);
  const road = connections.find(s => s.stationId === id)!;
  const land = new RailTunnelLand(line, elevation);
  for (const q of accessQuads(road.ground.access)) for (const p of [q.leftA, q.rightA]) {
    const { x, z } = railLocal(p.x, p.z);
    const roof = land.surface(x, z);
    if (roof !== undefined) expect(roof + elevation).toBeLessThan(p.y);
  }
});

it('does not fill the underground ticket hall between the lift, security and gates', () => {
  const { connections, height, line, station, elevation } = setup(4);
  const road = connections.find(s => s.stationId === station.id)!;
  const terrain = new ServiceTerrain([road.ground]), plan = line.hallPlan(station);
  const x = station.x + 1.68, center = line.centerZ(x) - line.centerZ(station.x);
  for (let z = plan.left + 3.65; z < plan.gateZ + 2; z += .1) {
    const p = railWorld(x, z + center);
    const ground = terrain.height(p.x, p.z, height.sample(p.x, p.z), Infinity, 5);
    expect(ground).toBeLessThan(elevation + line.hallY(x));
  }
});

it('blends deep station cuts into the hillside and only sends nearby road edges to terrain workers', () => {
  const { connections } = setup(2);
  const road = connections.find(s => s.stationId === 2)!.ground, terrain = new ServiceTerrain([road]);
  const { a, b } = road.access[Math.floor(road.access.length / 3)];
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const at = (offset: number) => terrain.height(a.x + (a.z - b.z) / length * offset,
    a.z + (b.x - a.x) / length * offset, a.y + 110, Infinity, 5);
  expect(at(4)).toBeLessThan(a.y);
  expect(at(25)).toBeLessThan(a.y + 40);
  expect(at(120)).toBeCloseTo(a.y + 110);
  const tile = terrain.forChunk(Math.floor(a.x / 256), Math.floor(a.z / 256));
  expect(tile[0].access.length).toBeLessThan(road.access.length / 2);
  expect(tile[0].barriers).toHaveLength(0);
  expect(new ServiceTerrain(tile).height(a.x, a.z, a.y + 110, Infinity, 5)).toBeCloseTo(at(0));
});

it('does not leave an isolated road or remove a barrier without a usable junction', () => {
  const { height, samples, target, corridor } = setup(1);
  const spans = ['back', undefined].map(id => {
    const points = samples.filter(p => p.routeId === id);
    return { start: points[0], end: points.at(-1)!, samples: points };
  });
  expect(stationRoads(height, samples, spans, corridor, target.z)).toEqual([]);
  expect(stationRoads(height, [], [], corridor, target.z)).toEqual([]);
});
