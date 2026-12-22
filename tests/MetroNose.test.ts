import { railPose } from '../src/metro/RailFrame';
import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { Box3, Group, Mesh, Raycaster, Scene, Vector3 } from 'three';
import { hasMetroNose } from '../src/metro/MetroNose';
import { MetroCarKit } from '../src/metro/MetroCarKit';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { createStagedMetroCar } from '../src/metro/RailVehicleModel';
import { METRO_MODELS, METRO_NOSE_DEPTH, carDoors, type MetroModelId } from '../src/metro/MetroConfig';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';

test.each(Object.keys(METRO_MODELS) as MetroModelId[])('%s has distinct cab geometry within the shortest car and clear animated doors', async model => {
  const load = async (name: string) => Uint8Array.from(await readFile(new URL(`../assets/metro/${name}.glb`, import.meta.url))).buffer;
  const fleet = model === 'vintage' || model === 'express' ? await load(`${model}-cab`) : undefined;
  const kit = await MetroCarKit.parse(await load('metro-car-kit'), model, fleet);
  const root = new Group(), { centers, width } = carDoors({ carLength: 14, cars: 1, doors: 5 }, model, [-1, 1]);
  expect(centers.length).toBe(5);
  expect(7 - Math.abs(centers[0]) - width).toBeGreaterThan(METRO_NOSE_DEPTH[model]);
  const details = kit.buildCar(root, 14, centers, width, [-1, 1], model === 'express' ? { color: '', roofColor: '#9197a9' } : undefined);
  for (const { white, red, side } of details.lamps) {
    expect(white.visible).toBe(side === -1);
    expect(red.visible).toBe(side === 1);
    const tail = new Box3().setFromObject(red);
    expect(tail.min.x).toBeLessThan(-.8);
    expect(tail.max.x).toBeGreaterThan(.8);
    expect(tail.min.y).toBeGreaterThan(1.2);
    expect(tail.max.y).toBeLessThan(2);
    if (model !== 'vintage') {
      const headlights = new Box3().setFromObject(white);
      expect(headlights.getSize(new Vector3()).z).toBeGreaterThan(.075);
      expect(headlights.min.y).toBeLessThan(tail.min.y);
    }
  }
  const noses = root.getObjectsByProperty('name', `metro-nose-${model}`);
  expect(noses).toHaveLength(2);
  for (const nose of noses) {
    const bounds = new Box3().setFromObject(nose);
    expect(Math.max(Math.abs(bounds.max.z), Math.abs(bounds.min.z))).toBeLessThan(7.1);
    expect(Math.min(Math.abs(bounds.max.z), Math.abs(bounds.min.z))).toBeGreaterThan(4.555);
    expect(bounds.max.x).toBeLessThan(1.6);
    expect(bounds.min.x).toBeGreaterThan(-1.6);
    if (hasMetroNose(model)) {
      expect(bounds.min.y).toBeGreaterThan(.29);
      expect(bounds.min.y).toBeLessThan(.66);
      const blades = nose.getObjectByName('metro-windscreen-wipers')!;
      expect(blades).toBeDefined();
      expect(blades.children).toHaveLength(1);
      const wipers = new Box3().setFromObject(blades);
      expect(wipers.getSize(new Vector3()).x).toBeGreaterThan(.95);
      expect(wipers.min.y).toBeGreaterThan(1.9);
      expect(wipers.max.y).toBeLessThan(2.52);
    }
  }
  root.traverse(object => {
    if (!(object instanceof Mesh)) return;
    for (const key of Object.keys(object.geometry.attributes)) {
      expect(Array.from(object.geometry.getAttribute(key).array).every(Number.isFinite)).toBe(true);
    }
  });
  expect(details.doors.panels[0].mesh.count).toBe(10);
  expect(details.lamps).toHaveLength(2);
  disposeAircraftObject(root);
});

