import { railLocal, railPose, railWorld } from '../src/metro/RailFrame';
import { expect, test } from 'vitest';
import { DEFAULT_METRO_CONSIST, DEFAULT_RAIL_FREIGHT, DEFAULT_RAIL_GEOMETRY, DEFAULT_RAIL_TUNING, readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine, PLATFORM_HEIGHT, ROAD_EDGE } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { InstancedMesh, Scene } from 'three';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { railDistrictBuildings } from '../src/world/RailDistricts';
import { createRailBridge, updateRailBridgeClearance } from '../src/metro/RailInfrastructure';

test('short underground sections join both station ramps with a level crest', () => {
  const line = new MetroLine({ firstGap: 700, secondGap: 700, spacing: 'fixed',
    track: readRailGeometry({ structure: 'underground', tunnelLength: 360, grade: 1, downhillGrade: 1 }) });
  const id = line.nearestStationId(line.airport.tunnelEnd + 4000);
  const from = line.stationX(id), end = line.stationX(id + 1), crest = (from + end) / 2;
  expect(line.railY(crest)).toBeGreaterThan(line.railY(from));
  expect(Math.abs(line.grade(crest - 1))).toBeLessThan(.0004);
  expect(Math.abs(line.grade(crest + 1))).toBeLessThan(.0004);
  for (let x = from; x <= end; x += 3) expect(Math.abs(line.grade(x))).toBeLessThanOrEqual(.01001);
});

test('short surface intervals use the free space between platforms for grades', () => {
  const line = new MetroLine({ firstGap: 1000, secondGap: 1000, spacing: 'fixed',
    track: readRailGeometry({ structure: 'surface', grade: 3, downhillGrade: 4, rise: 8, fall: 6 }) });
  const from = line.stationX(20), to = line.stationX(21);
  expect(line.railY((from + to) / 2)).toBeGreaterThan(line.railY(from) + 1);
  for (let x = from; x <= to; x += 3) {
    expect(line.grade(x)).toBeLessThanOrEqual(.03001);
    expect(line.grade(x)).toBeGreaterThanOrEqual(-.04001);
  }
});

test('keeps long platforms straight and fits varied curves and slopes into the available distance', () => {
  const line = new MetroLine({ firstGap: 2300, secondGap: 2500, track: {
    ...DEFAULT_RAIL_GEOMETRY, stationCurve: 0, radius: 320, curve: 85, curveBends: 2, rise: 25, fall: 18, grade: 3, downhillGrade: 5,
  } });
  for (let id = 2; id < 12; id++) {
    const center = line.stationX(id);
    for (const delta of [-325, -160, 160, 325]) expect(line.centerZ(center + delta)).toBeCloseTo(line.centerZ(center), 8);
  }
  let up = false, down = false;
  for (let x = line.stationX(5); x <= line.stationX(12); x += 5) {
    const slope = line.grade(x);
    expect(slope).toBeLessThanOrEqual(.03 + .0001);
    expect(slope).toBeGreaterThanOrEqual(-.05 - .0001);
    expect(Math.abs(line.curvature(x, 'main', 0))).toBeLessThanOrEqual(1 / 320 + 1e-6);
    up ||= line.railY(x) > 10;
    down ||= line.railY(x) < -10;
  }
  expect(up && down).toBe(true);
});

test('zero line and vehicle caps are independent, including airport and yard limits', () => {
  const track = readRailGeometry({ curve: 0, speed: 0, tunnelSpeed: 0, airportSpeed: 0, yardSpeed: 70, turnoutSpeed: 41 })!;
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425, track });
  const tuning = { ...DEFAULT_RAIL_TUNING, freightSpeed: 0 };
  const freight = new MetroPhysics(line, DEFAULT_METRO_CONSIST, DEFAULT_RAIL_FREIGHT, tuning);
  freight.resetAt(line.airport.platformEnd - 150, 'airport');
  expect(freight.speedLimit).toBe(Infinity);
  freight.resetAt(line.yardSpawn, 'yard');
  expect(freight.speedLimit * 3.6).toBeCloseTo(70);
  freight.resetAt(line.stationX(1), 'main');
  expect(freight.permittedSpeed).toBe(Infinity);
  const metro = new MetroPhysics(line, DEFAULT_METRO_CONSIST, undefined, { ...tuning, metroSpeeds: { ...tuning.metroSpeeds, standard: 125 } });
  expect(metro.permittedSpeed * 3.6).toBeCloseTo(125);
});

