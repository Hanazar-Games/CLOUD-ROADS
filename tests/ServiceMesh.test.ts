import { Matrix4, Raycaster, Scene, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { Garage } from '../src/garage/Garage';
import { RAIL_ORIGIN } from '../src/metro/RailFrame';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { RoadGenerator } from '../src/road/RoadGenerator';
import { RoadSegment } from '../src/road/RoadSegment';
import { RoadSpine } from '../src/road/RoadSpine';
import { ServiceMesh } from '../src/service/ServiceMesh';
import type { ServiceArea } from '../src/service/ServicePlanner';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { stationRoads } from '../src/world/StationRoads';
import { DEFAULT_OPTIONS, WORLD_TRIPS } from '../src/world/WorldOptions';

const terrain = { sample: () => 10 };
const sample = new RoadSegment(new RoadGenerator('mesh', terrain).start, 0, 0).sample(0);
const station = (): ServiceArea => {
  const points = Array.from({ length: 16 }, (_, i) => ({
    x: 300 + Math.min(i, 8) * 6, z: 80 + Math.max(i - 8, 0) * 6, y: 30, slopeX: 0, slopeZ: 0, halfWidth: 4,
  }));
  const access = points.slice(1).map((b, i) => ({ a: points[i], b }));
  const barriers = [{ a: { x: 300, y: 30, z: 84 }, b: { x: 320, y: 30, z: 84 } }];
  return { id: -7, stationId: 2, sample: structuredClone(sample), start: 0, end: 12, accessWindows: [],
    ground: { access, barriers, pads: [], elevated: false } };
};

it('grows markings, tint and weather data together for overlapping airport and station render windows', () => {
  const mesh = new ServiceMesh(new Scene(), DEFAULT_OPTIONS, terrain);
  const airport = { ...station(), airport: true, stationId: undefined };
  const points = Array.from({ length: 3601 }, (_, i) => ({ x: i * 4, y: 30, z: 90, halfWidth: 10, slopeX: 0, slopeZ: 0 }));
  airport.ground.access = points.slice(1).map((b, i) => ({ a: points[i], b }));
  const original = mesh.markings.instanceMatrix.count;
  mesh.update([station(), airport], 1, 0, 0);
  const { markings } = mesh;
  expect(markings.count).toBeGreaterThan(original);
  expect(markings.instanceColor?.count).toBe(markings.instanceMatrix.count);
  const mask = markings.geometry.getAttribute('markingExposure');
  expect(mask.count).toBe(markings.instanceMatrix.count);
  expect(mask.getX(markings.count - 1)).toBe(1);
  const matrix = new Matrix4();
  markings.getMatrixAt(0, matrix);
  expect(matrix.determinant()).not.toBe(0);
  mesh.update([station()], 2, 0, 0);
  expect(markings.count).toBeLessThan(original);
  mesh.dispose();
});

it('retains the pavement when the ocean route streams the next 96 m without changing its station approaches', () => {
  const seed = 'CLOUD-OCEAN', options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) };
  const height = new HeightFunction(seed, options.terrain, options.roadType, options);
  const road = new RoadSpine(height.mainRoad), mesh = new ServiceMesh(new Scene(), options, height);
  const z = RAIL_ORIGIN.z - height.metroLine.stationAt(2).x;
  const update = (at: number, version: number) => {
    while (!road.update(at, 32)) { /* stream */ }
    const corridor = RoadCorridor.fromSamples(road.samples, [], options);
    const sites = stationRoads(height, road.samples, [], corridor, at);
    expect(sites.length).toBeGreaterThan(0);
    const active = new RoadCorridor(corridor.edges, options, sites.map(s => s.ground));
    mesh.update(sites, version, 0, 0, true, active);
  };
  update(z, 1);
  const pavement = mesh.pavement.geometry;
  update(z - 96, 2);
  expect(mesh.pavement.geometry.uuid).toBe(pavement.uuid);
  mesh.dispose();
});

