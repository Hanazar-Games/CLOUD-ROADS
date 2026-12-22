import { Group, InstancedMesh, Scene } from 'three';
import { expect, it, vi } from 'vitest';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { DEFAULT_OPTIONS, WORLD_TRIPS, validWorldOptions } from '../src/world/WorldOptions';
import { Waterfront } from '../src/world/Waterfront';
import { plantGeometry } from '../src/vegetation/PlantGeometry';
import { VegetationMesh } from '../src/vegetation/VegetationMesh';

const seed = 'CLOUD-OCEAN';
const options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed), shoreCityDensity: 100 };
const road = [-900, -120].map(z => ({ x: 128, z, y: 72, ground: 1, nx: 0, ny: 1, nz: 0 }));
const edges = [{ a: road[0], b: road[1] }];

it('places varied waterfront blocks on dry plots and reserves room for streets, beaches and trees', () => {
  const g = new TerrainGenerator(seed, options), c = new RoadCorridor(edges, options);
  const empty = new TerrainGenerator(seed, { ...options, shoreCityDensity: 0 });
  let count = 0;
  const styles = new Set<string>();
  for (const z of [-1, -2, -3]) {
    const data = g.generate(0, z, 64, edges);
    expect(data.buildings).toEqual(g.generate(0, z, 16, edges).buildings);
    expect(empty.generate(0, z, 16, edges).buildings).toBeUndefined();
    const p = data.vegetation;
    for (const b of data.buildings ?? []) {
      count++; styles.add(b.style);
      expect(Math.abs(b.x - 128)).toBeGreaterThan(b.width / 2 + c.roadHalfWidth + 8);
      for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
        const x = b.x + dx * b.width / 2, y = b.z + dz * b.length / 2;
        expect(g.height.water!.distance(x, y, c)).toBeGreaterThan(10);
        expect(g.height.surface(x, y, c)).toBeGreaterThan(b.base);
      }
      for (let i = 0; i < p.length; i += 7)
        if (Math.abs(p[i] - b.x) < b.width / 2 + 2) expect(Math.abs(p[i+2] + 256 * z - b.z)).toBeGreaterThan(b.length / 2 + 2);
    }
  }
  expect(count).toBeGreaterThan(4);
  expect(styles.size).toBeGreaterThan(1);
  expect(validWorldOptions({ ...options, shoreCityDensity: 110 })).toBe(false);
  expect(new TerrainGenerator(seed).generate(0, -2, 64).buildings).toBeUndefined();
});

it('keeps the harbor foundations around all terrain vertices under the footprint across detail changes', () => {
  const seed = 'CLOUD-HARBOR', g = new TerrainGenerator(seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) });
  const tile = g.generate(0, -6, 64);
  expect(tile.buildings?.length).toBeGreaterThan(0);
  expect(g.generate(0, -6, 16).buildings).toEqual(tile.buildings);
  const p = tile.positions;
  for (const b of tile.buildings!) for (let i = 0; i < p.length; i += 3) {
    if (Math.abs(p[i] - b.x) > b.width / 2 + 2.5 || Math.abs(p[i + 2] - 6 * 256 - b.z) > b.length / 2 + 2.5) continue;
    expect(p[i + 1]).toBeLessThanOrEqual(b.grade);
    expect(p[i + 1]).toBeGreaterThanOrEqual(b.base);
  }
});

it('batches a city tile, blocks solid walls and releases its instances with the tile', () => {
  const city = new Waterfront(), parent = new Group();
  const b = { x: 60, z: -76, base: 3, grade: 4, height: 30, width: 20, length: 22, color: 0xaaaaaa, style: 'tower' as const };
  city.set('0,-1', 0, -1, [b], parent);
  expect(city.count).toBe(1);
  const mesh = parent.children[0] as InstancedMesh;
  expect(mesh.count).toBeGreaterThan(4);
  const dispose = vi.spyOn(mesh, 'dispose');
  const p = { x: 50, z: -76, y: 5 };
  expect(city.constrain(p, 46, -76, .4)).toBe(true);
  expect(p.x).toBeLessThan(50);
  const curb = { x: 48, y: 3.5, z: -76 };
  expect(city.constrain(curb, 46, -76, .4)).toBe(true);
  expect(curb.x).toBeLessThan(47.5);
  expect(city.constrain({ ...p, x: 52, y: 45 }, 46, -76, .4)).toBe(false);
  expect(city.roofHeight(60, -76, 1, 1)).toBeCloseTo(41.15);
  expect(city.roofHeight(60, 1, 2, 70)).toBeGreaterThan(b.grade);
  expect(city.roofHeight(60, 1, 2, 50)).toBe(-Infinity);
  city.remove('0,-1');
  expect(city.roofHeight(60, -76, 1, 1)).toBe(-Infinity);
  expect(city.count).toBe(0);
  expect(parent.children).toHaveLength(0);
  expect(dispose).toHaveBeenCalledOnce();
  city.dispose();
});

it('grows coastal palms near the sand, respects tree density, and simplifies crowns with distance', () => {
  const g = new TerrainGenerator(seed, { ...options, shoreCityDensity: 0 }), c = new RoadCorridor([], options);
  const tile = g.generate(0, -2, 64), p = tile.vegetation;
  let count = 0;
  for (let i = 0; i < p.length; i += 7) if (p[i + 5] === 11) {
    const d = g.height.water!.distance(p[i], p[i + 2] - 512, c);
    expect(d).toBeGreaterThanOrEqual(6); expect(d).toBeLessThan(60); count++;
  }
  expect(count).toBeGreaterThan(4);
  for (const seed of ['CLOUD-LAKE', 'CLOUD-RIVER']) {
    const inland = new TerrainGenerator(seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) }).generate(-1, -2, 64);
    expect(inland.water).toBeDefined();
    expect(inland.vegetation.some((kind, i) => i % 7 === 5 && kind === 11)).toBe(false);
  }
  const scene = new Scene(), plants = new VegetationMesh(scene);
  plants.setChunk('0,0', 0, 0, p); plants.update(0, 0);
  expect(scene.getObjectByName('vegetation-palm')).toBeDefined();
  plants.setViewCenter(3, 0); plants.update(0, 0);
  expect(scene.getObjectByName('vegetation-palm-middle')).toBeDefined();
  plants.setViewCenter(5, 0); plants.update(0, 0);
  expect(scene.getObjectByName('vegetation-palm-distant')).toBeDefined();
  plants.setViewCenter(0, 0);
  plants.configure({ trees: 0 }); plants.update(0, 0);
  expect(scene.getObjectByName('vegetation-palm')).toBeUndefined();
  plants.dispose();
  const faces = (['near','middle','distant'] as const).map(detail => {
    const geometry = plantGeometry('palm', detail);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.max.y).toBeGreaterThan(8);
    expect(geometry.boundingBox!.min.y).toBeCloseTo(0, 5);
    expect(Array.from(geometry.getAttribute('normal').array).every(Number.isFinite)).toBe(true);
    const count = geometry.index!.count / 3; geometry.dispose(); return count;
  });
  expect(faces[0]).toBeGreaterThan(faces[1]);
  expect(faces[1]).toBeGreaterThan(faces[2]);
});
