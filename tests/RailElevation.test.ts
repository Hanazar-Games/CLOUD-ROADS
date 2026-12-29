import { expect, it } from 'vitest';
import { Mesh, Scene, type Material } from 'three';
import { BiomeSystem } from '../src/biome/BiomeSystem';
import { SeasonState } from '../src/season/SeasonState';
import { MetroWorld } from '../src/metro/MetroWorld';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { railLocal, railWorld } from '../src/metro/RailFrame';
import { createRailBridge } from '../src/metro/RailInfrastructure';
import { RailTunnelLand } from '../src/metro/RailTunnelLand';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';
import { TUNNEL_ROOF } from '../src/metro/MetroLine';

const terrain = (settings?: Record<string, unknown>) => new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', undefined,
  settings ? { firstGap: 1359, secondGap: 1425, track: readRailGeometry(settings) } : undefined);

it.each([[0, 32], [4, 120]] as const)('anticipates the road on long climbs and descents with grade %s (0 uses defaults)', (grade, limit) => {
  const height = terrain(grade ? { grade } : undefined), line = height.metroLine, road = height.mainRoad;
  const gaps: number[] = [];
  let point = road.start;
  while (point.position.z > -42000) {
    point = road.next(point).end;
    const { x, y, z } = point.position;
    if (z < -7000) gaps.push(Math.abs(height.airports[0].elevation + line.railY(railLocal(x, z).x) - y));
  }
  expect(gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length).toBeLessThan(limit);
  for (let x = 8000; x < 46000; x += 13) expect(Math.abs(line.grade(x))).toBeLessThan((grade || 6) / 100 + .0001);
});

it.each(['ground', 'underground'])('reserves grade for short rises between %s tunnel approaches', structure => {
  const track = readRailGeometry({ structure, grade: 4, downhillGrade: 5, rise: 34, fall: 25, curve: 65 });
  const line = new HeightFunction('RAIL-ELEVATION', 'alpine', 'mountain', undefined,
    { firstGap: 1359, secondGap: 1425, track }).metroLine;
  const slopes = [];
  for (let x = line.stationX(9); x < line.stationX(13); x++) slopes.push(line.grade(x));
  expect(Math.max(...slopes)).toBeLessThanOrEqual(.0401);
  expect(Math.min(...slopes)).toBeGreaterThanOrEqual(-.0501);
  expect(Math.abs(line.datum(line.stationX(13)) - line.datum(line.stationX(9)))).toBeGreaterThan(1);
});

it('softens steep road grades in synced mode and respects independent train limits', () => {
  const options = { ...DEFAULT_OPTIONS, maxGrade: .12 };
  const make = (track?: Record<string, unknown>) => new HeightFunction('RAIL-GRADES', 'alpine', 'mountain', options,
    { firstGap: 1359, secondGap: 1425, track: readRailGeometry(track) }).metroLine;
  expect(make().geometry).toMatchObject({ grade: 6, downhillGrade: 6 });
  expect(make({ grade: 12, downhillGrade: 9 }).geometry).toMatchObject({ grade: 12, downhillGrade: 9 });
  expect(make({ curve: 12 }).geometry).toMatchObject({ grade: 6, downhillGrade: 6 });
  expect(make({ grade: 3, downhillGrade: 5 }).geometry).toMatchObject({ grade: 3, downhillGrade: 5 });
  expect(make({ grade: 4, syncRoadGrade: true }).geometry).toMatchObject({ grade: 6, downhillGrade: 6 });
  expect(make({ altitudeMode: 'fixed' }).geometry).toMatchObject({ grade: 6, downhillGrade: 6 });
  expect(readRailGeometry({ syncRoadGrade: 'yes' })).toBeUndefined();
});

