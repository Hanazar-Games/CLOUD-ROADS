import { readFile } from 'node:fs/promises';
import { Group, Matrix4, Raycaster, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';
import { MetroCarKit, metroCarProfiles } from '../src/metro/MetroCarKit';
import { carDoors, METRO_MODELS, METRO_NOSE_DEPTH, type MetroModelId } from '../src/metro/MetroConfig';

const load = async (name: string) => Uint8Array.from(await readFile(new URL(`../assets/metro/${name}.glb`, import.meta.url))).buffer;
const body = load('metro-car-kit');

async function carriage(model: MetroModelId) {
  const cab = model === 'vintage' || model === 'express' ? await load(model + '-cab') : undefined;
  const kit = await MetroCarKit.parse(await body, model, cab);
  const root = new Group();
  const { centers, width } = carDoors({ carLength: 20, cars: 2, doors: 2 }, model, [-1]);
  const { doors } = kit.buildCar(root, 20, centers, width, [-1]);
  root.updateMatrixWorld(true);
  const shell = root.children.filter(node => /^metro-(glb-|nose-|door-bank)/.test(node.name));
  const ray = new Raycaster(new Vector3(), new Vector3());
  const hit = (x: number, y: number, z: number, dx: number, dz: number) => {
    ray.ray.origin.set(x, y, z);
    ray.ray.direction.set(dx, 0, dz).normalize();
    return ray.intersectObjects(shell)[0]?.distance ?? Infinity;
  };
  return { root, hit, doors };
}

test.each(Object.keys(METRO_MODELS) as MetroModelId[])('%s seals the window bays and both ends without closing the gangway', async model => {
  const { root, hit, doors: { centers, halfWidth } } = await carriage(model);
  const start = centers[0] + halfWidth, length = centers[1] - halfWidth - start;
  const panes = Math.ceil(length / (model === 'steel' ? 1.62 : model === 'vista' ? 3.8 : 2.9));
  for (let i = 1; i < panes; i++) {
    const pillar = start + length * i / panes;
    for (const offset of [-.061, -.023, .06, .16])
      expect(hit(1.2, 2.37, pillar + offset, 1, 0)).toBeLessThan(.3);
  }
  const seam = -10 + METRO_NOSE_DEPTH[model];
  for (const y of [1.81, 2.43, 3.025]) expect(hit(1.13, y, seam + .1, 1, -.55)).toBeLessThan(.52);
  expect(hit(0, 1.88, seam + .15, 0, -1)).toBeLessThan(3);
  expect(hit(0, 2.37, 9.5, 0, 1)).toBe(Infinity);
  expect(hit(0, 3.14, 9.5, 0, 1)).toBeLessThan(.55);
  expect(hit(.87, 2.37, 9.5, 0, 1)).toBeLessThan(.55);
  const { wallTop } = metroCarProfiles[model];
  expect(hit(1.19, wallTop + .015, 0, 1, 0)).toBeLessThan(.3);
  disposeAircraftObject(root);
});

test('door seals travel with the moving leaves and cover seams on both sides when closed', async () => {
  const { root, hit, doors } = await carriage('standard');
  const matrix = new Matrix4();
  for (const open of [false, true]) {
    for (const { mesh, x, y, width, height, depth } of doors.panels) {
      matrix.makeScale(width, height, depth);
      for (const [i, center] of doors.centers.entries()) for (const sign of [-1, 1]) {
        mesh.setMatrixAt(i * 2 + Number(sign > 0), matrix.setPosition(x, y, center + sign * doors.halfWidth * (open ? 1.5 : .5)));
      }
      mesh.computeBoundingSphere();
    }
    for (const side of [-1, 1]) for (const z of doors.centers) {
      for (const y of [1.37, 2.33, 2.9705, 3.02]) for (const offset of [-.78, -.28, 0, .28, .78]) {
        const distance = hit(side * 1.22, y, z + offset, side, 0);
        if (open && side < 0) expect(distance).toBe(Infinity);
        else expect(distance).toBeLessThan(.3);
      }
    }
  }
  disposeAircraftObject(root);
});

test.each(['vintage', 'express'] as const)('%s encloses the cab footwell and the seam under the curved roof', async model => {
  const { root } = await carriage(model);
  const seam = -10 + METRO_NOSE_DEPTH[model];
  const ray = new Raycaster(new Vector3(0, 2.52, seam + .53));
  for (const [x, y] of [[0, -30], [20, -23], [-20, -23], [34, 2], [-34, 2], [35, 17], [-35, 17]]) {
    ray.ray.direction.set(x / 14, y / 12, -1).normalize();
    expect(ray.intersectObject(root)[0]?.distance ?? Infinity, `direction ${x} ${y}`).toBeLessThan(3);
  }
  disposeAircraftObject(root);
});
