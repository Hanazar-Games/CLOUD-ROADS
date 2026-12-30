import { expect, test, vi } from 'vitest';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { BiomeSystem } from '../src/biome/BiomeSystem';
import { RoadSpine } from '../src/road/RoadSpine';
import { TunnelDetector } from '../src/tunnel/TunnelDetector';
import { junctionLead, junctionTail } from '../src/road/JunctionSchedule';
import { DEFAULT_OPTIONS, validWorldOptions, WORLD_TRIPS } from '../src/world/WorldOptions';
import { railLocal, railPose } from '../src/metro/RailFrame';
import { readRailGeometry } from '../src/metro/MetroConfig';

test.each(['CLOUD-ROAD-001', 'CLOUD-LAKE', 'CLOUD-ISLES', 'CLOUD-RIDGE', 'CLOUD-RIVER', 'CLOUD-GLACIER', 'CLOUD-WILDS'])('%s keeps the garage road north and independent of the train', seed => {
  const options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) };
  const route = (curve: number) => {
    const terrain = new HeightFunction(seed, options.terrain, options.roadType, options,
      { firstGap: 1359, secondGap: 1425, track: readRailGeometry({ curve }) });
    const road = new RoadSpine(seed, terrain.roadTerrain, options);
    let p = road.generator.start;
    const points = [];
    while (p.distance < 42000) {
      p = road.generator.next(p).end;
      points.push(p.position);
    }
    expect(p.position.z).toBeLessThan(-20000);
    expect(Math.max(...points.map(p => p.x))).toBeLessThan(1350);
    return points;
  };
  expect(route(0)).toEqual(route(120));
});

test('the railway crosses under the garage road and returns to a separate corridor beyond the shared bridge', () => {
  const sample = (seed: string) => {
    const terrain = new HeightFunction(seed);
    const road = new RoadSpine(seed, terrain.roadTerrain), line = terrain.metroLine;
    let p = road.generator.start;
    const gaps: number[] = [], crossings: number[] = [];
    let last = 0, curvature = 0, clearance = Infinity;
    while (p.distance < 32000) {
      const seg = road.generator.next(p);
      p = seg.end;
      for (let i = 0; i < 16; i++) {
        const sample = seg.sample(i / 16);
        const { x, y, z } = sample.position;
        const at = railLocal(x, z).x;
        if (at < line.sharedBridge!.end + 1750) continue;
        const delta = railPose(line.track(at)).x + line.extraWidth / 2 - x;
        if (last * delta < 0) crossings.push(sample.distance);
        last = delta;
        if (Math.abs(delta) < 30) {
          expect(line.inTunnel(at)).toBe(false);
          expect(line.depotAt(at) ?? line.branchAt(at)).toBeUndefined();
          expect(Math.abs(at - line.nearestStation(at).x)).toBeGreaterThan(340);
          clearance = Math.min(clearance, y - terrain.airports[0].elevation - line.railY(at), y - terrain.sample(x, z));
        }
        curvature = Math.max(curvature, Math.abs(line.curvature(at, 'main', 0)));
      }
      if (p.position.z > -6500) continue;
      const at = railLocal(p.position.x, p.position.z).x;
      const point = railPose(line.track(at));
      if (line.sharedBridge && at < line.sharedBridge.end + 1260) {
        if (Math.abs(point.x - p.position.x) < 40) expect(p.position.y - terrain.airports[0].elevation - point.y).toBeGreaterThan(10);
        continue;
      }
      expect(point.z).toBeCloseTo(p.position.z);
      gaps.push(point.x - p.position.x);
    }
    expect(crossings.length).toBeGreaterThanOrEqual(2);
    expect(crossings[1] - crossings[0]).toBeGreaterThan(140);
    expect(Math.min(...gaps)).toBeLessThan(-15);
    expect(clearance).toBeGreaterThan(10);
    expect(curvature).toBeLessThan(1 / line.geometry.radius + 1e-6);
    expect(gaps.reduce((sum, n) => sum + n, 0) / gaps.length).toBeLessThan(300);
    expect(Math.max(...gaps)).toBeLessThan(760);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(80);
    expect(gaps.some((v, i) => v < gaps[i - 1] - 5)).toBe(true);
    expect(gaps.some((v, i) => v > gaps[i - 1] + 5)).toBe(true);
    return Array.from({ length: 150 }, (_, i) => line.centerZ(12000 + i * 100));
  };
  const route = sample('CLOUD-ROAD-001');
  expect(route).toEqual(sample('CLOUD-ROAD-001'));
  expect(route).not.toEqual(sample('CLOUD-ROAD-002'));
});

