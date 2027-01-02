import { expect, test } from 'vitest';
import { DEFAULT_METRO_SETTINGS, readMetroLayout, serviceLayout, consistLength, freightLength, RAIL_CARGO_TYPES } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { MetroAutopilot } from '../src/metro/MetroAutopilot';

const defaults = DEFAULT_METRO_SETTINGS;
const service = (cars = 3, carLength = 18.4) => serviceLayout({ ...defaults,
  consist: { cars, carLength, doors: 3 }, layout: { ...defaults.layout, firstGap: 700, spacing: 'fixed' } });

test.each([[1, 14], [3, 18.4], [25, 25]])('fits platforms and maintenance bays to %i cars of %i m', (cars, carLength) => {
  const layout = service(cars, carLength), line = new MetroLine(layout);
  const length = consistLength({ cars, carLength, doors: 3 });
  expect(readMetroLayout(JSON.parse(JSON.stringify(layout)))).toEqual(layout);
  expect(line.platformLength(line.stationAt(8), length)).toBeCloseTo(length, 6);
  expect(line.bayLength).toBeCloseTo(length, 6);
  const departure = line.departure('airport', undefined, 1, 0, length);
  expect(departure.x - length / 2).toBeCloseTo(line.airport.platformStart, 6);
  expect(departure.x + length / 2).toBeCloseTo(departure.accessX, 6);
  expect(line.roadSurface(line.airport.platformStart - .2, departure.z)).toBeUndefined();
  expect(line.roadSurface(line.airport.platformStart + .2, departure.z)).toBe(.35);
  expect(line.yardSpawn - length / 2).toBeGreaterThan(line.yardStart);
  expect(line.yardSpawn + length / 2).toBeLessThan(line.turnout);
  const depot = line.nextDepot(line.airport.join, 1)!;
  const reference = new MetroLine({ ...layout, bayLength: 56.8 });
  expect(line.stationX(depot.id + 1)).toBe(reference.stationX(depot.id + 1));
  for (const sign of [-1, 1]) {
    const x = depot.center + sign * length / 2;
    expect(line.centerZ(x, 'depot') - line.outerTrackZ(x)).toBeCloseTo(0, 4);
  }
  expect(line.stationRamp(line.stationAt(8)).start - line.stationX(8)).toBeLessThan(length / 2 - 1);
});

test('allows a full freight formation to use the yard and does not size it from a passenger platform', () => {
  const mix = Object.fromEntries(RAIL_CARGO_TYPES.map((name, i) => [name, i < 9 ? 10 : 8])) as Record<typeof RAIL_CARGO_TYPES[number], number>;
  const freight = { ...defaults.freight, locomotives: 4, wagonLength: 18, mix };
  const layout = serviceLayout({ ...defaults, kind: 'freight', freight });
  const line = new MetroLine(layout);
  expect(line.bayLength).toBeCloseTo(freightLength(freight), 6);
  expect(line.turnout - line.yardStart).toBeGreaterThan(freightLength(freight) + 12);
  expect(readMetroLayout(layout)).toEqual(layout);
});

test.each([1, -1] as const)('uses the selected platform and protects the turnout in direction %i', direction => {
  const line = new MetroLine(service()), train = new MetroPhysics(line);
  const driver = new MetroAutopilot(train), stop = line.stationAt(10);
  train.direction = direction;
  train.resetAt(line.stationX(10 - direction));
  expect(driver.selectPlatform(4)).toBe(false);
  expect(driver.selectPlatform(2)).toBe(true);
  expect(train.mainLane).toBe(0);
  expect(driver.toggleSkip()?.id).toBe(10);
  expect(driver.toggleSkip()).toBeUndefined();
  train.x = stop.x - direction * 180;
  expect(driver.selectPlatform(1)).toBe(false);
  expect(driver.toggleSkip()).toBeUndefined();
  expect(train.carFrame(1).body.z).toBeCloseTo(line.centerZ(train.x, 'main', 1), 0);
  train.x = stop.x;
  expect(train.station?.id).toBe(10);
  expect(train.mainLane).toBe(1);
  expect(train.toggleDoors()).toBe(true);
});

