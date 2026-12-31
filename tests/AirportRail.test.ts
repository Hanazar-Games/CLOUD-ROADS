import { expect, test } from 'vitest';
import { Raycaster, Scene, Vector3 } from 'three';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { ROAD_START } from '../src/road/RoadSegment';
import { AIRPORT_ACCESS, airportAccessHeight } from '../src/aviation/AirportAccess';
import { HUB_LAYOUT } from '../src/aviation/airport-layout.js';
import { DEFAULT_METRO_SETTINGS, DEFAULT_RAIL_FREIGHT, readRailGeometry } from '../src/metro/MetroConfig';
import { AIRPORT_PLATFORM_COUNT, MetroLine, TUNNEL_ROOF } from '../src/metro/MetroLine';
import { MetroAutopilot } from '../src/metro/MetroAutopilot';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { MetroWorld } from '../src/metro/MetroWorld';
import { railLocal, railPose } from '../src/metro/RailFrame';

const layout = { firstGap: 1400, secondGap: 1400 };

test('main-only railways omit the yard, passing tracks, depot padding, points and traffic on a single track', () => {
  const track = readRailGeometry({ mainOnly: true, tracks: 1, depotInterval: 5, sidingInterval: 1 })!;
  expect(track.mainOnly).toBe(true);
  const line = new MetroLine({ ...layout, track });
  expect(line.departure('yard').route).toBe('main');
  expect(line.stationX(1000) - line.stationX(0)).toBe(1400000);
  expect([...line.branchesIn(0, 60000)]).toHaveLength(0);
  expect([...line.passingSidingsIn(0, 60000)]).toHaveLength(0);
  expect([...line.depotsIn(0, 60000)]).toHaveLength(0);
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  world.train.selectSiding(true);
  expect(world.train.sidingSelected).toBe(false);
  expect(world.train.toggleDepot()).toBeUndefined();
  world.stepTraffic(.05);
  expect(world.opposingTrain).toBeUndefined();
  world.update({ x: 0, z: 0 }, railPose(line.track(line.yardSpawn)));
  for (const name of ['rail-maintenance-yard', 'rail-yard-tracks', 'rail-passing-siding', 'rail-turnout'])
    expect(scene.getObjectByName(name)).toBeUndefined();
  world.dispose();
});

test('validates airport geometry and spaces each turnout along the line', () => {
  for (const bad of [{ mainOnly: 1 }, { airportMergeSpacing: 10 }, { tunnelMargin: 2 }, { tunnelLightSpacing: 0 }])
    expect(readRailGeometry(bad)).toBeUndefined();
  const track = readRailGeometry({ airportMergeSpacing: 140, tunnelMargin: 4, tunnelLightSpacing: 10 })!;
  expect(track).toMatchObject({ airportMergeSpacing: 140, tunnelMargin: 4, tunnelLightSpacing: 10 });
  const line = new MetroLine({ ...layout, track });
  for (let lane = 1; lane < AIRPORT_PLATFORM_COUNT; lane++) {
    expect(line.airportJoin(lane) - line.airportJoin(lane - 1)).toBeGreaterThanOrEqual(139.99);
    expect(line.airportTrackEnd(lane) - line.airportTrackEnd(lane - 1)).toBeGreaterThan(120);
  }
  expect(line.airportJoin(AIRPORT_PLATFORM_COUNT - 1)).toBe(line.airport.join);
});