test.each(['ROAD-16', 'ROAD-18', 'ROAD-22', 'ROAD-44', 'ROAD-90', 'ROAD-109'])('finds room on irregular approaches for two separate crossings on %s', seed => {
  const height = new HeightFunction(seed), line = height.metroLine;
  let p = height.mainRoad.start, previous = 0, crossings = 0, clearance = Infinity, tightest = 0;
  while (p.distance < 35000) {
    const segment = height.mainRoad.next(p);
    p = segment.end;
    if (p.distance < 7600) continue;
    for (let i = 0; i < 10; i++) {
      const { x, y, z } = segment.sample(i / 10).position;
      const at = railLocal(x, z).x, delta = railPose(line.track(at)).x + line.extraWidth / 2 - x;
      if (previous * delta < 0) crossings++;
      previous = delta;
      if (Math.abs(delta) < 25) clearance = Math.min(clearance, y - line.railY(at) - height.airports[0].elevation);
      tightest = Math.max(tightest, Math.abs(line.curvature(at, 'main', 0)));
    }
  }
  expect(crossings).toBeGreaterThanOrEqual(2);
  expect(clearance).toBeGreaterThan(11);
  expect(tightest).toBeLessThan(1 / line.geometry.radius + 1e-6);
});

test.each(['CLOUD-STEPPE', 'CLOUD-OASIS', 'CLOUD-RIVER'])('uses available grade after underground stops to cross level roads on %s', seed => {
  const options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) };
  const height = new HeightFunction(seed, options.terrain, options.roadType, options);
  const line = height.metroLine, road = height.mainRoad;
  let p = road.start, previous = 0, crossings = 0, grade = 0;
  while (p.distance < 35000) {
    const seg = road.next(p);
    p = seg.end;
    if (p.distance < 7600) continue;
    for (let i = 0; i < 16; i++) {
      const { x, y, z } = seg.sample(i / 16).position;
      const at = railLocal(x, z).x, delta = railPose(line.track(at)).x + line.extraWidth / 2 - x;
      if (previous * delta < 0) {
        expect(y - height.airports[0].elevation - line.railY(at)).toBeGreaterThan(12);
        expect(y - height.sample(x, z)).toBeGreaterThan(10);
        expect(line.inTunnel(at)).toBe(false);
        crossings++;
      }
      previous = delta;
    }
  }
  expect(crossings).toBeGreaterThanOrEqual(2);
  for (let x = 11000; x < 38500; x++) grade = Math.max(grade, Math.abs(line.grade(x)));
  expect(grade).toBeLessThanOrEqual(line.geometry.grade / 100 + .0001);
  for (const { x } of line.stationsIn(11000, 38500))
    for (const dx of [-50, 50]) expect(line.railY(x + dx)).toBeCloseTo(line.railY(x), 5);
});

test('turning off road crossings retains the shared bridge and keeps the following route separate', () => {
  expect(readRailGeometry({ roadCrossings: 1 })).toBeUndefined();
  expect(readRailGeometry({})?.roadCrossings).toBe(true);
  const height = new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', DEFAULT_OPTIONS, {
    firstGap: 1359, secondGap: 1425, track: readRailGeometry({ roadCrossings: false }),
  });
  const line = height.metroLine;
  expect(line.sharedBridge).toBeDefined();
  let point = height.mainRoad.start, gap = Infinity;
  while (point.distance < 32000) {
    point = height.mainRoad.next(point).end;
    const at = railLocal(point.position.x, point.position.z);
    if (at.x > line.sharedBridge!.end + 1260) gap = Math.min(gap, line.centerZ(at.x) - at.z);
  }
  expect(gap).toBeGreaterThan(65);
});

test('northbound station and open-line bends can turn both ways alongside the garage road', () => {
  const route = (curveDirection: 'away' | 'toward') => new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', DEFAULT_OPTIONS,
    { firstGap: 2600, secondGap: 2600, track: readRailGeometry({ curveDirection, structure: 'surface', sidingInterval: 0 }) }).metroLine;
  const inward = route('toward'), outward = route('away');
  for (const id of [3, 4, 5]) {
    const station = inward.stationX(id);
    for (const x of [station, (station + inward.stationX(id + 1)) / 2]) {
      const axis = inward.guide!.lateral(x);
      expect(axis - inward.centerZ(x)).toBeGreaterThan(8);
      expect(axis - inward.centerZ(x)).toBeCloseTo(outward.centerZ(x) - axis);
    }
  }
});

