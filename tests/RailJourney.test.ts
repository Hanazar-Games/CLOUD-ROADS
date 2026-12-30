import { railWorld } from '../src/metro/RailFrame';
import { expect, test } from 'vitest';
import { MetroAutopilot } from '../src/metro/MetroAutopilot';
import { DEFAULT_RAIL_GEOMETRY, readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine, PLATFORM_HEIGHT } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { HeightFunction } from '../src/terrain/HeightFunction';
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

test('surface stations have distinct bend profiles even at a fixed spacing', () => {
  const line = new MetroLine({ firstGap: 1500, secondGap: 1500, spacing: 'fixed', spacingSeed: 93,
    track: readRailGeometry({ structure: 'surface', stationCurve: 100 }) });
  const shapes = new Set<number>();
  for (let id = 10; id < 24; id++) {
    const station = line.stationAt(id), bend = line.platformBend(station)!;
    shapes.add(Math.round(1000 * bend(170) / bend(340)));
    for (const dx of [-340, -170, 0, 170, 340]) {
      expect(line.centerZ(station.x + dx) - line.centerZ(station.x)).toBeCloseTo(bend(dx));
      expect(Math.abs(line.curvature(station.x + dx, 'main', 0))).toBeLessThan(1 / 800);
    }
  }
  expect(shapes.size).toBeGreaterThan(4);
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

test('the lateral controls move the railway relative to one straight road and distant visits are repeatable', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const, routeStyle: 0 as const };
  const line = (roadOffset: number) => new HeightFunction('weave', options.terrain, options.roadType, options,
    { ...layout, track: readRailGeometry({ roadOffset, roadVariation: 0 }) }).metroLine;
  const near = line(100), far = line(160);
  for (const x of [20000, 68000, 1_000_000, 20000]) {
    expect(railWorld(x, near.centerZ(x)).x).toBeCloseTo(128 + 100);
    expect(far.centerZ(x) - near.centerZ(x)).toBeCloseTo(60);
    expect(Math.abs(near.curvature(x, 'main', 0))).toBeLessThan(1e-9);
  }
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
  for (let i = 0; i < 65; i++) train.step(.05);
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
