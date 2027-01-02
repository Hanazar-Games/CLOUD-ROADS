import { railLocal, railPose, railWorld } from '../src/metro/RailFrame';
import { expect, test } from 'vitest';
import { Scene } from 'three';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { MetroWorld } from '../src/metro/MetroWorld';
import { RoadSpine } from '../src/road/RoadSpine';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { CHUNK_SIZE } from '../src/world/ChunkPlanner';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';

test('reserves depot space at the configured cadence and finds distant entries directly', () => {
  expect(readRailGeometry({ depotInterval: 4 })).toBeUndefined();
  expect(readRailGeometry({ depotInterval: 21 })).toBeUndefined();
  const track = readRailGeometry({ depotInterval: 5, structure: 'underground', grade: 1, radius: 1600, tracks: 4 });
  const line = new MetroLine({ firstGap: 700, secondGap: 900, spacing: 'random', spacingSeed: 42, track });
  const first = line.nextDepot(line.airport.tunnelEnd, 1)!;
  const second = line.nextDepot(first.end, 1)!;
  expect(second.id - first.id).toBe(5);
  const offset = line.geometry.yardOffset + (line.trackCount - 1) * line.geometry.separation;
  expect(first.end - first.start).toBeCloseTo(line.bayLength + 24 + 2 * Math.ceil(Math.sqrt(6 * offset * line.geometry.radius)));
  expect(line.branchBetween(first.id)).toBeUndefined();
  for (const x of [first.start, first.end]) {
    expect(line.track(x, 'depot').z).toBeCloseTo(line.track(x).z, 6);
    expect(line.track(x, 'depot').y).toBeCloseTo(line.track(x).y, 6);
  }
  for (let x = first.start; x <= first.end; x += 17) expect(Math.abs(line.curvature(x, 'depot', 0))).toBeLessThan(1 / 1600 + 1e-6);
  const distant = line.nextDepot(2_000_000, 1)!;
  expect(line.nearestStationId(line.stationX(distant.id) - 2)).toBe(distant.id);
  expect(line.nextDepot(distant.end + 1, -1)?.id).toBe(distant.id);
  expect([...line.depotsIn(distant.start + 20, distant.end - 20)]).toEqual([distant]);
});

test.each([1, -1] as const)('drives a depot route from the main line in direction %i and releases the turnout after the tail', direction => {
  const line = new MetroLine({ firstGap: 700, secondGap: 700, spacing: 'fixed', track: readRailGeometry({ depotInterval: 5, structure: 'surface' }) });
  const train = new MetroPhysics(line), depot = line.nextDepot(line.airport.join, 1)!;
  const entry = direction > 0 ? depot.start : depot.end, exit = direction > 0 ? depot.end : depot.start;
  const half = train.length / 2;
  train.direction = direction;
  train.resetAt(entry - direction * (half + 150));
  expect(train.toggleDepot()?.id).toBe(depot.id);
  train.setNotch(train.maxNotch);
  const driveTo = (x: number) => {
    for (let i = 0; i < 6500 && (x - train.x) * direction > 0 && !train.derailed; i++) train.step(.1);
    expect((train.x - x) * direction).toBeGreaterThanOrEqual(0);
    expect(train.derailed).toBe(false);
  };
  driveTo(entry - direction * (half + 1));
  expect(train.route).toBe('depot');
  driveTo(depot.center);
  expect(train.speedLimit * 3.6).toBeCloseTo(25);
  const outer = line.centerZ(train.x, 'main', line.trackCount - 1);
  expect(train.carTrack(1).z - outer).toBeCloseTo(32);
  driveTo(exit + direction * (half - 1));
  expect(train.route).toBe('depot');
  driveTo(exit + direction * (half + 6));
  expect(train.route).toBe('main');
  expect(train.depot).toBeUndefined();
});

