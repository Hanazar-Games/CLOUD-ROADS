import { Matrix4, Raycaster, Scene, Vector3, type InstancedMesh, type Mesh, type Material } from 'three';
import { expect, test } from 'vitest';
import { METRO_NOSE_DEPTH } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';

test.each(['standard', 'vintage', 'express', 'maglev'] as const)('%s low detail shell seals both sides while preserving transparent doors and gangway clearance', model => {
  const scene = new Scene(), line = new MetroLine();
  const world = new MetroWorld(scene, 0, line, { carLength: 20, cars: 2, doors: 2 }, model);
  world.load();
  const car = scene.getObjectByName('metro-car-1')!;
  car.updateMatrixWorld(true);
  const leaves = car.getObjectByName('metro-sliding-doors') as InstancedMesh;
  const matrix = new Matrix4();
  leaves.getMatrixAt(0, matrix);
  const center = matrix.elements[14] + .3;
  const cast = (x: number, y: number, z: number, dx: number, dz = 0) =>
    new Raycaster(new Vector3(x, y, z), new Vector3(dx, 0, dz).normalize(), 0, .5).intersectObject(car);
  for (const side of [-1, 1]) {
    const pane = cast(side * 1.24, 2.52, center - .3, side);
    expect(pane.length).toBeGreaterThan(0);
    for (const hit of pane) expect(((hit.object as Mesh).material as Material).transparent).toBe(true);
    for (const y of [1.32, 2.47, 3.02, 3.13]) {
      for (const offset of [-.598, 0, .598]) expect(cast(side * 1.24, y, center + offset, side).length).toBeGreaterThan(0);
    }
    expect(cast(side * .72, 2.5, -9.75, 0, -1).length).toBeGreaterThan(0);
    expect(cast(side * .64, 2.5, -9.75, 0, -1)).toHaveLength(0);
    expect(cast(side * 1.43, 3.33, -9.75, 0, -1).length).toBeGreaterThan(0);
    for (const y of [1.73, 2.37, 3.03]) {
      expect(cast(side * 1.21, y, 10 - METRO_NOSE_DEPTH[model] - .095, side, .54).length).toBeGreaterThan(0);
    }
  }
  expect(cast(0, 3.12, -9.75, 0, -1).length).toBeGreaterThan(0);
  expect(world.train.toggleDoors()).toBe(true);
  for (let frame = 0; frame < 120; frame++) world.train.step(1 / 60);
  world.update({ x: 0, z: 0 }, world.platform(line.stations[0]));
  car.position.set(0, 0, 0);
  car.rotation.set(0, 0, 0);
  car.updateMatrixWorld(true);
  const open = -car.getObjectByName('metro-door-bank')!.scale.x;
  for (const offset of [-.48, 0, .48]) {
    expect(cast(open * 1.24, 2.5, center + offset, open)).toHaveLength(0);
    expect(cast(-open * 1.24, 2.5, center + offset, -open).length).toBeGreaterThan(0);
  }
  world.dispose();
});