test('maximum separation variation keeps the through route pointing forward on mountain bends', () => {
  const line = new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', DEFAULT_OPTIONS,
    { firstGap: 2600, secondGap: 2600, track: readRailGeometry({ roadVariation: 100, curve: 0 }) }).metroLine;
  let turn = 0;
  for (let x = line.airport.tunnelEnd; x < 32000; x += 16) {
    turn = Math.max(turn, Math.abs(railPose(line.track(x)).heading));
  }
  expect(turn).toBeGreaterThan(.15);
  expect(turn).toBeLessThan(20 * Math.PI / 180);
});

test('the northbound railway climbs with the garage road without exceeding the configured grade', () => {
  const terrain = new HeightFunction('CLOUD-ROAD-001'), line = terrain.metroLine;
  const road = terrain.mainRoad;
  let point = road.start;
  const gaps = [];
  while (point.position.z > -42000) {
    point = road.next(point).end;
    const { x, y, z } = point.position, s = railLocal(x, z).x;
    if (z < -7000) gaps.push(Math.abs(line.railY(s) + terrain.airports[0].elevation - y));
  }
  expect(gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length).toBeLessThan(150);
  for (let s = line.airport.join; s < 45000; s += 7) {
    expect(line.grade(s)).toBeGreaterThanOrEqual(-line.geometry.downhillGrade / 100 - .0001);
    expect(line.grade(s)).toBeLessThanOrEqual(line.geometry.grade / 100 + .0001);
  }
});

