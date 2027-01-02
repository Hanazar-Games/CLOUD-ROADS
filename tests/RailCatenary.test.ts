import { Euler, Group, type InstancedMesh, Matrix4, MeshStandardMaterial, Raycaster, Scene, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { railPose } from '../src/metro/RailFrame';
import { MetroWorld } from '../src/metro/MetroWorld';
import { MetroLine } from '../src/metro/MetroLine';
import { readRailGeometry, type RailRoute } from '../src/metro/MetroConfig';
import { addRailCatenary } from '../src/metro/RailCatenary';

function section(line: MetroLine, start: number, end: number, route: RailRoute = 'main', lane = 0) {
  const root = new Group();
  root.position.x = start;
  const count = Math.ceil((end - start) / 4);
  const path = Array.from({ length: count + 1 }, (_, i) => line.track(start + (end - start) * i / count, route, lane));
  addRailCatenary(root, line, route, lane, start, end, path, 100, new MeshStandardMaterial());
  return root;
}

function span(root: Group, name: string, index: number) {
  const mesh = root.getObjectByName(name) as InstancedMesh;
  const m = new Matrix4();
  mesh.getMatrixAt(index < 0 ? mesh.count + index : index, m);
  return [-.5, .5].map(z => new Vector3(0, 0, z).applyMatrix4(m).add(root.position));
}

it('holds the contact wire at the banked collector and joins both wires over a stream cut', () => {
  const line = new MetroLine(), cut = line.airport.platformEnd + 250.25;
  const a = section(line, cut - 50, cut, 'airport'), b = section(line, cut, cut + 50, 'airport');
  const p = line.track(cut, 'airport');
  expect(Math.abs(p.bank)).toBeGreaterThan(.04);
  expect(Math.abs(p.pitch)).toBeGreaterThan(.03);
  const collector = new Vector3(0, 4.32, 0).applyEuler(new Euler(p.pitch, -p.heading, p.bank, 'YXZ')).add(p);
  for (const name of ['rail-overhead-wire', 'rail-catenary-messenger']) {
    const end = span(a, name, -1)[0], start = span(b, name, 0)[1];
    expect(end.distanceTo(start)).toBeLessThan(.02);
    if (name === 'rail-overhead-wire') expect(end.distanceTo(collector)).toBeLessThan(.01);
    else expect(end.y - collector.y).toBeGreaterThan(.35);
  }
});

it.each(['metro', 'freight'] as const)('keeps both %s collector strips in contact on a tight banked curve', kind => {
  const line = new MetroLine({ firstGap: 1800, secondGap: 1800,
    track: readRailGeometry({ radius: 100.1, curve: 120, curveBends: 2, sidingInterval: 0, structure: 'surface', rise: 35 }) });
  const scene = new Scene(), world = new MetroWorld(scene, 0, line, { cars: 1, carLength: 25, doors: 4 }, 'standard', kind);
  const x = line.stationX(8) + 455;
  const train = world.train;
  train.resetAt(x - train.drivingCabOffset);
  world.update({ x: 0, z: 0 }, railPose(line.track(x)));
  scene.updateMatrixWorld(true);
  const car = scene.getObjectByName('metro-train-and-platforms')!.children[train.drivingCabIndex];
  const heads = car.getObjectsByProperty('name', 'metro-roof-pantograph');
  expect(heads).toHaveLength(kind === 'metro' ? 1 : 2);
  for (const [i, head] of heads.entries()) for (const strip of [-.105, .105]) {
    const z = (kind === 'metro' ? 0 : (i ? 3.55 : -3.55)) + strip;
    const point = train.trackAtOffset(train.drivingCabOffset - z);
    const wire = new Vector3(0, 4.32, 0).applyEuler(new Euler(point.pitch, -point.heading, point.bank, 'YXZ')).add(point);
    const position = railPose({ ...point, x: wire.x, z: wire.z, y: wire.y });
    const up = new Vector3(0, 1, 0).transformDirection(car.matrixWorld);
    const ray = new Raycaster(new Vector3(position.x, position.y, position.z).addScaledVector(up, .1), up.negate(), 0, .3);
    const hit = ray.intersectObject(head)[0];
    expect(hit).toBeDefined();
    expect(Math.abs(hit.distance - .126)).toBeLessThan(.008);
  }
  world.dispose();
});

it('sags the messenger between vertical masts with intermediate droppers', () => {
  const line = new MetroLine(), root = section(line, 3, 99);
  const messenger = root.getObjectByName('rail-catenary-messenger') as InstancedMesh;
  const heights = Array.from({ length: messenger.count }, (_, i) => span(root, messenger.name, i)[1].y);
  expect(heights[0] - Math.min(...heights)).toBeGreaterThan(.3);
  expect(Math.min(...heights)).toBeGreaterThan(line.track(3).y + 4.65);
  const poles = root.getObjectByName('rail-catenary-poles') as InstancedMesh;
  expect(poles.count).toBe(8);
  const matrix = new Matrix4();
  for (let i = 0; i < poles.count; i += 4) {
    poles.getMatrixAt(i + 2, matrix);
    expect(new Vector3(0, -.5, 0).applyMatrix4(matrix).y).toBeLessThan(line.track(3).y - .65);
  }
  const fittings = root.getObjectByName('rail-catenary-hangers') as InstancedMesh;
  expect(fittings.count).toBeGreaterThan(10);
  expect(root.children.length).toBeLessThanOrEqual(5);
});

it('uses ceiling hangers in the airport tunnel and curved terminal vault', () => {
  const line = new MetroLine();
  for (const x of [line.airport.tunnelStart + 180, line.openStart - 400]) {
    const root = section(line, x, x + 120);
    expect(root.getObjectByName('rail-catenary-poles')).toBeUndefined();
    expect(root.getObjectByName('rail-catenary-messenger')).toBeUndefined();
    expect(root.getObjectByName('rail-catenary-hangers')).toBeDefined();
    expect(root.getObjectByName('rail-overhead-wire')).toBeDefined();
  }
});

it('uses overhead brackets rather than freestanding poles under station and maintenance roofs', () => {
  const line = new MetroLine(), depot = line.nextDepot(0, 1)!;
  for (const [route, x, lane] of [['main', line.stationX(0), 0], ['airport', line.airport.platformStart + line.bayLength / 2, 2],
    ['depot', depot.center, line.trackCount - 1], ['yard', line.yardSpawn, 0]] as const) {
    const root = section(line, x - 28, x + 28, route, lane);
    expect(root.getObjectByName('rail-catenary-poles'), route).toBeUndefined();
    expect(root.getObjectByName('rail-catenary-hangers'), route).toBeDefined();
  }
});

it.each(['none', 'third'])('does not install overhead equipment for %s supply', supply => {
  const line = new MetroLine({ firstGap: 1300, secondGap: 1350, track: readRailGeometry({ supply }) });
  expect(section(line, 0, 120).children).toHaveLength(0);
});
