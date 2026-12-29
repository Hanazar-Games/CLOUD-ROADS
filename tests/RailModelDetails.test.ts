import { railLocal, railPose } from '../src/metro/RailFrame';
import { expect, test, vi } from 'vitest';
import { Box3, Matrix4, Mesh, Raycaster, Scene, Vector3, type InstancedMesh } from 'three';
import { MetroWorld } from '../src/metro/MetroWorld';
import { MetroLine } from '../src/metro/MetroLine';
import { DEFAULT_METRO_CONSIST, DEFAULT_RAIL_FREIGHT, RAIL_CARGO_TYPES, readRailFreight, readRailGeometry } from '../src/metro/MetroConfig';
import { createLocomotiveModel, createStagedMetroCar, createWagonModel } from '../src/metro/RailVehicleModel';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';

test.each(RAIL_CARGO_TYPES)('%s has a distinct reinforced body at both levels of detail', kind => {
  for (const detail of [true, false]) {
    const base = createWagonModel(kind, 10, 65, detail), variant = createWagonModel(kind, 10, 65, detail, false, true);
    const bounds = new Box3().setFromObject(variant);
    expect(Math.max(Math.abs(bounds.min.x), Math.abs(bounds.max.x))).toBeLessThan(1.6);
    expect(Math.max(Math.abs(bounds.min.z), Math.abs(bounds.max.z))).toBeLessThan(5.4);
    expect(bounds.max.y).toBeLessThan(4.1);
    const vertices = (root: typeof base) => {
      let count = 0;
      root.traverse(node => { if (node instanceof Mesh) count += node.geometry.getAttribute('position').count; });
      return count;
    };
    expect(vertices(variant)).not.toBe(vertices(base));
    disposeAircraftObject(variant);
    disposeAircraftObject(base);
  }
});

test.each([10, 18])('%d m tank ladders clear the vessel and lead to an exposed hatch', length => {
  for (const reinforced of [false, true]) {
    const wagon = createWagonModel('tank', length, 35, true, false, reinforced);
    wagon.updateMatrixWorld(true);
    const roof = (x: number) => new Raycaster(new Vector3(x, 4, .15), new Vector3(0, -1, 0)).intersectObject(wagon)[0].point.y;
    for (const side of [-1, 1]) {
      for (const y of [1.975, 2.26, 2.545]) {
        const rung = new Raycaster(new Vector3(side * 2, y, 0), new Vector3(-side, 0, 0)).intersectObject(wagon)[0].point;
        expect(Math.hypot(rung.x, rung.y - 2.21)).toBeGreaterThan(1.22);
      }
      const entry = new Raycaster(new Vector3(side * 2, 3.77, 0), new Vector3(-side, 0, 0), 0, 1.55);
      expect(entry.intersectObject(wagon)).toHaveLength(0);
      const deck = roof(side * .56);
      expect(deck).toBeGreaterThan(3.4);
      expect(roof(0) - deck).toBeGreaterThan(.1);
    }
    expect(wagon.children.filter(child => child instanceof Mesh)).toHaveLength(3);
    disposeAircraftObject(wagon);
  }
});

test('alternating wagon variants use distinct templates and follow the original cargo order when reversed', () => {
  const freight = readRailFreight({ ...DEFAULT_RAIL_FREIGHT, wagonStyle: 'alternating' })!;
  expect(freight.wagonStyle).toBe('alternating');
  expect(readRailFreight({ ...freight, wagonStyle: 'unknown' })).toBeUndefined();
  const scene = new Scene(), line = new MetroLine(), world = new MetroWorld(scene, 0, line, DEFAULT_METRO_CONSIST, 'standard', 'freight', freight);
  world.stepTraffic(.05);
  world.update({ x: 0, z: 0 }, railPose(line.track(world.train.x)));
  for (const name of ['metro-train-and-platforms', 'metro-npc-train']) {
    const wagons = scene.getObjectByName(name)!.children.filter(v => v.name.startsWith('rail-freight-wagon'));
    if (name === 'metro-npc-train') wagons.reverse();
    expect(wagons.map(w => w.children[0].name)).toEqual(['rail-cargo-containers', 'rail-cargo-containers-reinforced', 'rail-cargo-containers', 'rail-cargo-containers-reinforced']);
  }
  world.dispose();
});

