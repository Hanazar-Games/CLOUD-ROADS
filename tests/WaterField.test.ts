import { describe, expect, it } from 'vitest';
import { CloudSystem } from '../src/atmosphere/CloudSystem';
import { MeshStandardMaterial, PerspectiveCamera } from 'three';
import { buildFlightHorizon } from '../src/aviation/FlightHorizonData';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { TerrainChunk } from '../src/terrain/TerrainChunk';
import { WaterMaterial } from '../src/terrain/WaterMaterial';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { DEFAULT_OPTIONS, validWorldOptions, WORLD_TRIPS } from '../src/world/WorldOptions';
import { SunSystem } from '../src/atmosphere/SunSystem';

const trip = (seed: string) => new TerrainGenerator(seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) });

describe('shoreline generation', () => {
  it('offers two repeatable trips, keeping dry worlds and other planets dry', () => {
    expect(WORLD_TRIPS.get('CLOUD-LAKE')?.water).toBe('lakes');
    expect(WORLD_TRIPS.get('CLOUD-COAST')?.water).toBe('coast');
    expect(validWorldOptions({ ...DEFAULT_OPTIONS, water: 'invalid' })).toBe(false);
    for (const terrain of ['moon', 'mars'] as const) {
      const planet = new TerrainGenerator('CLOUD-COAST', { ...DEFAULT_OPTIONS, terrain, water: 'coast' });
      expect(planet.generate(-2, -2, 8).water).toBeUndefined();
    }
    expect(new TerrainGenerator('dry').generate(-2, -2, 8).water).toBeUndefined();
    const lake = trip('CLOUD-LAKE'), sea = trip('CLOUD-COAST');
    expect(lake.generate(-2, -2, 16).water).toEqual(trip('CLOUD-LAKE').generate(-2, -2, 16).water);
    expect(lake.generate(-2, -2, 16).water).toBeDefined();
    expect(lake.generate(-4, -2, 16).water).toBeUndefined();
    expect(sea.generate(-4, -2, 16).water).toBeDefined();
    expect(sea.generate(18, 0, 16).water).toBeUndefined();
  });

  it('scales island area monotonically, carries open sea into the flight horizon and preserves transport', () => {
    expect(WORLD_TRIPS.get('CLOUD-OCEAN')?.terrain).toBe('ocean');
    expect(WORLD_TRIPS.get('CLOUD-ISLES')?.terrain).toBe('ocean');
    const options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-OCEAN') };
    const corridor = new RoadCorridor([], options);
    const counts: number[] = [];
    for (const waterCoverage of [20, 50, 80, 100]) {
      const generator = new TerrainGenerator('CLOUD-OCEAN', { ...options, waterCoverage, waterLevel: -7 });
      const field = generator.height.water!;
      expect(field.level).toBe(generator.height.airports[0].elevation - 7);
      let wet = 0;
      for (let x = -16000; x < -4000; x += 200) for (let z = 3000; z < 15000; z += 200)
        if (field.distance(x, z, corridor) < 0) wet++;
      counts.push(wet);
      for (const x of [-1250, 500, 9600, 26000]) {
        const rail = generator.height.metroLine;
        for (const z of [rail.centerZ(x), rail.outerTrackZ(x)]) expect(field.distance(x, z, corridor)).toBeGreaterThanOrEqual(96);
      }
      for (const airport of generator.height.airports) expect(field.distance(airport.x, airport.z, corridor)).toBeGreaterThanOrEqual(96);
      if (waterCoverage !== 100) continue;
      const tile = generator.generate(-30, 24, 8);
      expect(tile.water?.level).toBe(field.level);
      expect(tile.vegetation.length).toBe(0);
      const far = buildFlightHorizon(generator.height, 'ocean', -9000, 6000, 512, 3000);
      for (let i = 1; i < far.positions.length; i += 3) expect(far.positions[i]).toBeCloseTo(field.level - 3, 3);
    }
    expect(counts[0]).toBeLessThan(counts[1]);
    expect(counts[1]).toBeLessThan(counts[2]);
    expect(counts[2]).toBeLessThan(counts[3]);
    expect(counts[3]).toBe(3600);
  });

  it('follows the requested ocean share away from protected transport at the default water level', () => {
    for (const waterCoverage of [10, 25, 50, 70, 90, 95]) {
      const g = new TerrainGenerator('CLOUD-ISLES', { ...DEFAULT_OPTIONS, terrain: 'ocean', waterCoverage });
      let wet = 0;
      for (let x = -30000; x < -10000; x += 200) for (let z = -35000; z < -15000; z += 200) {
        if (g.height.water!.distance(x, z) < 0) wet++;
      }
      expect(Math.abs(wet / 100 - waterCoverage)).toBeLessThan(3);
    }
  });

  it('keeps a thin dry margin for wave run-up and blends wet sand into the dry beach', () => {
    const g = trip('CLOUD-HARBOR');
    const shore = g.generate(0, -1, 64);
    const wet: number[] = [], dry: number[] = [];
    for (let i = 0; i < shore.water!.positions.length; i += 3) {
      const depth = shore.water!.positions[i + 1];
      if (depth > -.05 && depth <= 0) wet.push(shore.colors[i]);
      if (depth > -.75 && depth < -.6) dry.push(shore.colors[i]);
    }
    expect(wet.length).toBeGreaterThan(0);
    expect(dry.length).toBeGreaterThan(0);
    expect(Math.max(...wet)).toBeLessThan(Math.min(...dry) * .7);
  });

  it('honors the water controls on lakes and coasts and rejects invalid values', () => {
    for (const water of ['lakes', 'coast'] as const) {
      const field = (waterLevel: number, waterCoverage: number) =>
        new TerrainGenerator('shore-options', { ...DEFAULT_OPTIONS, water, waterLevel, waterCoverage }).height.water!;
      const low = field(-16, 20), high = field(-2, 80), corridor = new RoadCorridor([]);
      expect(high.level - low.level).toBe(14);
      expect(high.distance(0, -500, corridor)).toBeLessThan(low.distance(0, -500, corridor));
    }
    for (const invalid of [{ waterCoverage: 105 }, { waterCoverage: 0 }, { waterLevel: NaN }, { waterLevel: 5 }])
      expect(validWorldOptions({ ...DEFAULT_OPTIONS, ...invalid })).toBe(false);
  });

  it('curves the bay away from the road and leaves the west railway approach dry', () => {
    const field = trip('CLOUD-COAST').height.water!, corridor = new RoadCorridor([]);
    const edge = (x: number) => {
      for (let z = 128; z >= -400; z -= 2) if (field.distance(x, z, corridor) < 0) return z;
      throw new Error('missing bay');
    };
    expect(edge(-620) - edge(0)).toBeGreaterThan(70);
    for (let x = -1580; x < 180; x += 20) expect(field.distance(x, 138, corridor)).toBeGreaterThanOrEqual(96);
  });

  it('matches wet edges across LOD, with dry ground around the road, rail and airport', () => {
    const generator = trip('CLOUD-COAST'), field = generator.height.water!;
    const left = generator.generate(-1, -2, 8), right = generator.generate(0, -2, 64);
    const edge = (tile: typeof left, x: number) => {
      const values = new Map<number, number>();
      const points = tile.water!.positions;
      for (let i = 0; i < points.length; i += 3) if (points[i] === x) values.set(points[i + 2], points[i + 1]);
      return [...values.entries()].sort(([a], [b]) => a - b);
    };
    expect(edge(left, 256)).toHaveLength(65);
    expect(edge(left, 256)).toEqual(edge(right, 0));
    const p = { x: -350, y: field.level + 3, z: -520, nx: 0, ny: 1, nz: 0, ground: 1 };
    const corridor = new RoadCorridor([{ a: p, b: { ...p, z: -220 } }]);
    expect(field.distance(-350, -420, corridor)).toBeGreaterThan(0);
    expect(field.distance(-450, -420, corridor)).toBeGreaterThan(0);
    expect(field.distance(-200, -420, corridor)).toBeLessThan(0);
    let x = 135;
    while (x > 0 && field.distance(x, -420, corridor) > 0) x--;
    const walker = { x: x - 5, z: -420 };
    expect(field.constrain(walker, x + 2, -420, corridor)).toBe(true);
    expect(walker.x).toBe(x + 2);
    expect(field.constrain(walker, x - 5, -420, corridor)).toBe(false);
    expect(field.distance(-350, 200, corridor)).toBeGreaterThan(0);
    for (const site of generator.height.airports) expect(field.distance(site.x, site.z, corridor)).toBeGreaterThan(0);
    const water = right.water!.positions;
    for (let i = 0; i < water.length; i += 3) {
      if (Math.abs(water[i + 1]) < 1.5) expect(water[i + 1]).toBeCloseTo(field.level - right.positions[i + 1], 4);
    }
    const plants = right.vegetation;
    for (let i = 0; i < plants.length; i += 7) expect(field.distance(plants[i], plants[i + 2] - 512, corridor)).toBeGreaterThan(0);
  });

  it('blends the coast outwards from a roadside service pad without a step at the perimeter', () => {
    const field = trip('CLOUD-COAST').height.water!;
    const pad = { x: -200, z: -420, y: field.level + 7, heading: 0, grade: 0, side: 1, halfWidth: 12, halfLength: 40 };
    const corridor = new RoadCorridor([], DEFAULT_OPTIONS, [{ pads: [pad], elevated: false, access: [], barriers: [] }]);
    const shore = (offset: number) => field.distance(pad.x + pad.halfWidth + offset, pad.z, corridor);
    const height = (offset: number) => field.bed(shore(offset), pad.y);
    expect(height(6)).toBe(pad.y);
    expect(shore(30)).toBeLessThan(0);
    for (let offset = 6; offset < 30; offset++) expect(Math.abs(height(offset) - height(offset + 1))).toBeLessThan(1.5);
  });

  it('reuses and hides water on a pooled tile, rebases waves and freezes the clock when paused', () => {
    const generator = trip('CLOUD-COAST'), water = new WaterMaterial(), surface = new MeshStandardMaterial();
    const chunk = new TerrainChunk(16, surface, water), request = { x: -2, z: -2, cells: 16 as const, key: '-2,-2' };
    const data = generator.generate(-2, -2, 16);
    chunk.apply(request, data, 0, 0);
    const mesh = chunk.mesh.getObjectByName('surface-water')!;
    expect(mesh.visible).toBe(true);
    expect(mesh.position.y).toBe(data.water!.level);
    const sun = new SunSystem(), clouds = new CloudSystem('CLOUD-COAST', sun);
    const camera = new PerspectiveCamera();
    camera.position.set(40, 150, -90);
    clouds.update(.15, camera, { x: 0, z: 0 });
    water.update(.15, sun, 0, 0, 0, 0, clouds, 'lakes');
    const ripple = water.uniforms.swell.value;
    water.update(0, sun, 0, 0, 0, 0, clouds, 'ocean');
    expect(water.uniforms.swell.value).toBeGreaterThan(ripple * 3);
    const calm = water.uniforms.swell.value;
    water.update(0, sun, 1, 1, 0, 0, clouds, 'ocean');
    expect(water.uniforms.swell.value).toBeGreaterThan(calm);
    expect(water.uniforms.field.value).toBe(clouds.texture);
    expect(water.uniforms.cloudPhase.value).toEqual(clouds.material.uniforms.phase.value);
    const phase = water.uniforms.time.value;
    chunk.setOrigin(-1024, 1024);
    camera.position.set(1064, 150, -1114);
    clouds.update(0, camera, { x: -1024, z: 1024 });
    water.update(0, sun, 0, 0, -1024, 1024, clouds, 'coast');
    expect(water.uniforms.cloudPhase.value).toEqual(clouds.material.uniforms.phase.value);
    expect(phase).toBeGreaterThan(0);
    expect(water.uniforms.time.value).toBe(phase);
    expect((chunk.mesh.position.x + water.uniforms.origin.value.x) % 4096).toBe(-512);
    chunk.apply({ ...request, x: 12 }, generator.generate(12, -2, 16), 0, 0);
    expect(mesh.visible).toBe(false);
    chunk.dispose(); surface.dispose(); water.dispose(); clouds.dispose();
  });
});
