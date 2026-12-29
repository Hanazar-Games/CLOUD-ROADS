import { expect, it } from 'vitest';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { BiomeSystem } from '../src/biome/BiomeSystem';
import { TerrainRegions } from '../src/terrain/TerrainRegions';
import { DEFAULT_OPTIONS, validWorldOptions } from '../src/world/WorldOptions';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { railWorld } from '../src/metro/RailFrame';
import { RoadSpine } from '../src/road/RoadSpine';
import { RoadNetwork } from '../src/road/RoadNetwork';
import { BridgeDetector } from '../src/bridge/BridgeDetector';
import { TunnelDetector } from '../src/tunnel/TunnelDetector';
import { TerrainSurface } from '../src/terrain/TerrainSurface';

it('keeps island beaches and inland relief together when changing absolute road altitude', () => {
  const options = { ...DEFAULT_OPTIONS, terrain: 'ocean' as const, waterCoverage: 50 };
  const natural = new TerrainGenerator('CLOUD-ISLES', options).height;
  const corridor = new RoadCorridor([], options);
  const relief = (h: HeightFunction, x: number) => h.surface(x, 20100, corridor) - h.water!.level;
  for (const settings of [
    { elevationMode: 'fixed', altitudeMin: 5000, altitudeMax: 5000 },
    { elevationMode: 'fixed', altitudeMin: 0, altitudeMax: 0 },
    { elevationMode: 'random', altitudeMin: 300, altitudeMax: 3200, elevationDirection: 'down' },
    { elevationMode: 'random', altitudeMin: 300, altitudeMax: 3200, elevationDirection: 'random' },
  ] as const) {
    const height = new TerrainGenerator('CLOUD-ISLES', { ...options, ...settings }).height;
    const sea = height.water!.level;
    expect(sea).toBe(height.mainRoad.start.position.y - 1 + options.waterLevel);
    for (let x = -5140; x <= -4900; x += 4) expect(relief(height, x)).toBeCloseTo(relief(natural, x), 7);
    for (const [i, site] of height.airports.entries())
      expect(Math.abs(site.elevation - sea - (natural.airports[i].elevation - natural.water!.level))).toBeLessThan(1);
  }
});

it.each([[5000, 500, -4], [500, 5000, -24]])('keeps bounded ocean terrain and remote runways at their own elevations for a %i m road', (road, land, waterLevel) => {
  const options = { ...DEFAULT_OPTIONS, terrain: 'ocean' as const, waterCoverage: 50, waterLevel,
    elevationMode: 'fixed' as const, altitudeMin: road, altitudeMax: road,
    mountainHeight: 'range' as const, mountainMin: land, mountainMax: land };
  const generator = new TerrainGenerator('CLOUD-ISLES', options);
  const h = generator.height, field = h.water!, corridor = new RoadCorridor([], options);
  expect(field.level).toBe(road - 1 + options.waterLevel);
  expect(h.naturalSample(-5140, 20100)).toBe(land);
  expect(h.sample(-5140, 20100)).toBe(h.surface(-5140, 20100, corridor));
  const hub = h.airports[0];
  expect(h.surface(hub.x, hub.z - 400, corridor)).toBe(hub.elevation);
  const rail = railWorld(9600, h.metroLine.centerZ(9600));
  expect(h.surface(rail.x, rail.z, corridor)).toBeCloseTo(hub.elevation + h.metroLine.railY(9600) - .65);
  const ramp = { x: -5140, y: road - 50, z: 20000, nx: 0, ny: 1, nz: 0, ground: 1 };
  const access = new RoadCorridor([{ a: ramp, b: { ...ramp, z: 20200 } }], options);
  expect(h.surface(ramp.x, 20100, access)).toBeCloseTo(ramp.y - .08);
  for (const site of h.airports.slice(1)) {
    expect(site.elevation).toBe(land);
    expect(h.surface(site.x, site.z - 400, corridor)).toBe(land);
    const tile = generator.generate(Math.floor(site.x / 256), Math.floor((site.z - 400) / 256), 8);
    expect(tile.water).toBeUndefined();
    for (let i = 1; i < tile.positions.length; i += 3) expect(tile.positions[i]).toBe(land);
  }
  const maxStep = (x: number, z: number, length: number) => {
    let prev = h.surface(x, z, corridor), steepest = 0;
    for (let offset = 4; offset <= length; offset += 4) {
      const y = h.surface(x + offset, z, corridor);
      steepest = Math.max(steepest, Math.abs(y - prev));
      prev = y;
    }
    return steepest;
  };
  expect(maxStep(-5140, 20100, 240)).toBeLessThan(8);
  expect(maxStep(-1600, -5000, 4400)).toBeLessThan(18);
  const remote = h.airports[1];
  expect(maxStep(remote.x + remote.halfWidth, remote.z - 400, 6000)).toBeLessThan(8);
});