it('follows road relief after clearing the airport access and keeps manual elevations independent', () => {
  const full = terrain(), half = terrain({ roadRelief: 50 }), flat = terrain({ roadRelief: 0 });
  const x = full.metroLine.stationX(6);
  expect(full.metroLine.datum(full.metroLine.underpass.end)).toBe(0);
  expect(full.metroLine.datum(x)).toBeGreaterThan(80);
  expect(flat.metroLine.datum(x)).toBe(0);
  expect(half.metroLine.datum(x)).toBeGreaterThan(20);
  expect(half.metroLine.datum(x)).toBeLessThan(full.metroLine.datum(x));
  for (const { metroLine: line } of [full, half, flat]) {
    expect(line.datum(line.airport.tunnelStart + 120)).toBe(0);
    for (let at = line.airport.tunnelStart; at < x + 1200; at += 9) expect(Math.abs(line.grade(at))).toBeLessThan(.0601);
  }
  const manual = (roadRelief: number) => terrain({ altitudeMode: 'fixed', roadRelief }).metroLine.datum(20000);
  expect(manual(0)).toEqual(manual(150));
});

it('tunes automatic viaducts without changing rail heights or filling the valley floor', () => {
  const low = terrain({ bridgeThreshold: 3, bridgeTransition: 40 }).metroLine;
  const high = terrain({ bridgeThreshold: 40, bridgeTransition: 40 }).metroLine;
  const gradual = terrain({ bridgeThreshold: 3, bridgeTransition: 240 }).metroLine;
  let threshold = false, transition = false;
  for (let x = 8500; x < 34000 && !(threshold && transition); x += 16) {
    const lift = low.bridgeClearance(x);
    threshold ||= lift > high.bridgeClearance(x) + 2;
    transition ||= lift > gradual.bridgeClearance(x) + 2;
    expect(low.railY(x)).toBeCloseTo(high.railY(x));
  }
  expect(threshold && transition).toBe(true);
  for (const invalid of [{ roadRelief: 151 }, { bridgeThreshold: 0 }, { bridgeTransition: 10 }])
    expect(readRailGeometry(invalid)).toBeUndefined();
});

it('plans the same heights when visiting distant stations first or cancelling a jump', () => {
  const a = terrain().metroLine, b = terrain().metroLine;
  const stops = [9250, 12300, 25650, 36530, 43120];
  const expected = stops.map(x => a.railY(x));
  const jump = b.guide!.jump(180000);
  expect(jump(0)).toBe(false);
  expect([...stops].reverse().map(x => b.railY(x)).reverse()).toEqual(expected);
  expect(jump(Infinity)).toBe(true);
  expect(stops.map(x => b.railY(x))).toEqual(expected);
});

it('spans a natural valley with a supported deck while retaining the floor, stations and depot entrances', () => {
  const height = terrain(), line = height.metroLine, x = line.stationX(18) + 700;
  const p = railWorld(x, line.centerZ(x)), ground = height.sample(p.x, p.z);
  expect(height.airports[0].elevation + line.railY(x) - ground).toBeGreaterThan(30);
  expect(Math.abs(ground - height.roadTerrain.sample(p.x, p.z))).toBeLessThan(12);
  const bridge = createRailBridge(line, 'main', 0, x - 120, x + 120);
  const deck = bridge!.getObjectByName('rail-bridge-deck')!;
  expect(deck.children.length).toBeLessThanOrEqual(3);
  for (const mesh of deck.children) {
    expect(mesh).toBeInstanceOf(Mesh);
    const geometry = (mesh as Mesh).geometry;
    expect(geometry.index!.count).toBeGreaterThan(0);
    expect(geometry.attributes.normal.count).toBe(geometry.attributes.position.count);
    geometry.computeBoundingSphere();
    expect(Number.isFinite(geometry.boundingSphere!.radius)).toBe(true);
  }
  expect(bridge?.getObjectByName('rail-bridge-piers')).toBeDefined();
  expect(bridge?.getObjectByName('rail-bridge-bearings')).toBeDefined();
  expect(createRailBridge(line, 'main', 1, x - 120, x + 120)).toBeUndefined();
  for (const at of [line.stationX(18) + 170, line.stationX(19), line.nextDepot(x, 1)!.start, line.airport.join]) {
    const point = railWorld(at, line.centerZ(at));
    expect(height.sample(point.x, point.z)).toBeCloseTo(height.airports[0].elevation + line.railY(at) - .65);
  }
  for (const structure of ['surface', 'underground']) {
    const manual = terrain({ structure }).metroLine;
    expect(createRailBridge(manual, 'main', 0, x - 120, x + 120)).toBeUndefined();
  }
});

