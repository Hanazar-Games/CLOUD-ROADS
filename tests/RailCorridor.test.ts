import { railLocal, railPose, railWorld } from '../src/metro/RailFrame';
import { expect, test } from 'vitest';
import { DEFAULT_RAIL_GEOMETRY, readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { RailRoadSpine } from '../src/metro/RailRoadSpine';
import { roadProfile } from '../src/road/RoadProfile';
import { RoadNetwork } from '../src/road/RoadNetwork';
import { RoadSpine } from '../src/road/RoadSpine';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';
import { Scene } from 'three';
import { MetroWorld } from '../src/metro/MetroWorld';

test('rail configuration accepts radii strictly above 100 m and validates corridor and bridge choices', () => {
  expect(readRailGeometry({ radius: 100 })).toBeUndefined();
  expect(readRailGeometry({ radius: 100.1, corridor: 'roadside', structure: 'viaduct', bridgeHeight: 12 }))
    .toMatchObject({ radius: 100.1, corridor: 'roadside', structure: 'viaduct', bridgeHeight: 12 });
  expect(readRailGeometry({ corridor: 'invalid' })).toBeUndefined();
  expect(readRailGeometry({ structure: 'invalid' })).toBeUndefined();
  expect(readRailGeometry({ bridgeHeight: 80, sidingInterval: 0, sidingOffset: 20 }))
    .toMatchObject({ bridgeHeight: 80, sidingInterval: 0, sidingOffset: 20 });
  for (const settings of [{ bridgeHeight: 80.1 }, { sidingInterval: 2.5 }, { sidingOffset: 20.1 }]) {
    expect(readRailGeometry(settings)).toBeUndefined();
  }
});

test('an 80 m viaduct transitions below the airport within a 1% grade', () => {
  const track = readRailGeometry({ structure: 'viaduct', bridgeHeight: 80, grade: 1, downhillGrade: 1 })!;
  const line = new MetroLine({ firstGap: 700, secondGap: 700, track });
  const { tunnelStart, tunnelEnd } = line.airport;
  expect(line.bridgeLift(tunnelEnd + 18000)).toBeCloseTo(80);
  for (let x = tunnelStart - 18000; x < tunnelEnd + 18000; x += 16) {
    expect(Math.abs(line.grade(x))).toBeLessThanOrEqual(.01001);
    if (x >= tunnelStart && x <= tunnelEnd) expect(line.railY(x) + 4.3).toBeLessThan(-.9);
  }
  expect(line.railY(line.turnout, 'yard')).toBeCloseTo(line.railY(line.turnout));
});

test('a configurable siding fits its gap and has a level formation across both outer tracks', () => {
  const gaps = { firstGap: 2600, secondGap: 2600 };
  const track = readRailGeometry({ sidingOffset: 20, sidingInterval: 3, tracks: 4, radius: 1600, depotInterval: 20 })!;
  const line = new MetroLine({ ...gaps, track });
  expect(line.branchBetween(13)).toBeUndefined();
  const branch = line.branchBetween(12)!;
  const mid = (branch.start + branch.end) / 2;
  for (const lane of [0, 3]) {
    const z = line.centerZ(mid, 'siding', lane);
    expect(z - line.centerZ(mid, 'main', lane)).toBeCloseTo(lane === 0 ? -20 : 20);
    expect(line.terrainHeight(mid, z, 200, 270)).toBeLessThan(200 + line.railY(mid) - .36);
    for (let x = branch.start; x < branch.end; x += 7) expect(Math.abs(line.curvature(x, 'siding', lane))).toBeLessThan(1 / 1600 + 1e-6);
  }
  const disabled = new MetroLine({ ...gaps, track: { ...track, tracks: 1, sidingInterval: 0 } });
  expect(disabled.branchBetween(12)).toBeUndefined();
  expect(disabled.passingSidingAt(12)).toBeDefined();
  const train = new MetroPhysics(disabled);
  train.selectSiding(true);
  expect(train.sidingSelected).toBe(false);
});

test('viaducts preserve ground below the deck, accessible station entrances and airport runway clearance', () => {
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425,
    track: { ...DEFAULT_RAIL_GEOMETRY, corridor: 'roadside', structure: 'viaduct', bridgeHeight: 12 } });
  const station = line.stations[0];
  expect(line.railY(station.x)).toBeCloseTo(12.38);
  expect(line.inTunnel(line.stations[1].x)).toBe(false);
  expect(line.terrainHeight(station.x + 100, line.centerZ(station.x + 100), 200, 600)).toBeLessThan(201);
  expect(line.stationAccess(station).startY).toBeCloseTo(line.railY(station.x) - .08);
  const { tunnelStart, tunnelEnd } = line.airport;
  for (let x = tunnelStart - 1600; x < tunnelEnd + 1600; x += 8) {
    expect(Math.abs(line.grade(x))).toBeLessThanOrEqual(line.geometry.grade / 100 + .001);
    if (x >= tunnelStart && x <= tunnelEnd) expect(line.railY(x) + 4).toBeLessThan(-.905);
  }
});

