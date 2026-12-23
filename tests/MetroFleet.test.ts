import { expect, test } from 'vitest';
import { Scene } from 'three';
import { DEFAULT_METRO_CONSIST, DEFAULT_RAIL_TUNING, METRO_MODELS, readRailGeometry, readRailTuning, type MetroModelId } from '../src/metro/MetroConfig';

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
  for (const cap of [NaN, Infinity, -1]) {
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

test('speed and effort settings accept finite decimals above 320 and affect both fleets', () => {
  expect(readRailGeometry({ speed: 780.25, tunnelSpeed: 450 })?.speed).toBe(780.25);
  const values = { ...DEFAULT_RAIL_TUNING, speedMode: 'custom', maxSpeed: 875.5, freightSpeed: 461,
    metroSpeeds: { ...DEFAULT_RAIL_TUNING.metroSpeeds, express: 650.5 }, minSpeed: 70, acceleration: 5.5, deceleration: 4.25 };
  const tuning = readRailTuning(values)!;
  expect(tuning).toMatchObject(values);
  for (const key of ['minSpeed', 'acceleration', 'deceleration'])
    for (const invalid of [-1, NaN, Infinity]) expect(readRailTuning({ ...values, [key]: invalid })).toBeUndefined();
  for (const freight of [undefined, { wagons: 6, wagonLength: 14, load: 50, cargo: 'ore' as const }]) {
    const train = new MetroPhysics(undefined, undefined, freight, tuning);
    train.setNotch(1);
    for (let i = 0; i < 60; i++) train.step(.05);
    expect(train.speed).toBeGreaterThan(9);
    train.setNotch(-3);
    for (let i = 0; i < 40; i++) train.step(.05);
    expect(train.brake).toBeCloseTo(4.25);
    for (let i = 0; i < 100; i++) train.step(.05);
    expect(train.speed).toBe(0);
  }
});

test.each(Object.keys(METRO_MODELS) as MetroModelId[])('%s eases door travel, verifies closure and ramps up tractive effort', model => {
  const train = new MetroPhysics(undefined, undefined, undefined, DEFAULT_RAIL_TUNING, model);
  const advance = (frames: number) => { for (let i = 0; i < frames; i++) train.step(.05); };
  train.toggleDoors(); advance(3);
  expect(train.doorPosition).toBeLessThan(.05);
  advance(37); expect(train.doorPosition).toBe(1);
  train.toggleDoors(); advance(4);
  expect(train.doorPosition).toBe(1);
  advance(38);
  expect(train.doorPosition).toBe(0);
  expect(train.locked).toBe(true);
  train.setNotch(4); advance(5);
  expect(train.speed).toBe(0);
  advance(20); expect(train.locked).toBe(false);
  train.setNotch(4); advance(10);
  expect(train.traction).toBeLessThan(.6);
  expect(train.speed).toBeGreaterThan(0);
});

test('extreme effort settings cannot jump over the streamed world or defeat a stop', () => {
  const train = new MetroPhysics(undefined, undefined, undefined, {
    ...DEFAULT_RAIL_TUNING, acceleration: Number.MAX_VALUE, deceleration: Number.MAX_VALUE, speedMode: 'unrestricted',
  });
  train.setNotch(4);
  const start = train.x;
  train.step(1 / 120);
  expect(train.x - start).toBeLessThan(10);
  train.toggleEmergency();
  train.step(.15);
  expect(train.speed).toBe(0);
  expect(Number.isFinite(train.brake)).toBe(true);
});
