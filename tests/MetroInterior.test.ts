import { readFile } from 'node:fs/promises';
import { Group, InstancedMesh, Mesh, MeshStandardMaterial, Raycaster, ShaderLib, Vector3 } from 'three';
import { afterEach, expect, test } from 'vitest';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';
import { MetroCarKit } from '../src/metro/MetroCarKit';
import { carDoors } from '../src/metro/MetroConfig';
import { disposeSurfaceDetail, setSurfaceDetail } from '../src/render/SurfaceDetail';

afterEach(disposeSurfaceDetail);

async function interior(carLength: number, doors: number) {
  const file = await readFile(new URL('../assets/metro/metro-car-kit.glb', import.meta.url));
  const kit = await MetroCarKit.parse(Uint8Array.from(file).buffer);
  const root = new Group(), ends = [-1, 1];
  const { centers, width } = carDoors({ carLength, cars: 1, doors }, 'standard', ends);
  kit.buildCar(root, carLength, centers, width, ends);
  const body = root.getObjectByName('metro-glb-body')!;
  const floor = body.children.find(m => m instanceof Mesh && m.material.name === 'Cabin floor') as Mesh;
  expect(body.children).toHaveLength(9);
  expect(root.getObjectByName('metro-passenger-fittings')!.children.length).toBeLessThanOrEqual(3);
  return { root, centers, width, floor };
}

test('moulded seat centres curve below the edges while retaining the shared seat batch and priority colours', async () => {
  const { root } = await interior(20, 3);
  const seats = root.getObjectByName('metro-moulded-seats') as InstancedMesh;
  expect(seats).toBeInstanceOf(InstancedMesh);
  const shell = new Mesh(seats.geometry, seats.material);
  const surface = (z: number) => new Raycaster(new Vector3(1.09, 2, z), new Vector3(0, -1, 0)).intersectObject(shell)[0].point.y;
  expect(surface(.45) - surface(0)).toBeGreaterThan(.012);
  expect(surface(.45)).toBeCloseTo(surface(-.45));
  expect(new Set(seats.instanceColor!.array).size).toBeGreaterThan(3);
  expect(seats.material).toMatchObject({ vertexColors: true });
  expect(seats.geometry.index!.count / 3).toBeLessThanOrEqual(236);
  expect(seats.geometry.attributes.position.count).toBeLessThan(200);
  disposeAircraftObject(root);
});

test('saloon fill follows the priority seat and floor colours even when surface detail is disabled', async () => {
  const { root, floor } = await interior(20, 3);
  setSurfaceDetail(0);
  for (const mesh of [floor, root.getObjectByName('metro-moulded-seats') as Mesh]) {
    const material = mesh.material as MeshStandardMaterial;
    const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<typeof material.onBeforeCompile>[0];
    material.onBeforeCompile(shader, null!);
    expect(shader.uniforms.surfaceDetail.value).toBe(0);
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance += diffuseColor.rgb');
  }
  disposeAircraftObject(root);
});

test.each([[14, 5], [20, 3], [25, 1]])('keeps the %i m floor level and marks only its %i doorways', async (length, doors) => {
  const { root, centers, width, floor } = await interior(length, doors);
  expect(floor.material).toBeInstanceOf(MeshStandardMaterial);
  expect(floor.material).toMatchObject({ vertexColors: true });
  const sample = (x: number, z: number) => {
    const hits = new Raycaster(new Vector3(x, 2, z), new Vector3(0, -1, 0)).intersectObject(floor);
    expect(hits[0].point.y).toBeCloseTo(1.15);
    const { a, b, c } = hits[0].face!, weights = hits[0].barycoord!;
    const color = floor.geometry.attributes.color;
    return weights.x * color.getX(a) + weights.y * color.getX(b) + weights.z * color.getX(c);
  };
  for (const z of centers) for (const side of [-1, 1]) {
    expect(sample(side * 1.20, z)).toBeGreaterThan(sample(side * .32, z));
    expect(sample(side * 1.20, z + width / 2 + .025)).toBeLessThanOrEqual(sample(side * .32, z));
  }
  if (length === 20) expect(sample(1.1, 3)).toBeLessThan(.65 * sample(.32, 3));
  disposeAircraftObject(root);
});