test.each([100.1, 300, 1600])('generated siding turnouts respect a %i m minimum radius and rejoin smoothly', radius => {
  const line = new MetroLine({ firstGap: 1700, secondGap: 1700, track: { ...DEFAULT_RAIL_GEOMETRY, radius } });
  const branch = line.branchBetween(0)!;
  expect(branch).toBeDefined();
  for (const x of [branch.start, branch.end]) {
    expect(line.track(x, 'siding').z).toBeCloseTo(line.track(x).z, 6);
    expect(line.track(x, 'siding').heading).toBeCloseTo(line.track(x).heading, 5);
  }
  expect(line.track((branch.start + branch.end) / 2, 'siding').z).toBeLessThan(line.centerZ((branch.start + branch.end) / 2) - 5);
  for (let x = branch.start + 3; x < branch.end; x += 4) {
    expect(Math.abs(line.curvature(x, 'siding', 0))).toBeLessThanOrEqual(1 / radius + 1e-6);
  }
  expect(new MetroLine({ firstGap: 700, secondGap: 700 }).branchBetween(0)).toBeUndefined();
  for (let x = line.yardSpawn; x < line.turnout; x += 4) {
    expect(Math.abs(line.curvature(x, 'yard', 0))).toBeLessThanOrEqual(1 / radius + 1e-6);
  }
});

test('points queue a route change until the entire formation is clear in either direction', () => {
  const line = new MetroLine(), train = new MetroPhysics(line);
  const branch = line.branchBetween(0)!;
  train.resetAt((branch.start + branch.end) / 2);
  train.selectSiding(true); train.step(1 / 60);
  expect(train.route).toBe('main');
  train.x = branch.end + train.length / 2 + 5; train.step(1 / 60);
  expect(train.route).toBe('siding');
  train.x = (branch.start + branch.end) / 2;
  train.selectSiding(false); train.step(1 / 60);
  expect(train.route).toBe('siding');
  train.direction = -1; train.x = branch.start - train.length / 2 - 5; train.step(1 / 60);
  expect(train.route).toBe('main');
});

test('turnout models move their blades and keep the switch aligned with the occupied route', () => {
  const scene = new Scene(), world = new MetroWorld(scene, 0, new MetroLine());
  const line = world.line, branch = line.branchBetween(0)!;
  const viewer = railPose(line.track(branch.start + 80)), origin = { x: 0, z: 0 };
  world.update(origin, viewer);
  const blades = scene.getObjectByName('rail-turnout')!.getObjectByName('rail-points-blades')!;
  const main = blades.position.x;
  world.train.resetAt((branch.start + branch.end) / 2);
  world.train.selectSiding(true);
  world.update(origin, viewer);
  expect(blades.position.x).toBe(main);
  world.train.x = branch.end + world.train.length / 2 + 5;
  world.train.step(1 / 60);
  world.update(origin, viewer);
  expect(blades.position.x).not.toBe(main);
  world.dispose();
});

test('single-track passing loops obey the chosen radius and skip constrained station approaches', () => {
  const track = { ...DEFAULT_RAIL_GEOMETRY, tracks: 1, radius: 1600, separation: 10, curve: 95 };
  const room = new MetroLine({ firstGap: 1800, secondGap: 1800, track });
  const id = 6, center = room.stationX(id), siding = room.passingSidingAt(id)!;
  expect(siding).toBeDefined();
  expect(siding.end - center).toBeGreaterThan(300);
  expect(room.centerZ(center, 'main', 1) - room.centerZ(center)).toBeCloseTo(10, 8);
  for (let x = siding.start; x <= siding.end; x += 3) {
    expect(Math.abs(room.curvature(x, 'main', 1))).toBeLessThanOrEqual(1 / track.radius + 1e-6);
  }
  expect(Array.from(room.passingSidingsIn(siding.start + 1, siding.start + 5))).toEqual([siding]);
  expect(room.passingSidingAt(0)).toBeUndefined();
  const tight = new MetroLine({ firstGap: 700, secondGap: 700, track });
  expect(tight.passingSidingAt(id)).toBeUndefined();
  expect(tight.centerZ(tight.stationX(id), 'main', 1)).toBe(tight.centerZ(tight.stationX(id)));
});

