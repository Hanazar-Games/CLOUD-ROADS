import { expect, test } from 'vitest';
import { DEFAULT_METRO_SETTINGS, readRailGeometry, serviceLayout } from '../src/metro/MetroConfig';
import { railLocal, railWorld } from '../src/metro/RailFrame';
import { MetroLine } from '../src/metro/MetroLine';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { DEFAULT_OPTIONS, terrainNames, validWorldOptions, WORLD_TRIPS, type TerrainKind } from '../src/world/WorldOptions';
import { journeyOptions, seedOptions } from '../src/world/WorldSeed';

const layout = serviceLayout(DEFAULT_METRO_SETTINGS);

test('resolves every named trip from its seed without inheriting the last landscape', () => {
  const previous = { ...DEFAULT_OPTIONS, terrain: 'moon' as const, roadWidth: 12 };
  for (const [seed, preset] of WORLD_TRIPS) {
    expect(seedOptions(seed, previous)).toEqual({ ...DEFAULT_OPTIONS, ...preset });
    expect(seedOptions(seed)).toEqual(seedOptions(seed, previous));
  }
  expect(seedOptions('my own seed', previous)).toEqual(previous);
});

test('offers a playable trip for each terrain, including deserts and other planets', () => {
  const terrains = new Set<string>();
  for (const preset of WORLD_TRIPS.values()) {
    expect(validWorldOptions({ ...DEFAULT_OPTIONS, ...preset })).toBe(true);
    terrains.add(preset.terrain!);
  }
  expect([...terrains].sort()).toEqual(Object.keys(terrainNames).sort());
});

test.each(['CLOUD-LUNA', 'CLOUD-MARS'])('keeps rocky outcrops and suppresses plants on %s', seed => {
  const generator = new TerrainGenerator(seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) });
  const { vegetation } = generator.generate(-1, 0, 16);
  expect(vegetation.length).toBeGreaterThan(0);
  for (let i = 5; i < vegetation.length; i += 7) expect(vegetation[i]).toBe(5);
});

test('new trips vary the landscape and water reproducibly while retaining driver controls', () => {
  const options = { ...DEFAULT_OPTIONS, highwayRadius: 900, valleyWidth: 1700, maxGrade: .09 };
  const trips = Array.from({ length: 64 }, (_, i) => {
    const seed = 'ROAD-' + i.toString(16).padStart(8, '0').toUpperCase();
    const trip = journeyOptions(seed, options);
    expect(trip).toEqual(journeyOptions(seed, options));
    expect(trip).toMatchObject({ highwayRadius: 900, valleyWidth: 1700, maxGrade: .09 });
    expect(validWorldOptions(trip)).toBe(true);
    return trip;
  });
  expect(new Set(trips.map(t => t.terrain)).size).toBeGreaterThan(10);
  expect(new Set(trips.map(t => t.water)).size).toBe(4);
});

test.each([6, 8, 10])('keeps the first highway bridge above the %i-track line between underground stations', tracks => {
  const height = new TerrainGenerator('CLOUD-ROAD-001', DEFAULT_OPTIONS, { ...layout, track: readRailGeometry({ ...layout.track, tracks }) }).height;
  const line = height.metroLine, bridge = line.sharedBridge!;
  expect(bridge).toBeDefined();
  for (let x = bridge.start; x <= bridge.end; x += 16) {
    expect(line.inTunnel(x)).toBe(false);
    const west = line.centerZ(x), east = line.centerZ(x, 'main', tracks - 1);
    expect(east - west).toBeCloseTo(line.geometry.separation, 3);
    expect((west + east) / 2).toBeCloseTo(bridge.z, 3);
    expect(height.mainRoad.firstBridge!.position.y - height.airports[0].elevation - line.railY(x)).toBeCloseTo(14, 3);
  }
  for (let x = line.airport.tunnelEnd; x < bridge.end + bridge.exitRun; x += 4) {
    expect(Math.abs(line.grade(x))).toBeLessThan(.0601);
    expect(Math.abs(line.curvature(x, 'main', 0))).toBeLessThan(1 / line.geometry.radius + 1e-6);
  }
});