it('reuses regenerated station roads without uploading geometry, clearing details or skipping origin and visibility updates', () => {
  const mesh = new ServiceMesh(new Scene(), DEFAULT_OPTIONS, terrain);
  const area = station();
  delete area.stationId;
  area.ground.pads = [{ x: 900, y: 30, z: 100, heading: 0, grade: 0, side: 1, halfWidth: 82, halfLength: 112 }];
  mesh.update([area, station()], 1, 0, 0);
  const pavement = mesh.pavement.geometry, decks = mesh.decks.geometry, uploads = mesh.markings.instanceMatrix.version;
  const details = vi.spyOn(mesh.chargerDetails, 'clear');
  for (let version = 2; version <= 5; version++) mesh.update([area, station()], version, 5120, -5120, false);
  expect(mesh.pavement.geometry).toBe(pavement);
  expect(mesh.decks.geometry).toBe(decks);
  expect(mesh.markings.instanceMatrix.version).toBe(uploads);
  expect(details).not.toHaveBeenCalled();
  expect(mesh.pavement.position.x).toBe(sample.position.x - 5120);
  expect(mesh.lights.position.z).toBe(sample.position.z + 5120);
  expect(mesh.landscaping.visible).toBe(false);
  mesh.update([], 6, 0, 0);
  expect(mesh.pavement.visible).toBe(false);
  expect(mesh.lampPositions).toHaveLength(0);
  mesh.dispose();
});

it('supports elevated station ramps with flared pier heads and leaves the travel lanes clear', () => {
  const scene = new Scene(), mesh = new ServiceMesh(scene, DEFAULT_OPTIONS, terrain);
  const area = station();
  area.ground.elevated = true;
  mesh.update([area], 1, 0, 0);
  scene.updateMatrixWorld(true);
  const ray = new Raycaster(new Vector3(), new Vector3(0, 1, 0));
  for (const [x, z] of [[324, 82.4], [345.6, 104]]) {
    ray.ray.origin.set(x, 15, z);
    const underside = ray.intersectObjects([mesh.decks, mesh.structures])[0].point.y;
    expect(underside).toBeLessThan(27.9);
    expect(underside).toBeGreaterThan(26);
    ray.ray.origin.y = 30.05;
    expect(ray.intersectObjects([mesh.decks, mesh.structures])).toHaveLength(0);
  }
  mesh.dispose();
});

it('tilts both bridge bearings with the grade and bank of the station ramp', () => {
  const scene = new Scene(), mesh = new ServiceMesh(scene, DEFAULT_OPTIONS, terrain);
  const area = station();
  area.ground.elevated = true;
  for (const { a, b } of area.ground.access) for (const p of [a, b]) {
    p.slopeX = .1;
    p.slopeZ = -.04;
    p.y = 30 + .1 * (p.x - 324) - .04 * (p.z - 80);
  }
  mesh.update([area], 1, 0, 0);
  scene.updateMatrixWorld(true);
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  for (const dx of [-.25, .25]) for (const dz of [-2.4, 2.4]) {
    ray.ray.origin.set(324 + dx, 32, 80 + dz);
    expect(ray.intersectObject(mesh.structures)[0].point.y).toBeCloseTo(30 + .1 * dx - .04 * dz - 1.42, 3);
  }
  mesh.dispose();
});

it('keeps pier and arrow spacing independent of the sampling density of a tight station turn', () => {
  const mesh = new ServiceMesh(new Scene(), DEFAULT_OPTIONS, terrain);
  const radius = 180 / Math.PI;
  for (const steps of [30, 120]) {
    const area = station();
    const curve = Array.from({ length: steps + 1 }, (_, i) => {
      const t = Math.PI / 2 * i / steps;
      return { x: radius * Math.sin(t), z: radius * Math.cos(t), y: 30, direction: 1, slopeX: 0, slopeZ: 0 };
    });
    area.ground.elevated = true;
    area.ground.access = curve.slice(1).map((b, i) => ({ a: curve[i], b }));
    area.ground.barriers = [];
    mesh.update([area], steps, 0, 0);
    const matrix = new Matrix4(), piers: number[] = [], arrows: number[] = [];
    for (const batch of [mesh.structures, mesh.markings]) for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, matrix);
      const p = new Vector3().setFromMatrixPosition(matrix).add(batch.position);
      const d = radius * Math.atan2(p.x, p.z);
      if (batch === mesh.structures && matrix.elements[5] > 10) piers.push(d);
      if (batch === mesh.markings && Math.abs(new Vector3().setFromMatrixColumn(matrix, 0).length() - .18) < .001
        && new Vector3().setFromMatrixColumn(matrix, 2).length() > 3.9) arrows.push(d);
    }
    expect(piers.map(Math.round)).toEqual([24, 48, 72]);
    expect(arrows.map(Math.round)).toEqual([18, 54]);
  }
  mesh.dispose();
});

