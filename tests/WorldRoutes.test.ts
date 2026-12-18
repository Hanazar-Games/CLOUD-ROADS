import { expect, test, vi } from 'vitest';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { BiomeSystem } from '../src/biome/BiomeSystem';
import { RoadSpine } from '../src/road/RoadSpine';
import { TunnelDetector } from '../src/tunnel/TunnelDetector';
import { junctionLead, junctionTail } from '../src/road/JunctionSchedule';
import { DEFAULT_OPTIONS, validWorldOptions, WORLD_TRIPS } from '../src/world/WorldOptions';
import { readRailGeometry } from '../src/metro/MetroConfig';

test('the alpine valley follows the turn around the airport without a buried mountainside', () => {
  for (const roadType of ['mountain', 'highway'] as const) {
    const options = { ...DEFAULT_OPTIONS, roadType };
    const terrain = new HeightFunction('CLOUD-ROAD-001', 'alpine', roadType, options);
    const road = new RoadSpine(terrain.seed, terrain.roadTerrain, options);
    let start = road.generator.start, depth = 0;
    while (start.distance < 10500) {
      const { x, y, z } = start.position;
      if (start.distance > 5000) depth = Math.max(depth, terrain.sample(x, z) - y);
      start = road.generator.next(start).end;
    }
    expect(depth).toBeLessThan(150);
    for (const z of [-5600, -3000, -800]) {
      expect(Math.abs(terrain.naturalSample(1800, z) - terrain.naturalSample(1800.001, z))).toBeLessThan(.1);
    }
  }
});

test('trip settings are valid and the straight and northbound modes keep the north axis', () => {
  for (const preset of WORLD_TRIPS.values()) expect(validWorldOptions({ ...DEFAULT_OPTIONS, ...preset })).toBe(true);
  for (const options of [{ ...DEFAULT_OPTIONS, eastbound: false }, { ...DEFAULT_OPTIONS, routeStyle: 0 as const }]) {
    const terrain = new HeightFunction('NORTH', options.terrain, options.roadType, options);
    const road = new RoadSpine(terrain.seed, terrain.roadTerrain, options);
    expect(road.coordinate(14500, -12600)).toBe(-12600);
    let p = road.generator.start;
    while (p.distance < 14000) p = road.generator.next(p).end;
    expect(p.position.z).toBeLessThan(-10000);
    if (!options.routeStyle) expect(p.position.x).toBe(128);
  }
});

test('a highway reaches an open interchange site in the first 60 km of the alpine route', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const };
  const terrain = new HeightFunction('CLOUD-ROAD-001', 'alpine', 'highway', options);
  const road = new RoadSpine(terrain.seed, terrain.roadTerrain, options);
  const tunnels = new TunnelDetector(terrain, options);
  for (const target of [20000, 40000, 60000]) {
    const start = target - junctionLead(options), end = target + junctionTail(options);
    while (!road.advanceToDistance(end + 200)) { /* stream */ }
    const spans = tunnels.detect(road.samples, []);
    if (spans.some(s => s.start.distance < end && s.end.distance > start)) continue;
    const site = road.samples.find(s => s.distance >= target)!;
    expect(site.grade).toBeCloseTo(0);
    expect(site.curvature).toBeCloseTo(0);
    return;
  }
  throw new Error('All interchange sites are buried');
});

test('a long bridge cannot carry a bend into an interchange or back toward the railway', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const, terrain: 'mixed' as const, routeStyle: 2 as const,
    highwayRadius: 2000, maxGrade: .4, roadSwing: 2000, roadPeriod: 3000, terrainRelief: 1.75,
    landmarkMin: 50000, landmarkMax: 50000 };
  const terrain = new HeightFunction('LANDMARK-054', options.terrain, options.roadType, options);
  const road = new RoadSpine(terrain.seed, terrain.roadTerrain, options);
  let p = road.generator.start, bridges = 0;
  while (p.distance < 120000) {
    const s = road.generator.next(p);
    if (s.start.structure?.landmark && !s.start.structureStep) bridges++;
    if (p.position.x > 8400) expect(p.position.z).toBeLessThan(-1000);
    expect(road.coordinate(s.end.position.x, s.end.position.z)).toBeLessThanOrEqual(road.coordinate(p.position.x, p.position.z));
    expect(Math.abs(s.sample(.5).curvature)).toBeLessThanOrEqual(1 / options.highwayRadius + 1e-9);
    p = s.end;
  }
  expect(bridges).toBeGreaterThan(0);
});

