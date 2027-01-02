import { readFile } from 'node:fs/promises';
import { expect, test, vi } from 'vitest';
import { Box3, Matrix4, Object3D, Scene, Vector3, type InstancedMesh, type Mesh, type MeshStandardMaterial } from 'three';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';
import { MetroWorld } from '../src/metro/MetroWorld';
import { MetroLine } from '../src/metro/MetroLine';
import { railPose } from '../src/metro/RailFrame';
import { placeRailVehicle } from '../src/metro/TrainPose';
import { carDoors, readRailGeometry, serviceLayout, DEFAULT_METRO_SETTINGS } from '../src/metro/MetroConfig';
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

test('holds the full curved platform, furniture and edge lighting level when a longer train arrives', async () => {
  const { terrain, roadType } = DEFAULT_OPTIONS;
  const line = new HeightFunction('CLOUD-ROAD-001', terrain, roadType, DEFAULT_OPTIONS,
    { firstGap: 1200, secondGap: 1200, track: readRailGeometry({ structure: 'surface' }) }).metroLine;
  const world = new MetroWorld(new Scene(), 0, line, { cars: 25, carLength: 25, doors: 4 });
  world['stationKit'] = await loadKit();
  const station = line.stationAt(8), floor = line.platform(station).y;
  const root = world['createStation'](station);
  try {
    root.updateMatrixWorld(true);
    const platforms = root.getObjectsByProperty('name', 'metro-station-details');
    expect(platforms).toHaveLength(2);
    for (const deck of platforms) {
      const bounds = new Box3().setFromObject(deck.getObjectByName('metro-platform-floor')!);
      expect(bounds.max.x - bounds.min.x).toBeCloseTo(644.2, 2);
      expect(bounds.max.z - bounds.min.z).toBeGreaterThan(10);
      expect(bounds.max.y).toBeCloseTo(floor, 2);
      expect(bounds.max.y - bounds.min.y).toBeLessThan(.041);
      for (const name of ['metro-bench-seat', 'metro-tactile-studs', 'metro-platform-edge-lights']) {
        const mesh = deck.getObjectByName(name) as InstancedMesh;
        expect(mesh.count).toBeGreaterThan(20);
        const matrix = new Matrix4();
        mesh.getMatrixAt(0, matrix);
        const y = matrix.elements[13];
        for (let i = 1; i < mesh.count; i++) {
          mesh.getMatrixAt(i, matrix);
          if (matrix.elements[13] !== y) throw new Error(name + ' tilts at index ' + i);
        }
        expect(matrix.elements[12]).toBeGreaterThan(300);
      }
    }
  } finally { disposeAircraftObject(root); world.dispose(); }
});

test('aligns the boarding marks with the actual doors on both sides of a curved station', () => {
  const { terrain, roadType } = DEFAULT_OPTIONS, consist = { cars: 9, carLength: 23, doors: 4 };
  const layout = serviceLayout({ ...DEFAULT_METRO_SETTINGS, consist,
    layout: { firstGap: 1400, secondGap: 1400, track: readRailGeometry({ structure: 'surface' }) } });
  const line = new HeightFunction('CLOUD-ROAD-001', terrain, roadType, DEFAULT_OPTIONS, layout).metroLine;
  const world = new MetroWorld(new Scene(), 0, line, consist, 'express'), station = line.stationAt(8);
  const root = world['createStation'](station);
  try {
    expect(world.train.x).toBe(line.stationX(0));
    const marks = root.getObjectsByProperty('name', 'metro-boarding-marks') as InstancedMesh[];
    expect(marks).toHaveLength(2);
    const body = new Object3D(), matrix = new Matrix4();
    for (const [lane, mesh] of marks.entries()) {
      world.train.lane = lane;
      world.train.resetAt(station.x);
      expect(mesh.count).toBe(consist.cars * consist.doors);
      let index = 0;
      for (let car = 0; car < consist.cars; car++) {
        placeRailVehicle(body, world.train, world.train.carFrame(car).body);
        body.updateMatrix();
        const { centers, width } = carDoors(consist, 'express', car === 0 ? [1] : car === consist.cars - 1 ? [-1] : []);
        for (const z of centers) {
          const door = new Vector3(lane ? 1.555 : -1.555, 1.1395, z).applyMatrix4(body.matrix);
          mesh.getMatrixAt(index++, matrix);
          mesh.geometry.computeBoundingBox();
          expect(mesh.geometry.boundingBox!.getSize(new Vector3()).x * matrix.elements[0]).toBeCloseTo(width, 2);
          expect(station.x + matrix.elements[12]).toBeCloseTo(door.x, 3);
          expect(matrix.elements[13] + mesh.position.y).toBeCloseTo(line.platform(station).y + .02, 2);
        }
      }
    }
  } finally { disposeAircraftObject(root); world.dispose(); }
});

test('refreshes boarding marks after a cab change without rebuilding the station', () => {
  const scene = new Scene(), line = new MetroLine(), world = new MetroWorld(scene, 0, line);
  world.update({ x: 0, z: 0 }, railPose(line.track(line.stationX(0))));
  const root = scene.getObjectByName('metro-station-0')!;
  const door = () => {
    const mesh = root.getObjectByName('metro-boarding-marks') as InstancedMesh, matrix = new Matrix4();
    mesh.getMatrixAt(world.train.consist.doors - 1, matrix);
    return matrix.elements[12];
  };
  const x = door();
  world.setModel('express');
  expect(scene.getObjectByName('metro-station-0')!.uuid).toBe(root.uuid);
  expect(door()).not.toBeCloseTo(x, 2);
  world.setService('freight', world.train.consist, world.freight, 'simple');
  expect(scene.getObjectByName('metro-boarding-marks')).toBeUndefined();
  world.dispose();
});

test('batches outdoor windbreaks along level curved platforms without casting opaque shadows', async () => {
  const kit = await loadKit(), bend = (x: number) => -x * x / 1800;
  const root = kit.build(260, 4.8, false, 4, bend);
  const screens = root.getObjectsByProperty('name', 'metro-platform-windbreak') as Mesh[];
  expect(screens).toHaveLength(1);
  const screen = screens[0], points = screen.geometry.attributes.position;
  expect(screen.castShadow || screen.receiveShadow).toBe(false);
  expect(screen.material).toMatchObject({ transparent: true, depthWrite: false, opacity: .23 });
  expect(points.count).toBe((root.getObjectByName('metro-bench-seat') as InstancedMesh).count * 24);
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i);
    expect(Math.abs(points.getZ(i) - bend(x) + 2.2)).toBeCloseTo(.0125, 4);
    expect(Math.abs(points.getY(i) - 1.43)).toBeCloseTo(.825, 4);
  }
  disposeAircraftObject(root);
  kit.dispose();
});

test('underground cladding, seating and flooring stay legible without changing outdoor materials', async () => {
  const kit = await loadKit(), tunnel = kit.build(102, 4.8, true, 0), open = kit.build(102, 4.8, false, 0);
  expect(tunnel.getObjectByName('metro-platform-windbreak')).toBeUndefined();
  const panel = new Box3().setFromObject(tunnel.getObjectByName('metro-wall-panel')!);
  expect(panel.max.z).toBeGreaterThan(-2.4 + .11);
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