it('rechecks blocked and open service columns only when the corridor version changes', () => {
  const mesh = new ServiceMesh(new Scene(), DEFAULT_OPTIONS, terrain);
  let blocked = true;
  const below = vi.fn((p: { x: number }) => blocked && p.x === 324);
  const corridor = new RoadCorridor([], DEFAULT_OPTIONS, [], below);
  const update = (version: number) => mesh.update([station()], version, 0, 0, true, corridor);
  update(1);
  expect(mesh.structures.count).toBe(2);
  const pavement = mesh.pavement.geometry;
  below.mockClear();
  update(2);
  expect(mesh.pavement.geometry).toBe(pavement);
  expect(below).toHaveBeenCalledTimes(2);
  blocked = false;
  update(2);
  expect(below).toHaveBeenCalledTimes(2);
  expect(mesh.structures.count).toBe(2);
  update(3);
  expect(mesh.structures.count).toBe(4);
  blocked = true;
  update(4);
  expect(mesh.structures.count).toBe(2);
  mesh.dispose();
});

it('invalidates station ribbons for changed joints, widths, slopes, junctions, signs and barriers', () => {
  const mesh = new ServiceMesh(new Scene(), DEFAULT_OPTIONS, terrain);
  let version = 1;
  for (const change of [
    (s: ServiceArea) => { const e = s.ground.access[8]; e.a = { ...e.a }; },
    (s: ServiceArea) => { s.ground.access[8].a.halfWidth = 6; },
    (s: ServiceArea) => { s.ground.access[8].a.slopeZ = .1; },
    (s: ServiceArea) => { s.ground.access[4].a.junction = true; },
    (s: ServiceArea) => { s.ground.access[5].a.direction = 1; },
    (s: ServiceArea) => { s.ground.barriers[0].b.y++; },
  ]) {
    mesh.update([station()], version++, 0, 0);
    const changed = station(), previous = mesh.pavement.geometry;
    change(changed);
    mesh.update([changed], version++, 0, 0);
    expect(mesh.pavement.geometry).not.toBe(previous);
  }
  mesh.dispose();
});

it('detects replacement arrays even when garage and service ground objects are reused', () => {
  const mesh = new ServiceMesh(new Scene(), DEFAULT_OPTIONS, terrain), area = station();
  delete area.stationId;
  const garage = new Garage('mesh', { x: 400, y: 10, z: 300 });
  area.garages = [garage];
  area.ground.pads = [{ x: 900, y: 30, z: 100, heading: 0, grade: 0, side: 1, halfWidth: 82, halfLength: 112 }];
  let version = 1;
  mesh.update([area], version++, 0, 0);
  for (const change of [
    () => { area.ground.access = []; },
    () => { area.ground.barriers = []; },
    () => { garage.ground.access = station().ground.access; },
    () => { area.ground.pads = [{ ...area.ground.pads[0], x: 1200 }]; },
    () => { area.facility = 'mall'; },
    () => { area.ground.crossover = { kind: 'under', access: station().ground.access, barriers: [], supports: [], deck: 30, roof: 35 }; },
    () => { area.ground.crossover!.roof = 39; },
  ]) {
    const previous = mesh.pavement.geometry;
    change();
    mesh.update([area], version++, 0, 0);
    expect(mesh.pavement.geometry).not.toBe(previous);
  }
  mesh.dispose();
});