test('the console corners stay behind the cab shell and windscreen', () => {
  const scene = new Scene(), world = new MetroWorld(scene, 0, new MetroLine(), { cars: 1, doors: 5, carLength: 14 });
  world.load();
  const ray = new Raycaster(new Vector3(), new Vector3(0, 0, 1)), p = new Vector3();
  for (const model of Object.keys(METRO_MODELS) as MetroModelId[]) {
    if (!hasMetroNose(model)) continue;
    world.setModel(model);
    scene.updateMatrixWorld();
    const car = scene.getObjectByName('metro-car-1')!;
    const shell = [car.getObjectByName(`metro-nose-${model}`)!, car.getObjectByName('metro-nose-glazing')!];
    let clearance = Infinity;
    car.getObjectByName('metro-cab-interior')!.traverse(node => {
      if (!(node instanceof Mesh)) return;
      const vertices = node.geometry.getAttribute('position');
      for (let i = 0; i < vertices.count; i++) {
        p.fromBufferAttribute(vertices, i).applyMatrix4(node.matrixWorld);
        if (p.z > -7 + METRO_NOSE_DEPTH[model] || p.y < 1.12) continue;
        ray.ray.origin.set(p.x, p.y, -7.5);
        const hit = ray.intersectObjects(shell)[0];
        clearance = Math.min(clearance, p.z - hit.point.z);
      }
    });
    expect(clearance, model).toBeGreaterThan(.015);
  }
  world.dispose();
});

test('the fallback car swaps separate head and tail lights when reversing', () => {
  const scene = new Scene(), line = new MetroLine();
  const world = new MetroWorld(scene, 0, line, { cars: 1, doors: 5, carLength: 14 }, 'express');
  for (const model of ['express', 'vintage', 'airport'] as const) {
    world.setModel(model);
    for (const direction of [1, -1] as const) {
      world.train.direction = direction;
      world.update({ x: 0, z: 0 }, railPose(line.track(world.train.x)));
      scene.updateMatrixWorld();
      const car = scene.getObjectByName('metro-car-1')!;
      for (const [name, side] of [['metro-headlights', -direction], ['metro-tail-lights', direction]] as const) {
        const lit = car.getObjectsByProperty('name', name).filter(node => node.visible);
        expect(lit).toHaveLength(1);
        const center = new Box3().setFromObject(lit[0]).getCenter(new Vector3());
        expect(Math.sign(car.worldToLocal(center).z)).toBe(side);
      }
    }
  }
  world.dispose();
});

test('the vintage car keeps its three cab windows without the detailed asset', () => {
  const consist = { carLength: 14, doors: 5, cars: 1 };
  const scene = new Scene(), world = new MetroWorld(scene, 0, new MetroLine(), consist, 'vintage');
  world.load();
  const car = scene.getObjectByName('metro-car-1')!;
  const parked = createStagedMetroCar('vintage', consist, 1, false);
  expect(car.getObjectsByProperty('name', 'metro-nose-glazing')).toHaveLength(2);
  for (const model of [car, parked]) {
    const glass = model.getObjectByName('metro-nose-glazing')!;
    expect(glass.children).toHaveLength(1);
    const bounds = new Box3().setFromObject(glass);
    expect(bounds.getSize(new Vector3()).x).toBeGreaterThan(2.2);
    expect(bounds.min.y).toBeLessThan(world.cabProfile.eyeHeight);
    expect(bounds.max.y).toBeGreaterThan(world.cabProfile.eyeHeight);
    expect((glass.children[0] as Mesh).material).toMatchObject({ transparent: model === car });
    const side = Math.sign(bounds.min.z);
    for (const x of [-.8, -.38, 0, .38, .8]) {
      const ray = new Raycaster(new Vector3(x, 2.3, 8 * side), new Vector3(0, 0, -side));
      expect(ray.intersectObject(glass).length > 0).toBe(Math.abs(x) !== .38);
    }
  }
  disposeAircraftObject(parked);
  world.dispose();
});

test('a parked train shows only its red markers', () => {
  const car = createStagedMetroCar('coastal', { cars: 3, doors: 4, carLength: 18 }, -1, false);
  expect(car.getObjectByName('metro-headlights')?.visible).toBe(false);
  expect(car.getObjectByName('metro-tail-lights')?.visible).toBe(true);
  disposeAircraftObject(car);
});