test('uses world altitude targets while preserving airport and station elevations', () => {
  const track = readRailGeometry({ altitudeMode: 'absolute', altitudeMin: 184, altitudeMax: 216 })!;
  const layout = { firstGap: 4000, secondGap: 4000 };
  const line = new MetroLine({ ...layout, track }, 200), original = new MetroLine(layout, 200);
  expect(readRailGeometry({ altitudeMode: 'absolute', altitudeMin: 240, altitudeMax: 220 })).toBeUndefined();
  expect(line.railY(line.airport.platformEnd, 'airport')).toBe(original.railY(line.airport.platformEnd, 'airport'));
  const ranges = [4, 5].map(id => Array.from({ length: 40 }, (_, sample) => 200 + line.railY(line.stationX(id) + sample * 100)));
  expect(Math.max(...ranges[0])).toBeCloseTo(216, 1);
  expect(Math.min(...ranges[1])).toBeCloseTo(184, 1);
  expect(line.railY(line.stationX(5))).toBe(original.railY(line.stationX(5)));
});

test('flyovers have clearance for the crossing tracks and do not share a siding gap', () => {
  const line = new MetroLine({ firstGap: 2800, secondGap: 2800, track: { ...DEFAULT_RAIL_GEOMETRY, flyovers: true, hubInterval: 2 } });
  const crossing = Array.from({ length: 24 }, (_, id) => line.flyoverBetween(id)).find(Boolean)!;
  expect(crossing).toBeDefined();
  expect(crossing.x).toBeGreaterThan(line.airport.tunnelEnd);
  expect(line.bridgeLift(crossing.x)).toBeGreaterThanOrEqual(9);
  expect(line.railY(crossing.x) - crossing.lowerY).toBeGreaterThanOrEqual(9);
  expect(line.branchBetween(crossing.id)).toBeUndefined();
  const station = line.stationAt(crossing.id);
  expect(line.platformWidth(station)).toBe(8.4);
  expect(line.platformLength(station, 100)).toBe(100);
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  world.update({ x: crossing.x, z: 0 }, railPose(line.track(crossing.x)));
  expect(scene.getObjectByName('rail-flyover-crossing')).toBeDefined();
  expect(scene.getObjectByName('rail-bridge-deck')).toBeDefined();
  world.dispose();
  const tight = new MetroLine({ firstGap: 700, secondGap: 700, track: { ...DEFAULT_RAIL_GEOMETRY, flyovers: true } });
  expect(Array.from(tight.flyoversIn(0, 40000))).toEqual([]);
});

test('keeps maximum curves clear of the road and uses a level walking surface at long platform ends', () => {
  const line = new MetroLine({ firstGap: 4000, secondGap: 700, track: {
    ...DEFAULT_RAIL_GEOMETRY, curve: 120, curveBends: 2, radius: 100.1, separation: 10,
  } });
  for (let x = line.stationX(4); x < line.stationX(8); x += 10) {
    expect(line.centerZ(x, 'siding') - ROAD_EDGE).toBeGreaterThan(24);
  }
  const tight = new MetroLine({ firstGap: 700, secondGap: 700 });
  const station = tight.stationAt(1), x = station.x - 290;
  expect(tight.pedestrianSurface(x, tight.platform(station).z, 600, Infinity)).toBeCloseTo(tight.railY(station.x) + PLATFORM_HEIGHT);
});

test.each(['ground', 'surface', 'viaduct'])('keeps automatic and hub platforms horizontal near airport ramps in %s mode', structure => {
  const line = new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', undefined,
    { firstGap: 1200, secondGap: 1200, track: readRailGeometry({ structure, hubInterval: 2 }) }).metroLine;
  for (const id of [2, 6, 8, 10, 12]) {
    const stop = line.stationAt(id);
    const half = line.platformLength(stop, 57) / 2;
    for (const dx of [-half, -50, 0, 50, half]) {
      expect(line.railY(stop.x + dx)).toBeCloseTo(line.railY(stop.x), 6);
      expect(line.platform(stop, 0, stop.x + dx).y).toBeCloseTo(line.platform(stop).y, 6);
    }
  }
});