test('the garage road clears the airport and goes east independently of the railway', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const, highwayRadius: 600 };
  const make = (curve: number, roadSwing: number) => {
    const config = { ...options, roadSwing };
    const terrain = new HeightFunction('GARAGE-EAST', config.terrain, config.roadType, config,
      { firstGap: 800, secondGap: 900, track: readRailGeometry({ curve, corridor: 'roadside', roadOffset: curve }) });
    const road = new RoadSpine(terrain.seed, terrain.roadTerrain, config);
    const points = [];
    let start = road.generator.start;
    while (start.distance < 55000) {
      const segment = road.generator.next(start);
      const p = segment.sample(.5);
      if (p.position.x >= 3400 && p.position.x <= 8000) expect(p.position.z).toBeLessThan(-4500);
      expect(Math.abs(p.curvature)).toBeLessThanOrEqual(1 / 600 + 1e-9);
      expect(Math.abs(p.grade)).toBeLessThanOrEqual(options.maxGrade + 1e-9);
      points.push(segment.end.position);
      start = segment.end;
    }
    expect(points[0].z).toBeLessThan(128);
    expect(start.position.x).toBeGreaterThan(40000);
    const q = road.coordinate(start.position.x, start.position.z);
    const copy = road.fork();
    for (let i = 0; i < 1500 && !copy.update(q, 8); i++) { /* stream */ }
    expect(copy.nearest(start.position.x, start.position.z)?.distance).toBeCloseTo(start.distance, 3);
    return points;
  };
  const points = make(0, 1600);
  expect(make(120, 1600)).toEqual(points);
  expect(make(0, 0)).not.toEqual(points);
});

test('mixed worlds blend terrain, surface colors and vegetation across shared tile edges', () => {
  const options = { ...DEFAULT_OPTIONS, terrain: 'mixed' as const, regionSize: 3000 };
  expect(validWorldOptions(options)).toBe(true);
  const gen = new TerrainGenerator('PATCHWORK', options);
  const biomes = new BiomeSystem('PATCHWORK', 'mixed', options.regionSize);
  const types = new Set<string>();
  for (let i = -40; i < 40; i++) {
    const x = i * options.regionSize, z = -7 * options.regionSize;
    const y = gen.height.sample(x, z);
    const biome = biomes.sample(x, z, y, 1);
    types.add(biome.kind);
    expect(Object.values(biome.weights).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(Math.abs(y - gen.height.sample(x + .001, z))).toBeLessThan(.1);
  }
  expect(types.size).toBeGreaterThanOrEqual(4);
  const a = gen.generate(30, -38, 64), b = gen.generate(31, -38, 64);
  for (let row = 0; row <= 64; row++) {
    const i = (row * 65 + 64) * 3, j = row * 65 * 3;
    expect(a.positions[i + 1]).toBe(b.positions[j + 1]);
    expect(a.colors.slice(i, i + 3)).toEqual(b.colors.slice(j, j + 3));
  }
  expect(new TerrainGenerator('PATCHWORK', options).generate(30, -38, 64)).toEqual(a);
  expect(new TerrainGenerator('PATCHWORK', { ...options, regionSize: 6500 }).generate(30, -38, 64).positions).not.toEqual(a.positions);
});

test('overlapping regions share the same base mountain range sample', () => {
  const terrain = new HeightFunction('PATCHWORK', 'mixed');
  const ridged = vi.spyOn(terrain.noise, 'ridged');
  for (let i = 0; i < 20; i++) terrain.naturalSample(i * 2500, 2500);
  expect(ridged.mock.calls.filter(([, , octaves]) => octaves === 4)).toHaveLength(20);
});

test('switchbacks return to the valley before running along high ridges', () => {
  const seed = 'CLOUD-RIDGE', options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) };
  const terrain = new HeightFunction(seed, options.terrain, options.roadType, options);
  const road = new RoadSpine(seed, terrain.roadTerrain, options);
  let p = road.generator.start, peak = 0, bends = 0;
  while (p.distance < 90000) {
    const { x, y, z } = p.position;
    peak = Math.max(peak, terrain.sample(x, z) - y);
    const segment = road.generator.next(p);
    if (segment.kind === 'hairpin') bends++;
    p = segment.end;
  }
  expect(peak).toBeLessThan(550);
  expect(bends).toBeGreaterThan(30);
});

