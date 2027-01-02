import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { Box3, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Raycaster, Vector3 } from 'three';
import { MetroCarKit } from '../src/metro/MetroCarKit';
import { cabPartitionDepth, carDoors } from '../src/metro/MetroConfig';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';

test.each([14, 24])('fits detailed passenger fittings into a %i m car and batches repeated interior parts', async length => {
  const file = await readFile(new URL('../assets/metro/metro-car-kit.glb', import.meta.url));
  const kit = await MetroCarKit.parse(Uint8Array.from(file).buffer);
  const root = new Group(), { centers, width } = carDoors({ carLength: length, cars: 1, doors: 5 });
  const details = kit.buildCar(root, length, centers, width, [-1, 1]);
  const trucks = root.getObjectsByProperty('name', 'rail-bogie');
  expect(trucks).toHaveLength(2);
  for (const truck of trucks) {
    expect(details.wheelsets.filter(wheel => wheel.parent === truck)).toHaveLength(2);
    expect(truck.children.length).toBeLessThanOrEqual(5);
    expect(new Box3().setFromObject(truck).max.x).toBeLessThan(1.39);
  }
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
  expect(root.getObjectsByProperty('name', 'metro-cab-partition')).toHaveLength(2);
  const indicators = root.getObjectByName('metro-door-lights')!;
  expect(indicators.children).toHaveLength(1);
  root.updateMatrixWorld(true);
  const lampAt = (offset: number) => new Raycaster(new Vector3(-2, 3.2, centers[0] + offset), new Vector3(1, 0, 0), 0, .6)
    .intersectObject(indicators).length > 0;
  expect(lampAt(0)).toBe(true);
  expect(lampAt(.09)).toBe(false);
  const lights = root.getObjectByName('metro-saloon-lighting')!;
  const positions = (lights.children.find(m => m instanceof Mesh && m.material.emissiveIntensity > 1) as Mesh).geometry.attributes.position;
  const zs = Array.from({ length: positions.count }, (_, i) => positions.getZ(i)).sort((a, b) => a - b);
  expect(zs.some((z, i) => i > 0 && z - zs[i - 1] > .7)).toBe(true);
  disposeAircraftObject(root);
});

test('wheel treads span both rail heads, with inboard flanges and an axle reaching both bearings', async () => {
  const file = await readFile(new URL('../assets/metro/metro-car-kit.glb', import.meta.url));
  const kit = await MetroCarKit.parse(Uint8Array.from(file).buffer);
  const root = new Group(), { centers, width } = carDoors({ carLength: 20, cars: 1, doors: 3 });
  const build = () => kit.buildCar(root, 20, centers, width, []).wheelsets;
  const wheels = build(), wheel = wheels[0];
  expect([...wheels, ...build()].every(mesh => mesh.geometry === wheel.geometry)).toBe(true);
  root.updateMatrixWorld();
  const ray = new Raycaster(new Vector3(0, -1, wheel.getWorldPosition(new Vector3()).z), new Vector3(0, 1, 0));
  const bottom = (x: number) => {
    ray.ray.origin.x = x;
    return ray.intersectObject(wheel)[0]?.point.y;
  };
  for (const side of [-1, 1]) {
    for (const offset of [-.035, 0, .035]) expect(bottom((.7175 + offset) * side)).toBeCloseTo(0, 3);
    const flange = bottom(.66 * side);
    expect(flange).toBeLessThan(-.015);
    expect(flange).toBeGreaterThan(-.04);
    for (const x of [0, .48, 1.12]) {
      const axle = bottom(x * side);
      expect(axle).toBeLessThan(.38);
      expect(axle).toBeGreaterThan(.28);
    }
  }
  kit.beginFormation();
  expect(build()[0].geometry).not.toBe(wheel.geometry);
  disposeAircraftObject(root);
});

test('uses independent body, stripe and roof colors on the detailed carriage', async () => {
  const file = await readFile(new URL('../assets/metro/metro-car-kit.glb', import.meta.url));
  const kit = await MetroCarKit.parse(Uint8Array.from(file).buffer);
  const root = new Group(), { centers, width } = carDoors({ carLength: 20, cars: 1, doors: 3 });
  const details = kit.buildCar(root, 20, centers, width, [-1, 1], { color: '#da532b', bodyColor: '#4467af', roofColor: '#c3bf46', stripeStyle: 'double' });
  const seating = root.getObjectByName('metro-moulded-seats') as InstancedMesh;
  expect(seating).toBeInstanceOf(InstancedMesh);
  expect(seating.count).toBeGreaterThan(12);
  expect(seating.instanceColor).not.toBeNull();
  seating.geometry.computeBoundingBox();
  const transform = new Matrix4();
  for (let i = 0; i < seating.count; i++) {
    seating.getMatrixAt(i, transform);
    const seat = seating.geometry.boundingBox!.clone().applyMatrix4(transform);
    expect(Math.max(Math.abs(seat.min.z), Math.abs(seat.max.z))).toBeLessThan(10 - cabPartitionDepth('standard'));
    expect(Math.min(Math.abs(seat.min.x), Math.abs(seat.max.x))).toBeGreaterThan(.8);
    for (const z of centers) expect(seat.max.z < z - width / 2 || seat.min.z > z + width / 2).toBe(true);
  }
  const colors = new Set<number>();
  root.traverse(node => {
    if (node instanceof Mesh && node.material instanceof MeshStandardMaterial) colors.add(node.material.color.getHex());
  });
  expect(colors).toContain(0xda532b);
  expect(colors).toContain(0x4467af);
  expect(colors).toContain(0xc3bf46);
  expect((details.doors.panels[0].mesh.material as MeshStandardMaterial).color.getHex()).toBe(0x4467af);
  const stripes = details.doors.panels.filter(panel => panel.mesh.name.startsWith('metro-door-stripe-'));
  expect(stripes).toHaveLength(2);
  for (const panel of stripes) {
    expect(panel.mesh.count).toBe(centers.length * 2);
    expect((panel.mesh.material as MeshStandardMaterial).color.getHex()).toBe(0xda532b);
    expect(panel.depth).toBeLessThan(width / 2);
  }
  disposeAircraftObject(root);
});
