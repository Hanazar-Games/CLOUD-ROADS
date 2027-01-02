import { Matrix4, Mesh, Raycaster, Scene, Vector3, type InstancedMesh, type Material } from 'three';
import { expect, test } from 'vitest';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';
import { METRO_NOSE_DEPTH, cabPartitionDepth } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { MetroWorld } from '../src/metro/MetroWorld';

test.each([
  { model: 'standard', carLength: 20, cars: 3, doors: 2 },
  { model: 'maglev', carLength: 14, cars: 1, doors: 5 },
  { model: 'express', carLength: 25, cars: 1, doors: 1 },
] as const)('keeps the $model passenger aisle and doorways clear of handrails', ({ model, ...consist }) => {
  const world = new MetroWorld(new Scene(), 0, new MetroLine(), consist, model);
  const { root, doors } = world['createCar'](world.train, undefined, Math.floor(consist.cars / 2), false);
  root.updateMatrixWorld(true);
  const end = consist.carLength / 2 - (consist.cars === 1 ? cabPartitionDepth(model) : 0) - .12;
  for (const x of [-.72, 0, .43, .72]) {
    const aisle = new Raycaster(new Vector3(x, 2.4, -end), new Vector3(0, 0, 1), 0, 2 * end);
    expect(aisle.intersectObject(root)).toHaveLength(0);
  }
  for (const z of doors.centers) for (const offset of [-doors.halfWidth + .01, 0, doors.halfWidth - .01]) {
    const opening = new Raycaster(new Vector3(-1.3, 2.1, z + offset), new Vector3(1, 0, 0), 0, 2.6);
    expect(opening.intersectObject(root)).toHaveLength(0);
  }
  disposeAircraftObject(root);
  world.dispose();
});

test('supports low-detail benches and grab rails without adding draw calls or NPC detail', () => {
  const consist = { carLength: 20, cars: 3, doors: 2 }, line = new MetroLine();
  const world = new MetroWorld(new Scene(), 0, line, consist, 'standard');
  for (const train of [world.train, new MetroPhysics(line, consist)]) {
    const { root, doors } = world['createCar'](train, undefined, 1, false);
    root.updateMatrixWorld(true);
    const interior = train === world.train;
    for (const side of [-1, 1]) {
      const hit = (y: number, z: number) => new Raycaster(new Vector3(0, y, z), new Vector3(side, 0, 0), 0, 1.31)
        .intersectObject(root)[0]?.distance;
      expect(!!hit(1.3, .25)).toBe(interior);
      expect(!!hit(1.85, .25)).toBe(interior);
      expect(hit(1.85, 0)).toBeUndefined();
      const jamb = doors.centers[0] + doors.halfWidth;
      for (const y of [1.2, 2.4, 3.08]) expect(!!hit(y, jamb + .1)).toBe(interior);
      const overhead = new Raycaster(new Vector3(side * .84, 2.4, 0), new Vector3(0, 1, 0), 0, .78);
      expect(!!overhead.intersectObject(root).length).toBe(interior);
    }
    let meshes = 0, triangles = 0;
    root.traverse(mesh => {
      if (!(mesh instanceof Mesh)) return;
      meshes++;
      triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3 * ((mesh as InstancedMesh).count ?? 1);
    });
    expect(meshes).toBeLessThanOrEqual(interior ? 16 : 13);
    expect(triangles).toBeLessThanOrEqual(interior ? 4100 : 2760);
    disposeAircraftObject(root);
  }
  world.dispose();
});

test.each(['standard', 'vintage', 'express', 'maglev'] as const)('%s low detail shell seals both sides while preserving transparent doors and gangway clearance', model => {
  const scene = new Scene(), line = new MetroLine();
  const world = new MetroWorld(scene, 0, line, { carLength: 20, cars: 2, doors: 2 }, model);
  world.load();
  const car = scene.getObjectByName('metro-car-1')!;
  car.updateMatrixWorld(true);
  const leaves = car.getObjectByName('metro-sliding-doors') as InstancedMesh;
  const matrix = new Matrix4();
  leaves.getMatrixAt(0, matrix);
  const center = matrix.elements[14] + .42;
  const cast = (x: number, y: number, z: number, dx: number, dz = 0) =>
    new Raycaster(new Vector3(x, y, z), new Vector3(dx, 0, dz).normalize(), 0, .5).intersectObject(car);
  for (const side of [-1, 1]) {
    const pane = cast(side * 1.24, 2.52, center - .42, side);
    expect(pane.length).toBeGreaterThan(0);
    for (const hit of pane) expect(((hit.object as Mesh).material as Material).transparent).toBe(true);
    for (const y of [1.32, 2.47, 3.02, 3.13]) {
      for (const offset of [-.838, 0, .838]) expect(cast(side * 1.24, y, center + offset, side).length).toBeGreaterThan(0);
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
