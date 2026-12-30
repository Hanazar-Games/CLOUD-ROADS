import { expect, test } from 'vitest';
import { MetroAutopilot } from '../src/metro/MetroAutopilot';
import { DEFAULT_RAIL_FREIGHT, DEFAULT_RAIL_GEOMETRY, DEFAULT_RAIL_TRAFFIC, readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { RailTraffic } from '../src/metro/RailTraffic';

test('counts actual door travel, boarding and the closing interlock before automatic departure', () => {
  const train = new MetroPhysics(), driver = new MetroAutopilot(train);
  expect(driver.departureSeconds).toBeUndefined();
  driver.start();
  driver.step(1 / 60);
  const initial = driver.departureSeconds!;
  expect(initial).toBeGreaterThan(driver.profile.dwell + 4);
  let time = 0;
  for (; time < 15 && train.locked; time += 1 / 60) {
    expect(driver.departureSeconds!).toBeCloseTo(initial - time, 0);
    train.step(1 / 60);
    driver.step(1 / 60);
  }
  expect(time).toBeCloseTo(initial, 0);
  expect(driver.departureSeconds).toBeUndefined();
});

test('lists active arrivals in order and includes intermediate stops without advertising skipped platforms', () => {
  const line = new MetroLine({ firstGap: 800, secondGap: 800 });
  const player = new MetroPhysics(line), traffic = new RailTraffic(), station = line.stationAt(12);
  player.resetAt(station.x);
  const tick = () => traffic.step(player, DEFAULT_RAIL_FREIGHT, DEFAULT_RAIL_TRAFFIC, .1);
  tick();
  const board = traffic.departures(station);
  expect(board).toHaveLength(4);
  for (const [i, row] of board.entries()) {
    expect(row).toMatchObject({ lane: 1, direction: -1 });
    expect(row.arrival).toBeGreaterThan(i ? board[i - 1].arrival : 0);
    expect(row.departure! - row.arrival).toBeGreaterThan(traffic.services[i].driver.profile.dwell + 4);
  }
  const { driver, train } = traffic.services[0];
  const before = driver.nextStop!;
  expect(before.id).toBeGreaterThan(station.id);
  expect(driver.toggleSkip()).toEqual(before);
  expect(traffic.departures(before)).toHaveLength(3);
  expect(traffic.departures(station)[0].arrival).toBeLessThan(board[0].arrival);
  for (let i = 0; i < 1600 && !train.doors; i++) tick();
  expect(train.station?.id).toBe(station.id);
  expect(traffic.departures(station)[0]).toMatchObject({ arrival: 0, departure: driver.departureSeconds });
  for (let i = 0; i < 160; i++) tick();
  expect(traffic.departures(station)).toHaveLength(3);
  expect(traffic.departures(station).every(row => row.arrival > 0)).toBe(true);
});

test('does not announce freight, unavailable trains, unserved lanes or a held passing siding', () => {
  const traffic = new RailTraffic();
  const line = new MetroLine(), station = line.stationAt(1);
  const player = new MetroPhysics(line);
  player.resetAt(station.x);
  traffic.step(player, DEFAULT_RAIL_FREIGHT, { ...DEFAULT_RAIL_TRAFFIC, stock: 'atlas' }, .1);
  expect(traffic.departures(station)).toEqual([]);
  traffic.reset();
  traffic.step(player, DEFAULT_RAIL_FREIGHT, DEFAULT_RAIL_TRAFFIC, .1);
  traffic.services[0].driver.stop();
  traffic.services[1].train.toggleEmergency();
  traffic.services[2].train.powered = false;
  expect(traffic.departures(station)).toEqual([]);
  traffic.reset();
  const single = new MetroLine({ firstGap: 800, secondGap: 800, track: { ...DEFAULT_RAIL_GEOMETRY, tracks: 1 } });
  traffic.step(new MetroPhysics(single), DEFAULT_RAIL_FREIGHT, DEFAULT_RAIL_TRAFFIC, .1);
  expect(traffic.services.length).toBeGreaterThan(0);
  expect(traffic.departures(single.stationAt(1))).toEqual([]);
});

test.each([1, -1] as const)('forecasts the next arrival across a tunnel portal in direction %i', direction => {
  const player = new MetroPhysics(), traffic = new RailTraffic(), station = player.line.stationAt(12);
  player.resetAt(station.x);
  player.direction = direction;
  const tick = () => traffic.step(player, DEFAULT_RAIL_FREIGHT, DEFAULT_RAIL_TRAFFIC, .1);
  tick();
  const next = traffic.departures(station)[0];
  expect(next.direction).toBe(-direction);
  const train = traffic.services[0].train;
  let elapsed = 0;
  for (; elapsed < 180 && train.station?.id !== station.id; elapsed += .1) tick();
  expect(train.station?.id).toBe(station.id);
  expect(Math.abs(next.arrival - elapsed)).toBeLessThan(elapsed * .1);
});

test('a closely following train must let the previous one clear the platform', () => {
  const player = new MetroPhysics(), traffic = new RailTraffic(), station = player.line.stationAt(12);
  player.resetAt(station.x);
  traffic.step(player, DEFAULT_RAIL_FREIGHT, { ...DEFAULT_RAIL_TRAFFIC, density: 100 }, .1);
  const board = traffic.departures(station);
  expect(board).toHaveLength(4);
  for (let i = 1; i < board.length; i++) {
    const seconds = board[i].arrival - board[i - 1].departure!;
    expect(seconds).toBeGreaterThan(Math.sqrt(2 * player.length / 1.38));
  }
  expect(traffic.departures(player.line.stationAt(9))).toEqual([]);
});

test('accounts for a slow or disabled freight blocker without listing a cargo train as a passenger service', () => {
  const line = new MetroLine({ firstGap: 1800, secondGap: 1800 });
  const player = new MetroPhysics(line), station = line.stationAt(8), traffic = new RailTraffic();
  player.tuning = { ...player.tuning, freightSpeed: 5 };
  player.resetAt(station.x);
  for (let i = 0; i < 600; i++)
    traffic.step(player, DEFAULT_RAIL_FREIGHT, { ...DEFAULT_RAIL_TRAFFIC, density: 100, stock: 'mixed' }, .1);
  const blocker = traffic.services[1].train;
  expect(blocker.freight).toBeDefined();
  expect(blocker.x - station.x).toBeGreaterThan(800);
  const board = traffic.departures(station);
  expect(board).toHaveLength(2);
  for (const row of board) expect(row.arrival).toBeGreaterThan((blocker.x + blocker.length / 2 - station.x) / blocker.modelSpeed);
  blocker.toggleEmergency();
  expect(traffic.departures(station)).toEqual([]);
});

test('forecasts the approach speed through two tight bends before an open station', () => {
  const line = new MetroLine({ firstGap: 1800, secondGap: 1800,
    track: readRailGeometry({ radius: 100.1, curve: 120, curveBends: 2, structure: 'surface', sidingInterval: 0 }) });
  const player = new MetroPhysics(line), station = line.stationAt(8), traffic = new RailTraffic();
  player.resetAt(station.x);
  const tick = () => traffic.step(player, DEFAULT_RAIL_FREIGHT, DEFAULT_RAIL_TRAFFIC, .1);
  tick();
  const estimate = traffic.departures(station)[0].arrival, train = traffic.services[0].train;
  let elapsed = 0;
  for (; elapsed < 180 && train.station?.id !== station.id; elapsed += .1) tick();
  expect(train.station?.id).toBe(station.id);
  expect(Math.abs(estimate - elapsed)).toBeLessThan(elapsed * .1);
});

test('terminal calls clear the last platform after unloading so the next service can arrive', () => {
  const player = new MetroPhysics(), traffic = new RailTraffic(), first = player.line.stationAt(0);
  const arrivals = new Set<MetroPhysics>();
  const settings = { ...DEFAULT_RAIL_TRAFFIC, density: 100 };
  for (let i = 0; i < 2400 && arrivals.size < 3; i++) {
    traffic.step(player, DEFAULT_RAIL_FREIGHT, settings, .1);
    for (const { train } of traffic.services) {
      if (train.doors && train.station?.id === 0 && !arrivals.has(train)) {
        arrivals.add(train);
        expect(traffic.departures(first)[0]).toMatchObject({ arrival: 0, departure: undefined });
      }
    }
  }
  expect(arrivals.size).toBe(3);
  expect(traffic.services.every(({ train }) => train.direction === -1)).toBe(true);
});