test('freight brake plumbing and end fittings fit the coupling clearance and stay out of distant LOD', () => {
  const wagon = createWagonModel('containers', 10, 35), distant = createWagonModel('containers', 10, 35, false);
  const fittings = wagon.getObjectByName('rail-freight-fittings');
  expect(fittings).toBeDefined();
  expect(fittings!.children.length).toBeLessThanOrEqual(4);
  const bounds = new Box3().setFromObject(fittings!);
  expect(bounds.max.z).toBeLessThan(5.4);
  expect(bounds.min.z).toBeGreaterThan(-5.4);
  expect(bounds.min.y).toBeGreaterThan(.08);
  expect(distant.getObjectByName('rail-freight-fittings')).toBeUndefined();
  const locomotive = createLocomotiveModel('summit', 18, 'overhead', undefined, true, true);
  expect(locomotive.root.getObjectByName('rail-freight-fittings')).toBeDefined();
  expect(locomotive.wheelsets).toHaveLength(6);
  expect(locomotive.root.getObjectsByProperty('name', 'rail-bogie')).toHaveLength(2);
  expect(locomotive.wheelsets.every(axle => axle.parent?.name === 'rail-bogie')).toBe(true);
  for (const object of [wagon, distant, locomotive.root]) disposeAircraftObject(object);
});

test.each(['standard', 'express', 'coastal', 'intercity'] as const)('parked %s trains share the drivable nose with opaque distant glazing', model => {
  const car = createStagedMetroCar(model, DEFAULT_METRO_CONSIST, 1, true);
  expect(car.getObjectByName(`metro-nose-${model}`)).toBeDefined();
  const glass = car.getObjectByName('metro-nose-glazing');
  expect(glass).toBeDefined();
  expect((glass!.children[0] as Mesh).material).toMatchObject({ transparent: false, depthWrite: true });
  expect(new Box3().setFromObject(car).max.z).toBeCloseTo(DEFAULT_METRO_CONSIST.carLength / 2, 0);
  disposeAircraftObject(car);
});

test('long car trucks and coupling follow the rails through a tight curve', () => {
  const line = new MetroLine({ firstGap: 1800, secondGap: 1800, track: readRailGeometry({ structure: 'surface', radius: 100.1, curve: 120, curveBends: 6, sidingInterval: 0 }) });
  const scene = new Scene(), world = new MetroWorld(scene, 0, line, { carLength: 24, cars: 2, doors: 5 }, 'intercity');
  const start = line.stationX(8) + 340, middle = start + (line.stationX(9) - 340 - start) / 12;
  world.train.resetAt(middle);
  world.update({ x: 0, z: 0 }, railPose(line.track(middle)));
  scene.updateMatrixWorld(true);
  const car = scene.getObjectByName('metro-car-1')!;
  const point = new Vector3(0, 0, 24 * .31).applyMatrix4(car.matrixWorld);
  const rail = railPose(world.train.trackAtOffset(world.train.carOffset(0) - 24 * .31));
  expect(Math.hypot(point.x - rail.x, point.z - rail.z)).toBeLessThan(.02);
  const trucks = car.getObjectsByProperty('name', 'rail-bogie');
  expect(trucks).toHaveLength(2);
  for (const truck of trucks) {
    for (const distance of [-.8, .8]) {
      const axle = new Vector3(0, 0, distance).applyMatrix4(truck.matrixWorld);
      const local = railLocal(axle.x, axle.z), track = line.track(local.x);
      expect(Math.hypot(track.z - local.z, track.y - axle.y)).toBeLessThan(.009);
    }
  }
  const mesh = (scene.getObjectsByProperty('name', 'metro-tracks').find(chunk =>
    chunk.position.x <= middle && chunk.userData.railEnd >= middle)!).getObjectByName('rail-detailed-profile') as InstancedMesh;
  let error = 0;
  const left = new Matrix4(), right = new Matrix4();
  for (let i = 0; i < mesh.count; i += 2) {
    mesh.getMatrixAt(i, left); mesh.getMatrixAt(i + 1, right);
    const p = new Vector3().setFromMatrixPosition(left).lerp(new Vector3().setFromMatrixPosition(right), .5);
    const actual = line.track(mesh.parent!.position.x + p.x);
    error = Math.max(error, Math.hypot(p.y - actual.y, p.z - actual.z));
  }
  expect(error).toBeLessThan(.008);
  const joint = scene.getObjectByName('metro-coupler')!;
  expect(joint.getWorldPosition(new Vector3()).distanceTo(new Vector3(0, 0, -12).applyMatrix4(car.matrixWorld))).toBeLessThan(.55);
  world.dispose();
});

