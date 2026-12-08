import { readFile } from 'node:fs/promises';
import { expect, test, vi } from 'vitest';
import { Box3, Matrix4, type InstancedMesh, type Mesh } from 'three';
import { MetroStationKit } from '../src/metro/MetroStationKit';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';

async function loadKit(): Promise<MetroStationKit> {
  const file = await readFile(new URL('../assets/metro/station-kit.glb', import.meta.url));
  expect(file.length).toBeLessThan(100_000);
  return MetroStationKit.parse(Uint8Array.from(file).buffer);
}

test.each([102, 220, 420])('fits sourced platform details to a %i m station while keeping its exit clear', async length => {
  const kit = await loadKit(), root = kit.build(length, 4.8, true, 0);
  const floor = root.getObjectByName('metro-platform-floor')!;
  const bounds = new Box3().setFromObject(floor);
  expect(bounds.min.x).toBeCloseTo(-length / 2, 2);
  expect(bounds.max.x).toBeCloseTo(length / 2, 2);
  expect(bounds.min.z).toBeCloseTo(-2.4, 2);
  expect(bounds.max.z).toBeCloseTo(2.4, 2);
  expect(bounds.max.y).toBeCloseTo(0, 3);
  const benches = root.getObjectByName('metro-bench-seat') as InstancedMesh;
  expect(benches.count).toBeGreaterThan(0);
  const matrix = new Matrix4();
  for (let index = 0; index < benches.count; index++) {
    benches.getMatrixAt(index, matrix);
    expect(matrix.elements[12] < -6 || matrix.elements[12] > 38).toBe(true);
    expect(Math.abs(matrix.elements[12]) + 1).toBeLessThan(length / 2);
  }
  disposeAircraftObject(root);
  kit.dispose();
});

test('unloading one station does not dispose resources used by another station or by the source kit', async () => {
  const kit = await loadKit(), first = kit.build(102, 4.8, false, 0), second = kit.build(102, 4.8, false, 1);
  const mesh = second.getObjectByName('metro-platform-floor') as Mesh;
  const dispose = vi.spyOn(mesh.geometry, 'dispose');
  disposeAircraftObject(first);
  expect(dispose).not.toHaveBeenCalled();
  const third = kit.build(102, 4.8, true, 2);
  expect(new Box3().setFromObject(third).isEmpty()).toBe(false);
  disposeAircraftObject(second); disposeAircraftObject(third); kit.dispose();
});
