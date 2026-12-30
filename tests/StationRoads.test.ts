import { expect, it } from 'vitest';
import { Scene } from 'three';
import { ServiceMesh } from '../src/service/ServiceMesh';
import { ServiceTerrain } from '../src/service/ServiceTerrain';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { RailTunnelLand } from '../src/metro/RailTunnelLand';
import { railLocal, railWorld } from '../src/metro/RailFrame';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { RoadNetwork } from '../src/road/RoadNetwork';
import { hasRoadBarrier } from '../src/road/RoadProtection';
import { RoadSpine } from '../src/road/RoadSpine';
import { accessQuads, ribbonHeight } from '../src/road/SurfaceRibbon';
import { DrivingSurface } from '../src/vehicle/DrivingSurface';
import { stationRoads } from '../src/world/StationRoads';
import { DEFAULT_OPTIONS, WORLD_TRIPS } from '../src/world/WorldOptions';

function setup(id: number, straight = false, seed = 'CLOUD-ROAD-001', preset = WORLD_TRIPS.get(seed)) {
  const options = straight ? { ...DEFAULT_OPTIONS, routeStyle: 0 as const, terrain: 'meadow' as const }
    : { ...DEFAULT_OPTIONS, ...preset };
  const height = new HeightFunction(seed, options.terrain, options.roadType, options);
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

it('rejects obstructed ocean approaches early while retaining the complete selected roads', () => {
  const { height, samples, tunnels, corridor: base, target, options, network, connections } = setup(13, false, 'CLOUD-OCEAN');
  const grounds = network.junctions.flatMap(j => j.interchange ? [j.interchange.ground] : j.protection ? [j.protection] : []);
  const corridor = new RoadCorridor(base.edges, options, [...base.services.sites, ...grounds]);
  let probes = 0;
  const distance = corridor.distance.bind(corridor);
  corridor.distance = (...args) => { probes++; return distance(...args); };
  const roads = stationRoads(height, samples, tunnels, corridor, target.z);
  expect(connections.map(site => site.stationId)).toEqual([12, 13, 14]);
  expect(roads).toEqual([connections[1]]);
  expect(roads[0].ground.access.every(({ a }) => a.cutRadius !== undefined)).toBe(true);
  expect(roads[0].ground.access.filter(({ b }) => b.cutRadius === undefined)).toHaveLength(1);
  expect(probes).toBeLessThan(8000);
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
    const a = ground.access[0].a;
    const body = { x: a.x, z: a.z, y: a.y + .015 };
    expect(surface.constrainWalker(body, ground.access[0].b.x, ground.access[0].b.z)).toBe(false);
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

it('peels away from the driving lane on a gradual ramp before turning into the forecourt', () => {
  const { connections, station } = setup(2);
  const road = connections.find(s => s.stationId === station.id)!;
  const { a, b } = road.ground.access[0];
  const { heading } = road.sample;
  const tangent = ((b.x - a.x) * Math.sin(heading) - (b.z - a.z) * Math.cos(heading)) / Math.hypot(b.x - a.x, b.z - a.z);
  expect(Math.abs(tangent)).toBeGreaterThan(.64);
  expect(road.end - road.start).toBeGreaterThan(15);
  expect(road.ground.access.some(edge => edge.a.junction)).toBe(true);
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

it('lights a station road and keeps a flared turn open only on the connecting side', () => {
  const { connections, options, height, corridor, surface } = setup(2);
  const road = connections.find(s => s.stationId === 2)!;
  const { a, b } = road.ground.access[0];
  expect(a.halfWidth).toBeGreaterThan(5);
  const mesh = new ServiceMesh(new Scene(), options, height);
  mesh.update([road], 1, 0, 0, false, corridor);
  expect(mesh.lampPositions.length).toBeGreaterThan(5);
  const p = road.sample.position;
  for (let t = 0; t <= 1; t += .05) {
    const x = p.x + (b.x - p.x) * t, z = p.z + (b.z - p.z) * t;
    expect(surface.sample(x, z).loose).not.toBe(true);
    expect(surface.constrainWalker({ x, z, y: a.y }, p.x, p.z)).toBe(false);
  }
  mesh.dispose();
});

it('reaches a road through a neighbouring station when a long tunnel blocks the direct turn', () => {
  const { connections: all, station, line, elevation, height, samples, tunnels, corridor, target } = setup(7);
  expect(all.find(s => s.stationId === 7)?.accessWindows).toHaveLength(1);
  const outside = samples.filter(s => Math.abs(s.position.z - target.z) > 1000);
  const connections = stationRoads(height, outside, tunnels, corridor, target.z);
  const road = connections.find(s => s.stationId === station.id)!;
  const host = connections.find(s => s !== road && s.sample === road.sample)!;
  expect(host.accessWindows).toHaveLength(1);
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