it('keeps descending island tracks clear of the rendered shore with the main road loaded', () => {
  const options = { ...DEFAULT_OPTIONS, terrain: 'ocean' as const,
    elevationMode: 'fixed' as const, altitudeMin: 500, altitudeMax: 5000, elevationDirection: 'down' as const,
    mountainHeight: 'range' as const, mountainMin: 500, mountainMax: 500 };
  const generator = new TerrainGenerator('CLOUD-ISLES', options);
  const h = generator.height, line = h.metroLine;
  const spine = new RoadSpine(h.mainRoad);
  while (!spine.update(railWorld(27500, 0).z, 8)) { /* stream to the railway */ }
  const bridges = new BridgeDetector(h, options).detect(spine.samples);
  const tunnels = new TunnelDetector(h, options).detect(spine.samples, bridges);
  const corridor = RoadCorridor.fromSamples(spine.samples, bridges, options, tunnels);
  for (const mile of [27500, 28400]) {
    expect(line.inTunnel(mile)).toBe(false);
    const { x, z } = railWorld(mile, line.centerZ(mile)), cx = Math.floor(x / 256), cz = Math.floor(z / 256);
    const tile = generator.generate(cx, cz, 64, corridor.forChunk(cx, cz), [], false);
    const mesh = new TerrainSurface(64, tile.positions);
    expect(mesh.sample(x - cx * 256, z - cz * 256).height).toBeCloseTo(h.airports[0].elevation + line.railY(mile) - .65, 1);
    if (mile === 28400) {
      const { position: road, distance } = spine.nearest(x, z)!;
      expect(tunnels.some(t => t.start.distance <= distance && distance <= t.end.distance)).toBe(true);
      expect(mesh.sample(road.x - cx * 256, road.z - cz * 256).height).toBeGreaterThan(road.y + 11);
      expect(h.surface(road.x, road.z, corridor, undefined, road.y + 2)).toBeCloseTo(road.y - .08);
    }
  }
});

it('spans the rendered island coast with a bridge instead of a tunnel above the sea', () => {
  const options = { ...DEFAULT_OPTIONS, terrain: 'ocean' as const, waterCoverage: 100, routeStyle: 0 as const,
    elevationMode: 'fixed' as const, altitudeMin: 500, altitudeMax: 5000,
    mountainHeight: 'range' as const, mountainMin: 5000, mountainMax: 5000 };
  const generator = new TerrainGenerator('CLOUD-ISLES', options), h = generator.height;
  const spine = new RoadSpine(h.mainRoad), network = new RoadNetwork(h.seed, h, options, spine);
  for (let i = 0; i < 150 && !network.update(128, -12000, undefined, 4000); i++) { /* stream */ }
  const { ready, bridges, tunnels } = network.active;
  expect(ready).toBe(true);
  const { position: { x, y, z }, distance } = spine.nearest(128, -12000)!;
  const cx = Math.floor(x / 256), cz = Math.floor(z / 256);
  const corridor = RoadCorridor.fromSamples(spine.samples, bridges, options, tunnels);
  const tile = generator.generate(cx, cz, 64, corridor.forChunk(cx, cz), [], false);
  const mesh = new TerrainSurface(64, tile.positions);
  const ground = mesh.sample(x - cx * 256, z - cz * 256).height;
  expect(ground).toBeLessThan(y - options.bridgeHeight);
  expect(tunnels.some(t => t.start.distance <= distance && distance <= t.end.distance)).toBe(false);
  expect(bridges.some(b => b.start.distance <= distance && distance <= b.end.distance)).toBe(true);
  expect(h.naturalSample(x, z)).toBe(5000);
  expect(h.sample(x, z)).toBeCloseTo(ground, 3);
  expect(h.sample(550, -5700)).toBe(h.surface(550, -5700, undefined));
});