test.each([0, 9])('drives from the main line into airport platform %i and departs after reversal', lane => {
  const line = new MetroLine({ ...layout, track: readRailGeometry({ mainOnly: true, airportSpeed: 95 }) });
  const train = new MetroPhysics(line, undefined, lane ? DEFAULT_RAIL_FREIGHT : undefined);
  const start = line.departure('airportReturn', undefined, 1, lane, train.length);
  expect(start.direction).toBe(-1);
  expect(start.x - train.length / 2).toBeGreaterThan(line.airportJoin(lane));
  train.lane = lane;
  train.resetAt(start.x, start.route);
  train.direction = start.direction;
  const auto = new MetroAutopilot(train);
  expect(auto.directToAirport()).toBeUndefined();
  expect(auto.nextStop?.name).toBe('机场总站');
  for (let i = 0; i < 8000 && auto.active; i++) { auto.step(.1); train.step(.1); }
  expect(train.airportPlatform).toBe(true);
  expect(train.doors).toBe(!train.freight);
  expect(auto.active).toBe(false);
  if (train.doors) train.toggleDoors();
  for (let i = 0; i < 20; i++) train.step(.1);
  expect(train.reverse()).toBe(true);
  expect(auto.start()).toBe(true);
  expect(auto.nextStop!.x).toBeGreaterThan(line.airportJoin(lane));
});

test('reserves a connected airport path from a numbered mainline station without moving any car', () => {
  const line = new MetroLine(layout), train = new MetroPhysics(line), auto = new MetroAutopilot(train);
  train.resetAt(line.stationX(8));
  const before = train.carTrack(0);
  expect(auto.directToAirport()).toBeUndefined();
  expect(train.direction).toBe(-1);
  expect(train.carTrack(0)).toEqual(before);
  for (let i = 0; i < 13000 && auto.active; i++) { auto.step(.1); train.step(.1); }
  expect(train.airportPlatform).toBe(true);
  expect(train.doors).toBe(true);
});

test('an airport trip from before the junction changes direction only after clearing the switch', () => {
  const line = new MetroLine(layout), train = new MetroPhysics(line), auto = new MetroAutopilot(train);
  train.resetAt(line.stationX(0));
  expect(auto.directToAirport()).toBeUndefined();
  expect(auto.nextStop!.x).toBeGreaterThan(line.airportJoin(train.airportLane) + train.length / 2);
  for (let i = 0; i < 14000 && auto.active; i++) { auto.step(.1); train.step(.1); }
  expect(train.direction).toBe(-1);
  expect(train.airportPlatform).toBe(true);
  expect(train.doors).toBe(true);
});

test('an outbound train brakes at a station before returning without reversing at speed', () => {
  const line = new MetroLine(layout), train = new MetroPhysics(line), auto = new MetroAutopilot(train);
  train.resetAt(line.stationX(7) - 60);
  train.speed = 21;
  expect(auto.directToAirport()).toBeUndefined();
  expect(auto.nextStop!.x - train.x).toBeGreaterThan(train.stoppingDistance);
  expect(train.direction).toBe(1);
  for (let i = 0; i < 14000 && auto.active; i++) { auto.step(.1); train.step(.1); }
  expect(train.airportPlatform).toBe(true);
});

test('automatic departure from the airport reverses an inbound freight train', () => {
  const line = new MetroLine(layout), train = new MetroPhysics(line, undefined, DEFAULT_RAIL_FREIGHT);
  train.lane = train.airportLane;
  train.resetAt(train.airportStop.x, 'airport');
  train.direction = -1;
  const auto = new MetroAutopilot(train);
  expect(auto.start()).toBe(true);
  for (let i = 0; i < 100; i++) { auto.step(.1); train.step(.1); }
  expect(train.direction).toBe(1);
  expect(train.speed).toBeGreaterThan(0);
});

test('automatic return takes the selected airport branch even when a mainline stop lies ahead', () => {
  const line = new MetroLine(layout), train = new MetroPhysics(line), auto = new MetroAutopilot(train);
  train.lane = 0;
  train.resetAt(line.stationX(8) + 200, 'airport');
  train.direction = -1;
  expect(auto.start()).toBe(true);
  expect(auto.nextStop?.id).toBe(-1);
  expect(auto.toggleSkip()).toBeUndefined();
});