test('garage road offset changes the eastbound route after clearing the airport', () => {
  const run = (roadNorth: number) => {
    const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const, roadNorth, roadSwing: 0 };
    const terrain = new HeightFunction('OFFSET', options.terrain, options.roadType, options);
    const road = new RoadSpine(terrain.seed, terrain.roadTerrain, options);
    let p = road.generator.start;
    const approach = [];
    while (p.distance < 52000) {
      if (p.position.x < 8000) approach.push(p.position);
      p = road.generator.next(p).end;
    }
    expect(p.position.x).toBeGreaterThan(42000);
    expect(Math.abs(p.position.z + roadNorth)).toBeLessThan(300);
    return approach;
  };
  expect(run(6000)).toEqual(run(2400));
});

test('closely spaced cross streets allow the main road to steer between level sites', () => {
  const options = { ...DEFAULT_OPTIONS, terrain: 'mixed' as const, roadNorth: 2400, roadSwing: 0, crossroads: true, crossroadInterval: 1000 };
  const terrain = new HeightFunction('CROSS33', options.terrain, options.roadType, options);
  const road = new RoadSpine(terrain.seed, terrain.roadTerrain, options);
  let p = road.generator.start, level = 0;
  while (p.distance < 50000) {
    const s = road.generator.next(p);
    if (p.distance > 12000 && p.distance % 1000 < 96 && s.start.junction) {
      expect(s.sample(.5).curvature).toBe(0);
      expect(p.grade).toBeCloseTo(0);
      level++;
    }
    p = s.end;
  }
  expect(level).toBeGreaterThan(30);
  expect(Math.abs(p.position.z + options.roadNorth)).toBeLessThan(250);
});

test.each(['CLOUD-MOSAIC', 'CLOUD-OASIS'])('%s crosses mixed terrain without sustained deep cuts', seed => {
  const options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) };
  const terrain = new HeightFunction(seed, options.terrain, options.roadType, options);
  const raw = new HeightFunction(seed, options.terrain, options.roadType, { ...options, valleyWidth: 0 });
  const road = new RoadSpine(seed, terrain.roadTerrain, options);
  let p = road.generator.start, deep = 0, total = 0, peak = 0;
  while (p.distance < 60000) {
    const { x, y, z } = p.position;
    const depth = terrain.sample(x, z) - y;
    if (depth > 11) deep++;
    peak = Math.max(peak, depth);
    total++;
    p = road.generator.next(p).end;
  }
  expect(deep / total).toBeLessThan(.32);
  expect(peak).toBeLessThan(250);
  expect(terrain.naturalSample(22000, -22000)).toBe(raw.naturalSample(22000, -22000));
  expect(terrain.naturalSample(5200, -5800)).not.toBe(raw.naturalSample(5200, -5800));
});

test('terrain relief and road controls honor their bounds', () => {
  const base = new HeightFunction('RELIEF', 'forest');
  const soft = new HeightFunction('RELIEF', 'forest', 'mountain', { ...DEFAULT_OPTIONS, terrainRelief: .5 });
  expect(soft.naturalSample(40000, 30000)).toBeCloseTo(base.naturalSample(40000, 30000) * .5);
  for (const patch of [{ terrainRelief: 0 }, { regionSize: 0 }, { roadSwing: -100 }, { roadPeriod: 0 }, { eastbound: 1 },
    { roadNorth: 2200 }, { roadNorth: 6001 }, { valleyWidth: -100 }, { valleyWidth: 3050 }])
    expect(validWorldOptions({ ...DEFAULT_OPTIONS, ...patch })).toBe(false);
});
