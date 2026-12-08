import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { Box3, Group, Mesh } from 'three';
import { MetroCarKit } from '../src/metro/MetroCarKit';
import { carDoors } from '../src/metro/MetroConfig';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';

test.each(['standard', 'vintage', 'express'] as const)('%s has distinct cab geometry within the shortest car and clear animated doors', async model => {
  const load = async (name: string) => Uint8Array.from(await readFile(new URL(`../assets/metro/${name}.glb`, import.meta.url))).buffer;
  const kit = await MetroCarKit.parse(await load('metro-car-kit'), model, model === 'standard' ? undefined : await load(`${model}-cab`));
  const root = new Group(), { centers, width } = carDoors({ carLength: 14, cars: 1, doors: 5 });
  const details = kit.buildCar(root, 14, centers, width, [-1, 1]);
  const noses = root.getObjectsByProperty('name', `metro-nose-${model}`);
  expect(noses).toHaveLength(2);
  for (const nose of noses) {
    const bounds = new Box3().setFromObject(nose);
    expect(Math.max(Math.abs(bounds.max.z), Math.abs(bounds.min.z))).toBeLessThan(7.1);
    expect(Math.min(Math.abs(bounds.max.z), Math.abs(bounds.min.z))).toBeGreaterThan(4.555);
    expect(bounds.max.x).toBeLessThan(1.6);
    expect(bounds.min.x).toBeGreaterThan(-1.6);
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
