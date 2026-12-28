import { Matrix4, PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three';
import { expect, it } from 'vitest';

it('keeps road reflectors visible with street lighting disabled and rebases them with the road', () => {
  const start = new RoadGenerator('markers', { sample: () => 0 }).start;
  const segment = new RoadSegment(start, 0, 0, 1200);
  const samples = Array.from({ length: 601 }, (_, i) => segment.sample(i / 600));
  const scene = new Scene(), furniture = new RoadFurniture(scene, 'markers');
  furniture.enabled = false; furniture.update(samples, [], [], 1, 0, 0, true);
  expect(furniture.reflectors.count).toBeGreaterThanOrEqual(200);
  expect(furniture.reflectors.visible).toBe(true);
  const position = furniture.reflectors.position.clone();
  furniture.update(samples, [], [], 1, 1024, -2048, true);
  expect(furniture.reflectors.position.x).toBe(position.x - 1024);
  expect(furniture.reflectors.position.z).toBe(position.z + 2048);
  expect(furniture.reflectors.material.emissiveIntensity).toBe(1);
  expect(furniture.reflectors.material.emissive.getHex()).toBe(0);
  furniture.dispose(); expect(scene.children).toHaveLength(0);
});
import { RoadFurniture } from '../src/road/RoadFurniture';
import { RoadGenerator } from '../src/road/RoadGenerator';
import { RoadSegment } from '../src/road/RoadSegment';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';

it('carries highway railings through the last section before a bridge and up to tunnel portals', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const };
  const segment = new RoadSegment(new RoadGenerator('ends', { sample: () => 0 }, options).start, 0, 0, 100);
  const samples = Array.from({ length: 51 }, (_, i) => segment.sample(i / 50));
  const furniture = new RoadFurniture(new Scene(), 'ends', options);
  const span = { start: samples[10], end: samples[20], samples: samples.slice(10, 21) };
  furniture.update(samples, [span], [], 1, 0, 0, true);
  expect(furniture.rails.count).toBe(80);
  const post = furniture.posts.geometry.getAttribute('position');
  const head = Array.from({ length: post.count }, (_, i) => i).filter(i => post.getY(i) > .3 && post.getY(i) < .45);
  expect(Math.max(...head.map(i => post.getX(i)))).toBeGreaterThan(.55);
  expect(Math.min(...head.map(i => post.getX(i)))).toBeLessThan(-.55);
  expect(furniture.posts.geometry.groups).toHaveLength(0);
  const position = new Matrix4();
  furniture.posts.getMatrixAt(0, position);
  expect(position.elements[13] - Math.abs(position.elements[5]) / 2).toBeLessThanOrEqual(samples[0].position.y - 0.08);
  furniture.update(samples, [], [{ ...span, depth: 2, openStart: false, openEnd: false }], 2, 0, 0, true);
  expect(furniture.rails.count).toBe(80);
  furniture.dispose();
});

it('streams small fixtures around the observer without losing distant lamp locations', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const };
  const start = new RoadGenerator('lod', { sample: () => 0 }, options).start;
  const segment = new RoadSegment(start, 0, 0, 6000);
  const samples = Array.from({ length: 3001 }, (_, i) => segment.sample(i / 3000));
  const furniture = new RoadFurniture(new Scene(), 'lod', options);
  furniture.update(samples, [], [], 1, 0, 0, true);
  const rails = furniture.rails.count, markers = furniture.markers.count, lamps = [...furniture.lampPositions];
  expect(lamps.length).toBeGreaterThan(0);
  furniture.update(samples, [], [], 2, 0, 0, true, [], start.position);
  expect(furniture.rails.count).toBeGreaterThan(0);
  expect(furniture.rails.count).toBeLessThan(rails / 2);
  expect(furniture.markers.count).toBeLessThan(markers / 2);
  expect(furniture.lampPositions).toEqual(lamps);
  const first = new Matrix4(), last = new Matrix4();
  furniture.rails.getMatrixAt(0, first);
  furniture.update(samples, [], [], 3, 0, -4096, true, [], segment.end.position);
  furniture.rails.getMatrixAt(0, last);
  expect(first.elements[14] - last.elements[14]).toBeGreaterThan(3000);
  expect(furniture.lampPositions).toEqual(lamps);
  furniture.dispose();
});