test('the alpine valley follows the turn around the airport without a buried mountainside', () => {
  for (const roadType of ['mountain', 'highway'] as const) {
    const options = { ...DEFAULT_OPTIONS, eastbound: true, roadType };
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
  const options = { ...DEFAULT_OPTIONS, eastbound: true, roadType: 'highway' as const, terrain: 'mixed' as const, routeStyle: 2 as const,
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
  const options = { ...DEFAULT_OPTIONS, eastbound: true, roadType: 'highway' as const, highwayRadius: 600 };
  const make = (curve: number, roadSwing: number) => {
    const config = { ...options, roadSwing };
    const terrain = new HeightFunction('GARAGE-EAST', config.terrain, config.roadType, config,
      { firstGap: 800, secondGap: 900, track: readRailGeometry({ curve, roadOffset: curve }) });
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
    const options = { ...DEFAULT_OPTIONS, eastbound: true, roadType: 'highway' as const, roadNorth, roadSwing: 0 };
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
  const options = { ...DEFAULT_OPTIONS, eastbound: true, terrain: 'mixed' as const, roadNorth: 2400, roadSwing: 0, crossroads: true, crossroadInterval: 1000 };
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

test.each(['CLOUD-MOSAIC', 'CLOUD-OASIS', 'CLOUD-AUTUMN', 'CLOUD-KARST', 'CLOUD-MESA'])('%s crosses a rolling valley without sustained deep cuts', seed => {
  expect(WORLD_TRIPS.has(seed)).toBe(true);
  const options = { ...DEFAULT_OPTIONS, eastbound: true, ...WORLD_TRIPS.get(seed) };
  const terrain = new HeightFunction(seed, options.terrain, options.roadType, options);
  const raw = new HeightFunction(seed, options.terrain, options.roadType, { ...options, valleyWidth: 0 });
  const road = new RoadSpine(seed, terrain.roadTerrain, options);
  const course = terrain.roadTerrain.course!;
  let p = road.generator.start, total = 0, deep = 0, run = 0, longest = 0, peak = 0, approachDepth = 0;
  while (p.distance < 90000) {
    const { x, y, z } = p.position;
    const depth = terrain.sample(x, z) - y;
    const segment = road.generator.next(p);
    if (x < 8600) approachDepth = Math.max(approachDepth, depth);
    if (depth > 11) { deep++; run += segment.length; longest = Math.max(longest, run); }
    else run = 0;
    peak = Math.max(peak, depth);
    total++;
    p = segment.end;
  }
  expect(approachDepth).toBeLessThan(100);
  expect(deep / total).toBeLessThan(.25);
  expect(longest).toBeLessThan(3000);
  expect(peak).toBeLessThan(250);
  expect(terrain.naturalSample(22000, -22000)).toBe(raw.naturalSample(22000, -22000));
  expect(terrain.naturalSample(5200, -5800)).not.toBe(raw.naturalSample(5200, -5800));
  const floor = [], heights = [];
  for (let x = 18000; x < 60000; x += 350) {
    const z = course.center(x);
    floor.push(terrain.naturalSample(x, z));
    heights.push(terrain.naturalSample(x, z - 7000));
    expect(heights.at(-1)).toBe(raw.naturalSample(x, z - 7000));
    expect(terrain.naturalSample(x, z)).not.toBe(raw.naturalSample(x, z));
  }
  expect(Math.max(...floor) - Math.min(...floor)).toBeGreaterThan(45);
  expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(180);
});

test.each(['CLOUD-KARST', 'CLOUD-MESA'])('%s keeps rock formations within the default viewing distance', seed => {
  const options = { ...DEFAULT_OPTIONS, eastbound: true, ...WORLD_TRIPS.get(seed) };
  const terrain = new HeightFunction(seed, options.terrain, options.roadType, options);
  let ridges = 0, sections = 0, faces = 0, samples = 0, sharpest = 0;
  for (let x = 19000; x < 75000; x += 250) {
    const z = terrain.roadTerrain.course!.center(x), floor = terrain.naturalSample(x, z);
    let peak = floor;
    for (let d = 750; d <= 1500; d += 25) for (const side of [-1, 1]) {
      const at = z + side * d, y = terrain.naturalSample(x, at);
      const a = terrain.naturalSample(x, at - 4), b = terrain.naturalSample(x, at + 4);
      if (Math.abs(b - a) / 8 > .8) faces++;
      sharpest = Math.max(sharpest, Math.abs(a + b - 2 * y));
      peak = Math.max(peak, y);
      samples++;
    }
    if (peak - floor > 100) ridges++;
    sections++;
  }
  expect(ridges / sections).toBeGreaterThan(.4);
  expect(faces / samples).toBeGreaterThan(.025);
  expect(sharpest).toBeLessThan(12);
});

test('valley width follows the chosen road direction and preserves distant terrain', () => {
  for (const terrain of ['autumn', 'forest', 'desert', 'dunes', 'meadow', 'badlands', 'karst', 'volcanic', 'tundra', 'alpine', 'moon', 'mars'] as const) {
    const sample = (eastbound: boolean, valleyWidth: number) =>
      new HeightFunction('VALLEY', terrain, 'mountain', { ...DEFAULT_OPTIONS, terrain, eastbound, valleyWidth });
    const shaped = sample(true, 1800), raw = sample(true, 0);
    const z = shaped.roadTerrain.course!.center(26000);
    expect(shaped.naturalSample(128, -18000)).toBe(raw.naturalSample(128, -18000));
    const north = sample(false, 1800), unshaped = sample(false, 0);
    const x = north.ranges.sample(-18000).x, adjustable = !['alpine', 'moon', 'mars'].includes(terrain);
    expect(north.naturalSample(26000, z)).toBe(unshaped.naturalSample(26000, z));
    expect(north.naturalSample(x, -18000) !== unshaped.naturalSample(x, -18000)).toBe(adjustable);
    expect(shaped.naturalSample(26000, z) !== raw.naturalSample(26000, z)).toBe(adjustable);
    for (const x of [1800, 8400, 26000]) {
      const center = shaped.roadTerrain.course!.center(x);
      expect(Math.abs(shaped.naturalSample(x - .001, center) - shaped.naturalSample(x + .001, center))).toBeLessThan(.1);
    }
  }
});

test('terrain relief and road controls honor their bounds', () => {
  const base = new HeightFunction('RELIEF', 'forest');
  const soft = new HeightFunction('RELIEF', 'forest', 'mountain', { ...DEFAULT_OPTIONS, terrainRelief: .5 });
  expect(soft.naturalSample(40000, 30000)).toBeCloseTo(base.naturalSample(40000, 30000) * .5);
  for (const patch of [{ terrainRelief: 0 }, { regionSize: 0 }, { roadSwing: -100 }, { roadPeriod: 0 }, { eastbound: 1 },
    { roadNorth: 2200 }, { roadNorth: 6001 }, { valleyWidth: -100 }, { valleyWidth: 3050 }])
    expect(validWorldOptions({ ...DEFAULT_OPTIONS, ...patch })).toBe(false);
});
