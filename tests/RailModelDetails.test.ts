import { expect, test } from 'vitest';
import { Scene, type InstancedMesh } from 'three';
import { MetroWorld } from '../src/metro/MetroWorld';
import { MetroLine } from '../src/metro/MetroLine';
import { DEFAULT_METRO_CONSIST, DEFAULT_RAIL_FREIGHT } from '../src/metro/MetroConfig';

test('freight wheelsets animate independently on cloned wagons', () => {
  const scene = new Scene(), line = new MetroLine();
  const world = new MetroWorld(scene, 0, line, DEFAULT_METRO_CONSIST, 'standard', 'freight', { ...DEFAULT_RAIL_FREIGHT, wagons: 3 });
  const update = () => world.update({ x: 0, z: 0 }, line.track(world.train.x));
  update();
  const first = scene.getObjectByName('rail-freight-wagon-1')!.getObjectsByProperty('name', 'rail-wheelset');
  const second = scene.getObjectByName('rail-freight-wagon-2')!.getObjectsByProperty('name', 'rail-wheelset');
  expect(first).toHaveLength(4);
  expect(second).toHaveLength(4);
  expect(first[0]).not.toBe(second[0]);
  const rotation = first[0].rotation.x;
  world.train.setNotch(8);
  for (let frame = 0; frame < 120; frame++) world.train.step(1 / 60);
  update();
  expect(first[0].rotation.x).not.toBe(rotation);
  expect(first[0].rotation.x).toBe(second[0].rotation.x);
  world.dispose();
});

test('generated rails have a full rail profile and near track fasteners', () => {
  const scene = new Scene(), line = new MetroLine(), world = new MetroWorld(scene, 0, line);
  world.update({ x: 0, z: 0 }, line.track(world.train.x));
  const rail = scene.getObjectByName('metro-tracks')!.children[2] as InstancedMesh;
  rail.geometry.computeBoundingBox();
  const bounds = rail.geometry.boundingBox!;
  expect(bounds.max.y).toBeCloseTo(0);
  expect(bounds.min.y).toBeLessThan(-.14);
  expect(bounds.max.x - bounds.min.x).toBeGreaterThan(.12);
  expect(scene.getObjectByName('rail-track-fasteners')).toBeDefined();
  world.dispose();
});
