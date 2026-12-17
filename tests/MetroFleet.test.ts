import { expect, test } from 'vitest';
import { Scene } from 'three';
import { DEFAULT_METRO_CONSIST, DEFAULT_RAIL_TUNING, METRO_MODELS, readRailTuning, type MetroModelId } from '../src/metro/MetroConfig';

test('rail preferences default to no derailments and save an explicit setting', () => {
  const tuning = { ...DEFAULT_RAIL_TUNING, derailment: undefined };
  expect(readRailTuning(tuning)?.derailment).toBe(false);
  expect(readRailTuning({ ...tuning, derailment: true })?.derailment).toBe(true);
  expect(readRailTuning({ ...tuning, derailment: 'true' })).toBeUndefined();
});
import { MetroLine } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { MetroWorld } from '../src/metro/MetroWorld';

const generations = [['vintage', 1990, 110], ['standard', 2010, 126], ['express', 2030, 160]] as const;

test.each(generations)('%s has its own generation and attainable default top speed', (model, year, speed) => {
  expect(METRO_MODELS[model].year).toBe(year);
  expect(METRO_MODELS[model].maxSpeed).toBe(speed);
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425, track: { ...new MetroLine().geometry, curve: 0 } });
  const train = new MetroPhysics(line, DEFAULT_METRO_CONSIST, undefined, { ...DEFAULT_RAIL_TUNING, speedMode: 'model' }, model);
  train.resetAt(10000);
  train.setNotch(4);
  for (let frame = 0; frame < 150 * 60; frame++) train.step(1 / 60);
  expect(train.permittedSpeed * 3.6).toBeCloseTo(speed);
  expect(train.speed * 3.6).toBeGreaterThan(speed - 4);
  expect(train.speed * 3.6).toBeLessThanOrEqual(speed + 1);
  expect(train.derailed).toBe(false);
});

test('each metro cap survives serialization without changing the other models or the freight cap', () => {
  const tuning = { ...DEFAULT_RAIL_TUNING, speedMode: 'model', metroSpeeds: { ...DEFAULT_RAIL_TUNING.metroSpeeds, vintage: 145, express: 210 } };
  const restored = readRailTuning(JSON.parse(JSON.stringify(tuning)))!;
  expect(restored.metroSpeeds).toMatchObject({ vintage: 145, standard: 126, express: 210 });
  expect(restored.maxSpeed).toBe(DEFAULT_RAIL_TUNING.maxSpeed);
  expect(readRailTuning({ ...tuning, metroSpeeds: { ...tuning.metroSpeeds, standard: 0 } })?.metroSpeeds.standard).toBe(0);
  for (const cap of [NaN, Infinity, -1, 321, 126.5]) {
    expect(readRailTuning({ ...tuning, metroSpeeds: { ...tuning.metroSpeeds, standard: cap } })).toBeUndefined();
  }
});

test.each(generations)('%s can remove electronic speed limits and still use emergency braking', model => {
  const train = new MetroPhysics(undefined, undefined, undefined, { ...DEFAULT_RAIL_TUNING, speedMode: 'unrestricted' }, model);
  expect(train.permittedSpeed).toBe(Infinity);
  train.speed = (METRO_MODELS[model].maxSpeed + 20) / 3.6;
  train.toggleEmergency();
  for (let frame = 0; frame < 60; frame++) train.step(1 / 60);
  expect(train.brake).toBeGreaterThan(2);
  expect(train.speed * 3.6).toBeLessThan(METRO_MODELS[model].maxSpeed + 20);
});

test('changing stock immediately updates its speed profile and line mode respects both caps', () => {
  const world = new MetroWorld(new Scene(), 0, new MetroLine());
  for (const [model, , speed] of generations) {
    world.setModel(model as MetroModelId);
    expect(world.train.model).toBe(model);
    expect(world.train.permittedSpeed * 3.6).toBeLessThanOrEqual(speed);
    world.train.tuning = { ...world.train.tuning, speedMode: 'model' };
    expect(world.train.permittedSpeed * 3.6).toBeCloseTo(speed);
    world.setConsist({ carLength: 20, cars: 4, doors: 3 });
    expect(world.train.model).toBe(model);
    world.train.tuning = { ...world.train.tuning, speedMode: 'line' };
    world.train.resetAt(world.line.stations[1].x);
    expect(world.train.permittedSpeed * 3.6).toBeCloseTo(60);
  }
  world.dispose();
});
