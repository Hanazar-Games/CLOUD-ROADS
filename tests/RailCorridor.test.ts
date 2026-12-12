import { expect, test } from 'vitest';
import { DEFAULT_RAIL_GEOMETRY, readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { RailRoadSpine } from '../src/metro/RailRoadSpine';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';
import { Scene } from 'three';
import { MetroWorld } from '../src/metro/MetroWorld';

test('rail configuration accepts radii strictly above 100 m and validates corridor and bridge choices', () => {
  expect(readRailGeometry({ radius: 100 })).toBeUndefined();
  expect(readRailGeometry({ radius: 100.1, corridor: 'roadside', structure: 'viaduct', bridgeHeight: 12 }))
    .toMatchObject({ radius: 100.1, corridor: 'roadside', structure: 'viaduct', bridgeHeight: 12 });
  expect(readRailGeometry({ corridor: 'invalid' })).toBeUndefined();
  expect(readRailGeometry({ structure: 'invalid' })).toBeUndefined();
  expect(readRailGeometry({ bridgeHeight: 33 })).toBeUndefined();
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
  const viewer = line.track(branch.start + 80), origin = { x: 0, z: 0 };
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
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425, track: { ...DEFAULT_RAIL_GEOMETRY, corridor: 'roadside' } });
  const road = new RailRoadSpine('SHARED-RAIL-ROAD', line, 200);
  for (const x of [956, 8500, 1000000, 956]) {
    expect(road.update(x)).toBe(true);
    const p = road.nearest(x, line.centerZ(x) - road.offset)!;
    expect(p.routeId).toBe('rail-corridor');
    expect(p.position.x).toBeCloseTo(x, 3);
    expect(p.position.z + road.offset).toBeCloseTo(line.centerZ(x), 5);
    expect(p.position.y).toBeCloseTo(200 + line.railY(x) - .08, 5);
    expect(p.width).toBe(DEFAULT_OPTIONS.roadWidth);
    expect(Math.abs(p.curvature)).toBeLessThanOrEqual(1 / line.geometry.radius);
    expect(road.segments.length).toBeLessThanOrEqual(128);
    for (let i = 1; i < road.segments.length; i++) {
      expect(road.segments[i].start.position).toEqual(road.segments[i - 1].end.position);
    }
  }
});

test('viaduct tracks contain bridge decks, bearings, piers and foundations with bounded streamed geometry', () => {
  const scene = new Scene(), line = new MetroLine({ firstGap: 1359, secondGap: 1425,
    track: { ...DEFAULT_RAIL_GEOMETRY, structure: 'viaduct' } });
  const world = new MetroWorld(scene, 200, line);
  world.update({ x: 0, z: 0 }, { x: 1800, y: 216, z: line.centerZ(1800) });
  const bridges = scene.getObjectsByProperty('name', 'rail-bridge');
  expect(bridges.length).toBeGreaterThan(0);
  expect(bridges.some(root => root.getObjectByName('rail-bridge-deck'))).toBe(true);
  expect(bridges.some(root => root.getObjectByName('rail-bridge-piers'))).toBe(true);
  expect(scene.getObjectsByProperty('name', 'rail-siding-branch').length).toBeGreaterThan(0);
  const count = scene.getObjectsByProperty('name', 'rail-bridge').length;
  world.update({ x: 100000, z: 0 }, { x: 100956, y: 216, z: line.centerZ(100956) });
  expect(scene.getObjectsByProperty('name', 'rail-bridge').length).toBeLessThanOrEqual(count + 12);
  world.dispose();
  expect(scene.children).toHaveLength(0);
});
