import { railLocal } from '../src/metro/RailFrame';
import { expect, test } from 'vitest';
import { MetroAutopilot } from '../src/metro/MetroAutopilot';
import { DEFAULT_RAIL_GEOMETRY, readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine, PLATFORM_HEIGHT } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { RailRoadSpine } from '../src/metro/RailRoadSpine';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';

const layout = { firstGap: 1100, secondGap: 1350, spacingSeed: 93 };

test('curved platforms follow both outer tracks and blend back before points', () => {
  const line = new MetroLine({ ...layout, track: readRailGeometry({ structure: 'surface', stationCurve: 100, tracks: 4, platformLength: 650 }) });
  const station = line.stationAt(12);
  expect(Math.abs(line.curvature(station.x, 'main', 0))).toBeGreaterThan(.0002);
  for (const lane of line.platformLanes) {
    const center = line.platform(station, lane), offset = center.z - line.centerZ(station.x, 'main', lane);
    for (let delta = -325; delta <= 325; delta += 5) {
      const x = station.x + delta, z = line.centerZ(x, 'main', lane);
      expect(line.pedestrianSurface(x, z + offset, 90, Infinity)).toBeCloseTo(line.railY(x) + PLATFORM_HEIGHT);
      expect(line.pedestrianSurface(x, z, 90, Infinity)).toBeUndefined();
      expect(Math.abs(line.curvature(x, 'main', lane))).toBeLessThanOrEqual(1 / 800);
    }
    expect(Math.abs(line.centerZ(station.x + 300, 'main', lane) + offset - center.z)).toBeGreaterThan(3);
  }
  for (const delta of [-340, 340]) expect(line.track(station.x + delta).heading).toBeCloseTo(Math.PI / 2, 5);
  const train = new MetroPhysics(line, { carLength: 24, cars: 25, doors: 5 });
  train.resetAt(station.x);
  for (let i = 0; i < 25; i++) for (const along of [-12, 0, 12]) {
    const point = train.carTrack(i, along);
    expect(Math.abs(point.z - line.centerZ(point.x)) + 1.54).toBeLessThan(1.62);
  }
  const straight = new MetroLine({ ...layout, track: readRailGeometry({ structure: 'surface', stationCurve: 0 }) });
  expect(straight.curvature(straight.stationX(12), 'main', 0)).toBeCloseTo(0);
  expect(readRailGeometry({ stationCurve: 101 })).toBeUndefined();
});

test('fixed spacing gives successive bends distinct but repeatable shapes within the radius limit', () => {
  const track = readRailGeometry({ curveBends: 3, curveDirection: 'away', curve: 85, radius: 310, sidingInterval: 0, stationCurve: 0 });
  const config = { firstGap: 3100, secondGap: 3100, spacingSeed: 16, track };
  const line = new MetroLine(config), copy = new MetroLine(config);
  const shape = (line: MetroLine, id: number) => {
    const start = line.stationX(id);
    return Array.from({ length: 310 }, (_, index) => {
      const x = start + index * 10;
      expect(Math.abs(line.curvature(x, 'main', 0))).toBeLessThanOrEqual(1 / 310 + 1e-6);
      return Math.round(line.centerZ(x) * 100);
    });
  };
  const a = shape(line, 6);
  expect(shape(copy, 6)).toEqual(a);
  expect(shape(line, 7)).not.toEqual(a);
  expect(shape(new MetroLine({ ...config, spacingSeed: 17 }), 6)).not.toEqual(a);
});

