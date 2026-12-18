import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { Box3, Group, Mesh, Vector3 } from 'three';
import { hasMetroNose } from '../src/metro/MetroNose';
import { MetroCarKit } from '../src/metro/MetroCarKit';
import { METRO_NOSE_DEPTH, carDoors } from '../src/metro/MetroConfig';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';

test.each(['standard', 'vintage', 'express', 'urban', 'rapid', 'coastal', 'intercity'] as const)('%s has distinct cab geometry within the shortest car and clear animated doors', async model => {
  const load = async (name: string) => Uint8Array.from(await readFile(new URL(`../assets/metro/${name}.glb`, import.meta.url))).buffer;
  const fleet = model === 'vintage' || model === 'express' ? await load(`${model}-cab`) : undefined;
  const kit = await MetroCarKit.parse(await load('metro-car-kit'), model, fleet);
  const root = new Group(), { centers, width } = carDoors({ carLength: 14, cars: 1, doors: 5 }, model, [-1, 1]);
  expect(centers.length).toBe(5);
  expect(7 - Math.abs(centers[0]) - width).toBeGreaterThan(METRO_NOSE_DEPTH[model]);
  const details = kit.buildCar(root, 14, centers, width, [-1, 1], model === 'express' ? { color: '', roofColor: '#9197a9' } : undefined);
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