test('bypasses on the centre track and resumes stopping without changing the route under the rear cars', () => {
  const line = new MetroLine(service(25, 25)), train = new MetroPhysics(line, { cars: 25, carLength: 25, doors: 4 });
  train.lane = 5;
  train.resetAt(line.stationX(8));
  const driver = new MetroAutopilot(train);
  expect(driver.toggleSkip()?.id).toBe(9);
  train.x = line.stationX(9);
  expect(train.mainLane).toBe(3);
  expect(train.toggleDoors()).toBe(false);
  train.x += 8;
  driver.step(.1);
  expect(driver.nextStop?.id).toBe(10);
  expect(driver.selectPlatform(3)).toBe(true);
  expect(train.carFrame(0).body.z).toBeCloseTo(line.centerZ(line.stationX(9), 'main', 3), 4);
  train.x = (line.stationX(9) + line.stationX(10)) / 2;
  for (const index of [0, 24]) {
    const { body } = train.carFrame(index);
    expect(body.z).toBeCloseTo(line.centerZ(body.s, 'main', index ? 4 : 3), 3);
  }
  train.x = line.stationX(10);
  expect(train.mainLane).toBe(4);
  expect(train.station?.id).toBe(10);
  train.resetAt(line.stationX(9));
  expect(train.mainLane).toBe(5);
});

test('turns an express departure into a platform stop and serves it automatically', () => {
  const line = new MetroLine(service()), train = new MetroPhysics(line);
  train.lane = 2;
  train.resetAt(line.stationX(8));
  const driver = new MetroAutopilot(train);
  driver.start();
  expect(driver.selectPlatform(2)).toBe(true);
  expect(driver.scheduledStop?.id).toBe(9);
  for (let i = 0; i < 2000 && !train.doors; i++) { driver.step(.1); train.step(.1); }
  expect(train.station?.id).toBe(9);
  expect(train.mainLane).toBe(1);
  expect(train.doors).toBe(true);
  for (let i = 0; i < 300 && train.x < line.stationX(9) + 10; i++) { driver.step(.1); train.step(.1); }
  expect(train.direction).toBe(1);
  expect(train.x).toBeGreaterThan(line.stationX(9));
  expect(driver.scheduledStop).toBeUndefined();
});

test('resumes express service after cancelling a requested stop and can still select a later platform', () => {
  const line = new MetroLine(service()), train = new MetroPhysics(line);
  train.lane = 2;
  train.resetAt(line.stationX(8));
  const driver = new MetroAutopilot(train);
  driver.start();
  expect(driver.selectPlatform(2)).toBe(true);
  expect(driver.toggleSkip()?.id).toBe(9);
  expect(driver.scheduledStop).toBeUndefined();
  train.x = line.stationX(9) + 10;
  driver.step(.1);
  expect(driver.selectPlatform(1)).toBe(true);
  expect(driver.scheduledStop?.id).toBe(10);
});

test('keeps a locked bypass when a direct run to that platform is requested', () => {
  const line = new MetroLine(service()), train = new MetroPhysics(line);
  train.resetAt(line.stationX(8));
  const driver = new MetroAutopilot(train);
  driver.toggleSkip();
  train.x = line.stationX(9) - 70;
  expect(driver.directTo(10)).toBe('进站道岔已锁定');
  expect(train.stationLane(line.stationAt(9))).toBe(2);
  expect(train.destination).toBeUndefined();
});

test('keeps the bypass on direct cancellation but clears it on a fresh departure', () => {
  const line = new MetroLine(service()), train = new MetroPhysics(line);
  train.resetAt(line.stationX(8));
  const driver = new MetroAutopilot(train);
  driver.selectPlatform(2);
  driver.toggleSkip();
  expect(driver.directTo(13)).toBeUndefined();
  expect(driver.skippedStation).toBeUndefined();
  driver.stop();
  expect(driver.nextStop?.id).toBe(10);
  expect(driver.selectPlatform()).toBe(true);
  expect(train.stationLane(line.stationAt(9))).toBe(1);
  driver.toggleSkip();
  train.resetAt(line.stationX(8));
  expect(driver.skippedStation).toBeUndefined();
  expect(driver.nextStop?.id).toBe(9);
});

test.each([1, -1] as const)('brakes to the marked position after a bypass in direction %i', direction => {
  const consist = { cars: direction > 0 ? 1 : 25, carLength: 25, doors: 4 };
  const line = new MetroLine(service(consist.cars, consist.carLength));
  const train = new MetroPhysics(line, consist), driver = new MetroAutopilot(train);
  train.direction = direction;
  train.resetAt(line.stationX(8));
  driver.start();
  const bypass = line.stationAt(8 + direction), stop = line.stationAt(8 + direction * 2);
  expect(driver.toggleSkip()?.id).toBe(bypass.id);
  const advance = (until: () => boolean) => {
    for (let i = 0; i < 2500 && !until(); i++) { driver.step(.1); train.step(.1); }
    expect(until()).toBe(true);
  };
  advance(() => (train.x - bypass.x) * direction > 8);
  expect(train.mainLane).toBe(2);
  expect(train.speed).toBeGreaterThan(1);
  expect(driver.selectPlatform(2)).toBe(true);
  advance(() => train.doors);
  expect(train.station?.id).toBe(stop.id);
  expect(train.mainLane).toBe(1);
  expect(Math.abs(train.x - stop.x)).toBeLessThan(.25);
});
