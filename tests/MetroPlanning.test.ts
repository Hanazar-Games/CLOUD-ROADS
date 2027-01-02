import { expect, test, vi } from 'vitest';
import { loadMetroSettings } from '../src/metro/MetroEditor';
import { railReadout } from '../src/metro/MetroCabDisplay';
import { DEFAULT_METRO_CONSIST, DEFAULT_RAIL_FREIGHT, DEFAULT_RAIL_GEOMETRY, RAIL_CARGO_TYPES, freightCount,
  DEFAULT_METRO_SETTINGS, readMetroConsist, readMetroLayout, readRailFreight, sameMetroLayout, serviceLayout, stationPlatformLength, type RailCargo } from '../src/metro/MetroConfig';
import { AIRPORT_PLATFORM_COUNT, MetroLine } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';

test('preserves station spacing and valid line settings when filling the minimum stopping and passing tracks', () => {
  const layout = { firstGap: 900, secondGap: 1500, spacing: 'random', spacingSeed: 152,
    track: { ...DEFAULT_RAIL_GEOMETRY, tracks: 4, radius: 700, speed: 92, stationExits: 3 } };
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ layout }) });
  try {
    expect(loadMetroSettings().layout).toEqual({ ...layout, track: { ...layout.track, tracks: 6, separation: 9.6 } });
  } finally { vi.unstubAllGlobals(); }
});

test('identifies the active limit for a buried station and a more restrictive main line', () => {
  for (const [speed, limit, source] of [[92, 60, '隧道限速'], [52, 52, '正线限速'], [0, 60, '隧道限速']] as const) {
    const layout = { ...DEFAULT_METRO_SETTINGS.layout, track: { ...DEFAULT_METRO_SETTINGS.layout.track!, speed } };
    const line = new MetroLine(layout), train = new MetroPhysics(line);
    train.resetAt(line.stationAt(3).x);
    expect(railReadout(train)).toMatchObject({ limit, source });
    expect(train.speedLimit * 3.6).toBeCloseTo(limit);
  }
});

test('sizes the level section for the active train and preserves it when sharing a route', () => {
  const settings = DEFAULT_METRO_SETTINGS;
  expect(serviceLayout(settings).platformReserve).toBe(56.8);
  const layout = { ...settings.layout, track: { ...DEFAULT_RAIL_GEOMETRY, platformLength: 180 } };
  expect(serviceLayout({ ...settings, layout }).platformReserve).toBe(180);
  expect(serviceLayout({ ...settings, layout }).bayLength).toBe(56.8);
  const longer = serviceLayout({ ...settings, layout, consist: { cars: 12, carLength: 20, doors: 3 } });
  expect(longer.platformReserve).toBe(248.8);
  expect(longer.track!.platformLength).toBe(180);
  expect(sameMetroLayout(longer, serviceLayout({ ...settings, layout }))).toBe(false);
  const shared = readMetroLayout(JSON.parse(JSON.stringify(longer)))!;
  expect(serviceLayout({ ...settings, layout: shared })).toEqual(longer);
  expect(serviceLayout({ ...settings, kind: 'freight', freight: { ...settings.freight, wagons: 60 } }).platformReserve).toBe(650);
  for (const platformReserve of [0, 179, 300.12, 651]) expect(readMetroLayout({ ...layout, platformReserve })).toBeUndefined();
  for (const bayLength of [0, 14.01, 1916.9]) expect(readMetroLayout({ ...layout, bayLength })).toBeUndefined();
});

test('fixed station spacing accepts 700 m and supports 25 full-size metro cars', () => {
  const layout = { firstGap: 700, secondGap: 700, spacing: 'fixed' as const };
  expect(readMetroLayout(layout)).toEqual(layout);
  const line = new MetroLine(layout);
  const depotGaps = new Set([...line.depotsIn(line.stationX(0), line.stationX(100))].map(depot => depot.id));
  for (let id = 0; id < 100; id++) {
    const gap = line.stationX(id + 1) - line.stationX(id);
    if (depotGaps.has(id)) expect(gap).toBeGreaterThan(700);
    else expect(gap).toBe(700);
  }
  expect(readMetroLayout({ ...layout, firstGap: 699 })).toBeUndefined();
  const consist = { carLength: 24, cars: 25, doors: 5 };
  expect(readMetroConsist(consist)).toEqual(consist);
  expect(readMetroConsist({ ...consist, cars: 26 })).toBeUndefined();
  const train = new MetroPhysics(line, consist);
  expect(stationPlatformLength(train.length)).toBeCloseTo(train.length, 6);
  const service = new MetroLine(serviceLayout({ ...DEFAULT_METRO_SETTINGS, layout, consist }));
  expect(service.airport.stop - service.airport.platformStart).toBeCloseTo(train.length, 6);
  const constrained = new MetroLine({ ...layout, track: { ...DEFAULT_RAIL_GEOMETRY, grade: 3, tunnelLength: 620 } });
  for (let x = constrained.tunnelStart; x <= constrained.tunnelEnd; x += 4) {
    expect(constrained.railY(x) + 4).toBeLessThan(-.905);
    expect(Math.abs(constrained.grade(x))).toBeLessThanOrEqual(.03 + .001);
  }
});

