import { expect, test } from 'vitest';
import { Box3, Mesh, Scene, type InstancedMesh } from 'three';
import { MetroWorld } from '../src/metro/MetroWorld';
import { MetroLine } from '../src/metro/MetroLine';
import { DEFAULT_METRO_CONSIST, DEFAULT_RAIL_FREIGHT } from '../src/metro/MetroConfig';
import { createLocomotiveModel, createStagedMetroCar, createWagonModel } from '../src/metro/RailVehicleModel';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';

test('freight brake plumbing and end fittings fit the coupling clearance and stay out of distant LOD', () => {
  const wagon = createWagonModel('containers', 10, 35), distant = createWagonModel('containers', 10, 35, false);
  const fittings = wagon.getObjectByName('rail-freight-fittings');
  expect(fittings).toBeDefined();
  expect(fittings!.children.length).toBeLessThanOrEqual(4);
  const bounds = new Box3().setFromObject(fittings!);
  expect(bounds.max.z).toBeLessThan(5.4);
  expect(bounds.min.z).toBeGreaterThan(-5.4);
  expect(bounds.min.y).toBeGreaterThan(.08);
  expect(distant.getObjectByName('rail-freight-fittings')).toBeUndefined();
  const locomotive = createLocomotiveModel('summit', 18, 'overhead', undefined, true, true);
  expect(locomotive.root.getObjectByName('rail-freight-fittings')).toBeDefined();
  expect(locomotive.wheelsets).toHaveLength(6);
  for (const object of [wagon, distant, locomotive.root]) disposeAircraftObject(object);
});

test.each(['standard', 'express'] as const)('parked %s trains share the drivable nose with opaque distant glazing', model => {
  const car = createStagedMetroCar(model, DEFAULT_METRO_CONSIST, 1, true);
  expect(car.getObjectByName(`metro-nose-${model}`)).toBeDefined();
  const glass = car.getObjectByName('metro-nose-glazing');
  expect(glass).toBeDefined();
  expect((glass!.children[0] as Mesh).material).toMatchObject({ transparent: false, depthWrite: true });
  expect(new Box3().setFromObject(car).max.z).toBeCloseTo(DEFAULT_METRO_CONSIST.carLength / 2, 0);
  disposeAircraftObject(car);
});

test('airport fasteners render only near the observer and adjacent tracks', () => {
  const scene = new Scene(), line = new MetroLine(), world = new MetroWorld(scene, 0, line);
  const point = line.track(line.airport.platformEnd - 28, 'airport', 0);
  world.update({ x: 0, z: 0 }, { ...point, y: point.y + 2.5 });
  const fasteners = scene.getObjectsByProperty('name', 'rail-track-fasteners').filter(mesh => mesh.parent?.name.startsWith('airport-rail-'));
  const visible = fasteners.filter(mesh => mesh.visible);
  expect(fasteners.length).toBeGreaterThan(20);
  expect(visible.length).toBeGreaterThan(0);
  expect(visible.length).toBeLessThanOrEqual(6);
  world.dispose();
});

test('distant tracks retain aligned rails while detailed profiles follow the observer', () => {
  const scene = new Scene(), line = new MetroLine(), world = new MetroWorld(scene, 0, line);
  const x = line.airport.platformEnd - 28;
  const update = (lane: number) => {
    const point = line.track(x, 'airport', lane);
    world.update({ x: 0, z: 0 }, { ...point, y: point.y + 2.5 });
  };
  update(0);
  const profiles = scene.getObjectsByProperty('name', 'rail-detailed-profile') as InstancedMesh[];
  expect(profiles.length).toBeGreaterThan(20);
  expect(profiles.filter(mesh => mesh.visible).length).toBeGreaterThan(0);
  expect(profiles.filter(mesh => mesh.visible).length).toBeLessThan(profiles.length / 3);
  const outer = profiles.filter(mesh => mesh.parent?.name === 'airport-rail-10');
  expect(outer.every(mesh => !mesh.visible)).toBe(true);
  let released = 0;
  for (const near of profiles) {
    const far = near.parent!.getObjectByName('rail-distant-profile') as InstancedMesh;
    expect(far.visible).toBe(!near.visible);
    expect(far.count).toBe(near.count);
    expect(far.instanceMatrix.array).toEqual(near.instanceMatrix.array);
    expect(far.boundingSphere).not.toBeNull();
    expect(far.geometry.index!.count).toBeLessThan(near.geometry.attributes.position.count / 3);
    near.geometry.addEventListener('dispose', () => released++);
    far.geometry.addEventListener('dispose', () => released++);
  }
  update(9);
  expect(outer.some(mesh => mesh.visible)).toBe(true);
  const main = line.track(x);
  world.update({ x: 0, z: 0 }, { ...main, y: main.y + 2.5 });
  expect(profiles.some(mesh => mesh.visible && mesh.parent?.name === 'metro-tracks')).toBe(true);
  world.dispose();
  expect(released).toBe(profiles.length * 2);
});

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
