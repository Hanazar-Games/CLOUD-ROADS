import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { Box3, Group } from 'three';
import { MetroCarKit } from '../src/metro/MetroCarKit';
import { carDoors } from '../src/metro/MetroConfig';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';

test.each([14, 24])('fits detailed passenger fittings into a %i m car and batches repeated interior parts', async length => {
  const file = await readFile(new URL('../assets/metro/metro-car-kit.glb', import.meta.url));
  const kit = await MetroCarKit.parse(Uint8Array.from(file).buffer);
  const root = new Group(), { centers, width } = carDoors({ carLength: length, cars: 1, doors: 5 });
  const details = kit.buildCar(root, length, centers, width, [-1, 1]);
  const fittings = root.getObjectByName('metro-passenger-fittings');
  expect(fittings).toBeDefined();
  expect(fittings!.children.length).toBeLessThanOrEqual(6);
  const bounds = new Box3().setFromObject(fittings!);
  expect(bounds.max.x).toBeLessThan(1.5);
  expect(bounds.min.x).toBeGreaterThan(-1.5);
  expect(bounds.min.y).toBeGreaterThan(1.12);
  expect(bounds.max.y).toBeLessThan(3.4);
  expect(Math.max(Math.abs(bounds.min.z), Math.abs(bounds.max.z))).toBeLessThan(length / 2);
  expect(details.doors.panels[0].mesh.count).toBe(10);
  disposeAircraftObject(root);
});
