import { railWorld } from '../src/metro/RailFrame';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { AIRPORT_PLATFORM_COUNT } from '../src/metro/MetroLine';
import { describe, expect, it } from 'vitest';
import { CloudSystem } from '../src/atmosphere/CloudSystem';
import { MeshStandardMaterial, PerspectiveCamera } from 'three';
import { buildFlightHorizon } from '../src/aviation/FlightHorizonData';
import { TerrainGenerator, type TerrainData } from '../src/terrain/TerrainGenerator';
import { TerrainChunk } from '../src/terrain/TerrainChunk';
import { createTerrainLayout } from '../src/terrain/TerrainTopology';
import { TerrainSurface } from '../src/terrain/TerrainSurface';
import { WaterMaterial } from '../src/terrain/WaterMaterial';
import { RoadSpine } from '../src/road/RoadSpine';
import { BridgeDetector } from '../src/bridge/BridgeDetector';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { DEFAULT_OPTIONS, validWorldOptions, WORLD_TRIPS } from '../src/world/WorldOptions';
import { SunSystem } from '../src/atmosphere/SunSystem';

const trip = (seed: string) => new TerrainGenerator(seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) });

function edge(tile: TerrainData, x: number) {
  const values = new Map<number, number>();
  const points = tile.water!.positions;
  for (let i = 0; i < points.length; i += 3) if (points[i] === x) values.set(points[i + 2], points[i + 1]);
  return [...values].sort(([a], [b]) => a - b);
}

