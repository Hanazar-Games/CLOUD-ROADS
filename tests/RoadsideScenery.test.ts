import { expect, it, vi } from 'vitest';
import { Matrix4, Scene, Vector3 } from 'three';
import { RoadSpine } from '../src/road/RoadSpine';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { TerrainSurface } from '../src/terrain/TerrainSurface';
import { TunnelDetector } from '../src/tunnel/TunnelDetector';
import { RoadsideScenery } from '../src/road/RoadsideScenery';
import { RoadGenerator } from '../src/road/RoadGenerator';
import { RoadSegment } from '../src/road/RoadSegment';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { DEFAULT_OPTIONS, WORLD_TRIPS } from '../src/world/WorldOptions';
import { BridgeDetector } from '../src/bridge/BridgeDetector';

it('grounds roadside rows and utilities, restricts screens to bridges, and releases all resources', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'avenue' as const }, terrain = { sample: () => 100, surface: () => 100 };
  const start = new RoadGenerator('scenery', terrain).start; start.heading = 0; start.position = { x: 0, y: 100, z: 0 };
  const segment = new RoadSegment(start, 0, 0, 6000), samples = Array.from({ length: 3001 }, (_, i) => segment.sample(i / 3000));
  const scene = new Scene(), mesh = new RoadsideScenery(scene, 'scenery', options), corridor = RoadCorridor.fromSamples(samples, [], options);
  mesh.update(samples, [], [], [], corridor, terrain, 1, 0, 0, true);
  expect(mesh.hardware.count).toBeGreaterThan(500); expect(mesh.foliage.count).toBeGreaterThan(200);
  expect(mesh.wires.geometry.getAttribute('position').count).toBeGreaterThan(100); expect(mesh.screens.count).toBe(0);
  for (const batch of [mesh.hardware, mesh.trunks, mesh.foliage]) {
    expect(batch.instanceMatrix.updateRanges).toEqual([{ start: 0, count: batch.count * 16 }]);
    expect(batch.instanceColor?.updateRanges).toEqual([{ start: 0, count: batch.count * 3 }]);
  }
  const trees = mesh.foliage.count, trunks = mesh.trunks.count;
  const treeBuffers = mesh.trunks.instanceMatrix.array.slice();
  mesh.update(samples, [], [], [], corridor, terrain, 1, 0, 0, true, false);
  expect(mesh.foliage.visible).toBe(false); expect(mesh.trunks.visible).toBe(false);
  expect(mesh.hardware.visible).toBe(true); expect(mesh.wires.visible).toBe(true);
  mesh.update(samples, [], [], [], corridor, terrain, 1, 0, 0, true, true);
  expect(mesh.foliage.visible).toBe(true); expect(mesh.trunks.visible).toBe(true);
  expect(mesh.foliage.count).toBe(trees); expect(mesh.trunks.count).toBe(trunks);
  expect(mesh.trunks.instanceMatrix.array).toEqual(treeBuffers);
  const buffers = mesh.hardware.instanceMatrix.array.slice();
  mesh.update(samples, [], [], [], corridor, terrain, 1, 5120, -5120, true);
  expect(mesh.hardware.instanceMatrix.array).toEqual(buffers);
  const bridges = new BridgeDetector({ sample: () => 0 }, options).detect(samples);
  mesh.update(samples, bridges, [], [], corridor, terrain, 2, 0, 0, true);
  expect(mesh.screens.count).toBeGreaterThan(0); expect(mesh.foliage.count).toBe(0);
  expect(mesh.wires.geometry.getAttribute('position').count).toBe(0);
  mesh.update([], [], [], [], corridor, terrain, 3, 0, 0, true);
  expect(mesh.screens.count).toBe(0); expect(mesh.hardware.count).toBe(0);
  mesh.dispose(); expect(scene.children).toHaveLength(0);
});

it('keeps the view of a station exit sign clear without losing the opposite row of trees', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'avenue' as const, vegetationDensity: 1 };
  const terrain = { sample: () => 100, surface: () => 100 };
  const start = new RoadGenerator('trees', terrain).start;
  const road = new RoadSegment(start, 0, 0, 64);
  const samples = Array.from({ length: 33 }, (_, i) => road.sample(i / 32));
  const mesh = new RoadsideScenery(new Scene(), 'trees', options), corridor = RoadCorridor.fromSamples(samples, [], options);
  mesh.update(samples, [], [], [], corridor, terrain, 1, 0, 0, true, true,
    [{ sample: samples[19], side: 1, label: '云海005站出口', km: '0.3' }]);
  expect(mesh.foliage.count).toBe(3);
  const matrix = new Matrix4();
  mesh.foliage.getMatrixAt(0, matrix);
  expect(matrix.elements[12]).toBeLessThan(0);
  mesh.dispose();
});