test('the roadside route uses the drivable road sampling interface and retains a bounded window after distant jumps', () => {
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425, track: { ...DEFAULT_RAIL_GEOMETRY, corridor: 'roadside', roadVariation: 0 } });
  const road = new RailRoadSpine('SHARED-RAIL-ROAD', line, 200);
  for (const x of [956, 8500, 1000000, 956]) {
    expect(road.update(x)).toBe(true);
    const at = railWorld(x, line.centerZ(x) - road.offset), p = road.nearest(at.x, at.z)!;
    const local = railLocal(p.position.x, p.position.z);
    expect(p.routeId).toBe('rail-corridor');
    expect(local.x).toBeCloseTo(x, 3);
    expect(local.z + road.offset).toBeCloseTo(line.centerZ(local.x), 5);
    expect(p.position.y).toBeCloseTo(200 + line.roadsideY(local.x), 5);
    expect(p.width).toBe(DEFAULT_OPTIONS.roadWidth);
    expect(Math.abs(p.curvature)).toBeLessThanOrEqual(1 / line.geometry.radius);
    expect(road.segments.length).toBeLessThanOrEqual(128);
    for (let i = 1; i < road.segments.length; i++) {
      expect(road.segments[i].start.position).toEqual(road.segments[i - 1].end.position);
    }
  }
});

test('the roadside corridor leaves clearance beside the widest viaduct siding', () => {
  const line = new MetroLine({ firstGap: 2600, secondGap: 2600, track: readRailGeometry({
    corridor: 'roadside', structure: 'viaduct', sidingOffset: 20, bedWidth: 6.8,
  }) });
  const branch = line.branchBetween(0)!;
  const x = (branch.start + branch.end) / 2;
  const road = new RailRoadSpine('WIDE-SIDING', line, 0);
  const roadEdge = line.centerZ(x) - road.offset + roadProfile(DEFAULT_OPTIONS).outerHalfWidth;
  const deckEdge = line.centerZ(x, 'siding') - line.geometry.bedWidth / 2 - 1.2;
  expect(deckEdge - roadEdge).toBeGreaterThanOrEqual(2.99);
});

test('the shared road connects to the airport access road and keeps a custom offset after the connection', () => {
  const seed = 'CONNECTED-RAIL', terrain = { sample: () => 200 };
  const main = new RoadSpine(seed, terrain);
  const line = new MetroLine({ firstGap: 2600, secondGap: 2600, track: readRailGeometry({ corridor: 'roadside', roadOffset: 94, roadVariation: 0 }) });
  const road = new RailRoadSpine(seed, line, 200, DEFAULT_OPTIONS, terrain, main.generator.start);
  expect(road.offset).toBe(94);
  road.update(main.generator.start.position.x);
  const junction = road.segments[0].start.position;
  const start = road.coordinate(junction.x, junction.z);
  expect(junction.x).toBeGreaterThan(main.generator.start.position.x);
  expect(junction.x).toBeLessThan(3408);
  expect(junction.z).toBe(main.generator.start.position.z);
  expect(junction.y).toBeCloseTo(200.3);
  expect(road.atRailX(start - 100).position).toEqual(junction);
  expect(road.atRailX(start).grade).toBe(0);
  for (let x = start; x < start + 2000; x += 8)
    expect(Math.abs(road.atRailX(x).curvature)).toBeLessThanOrEqual(1 / line.geometry.radius + 1e-6);

  const network = new RoadNetwork(seed, terrain, DEFAULT_OPTIONS, main, road);
  const { x, z } = railWorld(2_000_000, line.centerZ(2_000_000) - road.offset);
  network.update(x, z, 201, 4000);
  expect(road.nearest(x, z)?.position.x).toBeCloseTo(x, 2);
  expect(road.nearest(x, z)?.position.z).toBeCloseTo(z, 2);
  expect(road.segments.length).toBeLessThan(128);
  expect(road.fork().generator.start.position).toEqual(road.generator.start.position);
  expect(readRailGeometry({ roadOffset: -1 })).toBeUndefined();
});