describe('shoreline generation', () => {
  it('tapers into deep alpine gullies without building a steep rim along the channel', () => {
    const h = trip('CLOUD-ROAD-001').height, corridor = new RoadCorridor([]);
    let maxRise = 0, maxStep = 0;
    for (let x = -280; x <= -180; x += 4) for (let z = -600; z <= -536; z += 4) {
      const y = h.surface(x, z, corridor);
      maxRise = Math.max(maxRise, y - h.sample(x, z));
      maxStep = Math.max(maxStep, Math.abs(y - h.surface(x + 4, z, corridor)), Math.abs(y - h.surface(x, z + 4, corridor)));
    }
    expect(maxStep).toBeLessThan(13);
    expect(maxRise).toBeLessThanOrEqual(30);
  });

  it('keeps mountain headlands above the sea when coast is selected on an alpine map', () => {
    const h = new TerrainGenerator('CLOUD-ROAD-001', { ...DEFAULT_OPTIONS, water: 'coast' }).height;
    const corridor = new RoadCorridor([]);
    for (const [x, z] of [[-1500, -420], [-830, -3000], [-3000, -12000]]) {
      expect(h.water!.distance(x, z)).toBeGreaterThanOrEqual(96);
      expect(h.surface(x, z, corridor)).toBe(h.sample(x, z));
    }
  });

  it.each(['CLOUD-ROAD-001', 'CLOUD-GLACIER', 'CLOUD-WILDS'])('preserves hills and avoids deep channels on %s', seed => {
    const h = trip(seed).height, water = h.water!, corridor = new RoadCorridor([]);
    let hills = 0, cuts = 0;
    for (let z = -80; z > -46000; z -= 160) for (let x = -700; x <= 100; x += 36) {
      const y = h.sample(x, z), cut = y - h.surface(x, z, corridor);
      if (y - water.level >= 40) { hills++; if (cut) throw new Error(`Hill cut by ${cut} m at ${x},${z}`); }
      if (cut > 0) cuts++;
      if (cut > 21) throw new Error(`Deep channel at ${x},${z}: ${cut} m`);
    }
    expect(hills).toBeGreaterThan(100);
    expect(cuts).toBeGreaterThan(5);
  });

  it.each([8, 16, 64] as const)('keeps the water mask inside the terrain shoreline at %i cells', cells => {
    const tile = trip('CLOUD-ROAD-001').generate(-1, -1, cells);
    const ground = new TerrainSurface(cells, tile.positions), water = new TerrainSurface(cells, tile.water!.positions);
    let wet = 0, overlap = 0;
    for (let x = 1; x < 256; x += 4) for (let z = 1; z < 256; z += 4) {
      const depth = water.sample(x, z).height;
      if (depth <= 0) continue;
      wet++;
      overlap = Math.max(overlap, ground.sample(x, z).height + depth - tile.water!.level);
    }
    expect(wet).toBeGreaterThan(0);
    expect(overlap).toBeLessThan(.001);
  });

  it.each([8, 16, 64] as const)('keeps plants out of the rendered shoreline on a %i-cell tile', cells => {
    for (const [seed, cz] of [['CLOUD-RIVER', -6], ['CLOUD-ROAD-001', -2], ['CLOUD-GLACIER', -2]] as const) {
      const g = new TerrainGenerator(seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed), vegetationDensity: 2 });
      const tile = g.generate(-2, cz, cells), p = tile.vegetation;
      if (!tile.water) continue;
      const surface = new TerrainSurface(cells, tile.water.positions);
      for (let i = 0; i < p.length; i += 7) {
        if (p[i + 1] <= tile.water.level) expect(surface.sample(p[i], p[i + 2]).height).toBeLessThanOrEqual(0);
      }
    }
  });

  it('offers repeatable lake and coast trips, keeping dry worlds and other planets dry', () => {
    expect(WORLD_TRIPS.get('CLOUD-LAKE')?.water).toBe('lakes');
    expect(WORLD_TRIPS.get('CLOUD-COAST')?.water).toBe('coast');
    expect(validWorldOptions({ ...DEFAULT_OPTIONS, water: 'invalid' })).toBe(false);
    for (const terrain of ['moon', 'mars'] as const) {
      const planet = new TerrainGenerator('CLOUD-COAST', { ...DEFAULT_OPTIONS, terrain, water: 'coast' });
      expect(planet.generate(-2, -2, 8).water).toBeUndefined();
    }
    expect(new TerrainGenerator('dry', { ...DEFAULT_OPTIONS, water: 'off' }).generate(-2, -2, 8).water).toBeUndefined();
    const lake = trip('CLOUD-LAKE'), sea = trip('CLOUD-COAST');
    expect(lake.generate(-2, -2, 16).water).toEqual(trip('CLOUD-LAKE').generate(-2, -2, 16).water);
    expect(lake.generate(-2, -2, 16).water).toBeDefined();
    expect(lake.generate(-4, -2, 16).water).toBeUndefined();
    expect(sea.generate(-4, -2, 16).water).toBeDefined();
    expect(sea.generate(18, 0, 16).water).toBeUndefined();
  });

  it('starts beside a winding river, splits around bars and expands as coverage rises', () => {
    expect(DEFAULT_OPTIONS.water).toBe('river');
    const river = (seed: string, waterCoverage: number) => new TerrainGenerator(seed, {
      ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-RIVER'), mountainHeight: 'range', mountainMin: 400, mountainMax: 400, waterCoverage,
    }).height.water!;
    const low = river('CLOUD-RIVER', 15), high = river('CLOUD-RIVER', 85), other = river('OTHER', 85);
    const centers: number[] = [];
    let extra = 0, islands = 0, changed = 0;
    for (let z = 0; z >= -18000; z -= 80) {
      const wet: number[] = [];
      let runs = 0;
      for (let x = -1250; x < 700; x += 10) {
        const a = low.distance(x, z) < 0, b = high.distance(x, z) < 0;
        if (a && !b) throw new Error('A higher coverage dried the river');
        if (!a && b) extra++;
        if (b !== (other.distance(x, z) < 0)) changed++;
        if (!b) continue;
        if (wet.at(-1) !== x - 10) runs++;
        wet.push(x);
      }
      expect(wet.length).toBeGreaterThan(4);
      if (runs > 1) islands++;
      centers.push((wet[0] + wet.at(-1)!) / 2);
    }
    expect(Math.max(...centers) - Math.min(...centers)).toBeGreaterThan(350);
    expect(extra).toBeGreaterThan(2000);
    expect(changed).toBeGreaterThan(2000);
    expect(islands).toBeGreaterThan(5);
  });

  it('keeps the long terrace river from cutting deep into the uplands', () => {
    const h = trip('CLOUD-RIVER').height, corridor = new RoadCorridor([]);
    let deepest = 0;
    for (let z = -50000; z >= -52000; z -= 40) for (let x = -1000; x < 0; x += 24)
      deepest = Math.max(deepest, h.sample(x, z) - h.surface(x, z, corridor));
    expect(deepest).toBeLessThan(31);
  });

  it('keeps a long river valley on the terrace trip, including on the optional eastern route', () => {
    for (const eastbound of [false, true]) {
      const h = new TerrainGenerator('CLOUD-RIVER', { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-RIVER'), eastbound }).height;
      let wet = 0, gap = 0, longest = 0;
      for (let s = 0; s < 60000; s += 250) {
        const center = h.roadTerrain.course?.center(10000 + s) ?? 0;
        let width = 0;
        for (let offset = -1100; offset <= 700; offset += 25) {
          const d = eastbound ? h.water!.distance(10000 + s, center + offset) : h.water!.distance(offset, -s);
          if (d < 0) width += 25;
        }
        if (width >= 50) { wet++; gap = 0; }
        else { gap += 250; longest = Math.max(longest, gap); }
      }
      expect(wet).toBeGreaterThan(215);
      expect(longest).toBeLessThanOrEqual(2000);
    }
  });

  it('leaves the alpine ridges intact above the river and keeps the starting valley wet', () => {
    const g = trip('CLOUD-ROAD-001'), h = g.height, water = h.water!, corridor = new RoadCorridor([]);
    let wet = 0, mountain = 0;
    for (let z = 0; z > -20000; z -= 200) for (let x = -700; x < 300; x += 40) {
      const natural = h.sample(x, z);
      if (z > -1200 && water.distance(x, z) < 0) wet++;
      if (Math.abs(natural - water.level) < 200) continue;
      if (h.surface(x, z, corridor) !== natural) throw new Error(`Water reshaped a ridge at ${x}, ${z}`);
      mountain++;
    }
    expect(wet).toBeGreaterThan(10);
    expect(mountain).toBeGreaterThan(500);
  });

  it.each(['CLOUD-RIVER', 'CLOUD-WILDS'])('matches inland water across fine and coarse tiles on %s', seed => {
    const g = trip(seed);
    const a = g.generate(-2, -2, 8), b = g.generate(-1, -2, 64);
    const left = edge(a, 256);
    expect(left).toHaveLength(65);
    expect(left.some(([, depth]) => depth > 0)).toBe(true);
    expect(left).toEqual(edge(b, 0));
  });

  it('keeps the starting road, airport link and northbound tracks dry on inland trips', () => {
    for (const seed of ['CLOUD-RIVER', 'CLOUD-GLACIER', 'CLOUD-WILDS']) {
      const preset = WORLD_TRIPS.get(seed)!;
      expect(preset).toBeDefined();
      const g = new TerrainGenerator(seed, { ...DEFAULT_OPTIONS, ...preset, waterLevel: -1, waterCoverage: 100 });
      const field = g.height.water!, line = g.height.metroLine;
      expect(field.kind).toBe(preset.water);
      for (let x = 128; x < 4000; x += 24) expect(field.distance(x, 128)).toBeGreaterThanOrEqual(96);
      for (let s = line.openStart; s < 42000; s += 52) {
        const p = railWorld(s, line.centerZ(s));
        expect(field.distance(p.x, p.z)).toBeGreaterThanOrEqual(96);
      }
      const road = { x: -265, y: field.level + 6, z: -1150, nx: 0, ny: 1, nz: 0, ground: 1 };
      const c = new RoadCorridor([{ a: road, b: { ...road, z: -120 } }]);
      expect(field.distance(-265, -540, c)).toBeGreaterThanOrEqual(96);
    }
  });

  it('keeps lake banks clear of both outer airport tracks and their shoulders during descent', () => {
    const seed = 'CLOUD-STEPPE', options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) };
    const g = new TerrainGenerator(seed, options, { firstGap: 700, secondGap: 3500,
      track: readRailGeometry({ radius: 100.1, grade: 1, depth: 10, tracks: 4, separation: 7, bedWidth: 3.8,
        structure: 'underground', altitudeMode: 'cycles', mainOnly: true }) });
    const h = g.height, line = h.metroLine, field = h.water!, s = 1990;
    for (const [lane, side] of [[0, -1], [AIRPORT_PLATFORM_COUNT - 1, 1]]) {
      const track = line.track(s, 'airport', lane), y = h.airports[0].elevation + track.y;
      const { x, z } = railWorld(s, track.z + side * 1.6);
      const cx = Math.floor(x / 256), cz = Math.floor(z / 256);
      const tile = g.generate(cx, cz, 64, [], [], false);
      const mesh = new TerrainSurface(64, tile.positions);
      expect(mesh.sample(x - cx * 256, z - cz * 256).height).toBeCloseTo(y - .65, 2);
      for (const d of [0, 1.6, 12, 16]) {
        const p = railWorld(s, track.z + side * d);
        expect(field.distance(p.x, p.z)).toBeGreaterThanOrEqual(96);
      }
    }
  });

  it('keeps lake banks clear of a wide yard lead only when the yard is enabled', () => {
    const options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-STEPPE') };
    const generate = (mainOnly: boolean) => new TerrainGenerator('ALIGN-77', options, {
      firstGap: 700, secondGap: 1600, spacing: 'fixed',
      track: readRailGeometry({ radius: 100.1, tracks: 1, yardOffset: 85, structure: 'viaduct', bridgeHeight: 80,
        curve: 120, platformLength: 480, grade: 1, downhillGrade: 40, syncRoadGrade: true, mainOnly }),
    });
    const g = generate(false), h = g.height, line = h.metroLine;
    const track = line.track(714, 'yard'), { x, z } = railWorld(track.x, track.z + 1.6);
    const cx = Math.floor(x / 256), cz = Math.floor(z / 256);
    const mesh = new TerrainSurface(64, g.generate(cx, cz, 64, [], [], false).positions);
    expect(mesh.sample(x - cx * 256, z - cz * 256).height).toBeCloseTo(h.airports[0].elevation + track.y - .65, 2);
    for (let s = line.yardStart; s <= line.turnout; s += 20) for (const offset of [-17, 0, 17]) {
      const p = railWorld(s, line.centerZ(s, 'yard') + offset);
      expect(h.water!.distance(p.x, p.z)).toBeGreaterThanOrEqual(96);
    }
    expect(generate(true).height.water!.distance(x, z)).toBeLessThan(96);
  });

  it('keeps a dry tunnel bore without giving it the full width of a surface embankment', () => {
    const h = trip('CLOUD-RIVER').height;
    const a = { x: -265, y: h.water!.level - 6, z: -1100, nx: 0, ny: 1, nz: 0, ground: 1, tunnel: true };
    const c = new RoadCorridor([{ a, b: { ...a, z: -120 } }]);
    expect(h.water!.distance(a.x, -540, c)).toBeGreaterThan(0);
    expect(h.water!.distance(a.x + 38, -540, c)).toBeLessThan(0);
  });

  it('uses the rendered bank to select between walking above a tunnel and driving inside it', () => {
    const h = trip('CLOUD-RIVER').height, level = h.water!.level;
    const a = { x: -265, y: level - 6, z: -1100, nx: 0, ny: 1, nz: 0, ground: 1, tunnel: true };
    const corridor = new RoadCorridor([{ a, b: { ...a, z: -120 } }]);
    const probe = (ceiling: number) => h.surface(a.x, -540, corridor, 72, ceiling, level + 28);
    const bank = probe(Infinity);
    expect(bank).toBeLessThan(level + 27);
    expect(probe(bank + .4)).toBe(bank);
    expect(probe(a.y + 9)).toBeCloseTo(a.y - .08, 3);
  });

  it('joins the river bed continuously at the edge of the road sampling radius', () => {
    const h = new TerrainGenerator('CLOUD-RIVER', { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-RIVER'),
      mountainHeight: 'range', mountainMin: 400, mountainMax: 400, waterCoverage: 95 }).height;
    const road = { x: -440, y: 400, z: -1400, nx: 0, ny: 1, nz: 0, ground: 1 };
    const c = new RoadCorridor([{ a: road, b: { ...road, z: -300 } }]);
    const bed = (distance: number) => h.surface(road.x + distance, -950, c);
    expect(bed(64.01)).toBeLessThan(h.water!.level - 10);
    expect(Math.abs(bed(63.99) - bed(64.01))).toBeLessThan(.1);
  });

  it.each([0, .25])('blends raised road shoulders into a bank with downhill grade %s without a vertical drop', grade => {
    const g = trip('CLOUD-RIVER'), h = g.height, level = h.water!.level;
    const p = { x: -265, y: level + 40, z: -1100, nx: 0, ny: 1, nz: 0, ground: 1 };
    const corridor = new RoadCorridor([{ a: p, b: { ...p, z: -200 } }]);
    const bank = (offset: number) => h.surface(p.x + offset, -540, corridor, undefined, Infinity, p.y - Math.max(0, offset - 12) * grade);
    expect(bank(10)).toBeCloseTo(p.y - .08);
    if (grade) expect(bank(80)).toBeLessThan(level);
    else expect(bank(80)).toBeGreaterThan(level + 10);
    for (let offset = 10; offset <= 80; offset++) {
      expect(Math.abs(bank(offset + 1) - bank(offset))).toBeLessThan(2.5);
    }
  });

  it('generates inland lakes on both sides of the original lake chain', () => {
    const field = trip('CLOUD-WILDS').height.water!;
    for (const side of [-1, 1]) {
      let count = 0;
      for (let x = 2400; x < 12000; x += 80) for (let z = -14000; z < -6500; z += 80)
        if (field.distance(side * x, z) < 0) count++;
      expect(count).toBeGreaterThan(150);
    }
  });

  it.each([800, 1200, 2000])('opens the ocean below the middle of a %i m shared span and keeps the tower footings dry', landmarkLength => {
    const seed = 'CLOUD-OCEAN', options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed), landmarkLength };
    const generator = new TerrainGenerator(seed, options), h = generator.height, field = h.water!;
    const start = h.mainRoad.firstBridge!, { x, y } = start.position, z = start.position.z - landmarkLength / 2;
    expect(h.metroLine.sharedBridge).toBeDefined();
    const spine = new RoadSpine(h.mainRoad);
    while (!spine.advanceToDistance(start.distance + landmarkLength)) { /* load both approaches */ }
    const spans = new BridgeDetector(h, options).detect(spine.samples);
    const corridor = RoadCorridor.fromSamples(spine.samples, spans, options);
    expect(corridor.distance(x, z, 10)).toBeLessThan(.01);
    for (let dx = -650; dx <= 650; dx += 4) {
      expect(field.distance(x + dx, z, corridor)).toBeLessThan(-5);
      expect(h.surface(x + dx, z, corridor)).toBeLessThan(field.level);
    }
    const across = (dz: number) => h.surface(x, z + dz, corridor);
    for (const side of [-1, 1]) {
      const tower = side * landmarkLength / 4;
      expect(field.distance(x, z + tower, corridor)).toBeGreaterThanOrEqual(96);
      expect(across(tower)).toBeCloseTo(h.sample(x, z + tower));
    }
    let peak = -Infinity, step = 0;
    for (let dz = -landmarkLength / 2; dz < landmarkLength / 2; dz += 4) {
      peak = Math.max(peak, across(dz));
      step = Math.max(step, Math.abs(across(dz + 4) - across(dz)));
      expect(field.distance(x, z + dz, corridor)).toBe(field.distance(x, z + dz));
    }
    expect(peak).toBeLessThan(y - 16.1);
    expect(step).toBeLessThan(5);
    const cz = Math.floor(z / 256);
    const tile = (cx: number, cells: 8 | 64) => generator.generate(cx, cz, cells, corridor.forChunk(cx, cz));
    const a = tile(-1, 8), b = tile(0, 64);
    expect(edge(a, 256)).toEqual(edge(b, 0));
    const sample = new TerrainSurface(64, b.water!.positions).sample(x, z - cz * 256);
    expect(sample.height).toBeGreaterThan(5);
    for (let i = 0; i < b.vegetation.length; i += 7)
      expect(field.distance(b.vegetation[i], b.vegetation[i + 2] + cz * 256, corridor)).toBeGreaterThan(0);
    const obstacle = { x, z, y, nx: 0, ny: 1, nz: 0, ground: 1 };
    const road = new RoadCorridor([...corridor.edges, { a: obstacle, b: { ...obstacle, x: x + 120 } }], options);
    expect(field.distance(x, z, road)).toBeGreaterThan(0);
  });

  it.each([
    { seed: 'CLOUD-OCEAN', landmarkLength: 1200, landmarkClearance: 60 },
    { seed: 'CLOUD-OCEAN', landmarkLength: 800, landmarkClearance: 300 },
    { seed: 'CLOUD-OCEAN', landmarkLength: 1200, landmarkClearance: 300 },
    { seed: 'BAY-19', landmarkLength: 900, landmarkClearance: 100, landmarkFirst: 9000, waterLevel: -8, waterCoverage: 25 },
  ])('closes the visible waterline on every LOD of a $landmarkLength m shared bridge on $seed', ({ seed, ...options }) => {
    const { landmarkLength } = options;
    const g = new TerrainGenerator(seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-OCEAN'), ...options });
    const center = g.height.mainRoad.firstBridge!.position.z - landmarkLength / 2;
    for (const cells of [8, 16, 64] as const) {
      const { indices } = createTerrainLayout(cells);
      let crossings = 0, gap = 0;
      const first = Math.floor((center - landmarkLength / 4) / 256), last = Math.floor((center + landmarkLength / 4) / 256);
      for (const cx of [-1, 0, 1]) for (let cz = first; cz <= last; cz++) {
        const { positions, water } = g.generate(cx, cz, cells, [], [], false);
        if (!water) continue;
        const mask = water.positions;
        for (let i = 0; i < indices.length; i++) {
          const a = indices[i] * 3 + 1, b = indices[i % 3 === 2 ? i - 2 : i + 1] * 3 + 1;
          if (mask[a] <= 0 || mask[b] > 0) continue;
          const t = mask[a] / (mask[a] - mask[b]);
          const z = cz * 256 + positions[a + 1] + (positions[b + 1] - positions[a + 1]) * t;
          if (Math.abs(z - center) > landmarkLength / 4) continue;
          const ground = positions[a] + (positions[b] - positions[a]) * t;
          gap = Math.max(gap, Math.abs(water.level - ground));
          crossings++;
        }
      }
      expect(crossings).toBeGreaterThan(10);
      expect(gap).toBeLessThan(.001);
    }
  });

  it('keeps the low-tide ocean outlet submerged at every LOD without flooding nearby roads', () => {
    const options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-OCEAN'), landmarkFirst: 7500,
      landmarkLength: 1200, landmarkClearance: 300, oneWay: true, waterLevel: -24 };
    const g = new TerrainGenerator('BAY-9300', options, { firstGap: 1100, secondGap: 1800,
      track: readRailGeometry({ radius: 100.1, tracks: 2, separation: 5.4, curve: 60, bedWidth: 4, mainOnly: false }) });
    const h = g.height, field = h.water!, start = h.mainRoad.firstBridge!, spine = new RoadSpine(h.mainRoad);
    while (!spine.advanceToDistance(start.distance + options.landmarkLength + 60)) { /* load both approaches */ }
    const spans = new BridgeDetector(h, options).detect(spine.samples);
    const corridor = RoadCorridor.fromSamples(spine.samples, spans, options);
    const x = start.position.x, z = start.position.z - options.landmarkLength / 2;
    const outlet = 548, cx = Math.floor(outlet / 256), cz = Math.floor(z / 256);
    for (const cells of [8, 16, 64] as const) {
      const tile = g.generate(cx, cz, cells, corridor.forChunk(cx, cz), [], false);
      const at = (data: Float32Array) => new TerrainSurface(cells, data).sample(outlet - cx * 256, z - cz * 256).height;
      expect(at(tile.positions)).toBeLessThan(field.level);
      expect(at(tile.water!.positions)).toBeGreaterThan(0);
    }
    let worst = -Infinity;
    for (let dx = -650; dx <= 650; dx++) worst = Math.max(worst, field.distance(x + dx, z, corridor));
    expect(worst).toBeLessThan(-5);
    for (const side of [-1, 1]) expect(field.distance(x, z + side * options.landmarkLength / 4, corridor)).toBeGreaterThan(0);
    const road = { x: outlet, z: z - 40, y: field.level + 2, nx: 0, ny: 1, nz: 0, ground: 1 };
    const crossing = new RoadCorridor([...corridor.edges, { a: road, b: { ...road, z: z + 40 } }], options);
    expect(field.distance(road.x, z, crossing)).toBeGreaterThanOrEqual(96);
  });

  it('rounds island inlets and uses the longer approach to a deep bridge bank', () => {
    const seed = 'CLOUD-OCEAN';
    const options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed), waterCoverage: 10, landmarkClearance: 300, landmarkLength: 2000 };
    const h = new TerrainGenerator(seed, options).height, field = h.water!;
    const start = h.mainRoad.firstBridge!, { x, z } = start.position, center = z - options.landmarkLength / 2;
    let step = 0;
    for (let dz = -500; dz < 500; dz += 4) {
      const y = h.surface(x, center + dz, undefined);
      step = Math.max(step, Math.abs(y - h.surface(x, center + dz + 4, undefined)));
    }
    expect(step).toBeLessThan(12);
    const shore = [];
    for (let dz = -96; dz <= 96; dz += 8) {
      let dx = 400;
      while (dx < 660 && field.distance(x + dx, center + dz) < 0) dx++;
      shore.push(dx);
    }
    expect(Math.max(...shore) - Math.min(...shore)).toBeGreaterThan(8);
  });

  it('keeps the strait open at maximum clearance for every allowed span length', () => {
    const seed = 'CLOUD-OCEAN';
    for (let landmarkLength = 800; landmarkLength <= 2000; landmarkLength += 100) {
      const h = new TerrainGenerator(seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed), landmarkLength, landmarkClearance: 300 }).height;
      const { x, z } = h.mainRoad.firstBridge!.position;
      for (let dx = -400; dx <= 400; dx += 16) expect(h.water!.distance(x + dx, z - landmarkLength / 2)).toBeLessThan(-5);
    }
  });

  it('protects the lower rail deck at high tide and leaves shallow crossings dry', () => {
    const seed = 'CLOUD-OCEAN';
    for (const patch of [{ waterLevel: -1 }, { landmarkClearance: 20 }]) {
      const h = new TerrainGenerator(seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed), ...patch }).height;
      const { x, z } = h.mainRoad.firstBridge!.position;
      expect(h.water!.distance(x, z - 600)).toBeGreaterThan(96);
    }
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
        for (const z of [rail.centerZ(x), rail.outerTrackZ(x)]) {
          const p = railWorld(x, z);
          expect(field.distance(p.x, p.z, corridor)).toBeGreaterThanOrEqual(96);
        }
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
    water.update(0, sun, 0, 0, 0, 0, clouds, 'river');
    expect(water.uniforms.river.value).toBe(1);
    expect(water.uniforms.swell.value).toBeGreaterThan(ripple);
    water.update(0, sun, 0, 0, 0, 0, clouds, 'ocean');
    expect(water.uniforms.river.value).toBe(0);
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