test('the road weaves independently, stays clear and reports its own curvature across distant windows', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const, highwayRadius: 1600 };
  const line = new MetroLine({ ...layout, track: { ...DEFAULT_RAIL_GEOMETRY, corridor: 'roadside', roadOffset: 76,
    roadVariation: 80, curve: 120, radius: 100.1 } }, 0, options);
  const road = new RailRoadSpine('weave', line, 0, options);
  const distances = [];
  for (let x = 9000; x < 68000; x += 17) {
    const sample = road.atRailX(x), gap = line.centerZ(x) - railLocal(sample.position.x, sample.position.z).z;
    distances.push(gap);
    expect(gap).toBeGreaterThanOrEqual(75.999);
    expect(gap).toBeLessThanOrEqual(156.001);
    const a = road.atRailX(x - 2.5), b = road.atRailX(x + 2.5);
    expect(sample.curvature).toBeCloseTo((b.heading - a.heading) / Math.hypot(b.position.x - a.position.x, 5), 5);
    expect(Math.abs(sample.curvature)).toBeLessThanOrEqual(1 / options.highwayRadius + .000001);
  }
  expect(Math.max(...distances) - Math.min(...distances)).toBeGreaterThan(40);
  const far = road.atRailX(2_000_000);
  expect(road.fork().atRailX(2_000_000)).toEqual(far);
  expect(readRailGeometry({ roadVariation: -1 })).toBeUndefined();
});

test('a numbered destination starts direct service, passes intermediate stops and holds the train at arrival', () => {
  const train = new MetroPhysics(new MetroLine(layout)), driver = new MetroAutopilot(train);
  driver.toggleSkip();
  expect(driver.directTo(4)).toBeUndefined();
  expect(driver.nextStop?.id).toBe(3);
  expect(driver.skippedStation).toBeUndefined();
  expect(driver.toggleSkip()).toBeUndefined();
  let passed = false;
  for (let i = 0; i < 6000 && driver.active; i++) {
    driver.step(.05); train.step(.05);
    if (Math.abs(train.x - train.line.stationX(2)) < 4) {
      expect(train.doors).toBe(false);
      passed = true;
    }
  }
  expect(passed).toBe(true);
  expect(driver.active).toBe(false);
  expect(train.station?.id).toBe(3);
  expect(train.doors).toBe(true);
  train.toggleDoors();
  for (let i = 0; i < 25; i++) train.step(.05);
  expect(driver.directTo(2)).toBeUndefined();
  expect(train.direction).toBe(-1);
  expect(driver.nextStop?.id).toBe(1);
  driver.stop();
  expect(driver.nextStop?.id).toBe(2);
});

test('the airport can reach an earlier station by reversing only after the full train joins the main line', () => {
  const line = new MetroLine(layout), train = new MetroPhysics(line), driver = new MetroAutopilot(train);
  train.lane = 2;
  train.resetAt(line.departure('airport', undefined, 1, 2, train.length).x, 'airport');
  expect(driver.directTo(2)).toBeUndefined();
  expect(train.direction).toBe(1);
  let reversed = false;
  for (let i = 0; i < 16000 && driver.active; i++) {
    driver.step(.05); train.step(.05);
    if (!reversed && train.direction === -1) {
      expect(train.x - train.length / 2).toBeGreaterThan(line.airportJoin(2));
      expect(train.route).toBe('main');
      expect(train.lane).toBe(0);
      reversed = true;
    }
  }
  expect(reversed).toBe(true);
  expect(train.station?.id).toBe(1);
  expect(train.doors).toBe(true);
});

test('underground stations with fractional coordinates accept whole destination numbers', () => {
  const line = new MetroLine({ ...layout, track: readRailGeometry({ structure: 'underground' }) });
  const train = new MetroPhysics(line), driver = new MetroAutopilot(train);
  expect(Number.isInteger(line.stationX(2))).toBe(false);
  expect(driver.directTo(3)).toBeUndefined();
  expect(driver.nextStop).toEqual(line.stationAt(2));
});

test('invalid, unreachable and unsafe destinations leave the current trip intact', () => {
  const train = new MetroPhysics(new MetroLine({ ...layout, track: { ...DEFAULT_RAIL_GEOMETRY, tracks: 4 } }));
  const driver = new MetroAutopilot(train);
  train.lane = 1;
  expect(driver.directTo(8)).toBeTruthy();
  train.lane = 0;
  expect(driver.directTo(8)).toBeUndefined();
  train.x = train.line.stationX(3) - 12;
  train.speed = 25;
  for (const number of [0, 1.1, 2, 4, Infinity, Number.MAX_SAFE_INTEGER]) expect(driver.directTo(number)).toBeTruthy();
  expect(driver.nextStop?.id).toBe(7);
});
