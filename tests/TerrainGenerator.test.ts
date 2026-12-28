import { describe, expect, it, vi } from 'vitest';
import { createRng, hashSeed } from '../src/world/WorldSeed';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { createTerrainLayout } from '../src/terrain/TerrainTopology';
import { BiomeSystem } from '../src/biome/BiomeSystem';
import { RoadCorridor } from '../src/road/RoadCorridor';

describe('seeded terrain', () => {
  it.each([8, 16] as const)('shares perimeter vertices and normal samples on %i-cell chunks', cells => {
    const terrain = new TerrainGenerator('DISTANT-GROUND');
    const sample = vi.spyOn(terrain.height, 'sample');
    const data = terrain.generate(-13, 8, cells, [], [], false);
    expect(sample.mock.calls.length).toBeLessThanOrEqual((cells - 1) ** 2 * 5 + 256 * 4 + 4);
    const grid = (cells + 1) ** 2, step = 256 / cells;
    for (let i = grid * 3; i < data.positions.length; i += 3) {
      const x = data.positions[i], z = data.positions[i + 2];
      if (x % step || z % step) continue;
      const j = (z / step * (cells + 1) + x / step) * 3;
      for (const key of ['positions', 'normals', 'colors'] as const)
        expect(data[key].slice(j, j + 3)).toEqual(data[key].slice(i, i + 3));
    }
  });

  it('reuses rail cross sections while sampling adjacent terrain vertices and their normals', () => {
    const line = new TerrainGenerator('CLOUD-ROAD-001').height.metroLine;
    const at = line.stationX(12) + 375, z = line.centerZ(at);
    const datum = vi.spyOn(line, 'datum');
    const samples = [];
    for (let i = 0; i < 32; i++) for (const x of [at - 2, at, at + 2])
      samples.push(line.terrainHeight(x, z + i, 200, 900));
    expect(datum.mock.calls.length).toBeLessThan(12);
    const other = new TerrainGenerator('CLOUD-ROAD-001').height.metroLine;
    for (let i = 0; i < samples.length; i++) {
      const x = at + (i % 3 - 1) * 2;
      expect(samples[i]).toBe(other.terrainHeight(x, z + Math.floor(i / 3), 200, 900));
      other.terrainHeight(x + 1500 + i, z, 200, 900);
    }
  });

  it('skips terrain noise under the flat airport and keeps the approach continuous', () => {
    const height = new HeightFunction('AIRFIELD', 'mixed');
    const natural = vi.spyOn(height, 'naturalSample');
    for (const site of height.airports) {
      const x = site.x + site.terrainOffsetX, z = site.z - 400;
      expect(height.roadTerrain.sample(x, z)).toBe(site.elevation);
      expect(height.roadTerrain.sample(x + site.halfWidth, z)).toBe(site.elevation);
    }
    expect(natural).not.toHaveBeenCalled();
    const site = height.airports[0], edge = site.x + site.terrainOffsetX + site.halfWidth;
    for (const x of [edge, edge + 1200]) {
      expect(Math.abs(height.roadTerrain.sample(x - .001, 200) - height.roadTerrain.sample(x + .001, 200))).toBeLessThan(.1);
    }
    expect(natural).toHaveBeenCalled();
  });

  it('samples the midpoint shared by adjacent high-detail normals just once', () => {
    const terrain = new TerrainGenerator('SHARED-NORMALS', { ...DEFAULT_OPTIONS, shoreCityDensity: 0 });
    const sample = vi.spyOn(terrain.height, 'sample');
    terrain.generate(-2, 3, 64, [], [], false);
    expect(sample.mock.calls.length).toBeLessThanOrEqual(65 * 65 + 2 * 65 * 66);
  });

  it('skips airborne vegetation generation without changing terrain or its collision surface', () => {
    const terrain = new TerrainGenerator('CLOUD-ROAD-001');
    const ground = terrain.generate(0, 0, 16), airborne = terrain.generate(0, 0, 16, [], [], false);
    expect(ground.vegetation.length).toBeGreaterThan(0);
    expect(airborne.vegetation.length).toBe(0);
    for (const key of ['positions', 'normals', 'colors'] as const) expect(airborne[key]).toEqual(ground[key]);
  });
  it('reproduces PRNG streams and separates seeds', () => {
    const stream = (seed: string) => {
      const rng = createRng(hashSeed(seed));
      return Array.from({ length: 100 }, rng);
    };
    expect(stream('CLOUD-ROAD-001')).toEqual(stream('CLOUD-ROAD-001'));
    expect(stream('CLOUD-ROAD-001')).not.toEqual(stream('another-world'));
    expect(stream('CLOUD-ROAD-001').every((n) => n >= 0 && n < 1)).toBe(true);
  });

  it('has repeatable finite heights across a 100 km trip and negative coordinates', () => {
    const a = new HeightFunction('CLOUD-ROAD-001');
    const b = new HeightFunction('CLOUD-ROAD-001');
    const other = new HeightFunction('OTHER');
    let differences = 0;
    for (let distance = -100_000; distance <= 100_000; distance += 137) {
      const height = a.sample(distance, distance * 0.73);
      expect(height).toBe(b.sample(distance, distance * 0.73));
      expect(height).toBeGreaterThan(0);
      expect(height).toBeLessThan(6000);
      if (height !== other.sample(distance, distance * 0.73)) differences++;
    }
    expect(differences).toBeGreaterThan(1000);
  });

  it.each([8, 16, 64] as const)('matches all shared attributes at equal LOD (%i cells)', (cells) => {
    const terrain = new TerrainGenerator('CLOUD-ROAD-001');
    const a = terrain.generate(-1, -2, cells);
    const east = terrain.generate(0, -2, cells);
    const south = terrain.generate(-1, -1, cells);
    for (let i = 0; i <= cells; i++) {
      for (const attr of ['positions', 'normals', 'colors'] as const) {
        const edge = (i * (cells + 1) + cells) * 3;
        const neighbor = i * (cells + 1) * 3;
        if (attr === 'positions') expect(a[attr][edge + 1]).toBe(east[attr][neighbor + 1]);
        else expect(a[attr].slice(edge, edge + 3)).toEqual(east[attr].slice(neighbor, neighbor + 3));
        const bottom = (cells * (cells + 1) + i) * 3;
        const top = i * 3;
        if (attr === 'positions') expect(a[attr][bottom + 1]).toBe(south[attr][top + 1]);
        else expect(a[attr].slice(bottom, bottom + 3)).toEqual(south[attr].slice(top, top + 3));
      }
    }
    expect(Array.from(a.positions).every(Number.isFinite)).toBe(true);
    expect(Array.from(a.normals).every(Number.isFinite)).toBe(true);
    expect(a.positions).toEqual(terrain.generate(-1, -2, cells).positions);
  });

  it.each([[64, 8], [64, 16], [16, 8]] as const)('closes mixed LOD edges (%i / %i) without skirts', (fine, coarse) => {
    const terrain = new TerrainGenerator('CLOUD-ROAD-001');
    const a = terrain.generate(-1, 0, fine);
    const b = terrain.generate(0, 0, coarse);
    for (let z = 0; z <= 256; z += 4) {
      const edge = (data: typeof a, x: number) => {
        for (let i = 0; i < data.positions.length; i += 3) if (data.positions[i] === x && data.positions[i + 2] === z) return i;
        throw new Error('Missing shared edge vertex');
      };
      const ai = edge(a, 256), bi = edge(b, 0);
      expect(a.positions[ai + 1]).toBe(b.positions[bi + 1]);
      expect(a.normals.slice(ai, ai + 3)).toEqual(b.normals.slice(bi, bi + 3));
      expect(a.colors.slice(ai, ai + 3)).toEqual(b.colors.slice(bi, bi + 3));
    }
  });

  it('colors dry road-coupled ground using logical coordinates at every LOD', () => {
    const terrain = new TerrainGenerator('CLOUD-ROAD-001', { ...DEFAULT_OPTIONS, water: 'off' });
    const biomes = new BiomeSystem('CLOUD-ROAD-001');
    const road = [{ a: { x: -128, y: 3200, z: -512, nx: 0, ny: 1, nz: 0, ground: 1 }, b: { x: -128, y: 3200, z: 512, nx: 0, ny: 1, nz: 0, ground: 1 } }];
    const corridor = new RoadCorridor(road);
    const height = (x: number, z: number) => corridor.height(x, z, terrain.height.sample(x, z));
    for (const cells of [8, 16, 64] as const) {
      const data = terrain.generate(-1, 0, cells, road);
      expect(Array.from(data.colors).every((value) => value >= 0 && value <= 1)).toBe(true);
      for (let i = 0; i < data.positions.length; i += 3) {
        const x = data.positions[i] - 256, z = data.positions[i + 2];
        const normalY = 4 / Math.hypot(height(x - 2, z) - height(x + 2, z), 4, height(x, z - 2) - height(x, z + 2));
        const expected = biomes.sample(x, z, height(x, z), normalY).color;
        expect(data.colors.slice(i, i + 3)).toEqual(new Float32Array(expected));
      }
    }
  });

  it.each([8, 16, 64] as const)('uses only common boundary vertices in LOD %i triangle topology', (cells) => {
    const { coordinates, indices } = createTerrainLayout(cells);
    const edges = new Map<string, number>();
    let area = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = Array.from(indices.slice(i, i + 3), (index) => [coordinates[index * 2], coordinates[index * 2 + 1]]);
      const signedArea = ((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1])) / 2;
      expect(signedArea).toBeGreaterThan(0);
      area += signedArea;
      for (let j = 0; j < 3; j++) {
        const a = indices[i + j], b = indices[i + (j + 1) % 3];
        const key = `${Math.min(a, b)},${Math.max(a, b)}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    expect(area).toBe(256 * 256);
    let boundaryEdges = 0;
    for (const [key, count] of edges) {
      expect(count).toBeLessThanOrEqual(2);
      if (count === 1) {
        boundaryEdges++;
        const [a, b] = key.split(',').map(Number);
        expect(Math.hypot(coordinates[a * 2] - coordinates[b * 2], coordinates[a * 2 + 1] - coordinates[b * 2 + 1])).toBe(4);
      }
    }
    expect(boundaryEdges).toBe(256);
  });
});