test('a station crossed by an airport track only serves the unobstructed platform', () => {
  const line = new MetroLine({ firstGap: 1440, secondGap: 1440, track: readRailGeometry({ platformLength: 650 }) });
  const scene = new Scene(), world = new MetroWorld(scene, 0, line), { train } = world;
  const station = line.stationAt(3), outer = line.platform(station, 1);
  expect(Math.abs(line.centerZ(station.x, 'airport', 0) - outer.z)).toBeLessThan(2.4);
  world.update({ x: 0, z: 0 }, railPose(line.track(station.x)));
  expect(scene.getObjectByName('metro-platform-3-2')).toBeUndefined();
  expect(line.pedestrianSurface(station.x, outer.z, train.length, outer.y + .01)).toBeUndefined();
  train.lane = 1;
  train.resetAt(station.x);
  expect(train.toggleDoors()).toBe(false);
  train.resetAt(line.stationX(2));
  expect(train.nextStation!.id).toBeGreaterThan(3);
  expect(new MetroAutopilot(train).directTo(4)).toBeTruthy();
  train.lane = 0;
  expect(train.nextStation).toEqual(station);
  world.dispose();
});

test('models ten individual airport turnouts and clears opposing traffic from the crossing', () => {
  const line = new MetroLine(layout), scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const x = line.airportJoin(4);
  world.train.lane = 4;
  world.train.resetAt(x, 'airport');
  world.train.direction = -1;
  world.stepTraffic(.05);
  expect(world.opposingTrain).toBeUndefined();
  world.update({ x: 0, z: 0 }, railPose(line.track(x)));
  const points = scene.getObjectsByProperty('name', 'rail-airport-turnout');
  expect(points).toHaveLength(AIRPORT_PLATFORM_COUNT);
  for (const point of points) {
    const lane = point.userData.railPoints.id;
    expect(point.position.x).toBeCloseTo(line.airportTrackEnd(lane));
    expect(point.getObjectByName('rail-points-blades')!.position.x > 0).toBe(lane === 4);
  }
  world.dispose();
});

test.each([1300, 1314, 1320])('keeps station entrances clear of the airport road at %i m spacing', gap => {
  const line = new MetroLine({ firstGap: gap, secondGap: gap, spacing: 'fixed' });
  const crossing = railLocal(0, ROAD_START.z).x;
  const station = line.nearestStation(crossing), ramp = line.stationRamp(station);
  expect(station.x - line.stationX(station.id - 1)).toBe(gap);
  expect(line.stationX(station.id + 1) - station.x).toBe(gap);
  expect(Math.max(ramp.start - crossing, crossing - ramp.end)).toBeGreaterThan(AIRPORT_ACCESS.halfWidth + 6);
  expect(Math.abs(station.x - crossing)).toBeGreaterThan(AIRPORT_ACCESS.halfWidth + 6);
  expect(line.roofSurface(crossing, line.centerZ(crossing))).toBeDefined();
});

test.each([100.1, 300, 1600])('airport curves respect a %f m radius and leave room for each track bed', radius => {
  for (const bedWidth of [4, 6.8]) {
    const line = new MetroLine({ ...layout, track: readRailGeometry({ radius, bedWidth }) });
    const approach = (line.airport.platformEnd + line.airport.firstJoin) / 2;
    let tightest = Infinity, gap = Infinity;
    for (let lane = 0; lane < AIRPORT_PLATFORM_COUNT; lane++) {
      const center = (x: number) => line.centerZ(x, 'airport', lane);
      for (let x = line.airport.platformEnd; x < line.airportJoin(lane); x += 4) {
        const z = center(x), a = center(x - 1), b = center(x + 1);
        const scale = Math.hypot(1, (b - a) / 2);
        tightest = Math.min(tightest, scale ** 3 / Math.abs(b + a - 2 * z));
        if (lane && x < approach)
          gap = Math.min(gap, (z - line.centerZ(x, 'airport', lane - 1)) / scale);
      }
    }
    expect(tightest).toBeGreaterThanOrEqual(radius);
    expect(gap).toBeGreaterThan(bedWidth);
  }
});