test('the 2010 cab desk and sun visor stay inside the sloped windshield', () => {
  const line = new MetroLine(), scene = new Scene();
  const world = new MetroWorld(scene, 0, line, { carLength: 18, cars: 1, doors: 3 }, 'standard');
  world.update({ x: 0, z: 0 }, railPose(line.track(world.train.x)));
  const car = scene.getObjectByName('metro-car-1')!;
  const desks = car.getObjectsByProperty('name', 'metro-cab-interior').map(node => new Box3().setFromObject(node.clone()));
  expect(desks).toHaveLength(2);
  for (const bounds of desks) expect(Math.max(Math.abs(bounds.min.z), Math.abs(bounds.max.z))).toBeLessThan(8.6);
  world.dispose();
});

test('siding catenary masts stay clear of the neighboring main line', () => {
  const line = new MetroLine({ firstGap: 2600, secondGap: 2600, track: readRailGeometry({ structure: 'surface', sidingOffset: 20 }) });
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const branch = line.branchBetween(0)!;
  world.update({ x: 0, z: 0 }, railPose(line.track((branch.start + branch.end) / 2)));
  const masts = scene.getObjectsByProperty('name', 'rail-catenary-poles').filter(mesh => mesh.parent?.name === 'rail-siding-branch') as InstancedMesh[];
  expect(masts.length).toBeGreaterThan(0);
  const matrix = new Matrix4(), point = new Vector3();
  for (const mast of masts) for (let i = 0; i < mast.count; i += 4) {
    mast.getMatrixAt(i, matrix);
    point.setFromMatrixPosition(matrix);
    const x = point.x + mast.parent!.position.x;
    for (let lane = 0; lane < line.trackCount; lane++) expect(Math.abs(point.z - line.centerZ(x, 'main', lane))).toBeGreaterThan(2.14);
  }
  world.dispose();
});

test('airport fasteners render only near the observer and adjacent tracks', () => {
  const scene = new Scene(), line = new MetroLine(), world = new MetroWorld(scene, 0, line);
  const point = line.track(line.airport.platformEnd - 28, 'airport', 0);
  world.update({ x: 0, z: 0 }, { ...railPose(point), y: point.y + 2.5 });
  const fasteners = scene.getObjectsByProperty('name', 'rail-track-fasteners').filter(mesh => mesh.parent?.name.startsWith('airport-rail-'));
  const visible = fasteners.filter(mesh => mesh.visible);
  expect(fasteners.length).toBeGreaterThan(20);
  expect(visible.length).toBeGreaterThan(0);
  expect(visible.length).toBeLessThanOrEqual(6);
  world.dispose();
});