test('places regular platforms on the selected level and honors the requested length', () => {
  const layout = { firstGap: 700, secondGap: 700 };
  const short = new MetroLine({ ...layout, track: readRailGeometry({ platformLength: 80 }) });
  expect(short.platformLength(short.stationAt(0), 24)).toBe(80);
  for (const structure of ['surface', 'underground', 'viaduct'] as const) {
    const track = readRailGeometry({ structure, platformLength: 415 })!;
    expect(track).toBeDefined();
    const line = new MetroLine({ ...layout, track });
    const station = line.stationAt(1), end = station.x + 206, deck = line.platform(station, 0, end);
    expect(line.platformLength(station, 90)).toBe(415);
    expect(line.platformLength(station, 620)).toBe(620);
    expect(line.pedestrianSurface(end, deck.z, 90, deck.y + .1)).toBeCloseTo(deck.y, 5);
    expect(line.inTunnel(station.x)).toBe(structure === 'underground');
    expect(line.bridgeLift(station.x) > 5).toBe(structure === 'viaduct');
    if (structure === 'underground') {
      expect(line.stationX(0) - line.geometry.tunnelLength / 2).toBeGreaterThan(line.turnout);
      expect(line.roofSurface(end, deck.z)).toBeDefined();
      expect(line.railY(end)).toBeCloseTo(line.railY(station.x), 5);
    }
    expect(line.inTunnel(line.airport.tunnelStart + 50)).toBe(true);
    const scene = new Scene(), world = new MetroWorld(scene, 0, line);
    world.update({ x: station.x, z: 0 }, railPose(line.track(station.x)));
    expect(scene.getObjectByName(`metro-platform-${station.id}-2`)).toBeDefined();
    expect(!!scene.getObjectByName('metro-tunnel')).toBe(structure === 'underground');
    const edge = railWorld(end, deck.z);
    expect(world.surface(edge.x, edge.z, deck.y + .1)).toBeCloseTo(deck.y, 5);
    world.dispose();
  }
});

test('fits a directional curve into a chosen fraction of the station gap', () => {
  const layout = { firstGap: 4000, secondGap: 700 };
  const track = readRailGeometry({ curveBends: 1, curve: 45, curveDirection: 'away', curveCoverage: 50, stationCurve: 0 })!;
  const line = new MetroLine({ ...layout, track });
  const start = line.stationX(6), base = line.centerZ(start);
  expect(line.centerZ(start + 650)).toBeCloseTo(base, 6);
  expect(line.centerZ(start + 2000)).toBeGreaterThan(base + 25);
  const towardRoad = new MetroLine({ ...layout, track: { ...track, curveDirection: 'toward' } });
  expect(towardRoad.centerZ(start + 2000)).toBeLessThan(base);
  expect(towardRoad.centerZ(start + 2000)).toBeGreaterThanOrEqual(ROAD_EDGE + 31);
});

test('accepts road-style grade limits and keeps low-grade tunnels clear', () => {
  const track = readRailGeometry({ grade: 1, downhillGrade: 40, structure: 'underground', depth: 9, radius: 100.1 })!;
  expect(track).toMatchObject({ grade: 1, downhillGrade: 40, radius: 100.1 });
  expect(readRailGeometry({ grade: 40.1 })).toBeUndefined();
  const line = new MetroLine({ firstGap: 700, secondGap: 700, track });
  for (let x = line.railStart; x < line.airport.tunnelEnd + 2000; x += 8) {
    expect(line.grade(x)).toBeLessThanOrEqual(.01001);
    if (line.inTunnel(x)) expect(line.railY(x) + 4.55).toBeLessThan(-.905);
  }
  for (const lane of [0, 4, 9]) {
    const join = line.airportJoin(lane);
    for (let x = line.airport.platformEnd; x < join; x += 6) expect(Math.abs(line.grade(x, 'airport', lane))).toBeLessThanOrEqual(.01001);
    expect(line.track(join, 'airport', lane).y).toBeCloseTo(line.railY(join), 6);
  }
});