it('places reproducible lamp sections with dark gaps and keeps lights out of tunnels', () => {
  const start = new RoadGenerator('lamps', { sample: () => 200 }).start;
  const segment = new RoadSegment(start, 0, 0, 6000);
  const samples = Array.from({ length: 3001 }, (_, i) => segment.sample(i / 3000));
  const scene = new Scene(), furniture = new RoadFurniture(scene, 'lamps');
  furniture.update(samples, [], [], 1, 0, 0, true);
  expect(furniture.markers.count).toBeGreaterThan(100);
  scene.updateMatrixWorld(true);
  for (const [instance, y] of [[1, 0.4], [2, 0]]) {
    const matrix = new Matrix4(); furniture.markers.getMatrixAt(instance, matrix);
    const point = new Vector3(0, y, 10).applyMatrix4(matrix).add(furniture.markers.position);
    const hit = new Raycaster(point, new Vector3(0, 0, -1)).intersectObject(furniture.markers)[0];
    expect(hit.instanceId).toBe(instance);
  }
  const points = furniture.lampPositions.map(p => ({ ...p }));
  expect(points.length).toBeGreaterThan(10);
  expect(points.length).toBeLessThan(100);
  expect(points.some((p, i) => i > 0 && Math.abs(p.z - points[i - 1].z) > 200)).toBe(true);
  const tunnel = { start: samples[300], end: samples[1200], samples: samples.slice(300, 1201) };
  furniture.update(samples, [tunnel], [], 2, 0, 0, true);
  expect(furniture.lampPositions.every(p => p.z > tunnel.start.position.z || p.z < tunnel.end.position.z)).toBe(true);
  furniture.update(samples, [], [], 3, 0, 0, true);
  expect(furniture.lampPositions).toEqual(points);
  const camera = new PerspectiveCamera();
  camera.position.set(points[0].x, points[0].y - 5, points[0].z);
  furniture.illuminate(camera, 0, [], 0, 0);
  expect(furniture.localLights.every(light => light.intensity === 0)).toBe(true);
  expect(furniture.glow.halos.visible || furniture.glow.pools.visible).toBe(false);
  furniture.illuminate(camera, 1, [], 0, 0);
  expect(furniture.glow.halos.visible && furniture.glow.pools.visible).toBe(true);
  expect(furniture.localLights.some(light => light.intensity > 0)).toBe(true);
  furniture.enabled = false;
  furniture.illuminate(camera, 1, [], 0, 0);
  expect(furniture.localLights.every(light => light.intensity === 0)).toBe(true);
  furniture.illuminate(camera, 0, [{ x: points[0].x, y: points[0].y, z: points[0].z }], 0, 0);
  expect(furniture.localLights.some(light => light.intensity > 0)).toBe(true);
  furniture.dispose();
  expect(scene.children).toHaveLength(0);
});

it('lights both sides of an avenue continuously with bounded fixtures outside the pavement', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'avenue' as const, roadWidth: 12, roadLanes: 4 };
  const start = new RoadGenerator('avenue', { sample: () => 0 }, options).start;
  const segment = new RoadSegment(start, 0, 0, 1200);
  const samples = Array.from({ length: 601 }, (_, i) => segment.sample(i / 600));
  const scene = new Scene(), furniture = new RoadFurniture(scene, 'avenue', options);
  furniture.update(samples, [], [], 1, 0, 0, true);
  expect(furniture.lampPositions).toHaveLength(60);
  const matrix = new Matrix4();
  furniture.poles.getMatrixAt(0, matrix);
  expect(Math.abs(matrix.elements[12])).toBeGreaterThan(6);
  expect(furniture.lampPositions.some(p => p.x < start.position.x)).toBe(true);
  expect(furniture.lampPositions.some(p => p.x > start.position.x)).toBe(true);
  expect(furniture.poles.count).toBeLessThanOrEqual(furniture.poles.instanceMatrix.count);
  furniture.dispose(); expect(scene.children).toHaveLength(0);
});
