import { BoxGeometry, Group, Mesh } from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';
import * as models from '../src/aviation/model-utils.js';
import { stationHall } from '../src/metro/StationHall';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { DEFAULT_OPTIONS, WORLD_TRIPS } from '../src/world/WorldOptions';

afterEach(() => vi.restoreAllMocks());

test('coastal halls reuse static box shapes and sample each exact merged bend position once per station', () => {
  const seed = 'CLOUD-OCEAN';
  const line = new TerrainGenerator(seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) }).height.metroLine;
  const seen = new Set<BoxGeometry>(), positions = new Set<number>(), samples: number[] = [];
  const batch = models.batchMeshes, platformBend = line.platformBend.bind(line);
  let vertices = 0;
  vi.spyOn(line, 'platformBend').mockImplementation(station => {
    const bend = platformBend(station)!;
    return x => { if (vertices) samples.push(x); return bend(x); };
  });
  vi.spyOn(models, 'batchMeshes').mockImplementation((group: Group) => {
    const boxes = (group.children as Mesh<BoxGeometry>[]).map(mesh => mesh.geometry);
    const unique = new Set(boxes);
    expect(boxes.some(box => seen.has(box))).toBe(false);
    unique.forEach(box => seen.add(box));
    if (group.name.startsWith('station-cab-')) {
      expect(unique.size).toBe(boxes.length);
      return batch(group);
    }
    const shapes = new Set(boxes.map(box => JSON.stringify(box.parameters)));
    expect(boxes.length).toBeGreaterThan(1000);
    expect(unique.size).toBe(shapes.size);
    const merged = batch(group);
    for (const mesh of group.children as Mesh[]) {
      const points = mesh.geometry.attributes.position;
      vertices += points.count;
      for (let i = 0; i < points.count; i++) positions.add(points.getX(i));
    }
    return merged;
  });
  for (const id of [4, 5, 6, 7]) {
    vertices = samples.length = 0;
    positions.clear();
    const root = new Group();
    stationHall(root, line, line.stationAt(id), () => undefined, 120);
    expect(vertices).toBeGreaterThan(30000);
    expect(samples).toEqual([...positions]);
    expect(samples.length).toBeLessThan(vertices / 5);
    root.traverse(mesh => {
      if (mesh instanceof Mesh && mesh.geometry instanceof BoxGeometry) expect(seen.has(mesh.geometry)).toBe(false);
    });
    disposeAircraftObject(root);
  }
});