test.each(Object.keys(terrainNames) as TerrainKind[])('loads the rail corridor on %s', terrain => {
  const generator = new TerrainGenerator('WORLD-' + terrain, { ...DEFAULT_OPTIONS, terrain }, layout);
  const line = generator.height.metroLine, at = line.stationX(9);
  const { x, z } = railWorld(at, line.centerZ(at));
  const tile = generator.generate(Math.floor(x / 256), Math.floor(z / 256), 8);
  for (const data of [tile.positions, tile.normals, tile.colors, tile.vegetation]) expect(data.every(Number.isFinite)).toBe(true);
  expect(tile.positions.length).toBeGreaterThan(0);
});

test('varies the location of bend apexes between equally spaced stops', () => {
  const peaks = new Set<number>();
  for (let i = 0; i < 10; i++) {
    const line = new MetroLine({ firstGap: 2400, secondGap: 2400, spacingSeed: i,
      track: readRailGeometry({ structure: 'surface', mainOnly: true, stationCurve: 0, sidingInterval: 0 }) });
    const a = line.stationX(9), b = line.stationX(10);
    const base = line.centerZ(a), end = line.centerZ(b);
    const offsets = Array.from({ length: 51 }, (_, n) => Math.abs(line.centerZ(a + (b - a) * n / 50) - base - (end - base) * n / 50));
    peaks.add(offsets.indexOf(Math.max(...offsets)));
  }
  expect(peaks.size).toBeGreaterThan(3);
});

test.each(['CLOUD-ROAD-001', 'CLOUD-RIVER', 'CLOUD-WILDS'])('fits separated crossings on six-track routes through %s', seed => {
  const height = new TerrainGenerator(seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) }, layout).height;
  const line = height.metroLine, road = height.mainRoad;
  let p = road.start, previous = 0, crossings = 0, grade = 0, clearance = Infinity, tightest = 0;
  while (p.distance < 46000) {
    const segment = road.next(p);
    p = segment.end;
    for (let i = 0; i < 16; i++) {
      const { x, y, z } = segment.sample(i / 16).position;
      const at = railLocal(x, z).x;
      if (at < (line.sharedBridge?.end ?? line.airportClimbEnd) + 1750) continue;
      const delta = railWorld(at, line.centerZ(at) + line.extraWidth / 2).x - x;
      if (previous * delta < 0) crossings++;
      previous = delta;
      if (Math.abs(delta) < line.extraWidth / 2 + 12)
        clearance = Math.min(clearance, y - height.airports[0].elevation - line.railY(at));
      grade = Math.max(grade, Math.abs(line.grade(at)));
      tightest = Math.max(tightest, Math.abs(line.curvature(at, 'main', 0)));
    }
  }
  expect(crossings).toBeGreaterThanOrEqual(seed === 'CLOUD-ROAD-001' ? 8 : 2);
  expect(grade).toBeLessThan(.0601);
  expect(clearance).toBeGreaterThan(11);
  expect(tightest).toBeLessThan(1 / line.geometry.radius + 1e-6);
});

test('a building plot must clear the full curve, including its outer tracks', () => {
  const line = new TerrainGenerator('LOTS', DEFAULT_OPTIONS, layout).height.metroLine;
  const x = line.stationX(12) + 580;
  expect(line.overlapsTracks(x, line.outerTrackZ(x + 95) + 10, 100, 12)).toBe(true);
  expect(line.overlapsTracks(x, line.outerTrackZ(x) + 600, 100, 12)).toBe(false);
  const airport = line.airport.start + 100;
  expect(line.overlapsTracks(airport, line.centerZ(airport, 'airport', 3), 15, 15)).toBe(true);
});

test('a later road fill cannot bury the outer tracks', () => {
  const height = new TerrainGenerator('CUT', { ...DEFAULT_OPTIONS, water: 'off' }, layout).height;
  const line = height.metroLine, at = line.stationX(12), across = line.outerTrackZ(at);
  const { x, z } = railWorld(at, across), y = height.airports[0].elevation + line.railY(at);
  const corridor = new RoadCorridor([], DEFAULT_OPTIONS);
  corridor.height = () => y + 3;
  expect(height.surface(x, z, corridor)).toBeLessThan(y - .3);
  expect(height.surface(x + 110, z, corridor)).toBe(y + 3);
});