it('keeps the span between utility wire samples clear of a crossing road', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'avenue' as const }, terrain = { sample: () => 100, surface: () => 100 };
  const start = { ...new RoadGenerator('scenery', terrain).start, routeId: 'root', heading: 0, grade: 0, distance: 0,
    position: { x: 0, y: 100, z: 0 } };
  const main = new RoadSegment(start, 0, 0, 384);
  const samples = [main.sample(0), main.sample(.5), main.sample(1)];
  const crossing = new RoadSegment({ ...start, routeId: 'upper', heading: Math.PI / 2,
    position: { x: 10, y: 126, z: -204 } }, Math.PI / 2, 0, 55);
  const corridor = RoadCorridor.fromSamples(samples, [], options);
  const upper = RoadCorridor.fromSamples([crossing.sample(0), crossing.sample(1)], [], options);
  const scenery = new RoadsideScenery(new Scene(), 'scenery', options);
  scenery.update(samples, [], [], [], corridor, terrain, 1, 0, 0, true);
  expect(scenery.wires.geometry.attributes.position.count).toBeGreaterThan(0);
  const poles = scenery.hardware.count;
  scenery.update(samples, [], [], [], new RoadCorridor([...corridor.edges, ...upper.edges], options), terrain, 2, 0, 0, true);
  expect(scenery.hardware.count).toBe(poles);
  expect(scenery.wires.geometry.attributes.position.count).toBe(0);
  scenery.dispose();
});

it('grounds island pylon legs and trees on the shaped coast and the uploaded mesh without moving the wires', () => {
  const seed = 'CLOUD-ISLES', options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) };
  const generator = new TerrainGenerator(seed, options), terrain = generator.height;
  const road = new RoadSpine(terrain.mainRoad);
  while (!road.update(-1800, 32)) { /* load the coastal road */ }
  const spans = new BridgeDetector(terrain, options).detect(road.samples);
  const tunnels = new TunnelDetector(terrain, options).detect(road.samples, spans);
  const corridor = RoadCorridor.fromSamples(road.samples, spans, options, tunnels);
  let surface: TerrainSurface | undefined;
  const tiles = { surfaceRevision: 0, renderedHeight: vi.fn((x: number, z: number) =>
    x >= 0 && x < 256 && z >= -1792 && z < -1536 ? surface?.sample(x, z + 1792).height : undefined) };
  const scenery = new RoadsideScenery(new Scene(), seed, options, tiles);
  const update = () => scenery.update(road.samples, spans, tunnels, [], corridor, terrain, 1, 0, 0, true);
  update();
  const wires = scenery.wires.geometry.attributes.position.array.slice();
  expect(wires.length).toBeGreaterThan(0);
  const matrix = new Matrix4(), scale = new Vector3(), position = new Vector3();
  const check = () => {
    const tops: number[] = [];
    for (const mesh of [scenery.hardware, scenery.trunks]) for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      scale.setFromMatrixScale(matrix);
      const base = Math.abs(scale.x - 1.3) < .001;
      if (mesh === scenery.hardware && !base && Math.abs(scale.x - .34) > .001) continue;
      const { x, y, z } = position.setFromMatrixPosition(matrix).add(mesh.position);
      if (base && Math.hypot(x - 203.76, z + 1788.56) < 4) tops.push(y + scale.y / 2);
      const radius = base ? .65 : 0;
      for (const dx of [-radius, radius]) for (const dz of [-radius, radius]) {
        const height = tiles.renderedHeight(x + dx, z + dz) ?? terrain.surface(x + dx, z + dz, corridor);
        expect(y - scale.y / 2).toBeLessThan(height + .01);
      }
    }
    expect(tops).toHaveLength(4);
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(.001);
    return tops;
  };
  const before = check(), colorVersion = scenery.hardware.instanceColor!.version;
  for (const cells of [8, 16, 64] as const) {
    surface = new TerrainSurface(cells, generator.generate(0, -7, cells, corridor.forChunk(0, -7), [], false).positions);
    tiles.surfaceRevision++;
    update();
    check().forEach((top, index) => expect(top).toBeCloseTo(before[index], 4));
    expect(scenery.wires.geometry.attributes.position.array).toEqual(wires);
    expect(scenery.hardware.instanceColor!.version).toBe(colorVersion);
    expect(scenery.hardware.instanceMatrix.updateRanges).toEqual([{ start: 0, count: scenery.hardware.count * 16 }]);
    tiles.renderedHeight.mockClear();
    update();
    expect(tiles.renderedHeight).not.toHaveBeenCalled();
  }
  scenery.dispose();
});