test('distant tracks retain aligned rails while detailed profiles follow the observer', () => {
  const scene = new Scene(), line = new MetroLine(), world = new MetroWorld(scene, 0, line);
  const x = line.airport.platformEnd - 28;
  const update = (lane: number) => {
    const point = line.track(x, 'airport', lane);
    world.update({ x: 0, z: 0 }, { ...railPose(point), y: point.y + 2.5 });
  };
  update(0);
  const profiles = scene.getObjectsByProperty('name', 'rail-detailed-profile') as InstancedMesh[];
  expect(profiles.length).toBeGreaterThan(20);
  const { position, color } = profiles[0].geometry.attributes;
  const shade = (low: number, high: number) => {
    const indices = Array.from({ length: position.count }, (_, i) => i)
      .filter(i => position.getY(i) >= low && position.getY(i) <= high);
    return Math.max(...indices.map(i => color.getY(i)));
  };
  expect(shade(-.002, 0)).toBeGreaterThan(shade(-.14, -.05));
  expect(profiles[0].material).toMatchObject({ vertexColors: true });
  expect(new Set(Array.from({ length: position.count }, (_, i) => position.getY(i))).size).toBeGreaterThan(6);
  expect(profiles.filter(mesh => mesh.visible).length).toBeGreaterThan(0);
  expect(profiles.filter(mesh => mesh.visible).length).toBeLessThan(profiles.length / 3);
  const firstTrack = profiles.find(mesh => mesh.visible && mesh.parent?.name === 'airport-rail-1')!.parent!;
  const lookup = vi.spyOn(firstTrack, 'getObjectByName');
  update(0);
  expect(lookup).not.toHaveBeenCalled();
  lookup.mockRestore();
  expect(scene.getObjectByName('rail-yard-tracks')!.getObjectByName('rail-track-sleepers')!.visible).toBe(false);
  const outer = profiles.filter(mesh => mesh.parent?.name === 'airport-rail-10');
  expect(outer.every(mesh => !mesh.visible)).toBe(true);
  let released = 0;
  for (const near of profiles) {
    const far = near.parent!.getObjectByName('rail-distant-profile') as InstancedMesh;
    expect(far.visible).toBe(!near.visible);
    expect(far.count).toBe(near.count);
    expect(far.instanceMatrix.array).toEqual(near.instanceMatrix.array);
    expect(far.boundingSphere).not.toBeNull();
    expect(far.geometry.index!.count).toBeLessThan(near.geometry.attributes.position.count / 3);
    near.geometry.addEventListener('dispose', () => released++);
    far.geometry.addEventListener('dispose', () => released++);
  }
  update(9);
  expect(outer.some(mesh => mesh.visible)).toBe(true);
  const main = line.track(x);
  world.update({ x: 0, z: 0 }, { ...railPose(main), y: main.y + 2.5 });
  expect(profiles.some(mesh => mesh.visible && mesh.parent?.name === 'metro-tracks')).toBe(true);
  world.dispose();
  expect(released).toBe(profiles.length * 2);
});

test('freight wheelsets animate independently on cloned wagons', () => {
  const scene = new Scene(), line = new MetroLine();
  const world = new MetroWorld(scene, 0, line, DEFAULT_METRO_CONSIST, 'standard', 'freight', { ...DEFAULT_RAIL_FREIGHT, wagons: 3 });
  const update = () => world.update({ x: 0, z: 0 }, railPose(line.track(world.train.x)));
  update();
  const first = scene.getObjectByName('rail-freight-wagon-1')!.getObjectsByProperty('name', 'rail-wheelset');
  const second = scene.getObjectByName('rail-freight-wagon-2')!.getObjectsByProperty('name', 'rail-wheelset');
  expect(first).toHaveLength(4);
  expect(second).toHaveLength(4);
  expect(first[0]).not.toBe(second[0]);
  expect(first[0].parent?.name).toBe('rail-bogie');
  expect(first[0].parent).not.toBe(second[0].parent);
  const rotation = first[0].rotation.x;
  world.train.setNotch(8);
  for (let frame = 0; frame < 120; frame++) world.train.step(1 / 60);
  update();
  expect(first[0].rotation.x).not.toBe(rotation);
  expect(first[0].rotation.x).toBe(second[0].rotation.x);
  world.dispose();
});

test('generated rails have a full rail profile and near track fasteners', () => {
  const scene = new Scene(), line = new MetroLine(), world = new MetroWorld(scene, 0, line);
  world.update({ x: 0, z: 0 }, railPose(line.track(world.train.x)));
  const rail = scene.getObjectByName('metro-tracks')!.children[2] as InstancedMesh;
  rail.geometry.computeBoundingBox();
  const bounds = rail.geometry.boundingBox!;
  expect(bounds.max.y).toBeCloseTo(0);
  expect(bounds.min.y).toBeLessThan(-.14);
  expect(bounds.max.x - bounds.min.x).toBeGreaterThan(.12);
  expect(scene.getObjectByName('rail-track-fasteners')).toBeDefined();
  world.dispose();
});