test('seeds city buildings consistently and excludes road, airport and unstable plots', () => {
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425, track: { ...DEFAULT_RAIL_GEOMETRY, cityDensity: 100 } });
  const center = line.stationX(0), flat = () => 200, open = new RoadCorridor([]);
  const original = railDistrictBuildings('city-a', line, [], open, flat, center);
  expect(original.length).toBeGreaterThan(10);
  expect(railDistrictBuildings('city-a', line, [], open, flat, center)).toEqual(original);
  expect(railDistrictBuildings('city-b', line, [], open, flat, center)).not.toEqual(original);
  const { x, z } = original[0], point = { y: 200, z, nx: 0, ny: 1, nz: 0, ground: 1 };
  const road = new RoadCorridor([{ a: { x: x - 70, ...point }, b: { x: x + 70, ...point } }]);
  const remaining = railDistrictBuildings('city-a', line, [], road, flat, center);
  expect(remaining.length).toBeLessThan(original.length);
  expect(remaining.every(({ x, z, width, length }) => !road.overlapsFootprint({ minX: x - width / 2, maxX: x + width / 2,
    minZ: z - length / 2, maxZ: z + length / 2 }, 12))).toBe(true);
  expect(railDistrictBuildings('city-a', line, [], open, px => px * .45, center)).toEqual([]);
  const plot = original[0], ridge = (x: number, z: number) =>
    Math.hypot(x - plot.x, z - plot.z + plot.length / 2) < 1 ? 25 : 0;
  expect(railDistrictBuildings('city-a', line, [], open, ridge, center).some(b => b.x === plot.x && b.z === plot.z && b.length === plot.length)).toBe(false);
  const airport = { id: 'test', x, z: z + 400, elevation: 200, halfWidth: 50, halfLength: 50, length: 100, width: 100, terrainOffsetX: 0 };
  expect(railDistrictBuildings('city-a', line, [airport], open, flat, center)).not.toContainEqual(original[0]);
  const terrain = new HeightFunction('city-a', 'alpine', 'mountain', undefined, line.layout);
  const hillside = railDistrictBuildings('city-a', terrain.metroLine, terrain.airports, open, (px, pz) => terrain.sample(px, pz), center);
  expect(hillside.some(plot => plot.ground - plot.base > 4.2)).toBe(true);
  expect(hillside.filter(plot => Math.abs(railLocal(plot.x, plot.z).x - center) < 180).length).toBeGreaterThan(2);
  for (const cityStyle of ['residential', 'commercial', 'industrial'] as const) {
    const preferred = new MetroLine({ ...line.layout, track: { ...line.geometry, cityStyle } });
    const plots = railDistrictBuildings('city-a', preferred, [], open, flat, center);
    expect(new Set(plots.map(plot => plot.style))).toEqual(new Set([cityStyle]));
  }
});

test('reserves the full width of wider roads and service access strips between building sample points', () => {
  const ground = { y: 200, nx: 0, ny: 1, nz: 0, ground: 1, halfWidth: 16 };
  const road = new RoadCorridor([{ a: { ...ground, x: -60, z: 22 }, b: { ...ground, x: 60, z: 22 } }]);
  const area = { minX: -8, maxX: 8, minZ: -10, maxZ: 10 };
  expect(road.overlapsFootprint(area)).toBe(true);
  expect(road.overlapsFootprint(area, 0, 210, 220)).toBe(false);
  const a = { x: -20, z: 3, y: 200, slopeX: 0, slopeZ: 0, halfWidth: 1 };
  const service = new RoadCorridor([], undefined, [{ elevated: false, pads: [], barriers: [], access: [{ a, b: { ...a, x: 20 } }] }]);
  expect(service.overlapsFootprint(area)).toBe(true);
});

test('keeps the ground-level crossing clear beneath a viaduct when pier and exit coincide', () => {
  const count = (stationExits: number) => {
    const line = new MetroLine({ firstGap: 1378, secondGap: 1378, track: readRailGeometry({ structure: 'viaduct', stationExits }) });
    const x = line.stationX(1) + 66;
    expect(x % 48).toBe(0);
    return createRailBridge(line, 'main', 0, x - 10, x + 10)!.getObjectByName('rail-bridge-piers');
  };
  expect(count(4)).toBeUndefined();
  expect(count(2)).toBeDefined();
});

test('hides only rail bridge supports that would intersect a road below the deck', () => {
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425, track: { ...DEFAULT_RAIL_GEOMETRY, structure: 'viaduct' } });
  const bridge = createRailBridge(line, 'main', 0, 8400, 8784)!;
  const piers = bridge.getObjectByName('rail-bridge-piers')!.children[0] as InstancedMesh;
  const count = piers.count, x = 8544;
  expect(count).toBeGreaterThan(0);
  const point = { x, y: 100, nx: 0, ny: 1, nz: 0, ground: 1, halfWidth: 4 };
  const route = (y: number) => new RoadCorridor([{ a: { ...point, y, ...railWorld(x, 60) }, b: { ...point, y, ...railWorld(x, 350) } }]);
  updateRailBridgeClearance(bridge, route(100), 100);
  expect(piers.count).toBeGreaterThan(0);
  expect(piers.count).toBeLessThan(count);
  updateRailBridgeClearance(bridge, route(140), 100);
  expect(piers.count).toBe(count);
  const z = line.centerZ(x);
  expect(line.crossesBelow({ x, y: line.railY(x) + 10, z }, 15)).toBe(true);
  expect(line.crossesBelow({ x, y: line.railY(x) - 3, z }, 15)).toBe(false);
});
