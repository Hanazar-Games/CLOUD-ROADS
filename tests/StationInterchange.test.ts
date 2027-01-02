import { expect, test } from 'vitest';
import { Scene } from 'three';
import { DEFAULT_METRO_SETTINGS, readRailGeometry, serviceLayout } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { MetroAutopilot } from '../src/metro/MetroAutopilot';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';
import { railLocal, railPose, railWorld } from '../src/metro/RailFrame';
import { WalkingPhysics } from '../src/walking/WalkingPhysics';
import { liftDestination, StationTransit } from '../src/metro/StationTransit';

const layout = serviceLayout(DEFAULT_METRO_SETTINGS);
test('a new journey has four usable, independently accessible, level platforms', () => {
  const line = new MetroLine(layout), station = line.stationAt(8), plan = line.hallPlan(station);
  expect(line.platformLanesAt(8)).toEqual([0, 1, 4, 5]);
  expect(plan.street).toBeGreaterThan(plan.lobby);
  expect(plan.floors).toMatchObject({ reception: '1F', lobby: 'B1', waiting: 'B2', platform: 'B3' });
  expect(plan.openings.every(o => o.end <= -10 || o.start >= 10)).toBe(true);
  expect(plan.platformLifts).toHaveLength(4);
  expect(plan.openings).toHaveLength(8);
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  try {
    const { train } = world;
    train.resetAt(station.x);
    world.update({ x: 0, z: 0 }, world.platform(station));
    const root = scene.getObjectByName('metro-station-8')!;
    expect(root.getObjectsByProperty('name', 'metro-boarding-marks')).toHaveLength(4);
    for (const lane of line.platformLanesAt(8)) {
      train.lane = lane;
      train.resetAt(station.x);
      expect(train.station?.id).toBe(8);
      expect(train.toggleDoors()).toBe(true);
      const sign = lane < 2 ? 1 : -1;
      for (const dx of [-train.length / 2, 0, train.length / 2]) {
        const x = station.x + dx, p = line.platform(station, lane, x);
        expect(line.centerZ(x, 'main', lane) - p.z).toBeCloseTo(sign * 4.05);
        expect(line.pedestrianSurface(x, p.z, train.length, p.y + .05)).toBeCloseTo(plan.floor);
        for (const other of line.platformLanesAt(8)) if (other !== lane)
          expect(Math.abs(p.z - line.centerZ(x, 'main', other))).toBeGreaterThan(4.6);
      }
      expect(plan.platformLifts.find(l => l.lane === lane)!.side).toBe(sign);
      if (lane === 1 || lane === 4) {
        expect(train.canSelectSiding).toBe(false);
        expect(new MetroAutopilot(train).directToAirport()).toBeTruthy();
      }
    }
    world.stepTraffic(.05);
    expect(world.opposingTrains).toHaveLength(4);
    expect(world.opposingTrains.every(other => other.lane !== train.lane)).toBe(true);
  } finally { world.dispose(); }
});

test.each([6, 8, 10])('keeps the two central tracks clear across %i-track stations', tracks => {
  const track = readRailGeometry({ tracks, structure: 'buried' })!;
  expect(track.separation).toBeGreaterThanOrEqual(9.6);
  const line = new MetroLine({ ...layout, track }), world = new MetroWorld(new Scene(), 0, line);
  for (const id of [0, 1, 2, 5, 12]) {
    const station = line.stationAt(id), plan = line.hallPlan(station);
    expect(plan.platforms.length).toBe(tracks - 2);
    for (const lane of [tracks / 2 - 1, tracks / 2]) {
      world.train.lane = lane;
      world.train.resetAt(station.x);
      expect(world.train.stoppingLane).toBe(false);
      expect(world.train.station).toBeUndefined();
      expect(world.train.toggleDoors()).toBe(false);
      expect(new MetroAutopilot(world.train).directTo(id + 2)).toContain('直通线');
      for (const p of plan.platforms)
        expect(Math.abs(p.z - line.centerZ(station.x, 'main', lane))).toBeGreaterThan(p.halfWidth + 2);
    }
  }
  world.dispose();
});

test('hub exits only recognize passengers standing on the actual width of each platform', () => {
  const track = readRailGeometry({ ...layout.track, structure: 'surface', hubInterval: 2 });
  const line = new MetroLine({ ...layout, track }), station = line.stationAt(8);
  const transit = new StationTransit(line, 0), person = new WalkingPhysics();
  for (const lane of line.platformLanesAt(8)) {
    const p = line.platform(station, lane);
    for (const offset of [2.2, 3.2]) {
      const point = railWorld(station.x, p.z + line.platformSide(lane) * offset);
      person.reset(point.x, p.y, point.z, 0);
      transit.reset();
      transit.update(person, .05, () => {});
      expect(transit.hint.includes('站台')).toBe(offset === 2.2 || lane === 0 || lane === 5);
    }
  }
});

test('underground stations have a street-level waiting hall, a second-floor lobby and a low platform ceiling', () => {
  const line = new MetroLine({ ...layout, track: readRailGeometry({ ...layout.track, structure: 'underground' }) });
  const station = line.stationAt(10), plan = line.hallPlan(station);
  expect(plan.level).toBeCloseTo(plan.street);
  expect(plan.lobby - plan.street).toBeCloseTo(4.7);
  expect(plan.exits.every(exit => exit.flights.length === 1)).toBe(true);
  expect(plan.streetLift).toBeDefined();
  for (const lift of plan.platformLifts) {
    expect(liftDestination(lift, plan.floor)).toBe('B1 站台');
    expect(liftDestination(lift, plan.lobby)).toBe('2F 大厅');
    for (const dx of [-8, 8]) {
      const x = station.x + dx, p = line.platform(station, lift.lane, x);
      const h = line.stationCeiling(x, p.z, p.y + 1.65)! - p.y;
      expect(h).toBeGreaterThan(3.6);
      expect(h).toBeLessThan(4.3);
      expect(line.boreCeiling(x, line.centerZ(x, 'main', lift.lane))! - line.railY(x)).toBeGreaterThan(5.5);
    }
  }
});

test('viaducts cross above the road repeatedly with clear approaches and respect the switch', () => {
  for (const roadCrossings of [true, false]) {
    const track = readRailGeometry({ ...layout.track, structure: 'viaduct', roadCrossings, bridgeHeight: 24 });
    const world = new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', DEFAULT_OPTIONS, { ...layout, track });
    const line = world.metroLine;
    const start = line.stationX(8), end = line.stationX(40);
    let point = world.mainRoad.start, last = 0, crossings = 0;
    while (railLocal(point.position.x, point.position.z).x < end) {
      const segment = world.mainRoad.next(point);
      point = segment.end;
      for (let i = 0; i < 12; i++) {
        const { x, y, z } = segment.sample(i / 12).position, at = railLocal(x, z).x;
        if (at < start || at > end) continue;
        const side = railPose(line.track(at)).x + line.trackSpan(at) / 2 - x;
        if (last * side < 0) crossings++;
        if (Math.abs(side) < 24) {
          const rail = world.airports[0].elevation + line.railY(at);
          expect(rail - y).toBeGreaterThan(9);
          expect(world.sample(x, z)).toBeCloseTo(Math.min(world.roadTerrain.sample(x, z), rail - 6), 1);
          expect(Math.abs(at - line.nearestStation(at).x)).toBeGreaterThan(115);
        }
        last = side;
      }
    }
    if (roadCrossings) expect(crossings).toBeGreaterThanOrEqual(4);
    else expect(crossings).toBe(0);
  }
});
