import { expect, test } from 'vitest';
import { Matrix4, Scene, Vector3, type InstancedMesh } from 'three';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { railPose } from '../src/metro/RailFrame';

const makeLine = () => new MetroLine({ firstGap: 1800, secondGap: 1800,
  track: readRailGeometry({ radius: 130, curve: 95, curveBends: 2, sidingInterval: 0, structure: 'surface', stationCurve: 80 }) });

test('raises the outside rail progressively, leaving the full boarding area level even on curved platforms', () => {
  const line = makeLine(), x = line.stationX(8);
  let min = 0, max = 0, last = 0;
  for (let i = -325; i <= 1800; i++) {
    const { bank } = line.track(x + i);
    if (i <= 325 || i >= 1475) expect(bank).toBe(0);
    expect(Math.abs(bank - last)).toBeLessThan(.006);
    expect(Math.abs(bank)).toBeLessThan(.1);
    if (Math.abs(bank) > .035) expect(bank * line.curvature(x + i, 'main', 0)).toBeLessThan(0);
    last = bank;
    min = Math.min(min, bank); max = Math.max(max, bank);
  }
  expect(min).toBeLessThan(-.045);
  expect(max).toBeGreaterThan(.045);
  expect(line.track(line.airport.platformEnd - 80, 'airport', 0).bank).toBe(0);
  expect(line.track(line.yardSpawn, 'yard').bank).toBe(0);
  expect(line.track(line.link.stop).bank).toBe(0);
});

test('matches main-line cant beyond the airport, yard and depot turnouts regardless of the retained route', () => {
  const line = makeLine();
  const x = line.stationX(8) + 456, bank = line.track(x).bank;
  expect(x).toBeGreaterThan(line.airport.join);
  expect(Math.abs(bank)).toBeGreaterThan(.04);
  for (const route of ['airport', 'yard', 'depot', 'siding'] as const) {
    expect(line.track(x, route).bank, route).toBe(bank);
  }
  expect(line.track(x, 'airport', 7).bank).toBe(line.track(x, 'main', line.airportMainLane(7)).bank);
});

test('both rail heads and the car bogies roll with the same gauge through a bend', () => {
  const scene = new Scene(), line = makeLine(), world = new MetroWorld(scene, 0, line, { cars: 2, carLength: 25, doors: 4 });
  const start = line.stationX(8) + 375;
  let x = start;
  for (let a = start; a < start + 850; a++) if (line.curvature(a, 'main', 0) > line.curvature(x, 'main', 0)) x = a;
  world.train.resetAt(x);
  world.update({ x: 0, z: 0 }, railPose(line.track(x)));
  scene.updateMatrixWorld(true);
  const car = scene.getObjectByName('metro-car-1')!, frame = world.train.carFrame(0);
  expect(car.rotation.z).toBeLessThan(-.04);
  expect(car.rotation.z).toBeCloseTo((frame.front.bank + frame.rear.bank) / 2, 5);
  for (const bogie of car.getObjectsByProperty('name', 'rail-bogie')) {
    const p = new Vector3(1, 0, 0).transformDirection(bogie.matrixWorld);
    expect(p.y).toBeLessThan(-.025);
  }
  const track = scene.getObjectsByProperty('name', 'metro-tracks').find(t => x >= t.position.x && x < t.userData.railEnd)!;
  const rails = track.getObjectByName('rail-detailed-profile') as InstancedMesh;
  const a = new Matrix4(), b = new Matrix4();
  let hit = 0;
  for (let i = 0; i < rails.count; i += 2) {
    rails.getMatrixAt(i, a); rails.getMatrixAt(i + 1, b);
    const right = new Vector3().setFromMatrixPosition(a), left = new Vector3().setFromMatrixPosition(b);
    const s = track.position.x + (left.x + right.x) / 2;
    if (Math.abs(s - x) > 10) continue;
    expect(right.distanceTo(left)).toBeCloseTo(1.435, 3);
    expect(right.y - left.y).toBeCloseTo(1.435 * Math.sin(line.track(s).bank), 2);
    expect(left.y).toBeGreaterThan(right.y);
    hit++;
  }
  expect(hit).toBeGreaterThan(1);
  world.dispose();
});