it('boards from the bridge walkway and lets lower probes pass under the deck', () => {
  for (const settings of [undefined, { structure: 'viaduct' }]) {
    const line = terrain(settings).metroLine;
    const departure = line.departure('mainline', line.stationAt(19));
    expect(line.bridgeClearance(departure.x)).toBeGreaterThan(6);
    expect(line.pedestrianSurface(departure.x, departure.z, 98, Infinity)).toBeCloseTo(departure.y);
    expect(line.pedestrianSurface(departure.x, departure.z, 98, departure.y - 2)).toBeUndefined();
    expect(line.pedestrianSurface(departure.x, line.centerZ(departure.x) - 25, 98, Infinity)).toBeUndefined();
  }
});

it('matches ground material, keeps foliage switches live and streams reinforced portals', () => {
  const height = terrain(), line = height.metroLine, scene = new Scene(), at = line.stationX(27);
  const position = { ...railWorld(at, line.centerZ(at)), y: height.airports[0].elevation + line.railY(at) };
  const environment = { biomes: new BiomeSystem(height.seed), season: new SeasonState('alpine'), density: 1 };
  const world = new MetroWorld(scene, height.airports[0].elevation, line, undefined, undefined, undefined, undefined,
    undefined, undefined, undefined, undefined, environment);
  world.update({ x: 0, z: 0 }, position);
  const hill = scene.getObjectByName('rail-tunnel-land') as Mesh;
  expect(hill.material).toMatchObject({ vertexColors: true });
  expect((hill.material as Material).customProgramCacheKey()).toContain('season:terrain');
  const forest = scene.getObjectsByProperty('name', 'rail-ridge-pine');
  expect(forest.length).toBeGreaterThan(0);
  expect(scene.getObjectByName('rail-portal-markers')).toBeDefined();
  world.update({ x: 0, z: 0 }, position, false);
  expect(forest.every(tree => !tree.visible)).toBe(true);
  world.dispose();
});

it('buries the two outer edges of the airport tunnel cover in the actual hillside', () => {
  const height = terrain(), line = height.metroLine, land = new RailTunnelLand(line);
  for (const branch of [false, true]) {
    const start = 5350;
    const mesh = land.mesh(start, start + 4, branch)!;
    const positions = mesh.geometry.attributes.position, i = branch ? positions.count / 2 - 1 : 0;
    const point = railWorld(start, positions.getZ(i));
    expect(positions.getY(i) + height.airports[0].elevation).toBeLessThan(height.sample(point.x, point.z));
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});

it('builds a wide ridge over a mountain bore while leaving the portals and the underground track clear', () => {
  const height = terrain(), line = height.metroLine, land = new RailTunnelLand(line);
  const station = line.stationX(27), x = station + 155, z = line.centerZ(x);
  const roof = line.datum(x) + TUNNEL_ROOF;
  expect(land.surface(x, z)).toBeGreaterThan(roof + 32);
  expect(land.surface(x, z + 64)).toBeGreaterThan(roof + 5);
  const point = railWorld(x, z);
  expect(height.sample(point.x, point.z)).toBeCloseTo(height.airports[0].elevation + line.railY(x) - .65);
  for (const at of [station, station - 60, station + line.geometry.tunnelLength / 2])
    expect(land.surface(at, line.centerZ(at))).toBeUndefined();
  const mesh = land.mesh(station - 265, station + 265)!;
  mesh.geometry.computeBoundingBox();
  expect(mesh.geometry.boundingBox!.max.y).toBeGreaterThan(roof + 32);
  mesh.geometry.dispose();
  mesh.material.dispose();
});