test('random spacing stays within its interval, survives reload and supports distant station lookup', () => {
  const layout = { firstGap: 700, secondGap: 1600, spacing: 'random' as const, spacingSeed: 37 };
  expect(readMetroLayout(layout)).toEqual(layout);
  const line = new MetroLine(layout), restored = new MetroLine(JSON.parse(JSON.stringify(layout)));
  const depotGaps = new Set([...line.depotsIn(line.stationX(0), line.stationX(1000))].map(depot => depot.id));
  const gaps = new Set<number>(), pairLengths = new Set<number>();
  for (let id = 0; id < 1000; id++) {
    const x = line.stationX(id), gap = line.stationX(id + 1) - x;
    expect(gap).toBeGreaterThanOrEqual(700);
    if (!depotGaps.has(id)) {
      expect(gap).toBeLessThanOrEqual(1600);
      gaps.add(gap);
      if (id % 2 === 0 && !depotGaps.has(id + 1)) pairLengths.add(line.stationX(id + 2) - x);
    }
    expect(line.stationAt(id).x).toBe(restored.stationX(id));
    expect(line.nearestStationId(x)).toBe(id);
    expect(line.nextStation(x, 1)?.id).toBe(id + 1);
    if (id) expect(line.nextStation(x, -1)?.id).toBe(id - 1);
  }
  expect(gaps.size).toBeGreaterThan(100);
  expect(pairLengths.size).toBeGreaterThan(100);
  expect(new MetroLine({ ...layout, spacingSeed: 38 }).stationX(1)).not.toBe(line.stationX(1));
  const far = line.stationX(1000000);
  expect(line.nearestStationId(far)).toBe(1000000);
  expect(readMetroLayout({ ...layout, firstGap: 1600, secondGap: 700 })).toBeUndefined();
});

test('random station tunnels and ramps follow their actual station positions', () => {
  const line = new MetroLine({ firstGap: 700, secondGap: 1600, spacing: 'random', spacingSeed: 37 });
  for (let id = 1; id < 60; id += 2) {
    const station = line.stationAt(id);
    expect(line.inTunnel(station.x)).toBe(true);
    const ramp = line.stationRamp(station);
    expect(line.rampAt(station.x + 15)).toEqual(ramp);
    expect(line.roofSurface(station.x + 15, ramp.z)).toBeUndefined();
    expect(Math.abs(line.grade(station.x - line.geometry.tunnelLength / 2 - 120))).toBeLessThanOrEqual(line.geometry.grade / 100 + .001);
  }
});

test.each([180, 300, 1600].flatMap(radius => [1359, 5000].map(firstGap => [radius, firstGap])))('airport fan-in respects a %i m radius with first spacing %i m', (radius, firstGap) => {
  const line = new MetroLine({ firstGap, secondGap: firstGap === 1359 ? 1425 : 700, track: { ...DEFAULT_RAIL_GEOMETRY, radius, curve: 28 } });
  const joins = new Set<number>();
  for (let lane = 0; lane < AIRPORT_PLATFORM_COUNT; lane++) {
    const join = line.airportJoin(lane); joins.add(join);
    expect(join - line.airport.platformEnd).toBeGreaterThan(700);
    for (let x = line.airport.platformEnd + 3; x < join; x += 6) {
      expect(Math.abs(line.curvature(x, 'airport', lane))).toBeLessThanOrEqual(1 / radius + 1e-6);
    }
    const merged = line.track(join, 'airport', lane), main = line.track(join, 'main', line.airportMainLane(lane));
    expect(merged.z).toBeCloseTo(main.z, 5);
    expect(merged.y).toBeCloseTo(main.y, 5);
    expect(merged.heading).toBeCloseTo(main.heading, 4);
    expect(merged.pitch).toBeCloseTo(main.pitch, 4);
  }
  expect(joins.size).toBe(AIRPORT_PLATFORM_COUNT);
});

test('mixed freight allows 20 cars per cargo but caps the entire consist at 102 vehicles including engines', () => {
  const mix = Object.fromEntries(RAIL_CARGO_TYPES.map((type, index) => [type, index < 4 ? 20 : index === 4 ? 18 : 0])) as Record<RailCargo, number>;
  const freight = { ...DEFAULT_RAIL_FREIGHT, mix, locomotives: 4 };
  expect(readRailFreight(freight)).toEqual(freight);
  expect(freightCount(freight)).toBe(98);
  const train = new MetroPhysics(undefined, DEFAULT_METRO_CONSIST, freight);
  expect(train.vehicleLengths).toHaveLength(102);
  expect(readRailFreight({ ...freight, mix: { ...mix, coal: 1 } })).toBeUndefined();
  expect(readRailFreight({ ...freight, locomotives: 5 })).toBeUndefined();
  expect(readRailFreight({ ...freight, mix: { ...mix, timber: 21 } })).toBeUndefined();
});

test('long formations keep their actual car spacing through the airport bend', () => {
  const line = new MetroLine();
  const train = new MetroPhysics(line, { ...DEFAULT_METRO_CONSIST, cars: 25, carLength: 24 });
  train.lane = 4; train.resetAt((line.airport.platformEnd + line.airportJoin(4)) / 2, 'airport');
  for (let index = 1; index < train.vehicleLengths.length; index++) {
    const a = train.trackAtOffset(train.carOffset(index - 1)), b = train.trackAtOffset(train.carOffset(index));
    expect(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)).toBeCloseTo(24.8, 1);
  }
  const before = train.trackAtOffset(0); train.lane = 9;
  expect(train.trackAtOffset(0).z).not.toBe(before.z);
});

test('terrain supports every airport branch at its actual height', () => {
  const line = new MetroLine();
  for (const lane of [0, 4, 9]) {
    const x = line.airport.platformEnd + (line.airportJoin(lane) - line.airport.platformEnd) * .55;
    const point = line.track(x, 'airport', lane);
    expect(line.terrainHeight(x, point.z, 200, 600)).toBeCloseTo(200 + point.y - .65, 4);
  }
});
