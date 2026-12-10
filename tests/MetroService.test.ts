import { expect, test } from 'vitest';
import { Scene } from 'three';
import { MetroAutopilot } from '../src/metro/MetroAutopilot';
import { DEFAULT_RAIL_GEOMETRY, DEFAULT_RAIL_TUNING, METRO_MODELS, readRailTuning } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { MetroWorld } from '../src/metro/MetroWorld';

test('a skipped stop is passed with closed doors and the following station is served', () => {
  const line = new MetroLine({ firstGap: 700, secondGap: 700 });
  const train = new MetroPhysics(line);
  const driver = new MetroAutopilot(train);
  expect(driver.toggleSkip()?.id).toBe(1);
  expect(driver.nextStop?.id).toBe(2);
  expect(driver.start()).toBe(true);
  let passed = false, boarded = false;
  for (let i = 0; i < 75 * 240; i++) {
    driver.step(1 / 60);
    train.step(1 / 60);
    if (Math.abs(train.x - line.stationX(1)) < 8) {
      passed = true;
      expect(train.doors).toBe(false);
      expect(train.speed).toBeGreaterThan(1);
    }
    if (train.doors && train.station?.id === 2) { boarded = true; break; }
  }
  expect(passed && boarded).toBe(true);
  expect(driver.skippedStation).toBeUndefined();
});

test('changing the skip choice while underway retargets automatic braking in either direction', () => {
  const line = new MetroLine(), train = new MetroPhysics(line);
  train.resetAt(line.stationX(4) - 100);
  train.direction = -1;
  train.speed = 15;
  const driver = new MetroAutopilot(train);
  expect(driver.start()).toBe(true);
  expect(driver.toggleSkip()?.id).toBe(3);
  expect(driver.nextStop?.id).toBe(2);
  expect(driver.toggleSkip()).toBeUndefined();
  expect(driver.nextStop?.id).toBe(3);
  train.direction = 1;
  expect(driver.nextStop?.id).toBe(4);
});

test('four-track stations have two stopping platforms and exclude the two centre tracks', () => {
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425, track: { ...DEFAULT_RAIL_GEOMETRY, tracks: 4 } });
  const scene = new Scene(), world = new MetroWorld(scene, 10, line);
  expect(line.platformLanes).toEqual([0, 3]);
  for (const station of line.stations.slice(0, 2)) {
    world.train.lane = 3; world.train.resetAt(station.x);
    const platform = world.platform(station, 3);
    world.update({ x: 0, z: 0 }, platform);
    expect(scene.getObjectByName(`metro-platform-${station.id}-4`)).toBeDefined();
    expect(world.surface(platform.x, platform.z, platform.y + .05)).toBeCloseTo(platform.y);
    expect(world.train.station?.id).toBe(station.id);
    expect(world.train.toggleDoors()).toBe(true);
    world.train.lane = 1; world.train.resetAt(station.x);
    expect(world.train.toggleDoors()).toBe(false);
  }
  world.dispose();
});

test('new models receive their own defaults while saved speeds for existing stock are preserved', () => {
  const { urban, rapid, ...oldSpeeds } = DEFAULT_RAIL_TUNING.metroSpeeds;
  expect(urban).toBe(METRO_MODELS.urban.maxSpeed);
  expect(rapid).toBe(METRO_MODELS.rapid.maxSpeed);
  const parsed = readRailTuning({ ...DEFAULT_RAIL_TUNING, metroSpeeds: { ...oldSpeeds, standard: 141 } });
  expect(parsed?.metroSpeeds).toMatchObject({ standard: 141, urban, rapid });
});