test('the shared alignment adopts the world road generation style and highway radius', () => {
  const track = readRailGeometry({ corridor: 'roadside', curve: 120, radius: 100.1, sidingInterval: 0 })!;
  const layout = { firstGap: 5000, secondGap: 5000, track };
  const straight = new MetroLine(layout, 0, { ...DEFAULT_OPTIONS, routeStyle: 0 });
  const highway = new MetroLine(layout, 0, { ...DEFAULT_OPTIONS, roadType: 'highway', highwayRadius: 1600 });
  const start = highway.stationX(5), end = highway.stationX(6);
  let turn = false;
  for (let x = start; x <= end; x += 20) {
    expect(straight.curvature(x, 'main', 0)).toBe(0);
    const curvature = Math.abs(highway.curvature(x, 'main', 0));
    expect(curvature).toBeLessThan(1 / 1600 + 1e-6);
    turn ||= curvature > 1e-7;
  }
  expect(turn).toBe(true);
});

test('wide station frontage reaches the road while underground tracks stay beneath it', () => {
  const line = new MetroLine({ firstGap: 1400, secondGap: 1400,
    track: readRailGeometry({ corridor: 'roadside', structure: 'underground', roadOffset: 140 }) });
  const station = line.stationAt(14);
  const road = new RailRoadSpine('ACCESSIBLE-RAIL', line, 0);
  const pavement = road.atRailX(station.x).position;
  const curb = railLocal(pavement.x, pavement.z).z + roadProfile(DEFAULT_OPTIONS).outerHalfWidth;
  const world = new MetroWorld(new Scene(), 0, line);
  expect(pavement.y).toBeGreaterThan(line.track(station.x).y + 5);
  expect(road.atRailX(line.airport.tunnelStart + 10).position.y).toBeLessThan(-5);
  expect(line.roadSurface(station.x, curb + 1)).toBeCloseTo(pavement.y, 1);
  const court = railWorld(station.x, (station.roadEnd + curb) / 2);
  expect(world.surface(court.x, court.z)).toBeDefined();
  expect(line.clearsVegetation(station.x, curb + 3)).toBe(true);
  road.update(station.x);
  const edge = railWorld(station.x, curb);
  expect(road.nearest(edge.x, edge.z)?.opening).toBe(1);
  expect(road.nearest(edge.x, edge.z - 20)?.opening).toBeUndefined();
  road.update(line.stationX(70));
  expect(road.openings.length).toBeLessThan(12);
  for (let z = curb + 1; z < line.platform(station).z; z += 4)
    expect(line.terrainHeight(station.x + 30, z, 0, 240)).toBeLessThan(.3);
  expect(line.terrainHeight(station.x + 30, curb - 450, 0, 240)).toBe(240);
  world.dispose();
});

test('viaduct tracks contain bridge decks, bearings, piers and foundations with bounded streamed geometry', () => {
  const scene = new Scene(), line = new MetroLine({ firstGap: 1359, secondGap: 1425,
    track: { ...DEFAULT_RAIL_GEOMETRY, structure: 'viaduct' } });
  const world = new MetroWorld(scene, 200, line);
  world.update({ x: 0, z: 0 }, { ...railWorld(1800, line.centerZ(1800)), y: 216 });
  const bridges = scene.getObjectsByProperty('name', 'rail-bridge');
  expect(bridges.length).toBeGreaterThan(0);
  expect(bridges.some(root => root.getObjectByName('rail-bridge-deck'))).toBe(true);
  expect(bridges.some(root => root.getObjectByName('rail-bridge-piers'))).toBe(true);
  expect(scene.getObjectsByProperty('name', 'rail-siding-branch').length).toBeGreaterThan(0);
  const count = scene.getObjectsByProperty('name', 'rail-bridge').length;
  world.update({ x: 100000, z: 0 }, { ...railWorld(100956, line.centerZ(100956)), y: 216 });
  expect(scene.getObjectsByProperty('name', 'rail-bridge').length).toBeLessThanOrEqual(count + 12);
  world.dispose();
  expect(scene.children).toHaveLength(0);
});