it('includes terraced valleys and glacial troughs in the seeded landscape mix', () => {
  const regions = new TerrainRegions('CLOUD-WILDS', 2500), kinds = new Set<string>();
  for (let x = -15000; x <= 15000; x += 1300) for (let z = -18000; z <= 18000; z += 1200) {
    const weights = regions.at(x, z);
    for (const [kind, w] of weights) if (w > .85) kinds.add(kind);
  }
  expect(kinds.size).toBe(12);
  for (const terrain of ['terraces', 'glacial'] as const) {
    expect(kinds.has(terrain)).toBe(true);
    expect(validWorldOptions({ ...DEFAULT_OPTIONS, terrain })).toBe(true);
  }
  const flora = new BiomeSystem('banks', 'terraces'), ice = new BiomeSystem('banks', 'glacial');
  expect(ice.sample(0, 0, 2400, 1).weights.snow).toBeGreaterThan(.9);
  expect(flora.sample(0, 0, 2400, 1).weights.snow).toBeLessThan(.1);
});

it.each(['badlands', 'karst'] as const)('rounds %s peaks instead of producing thin height-field spikes', terrain => {
  const height = new HeightFunction('CLOUD-ROAD-001', terrain);
  let steepest = 0, roughest = 0;
  for (let x = -2000; x <= 2000; x += 8) for (let z = -2000; z <= 2000; z += 24) {
    const a = height.sample(x - 4, z), b = height.sample(x, z), c = height.sample(x + 4, z);
    steepest = Math.max(steepest, Math.abs(c - a) / 8);
    roughest = Math.max(roughest, Math.abs(a + c - 2 * b));
  }
  expect(steepest).toBeLessThan(6);
  expect(roughest).toBeLessThan(12);
});

it('offers distinct meadow hills, red-rock badlands and karst peaks with continuous seeded terrain', () => {
  const shapes: number[][] = [];
  for (const terrain of ['meadow', 'badlands', 'karst', 'volcanic', 'tundra', 'autumn', 'glacial', 'terraces'] as const) {
    const height = new HeightFunction('new-landforms', terrain), values: number[] = [];
    for (let x = -100000; x < 100000; x += 997) {
      const y = height.sample(x, x * 0.37); values.push(y);
      expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(6000);
      const delta = Math.abs(y - height.sample(x + 0.01, x * 0.37));
      expect(Math.abs(y - height.sample(x + 0.001, x * 0.37))).toBeLessThan(delta * 0.2 + 0.001);
    }
    shapes.push(values);
    const generator = new TerrainGenerator('new-landforms', { ...DEFAULT_OPTIONS, terrain });
    const a = generator.generate(-1, 0, 64), b = generator.generate(0, 0, 8);
    const edge = (data: typeof a, x: number) => {
      const result = new Map<number, number[]>();
      for (let i = 0; i < data.positions.length; i += 3) if (data.positions[i] === x) result.set(data.positions[i + 2], [data.positions[i + 1], ...data.normals.slice(i, i + 3), ...data.colors.slice(i, i + 3)]);
      return result;
    };
    expect(edge(a, 256)).toEqual(edge(b, 0));
    expect(generator.generate(-1, 0, 64)).toEqual(a);
  }
  for (let i = 0; i < shapes.length; i++) for (let j = i + 1; j < shapes.length; j++) expect(shapes[i]).not.toEqual(shapes[j]);
  expect(new BiomeSystem('new-landforms', 'badlands').sample(128, 128, 900, 1).weights.desert).toBeGreaterThan(0.8);
  expect(new BiomeSystem('new-landforms', 'meadow').sample(128, 128, 900, 1).weights.valley).toBeGreaterThan(0.6);
});

it('gives new climates normalized habitats and appropriate vegetation', () => {
  const volcanic = new BiomeSystem('ecology', 'volcanic'), tundra = new BiomeSystem('ecology', 'tundra');
  expect(volcanic.treeDensity).toBeLessThan(0.2); expect(tundra.treeDensity).toBeLessThan(0.2);
  for (const terrain of ['volcanic', 'tundra', 'autumn', 'glacial', 'terraces'] as const) for (const h of [300, 1000, 2200, 3500]) {
    const biome = new BiomeSystem('ecology', terrain).sample(128, -128, h, 0.85);
    expect(Object.values(biome.weights).reduce((a, b) => a + b)).toBeCloseTo(1, 8);
    expect(biome.color.every(v => v >= 0 && v <= 1)).toBe(true);
    expect(biome.weights.desert).toBe(0);
  }
  expect(tundra.sample(0, 0, 1800, 1).weights.snow).toBeGreaterThan(0.9);
});
