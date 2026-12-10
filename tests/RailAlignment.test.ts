import { expect, test } from 'vitest';
import { DEFAULT_METRO_CONSIST, DEFAULT_RAIL_FREIGHT, DEFAULT_RAIL_GEOMETRY, DEFAULT_RAIL_TUNING, readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine, PLATFORM_HEIGHT, ROAD_EDGE } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { Scene } from 'three';

test('keeps long platforms straight and fits varied curves and slopes into the available distance', () => {
  const line = new MetroLine({ firstGap: 2300, secondGap: 2500, track: {
    ...DEFAULT_RAIL_GEOMETRY, radius: 320, curve: 85, curveBends: 2, rise: 25, fall: 18, grade: 3, downhillGrade: 5,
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
  expect(line.platformLength(station, 100)).toBe(250);
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  world.update({ x: crossing.x, z: 0 }, line.track(crossing.x));
  expect(scene.getObjectByName('rail-flyover-crossing')).toBeDefined();
  expect(scene.getObjectByName('rail-bridge-deck')).toBeDefined();
  world.dispose();
  const tight = new MetroLine({ firstGap: 700, secondGap: 700, track: { ...DEFAULT_RAIL_GEOMETRY, flyovers: true } });
  expect(Array.from(tight.flyoversIn(0, 40000))).toEqual([]);
});

test('keeps maximum curves clear of the road and uses rail height at long platform ends', () => {
  const line = new MetroLine({ firstGap: 4000, secondGap: 700, track: {
    ...DEFAULT_RAIL_GEOMETRY, curve: 120, curveBends: 2, radius: 100.1, separation: 10,
  } });
  for (let x = line.stationX(4); x < line.stationX(8); x += 10) {
    expect(line.centerZ(x, 'siding') - ROAD_EDGE).toBeGreaterThan(24);
  }
  const tight = new MetroLine({ firstGap: 700, secondGap: 700 });
  const station = tight.stationAt(1), x = station.x - 290;
  expect(tight.pedestrianSurface(x, tight.platform(station).z, 600, Infinity)).toBeCloseTo(tight.railY(x) + PLATFORM_HEIGHT);
});
