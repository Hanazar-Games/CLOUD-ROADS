import { readFile } from 'node:fs/promises';
import { expect, test, vi } from 'vitest';
import { Box3, Matrix4, type InstancedMesh, type Mesh, type MeshStandardMaterial } from 'three';
import { MetroStationKit, platformSupports } from '../src/metro/MetroStationKit';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';

async function loadKit(): Promise<MetroStationKit> {
  const file = await readFile(new URL('../assets/metro/station-kit.glb', import.meta.url));
  expect(file.length).toBeLessThan(100_000);
  return MetroStationKit.parse(Uint8Array.from(file).buffer);
}

test.each([102, 134, 220, 420])('fits sourced platform details to a %i m station while keeping its exit clear', async length => {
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
    expect(Math.abs(matrix.elements[12])).toBeGreaterThan(35);
    expect(Math.abs(matrix.elements[12]) + 1).toBeLessThan(length / 2);
    for (const post of platformSupports(length)) {
      expect(Math.abs(post)).toBeGreaterThan(3.5);
      expect(Math.abs(post - matrix.elements[12])).toBeGreaterThan(3);
    }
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

test('the platform floor, edge, tactile strip, studs and seats follow the same bend', async () => {
  const kit = await loadKit(), bend = (x: number) => -x * x / 1800;
  const root = kit.build(260, 4.8, false, 4, bend);
  for (const name of ['platform-floor', 'platform-edge', 'platform-tactile']) {
    const mesh = root.getObjectByName('metro-' + name) as Mesh;
    const bounds = new Box3().setFromObject(mesh);
    expect(bounds.max.z - bounds.min.z).toBeGreaterThan(9);
    expect(mesh.geometry.attributes.position.count).toBeGreaterThan(80);
  }
  const matrix = new Matrix4();
  for (const [name, offset] of [['bench-seat', -1.72], ['tactile-studs', 1.94]] as const) {
    const mesh = root.getObjectByName('metro-' + name) as InstancedMesh;
    mesh.getMatrixAt(0, matrix);
    expect(matrix.elements[14]).toBeCloseTo(offset + bend(matrix.elements[12]), 4);
  }
  disposeAircraftObject(root);
  kit.dispose();
});

test('batches outdoor windbreaks along curved, sloping platforms without casting opaque shadows', async () => {
  const kit = await loadKit(), bend = (x: number) => -x * x / 1800, rise = (x: number) => .025 * x;
  const root = kit.build(260, 4.8, false, 4, bend, undefined, rise);
  const screens = root.getObjectsByProperty('name', 'metro-platform-windbreak') as Mesh[];
  expect(screens).toHaveLength(1);
  const screen = screens[0], points = screen.geometry.attributes.position;
  expect(screen.castShadow || screen.receiveShadow).toBe(false);
  expect(screen.material).toMatchObject({ transparent: true, depthWrite: false, opacity: .23 });
  expect(points.count).toBe((root.getObjectByName('metro-bench-seat') as InstancedMesh).count * 24);
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i);
    expect(Math.abs(points.getZ(i) - bend(x) + 2.36)).toBeCloseTo(.0125, 4);
    expect(Math.abs(points.getY(i) - rise(x) - 1.43)).toBeCloseTo(.825, 4);
  }
  disposeAircraftObject(root);
  kit.dispose();
});

test('underground cladding, seating and flooring stay legible without changing outdoor materials', async () => {
  const kit = await loadKit(), tunnel = kit.build(102, 4.8, true, 0), open = kit.build(102, 4.8, false, 0);
  expect(tunnel.getObjectByName('metro-platform-windbreak')).toBeUndefined();
  for (const name of ['wall-panel', 'bench-seat', 'platform-floor']) {
    const indoor = (tunnel.getObjectByName('metro-' + name) as Mesh).material as MeshStandardMaterial;
    expect(indoor.emissive.getHex()).not.toBe(0);
    if (name === 'wall-panel') continue;
    const outdoor = (open.getObjectByName('metro-' + name) as Mesh).material as MeshStandardMaterial;
    expect(outdoor.emissive.getHex()).toBe(0);
  }
  disposeAircraftObject(tunnel);
  disposeAircraftObject(open);
  kit.dispose();
});
