import { railLocal, railPose, railWorld } from '../src/metro/RailFrame';
import { expect, test } from 'vitest';
import { DEFAULT_RAIL_GEOMETRY, readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { roadProfile } from '../src/road/RoadProfile';
import { RoadSpine } from '../src/road/RoadSpine';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';
import { Scene } from 'three';
import { MetroWorld } from '../src/metro/MetroWorld';

test('rail configuration accepts radii strictly above 100 m and validates corridor and bridge choices', () => {
  expect(readRailGeometry({ radius: 100 })).toBeUndefined();
  expect(readRailGeometry({ radius: 100.1, structure: 'viaduct', bridgeHeight: 12 }))
    .toMatchObject({ radius: 100.1, structure: 'viaduct', bridgeHeight: 12 });
  expect(readRailGeometry({ roadOffset: -1 })).toBeUndefined();
  expect(readRailGeometry({ structure: 'invalid' })).toBeUndefined();
  expect(readRailGeometry({ bridgeHeight: 80, sidingInterval: 0, sidingOffset: 20 }))
    .toMatchObject({ bridgeHeight: 80, sidingInterval: 0, sidingOffset: 20 });
  for (const settings of [{ bridgeHeight: 80.1 }, { sidingInterval: 2.5 }, { sidingOffset: 20.1 }]) {
    expect(readRailGeometry(settings)).toBeUndefined();
  }
});

test.each([100.1, 300, 1600])('airport lanes preserve a %i m radius while turning toward the garage road', radius => {
  for (const bedWidth of [4, 6.8]) {
    const { metroLine: line } = new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', DEFAULT_OPTIONS,
      { firstGap: 1359, secondGap: 1425, track: readRailGeometry({ radius, bedWidth }) });
    let peak = 0;
    for (let lane = 0; lane <= line.airport.freightLane; lane++) {
      for (let x = line.airport.platformEnd; x < line.airportJoin(lane); x += 5)
        peak = Math.max(peak, Math.abs(line.curvature(x, 'airport', lane)));
    }
    expect(peak).toBeLessThanOrEqual(1 / radius + 1e-6);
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
    track: { ...DEFAULT_RAIL_GEOMETRY, structure: 'viaduct', bridgeHeight: 12 } });
  const station = line.stations[0];
  expect(line.railY(station.x)).toBeCloseTo(12.38);
  expect(line.inTunnel(line.stations[1].x)).toBe(false);
  expect(line.terrainHeight(station.x + 100, line.centerZ(station.x + 100), 200, 600)).toBeLessThan(201);
  expect(line.stationAccess(station).startY).toBeCloseTo(line.railY(station.x) - 12 - .65);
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

test('the longest platforms, underground access and water protection follow the main road bends', () => {
  const track = readRailGeometry({ structure: 'underground', platformLength: 650, roadOffset: 140 });
  const height = new HeightFunction('ACCESSIBLE-RAIL', 'alpine', 'mountain', DEFAULT_OPTIONS, { firstGap: 1400, secondGap: 1400, track });
  const line = height.metroLine, world = new MetroWorld(new Scene(), height.airports[0].elevation, line);
  for (const id of [10, 14, 21, 38]) {
    const station = line.stationAt(id), court = line.stationForecourt(station);
    expect(court.endZ - court.startZ).toBeGreaterThan(4);
    expect(court.endZ - court.startZ).toBeLessThan(40);
    expect(line.clearsVegetation(station.x, court.startZ + 2)).toBe(true);
    const point = railWorld(station.x, court.startZ + 2);
    expect(world.surface(point.x, point.z)).toBeCloseTo(world.elevation + court.startY);
    const bend = line.platformBend(station);
    for (let dx = -300; dx <= 300; dx += 25) {
      const x = station.x + dx, z = line.centerZ(x);
      expect(line.centerZ(station.x) + (bend?.(dx) ?? 0)).toBeCloseTo(z);
      const p = railWorld(x, z);
      expect(height.water!.distance(p.x, p.z)).toBeGreaterThan(16);
      expect(height.sample(p.x, p.z)).toBeCloseTo(world.elevation + line.railY(x) - .65);
      expect(line.roofSurface(x, z)).toBeGreaterThan(line.railY(x) + 5);
    }
  }
  world.dispose();
});

test.each(['mountain', 'highway'] as const)('railways respect the %s road clearance and minimum radius with crossings on and off', roadType => {
  for (const roadCrossings of [true, false]) {
    const options = { ...DEFAULT_OPTIONS, roadType, highwayRadius: 1600 };
    const track = readRailGeometry({ curve: 120, radius: 300, structure: 'viaduct', sidingOffset: 20, bedWidth: 6.8, roadCrossings });
    const terrain = new HeightFunction('WIDE-SIDING', options.terrain, roadType, options, { firstGap: 2600, secondGap: 2600, track });
    const line = terrain.metroLine, road = new RoadSpine(terrain.seed, terrain.roadTerrain, options);
    let start = road.generator.start;
    while (start.distance < 50000) {
      const segment = road.generator.next(start);
      start = segment.end;
      for (const t of [.2, .5, .8]) {
        const p = segment.sample(t).position;
        if (p.z > -7000) continue;
        const { x, z } = railLocal(p.x, p.z);
        const gap = line.centerZ(x, 'siding') - z - roadProfile(options).outerHalfWidth;
        if (!roadCrossings) {
          expect(gap).toBeGreaterThan(44);
          expect(terrain.sample(p.x, p.z)).toBeCloseTo(terrain.roadTerrain.sample(p.x, p.z));
        } else if (Math.abs(gap) <= 44) {
          expect(terrain.airports[0].elevation + line.railY(x) - p.y).toBeGreaterThan(9);
          const natural = terrain.roadTerrain.sample(p.x, p.z);
          if (natural > p.y + 12) expect(terrain.airports[0].elevation + line.railY(x) - p.y).toBeGreaterThan(17);
          if (Math.abs(gap) <= 16) expect(terrain.sample(p.x, p.z)).toBeLessThanOrEqual(natural + .01);
        }
        expect(Math.abs(line.curvature(x, 'main', 0))).toBeLessThan(1 / (roadType === 'highway' ? 1600 : 300) + 1e-6);
      }
    }
  }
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

test('walking forward after alighting follows the curved ramp beneath the airport', () => {
  const height = new HeightFunction('CLOUD-METRO-AIRPORT-EXIT', 'alpine');
  const line = height.metroLine, world = new MetroWorld(new Scene(), height.airports[0].elevation, line);
  const station = line.stationAt(4), pose = world.platform(station), ramp = line.stationRamp(station);
  for (let step = 4; step < 33; step++) {
    const x = pose.x + step * Math.tan(pose.heading), z = pose.z - step;
    const local = railLocal(x, z);
    expect(line.inRampOpening(local.x, local.z)).toBe(true);
    const expected = world.elevation + line.rampHeight(station.x + step, ramp);
    expect(world.surface(x, z, expected + .4)).toBeCloseTo(expected);
  }
  world.dispose();
});