test.each([1, 2, 6, 40])('keeps the airport road below both deep rail corridors at %i percent', grade => {
  const track = readRailGeometry({ ...DEFAULT_METRO_SETTINGS.layout.track, grade, downhillGrade: grade, syncRoadGrade: false });
  const line = new HeightFunction('CLOUD-ROAD-001', undefined, undefined, undefined, { ...layout, track }).metroLine;
  for (const route of ['airport', 'main'] as const) for (const lane of [0, route === 'main' ? line.trackCount - 1 : AIRPORT_PLATFORM_COUNT - 1]) {
    const p = line.track(railLocal(0, ROAD_START.z).x, route, lane);
    expect(airportAccessHeight(railPose(p).x - HUB_LAYOUT.worldX) + 10).toBeLessThan(p.y);
  }
});

test.each([1, 4, 40])('the airport tracks clear the road tunnel below at a grade limit of %i percent', grade => {
  const line = new MetroLine({ ...layout, track: readRailGeometry({ grade, depth: 10, tracks: 4, separation: 10 }) });
  for (const z of [-AIRPORT_ACCESS.halfWidth, 0, AIRPORT_ACCESS.halfWidth]) {
    const x = railLocal(0, ROAD_START.z + z).x;
    for (let lane = 0; lane < AIRPORT_PLATFORM_COUNT; lane++) {
      const point = line.track(x, 'airport', lane);
      const offset = railPose(point).x - HUB_LAYOUT.worldX;
      expect(offset).toBeGreaterThan(AIRPORT_ACCESS.start);
      expect(offset).toBeLessThan(AIRPORT_ACCESS.end);
      const roof = line.roofSurface(x, point.z)!;
      expect(airportAccessHeight(offset) + 9).toBeLessThan(point.y - 1);
      expect(point.y + 4.5).toBeLessThan(roof - 1.25);
    }
  }
});

test('keeps airport tunnel walls out of all train paths, with a narrow running section and open stairs', () => {
  const line = new MetroLine({ ...layout, track: readRailGeometry({ tunnelMargin: 4, structure: 'surface' }) });
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const x = (line.stationX(2) + line.stationX(3)) / 2;
  expect(line.roofSurface(x, line.centerZ(x) - 6)).toBeUndefined();
  const mid = line.airportJoin(0) - 110;
  world.update({ x: 0, z: 0 }, railPose(line.track(mid, 'airport')));
  scene.updateMatrixWorld(true);
  const pieces = scene.getObjectsByProperty('name', 'airport-rail-underpass');
  expect(pieces.length).toBeGreaterThan(0);
  const approach = line.track(line.airport.tunnelStart - 45, 'airport', 0);
  expect(line.roofSurface(approach.x, approach.z)).toBeUndefined();
  const wall = railPose(approach);
  const retainingWall = new Raycaster(new Vector3(wall.x, wall.y + 1.5, wall.z), new Vector3(-Math.cos(wall.heading), 0, -Math.sin(wall.heading)), 0, 5);
  expect(retainingWall.intersectObjects(pieces, true)[0]?.distance).toBeGreaterThan(3);
  const columnX = Math.ceil((line.airport.tunnelStart + 8) / 24) * 24;
  const side = railPose(line.track(columnX, 'airport', 1));
  const sight = new Raycaster(new Vector3(side.x, side.y + 2, side.z), new Vector3(1, 0, 0), 0, 5);
  const post = sight.intersectObjects(pieces, true)[0];
  expect(post?.distance).toBeGreaterThan(3.6);
  expect(post.distance).toBeLessThan(4.5);
  for (let lane = 0; lane < AIRPORT_PLATFORM_COUNT; lane++) {
    const end = line.airportJoin(lane);
    for (let x = end - 280; x < end; x += 7) {
      const point = line.track(x, 'airport', lane);
      expect(line.roofSurface(x, point.z)).toBe(TUNNEL_ROOF);
      const pos = railPose(point);
      const ray = new Raycaster(new Vector3(pos.x, pos.y + 2, pos.z), new Vector3(0, 0, -1), 0, 2);
      expect(ray.intersectObjects(pieces, true)).toHaveLength(0);
      ray.far = 10;
      ray.ray.direction.set(0, 1, 0);
      expect(ray.intersectObjects(pieces, true)[0]?.distance).toBeGreaterThan(2.4);
    }
  }
  world.dispose();
});