test('keeps the yard apron clear of all four tracks even at the minimum requested offset', () => {
  const track = readRailGeometry({ tracks: 4, separation: 10, yardOffset: 24, bedWidth: 6.8 });
  const line = new MetroLine({ firstGap: 1400, secondGap: 1400, track });
  const outside = line.centerZ(line.yardSpawn, 'main', 3) + line.geometry.bedWidth / 2;
  expect(line.centerZ(line.yardSpawn, 'yard') - 18).toBeGreaterThan(outside);
});

test('depot tracks and yard scenery stream in a bounded railway window', () => {
  const line = new MetroLine({ firstGap: 700, secondGap: 700, track: readRailGeometry({ depotInterval: 5, structure: 'surface' }) });
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const depot = line.nextDepot(100_000, 1)!;
  for (const site of [depot, line.nextDepot(2_000_000, 1)!]) {
    world.update({ x: site.center, z: 0 }, railPose(line.track(site.center, 'depot')));
    expect(scene.getObjectByName(`rail-service-depot-${site.id}`)).toBeDefined();
    expect(scene.getObjectByName('rail-depot-track')).toBeDefined();
    expect(scene.getObjectByName('cloud-metro-line')?.children.filter(child => child.name.startsWith('metro-section-'))).toHaveLength(7);
  }
  expect(scene.getObjectByName(`rail-service-depot-${depot.id}`)).toBeUndefined();
  world.dispose();
});

test('airport service reaches a depot beside a continuous road and a clear planted verge', () => {
  const layout = { firstGap: 700, secondGap: 700, track: readRailGeometry({ depotInterval: 5, structure: 'surface' }) };
  const terrain = new TerrainGenerator('rail-verge', { ...DEFAULT_OPTIONS, terrain: 'forest' }, layout), line = terrain.height.metroLine;
  const train = new MetroPhysics(line), departure = line.departure('airport', undefined, 1, 2, train.length);
  train.lane = 2;
  train.resetAt(departure.x, departure.route);
  const depot = train.toggleDepot()!;
  expect(depot.start).toBeGreaterThan(line.airport.tunnelEnd);
  train.x = line.airportJoin(2) + train.length / 2 + 4;
  train.step(1 / 60);
  expect(train.route).toBe('main');
  expect(train.lane).toBe(line.airportMainLane(2));
  expect(train.depot?.id).toBe(depot.id);

  const road = new RoadSpine('rail-verge', terrain.height.roadTerrain, { ...DEFAULT_OPTIONS, terrain: 'forest' });
  const center = railWorld(depot.center, line.centerZ(depot.center));
  for (let i = 0; i < 500 && !road.update(center.z); i++) { /* stream */ }
  for (const x of [depot.start - 10, depot.start, depot.center, depot.end, depot.end + 10]) {
    const point = railWorld(x, line.centerZ(x, 'depot'));
    const p = road.nearest(point.x, point.z)!.position;
    expect(Math.hypot(p.x - point.x, p.z - point.z)).toBeGreaterThan(60);
  }
  for (let i = 1; i < road.segments.length; i++) expect(road.segments[i].start.position).toEqual(road.segments[i - 1].end.position);

  const verge = railWorld(depot.center, line.outerTrackZ(depot.center) + 35);
  const cx = Math.floor(verge.x / CHUNK_SIZE), cz = Math.floor(verge.z / CHUNK_SIZE);
  const { vegetation } = terrain.generate(cx, cz, 64);
  const kinds = new Set<number>();
  for (let i = 0; i < vegetation.length; i += 7) {
    const { x, z } = railLocal(cx * CHUNK_SIZE + vegetation[i], cz * CHUNK_SIZE + vegetation[i + 2]), kind = vegetation[i + 5];
    expect(line.clearsVegetation(x, z)).toBe(false);
    if (kind >= 7 && kind <= 9) {
      expect(line.hasMeadowVerge(x, z)).toBe(true);
      kinds.add(kind);
    }
  }
  expect(kinds).toContain(7);
  expect(kinds.has(8) || kinds.has(9)).toBe(true);
});
