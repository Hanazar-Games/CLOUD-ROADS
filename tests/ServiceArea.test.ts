import { expect, it } from 'vitest';
import { ServicePlanner } from '../src/service/ServicePlanner';
import { SERVICE_SEARCH_RADIUS, serviceTarget } from '../src/service/ServiceSchedule';
import { INTERCHANGE_EXTENT, JUNCTION_INTERVAL } from '../src/road/JunctionSchedule';
import { RoadGenerator } from '../src/road/RoadGenerator';
import { RoadSegment } from '../src/road/RoadSegment';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';
import { Raycaster, Scene, Vector3 } from 'three';
import { ServiceMesh } from '../src/service/ServiceMesh';
import { RoadSpine } from '../src/road/RoadSpine';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';

it('reserves the full multi-level interchange and its merge lanes before placing highway services', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const };
  for (let seed = 0; seed < 40; seed++) for (let id = 1; id < 10; id++) {
    const distance = serviceTarget(`stack-services-${seed}`, id, options);
    expect(Math.abs(distance - Math.round(distance / JUNCTION_INTERVAL) * JUNCTION_INTERVAL)).toBeGreaterThanOrEqual(INTERCHANGE_EXTENT + 1400);
  }
});
import { padPoint, ServiceTerrain } from '../src/service/ServiceTerrain';
import { RoadSigns } from '../src/road/RoadSigns';
import { BridgeDetector } from '../src/bridge/BridgeDetector';

it('does not reassign station road edges to a garage relocated after planning', () => {
  const edge = (x: number) => ({ a: { x, y: 20, z: 80, slopeX: 0, slopeZ: 0 }, b: { x, y: 20, z: 84, slopeX: 0, slopeZ: 0 } });
  const garage = { pads: [], access: [], barriers: [], elevated: false };
  const station = { ...garage, access: [edge(128)] };
  const before = new RoadCorridor([], DEFAULT_OPTIONS, [garage, station]);
  const key = before.signature(0, 0);
  Object.assign(garage, { access: [edge(1024)], elevated: true });
  const after = new RoadCorridor([], DEFAULT_OPTIONS, [garage, station]);
  expect(before.signature(0, 0)).toBe(key);
  expect(after.signature(0, 0)).toBe(key);
  expect(after.signature(4, 0)).not.toBe(before.signature(4, 0));
  const local = new ServiceTerrain(before.services.forChunk(0, 0));
  expect(local.height(128, 82, 70, Infinity, 4)).toBeCloseTo(19.62);
});

it('preserves shared corner normals across the seam of a long bent access road', () => {
  const point = (x: number, z: number, y: number) => ({ x, z, y, halfWidth: 8, slopeX: 0, slopeZ: 0 });
  const a = point(120, 126, 30), b = point(312, 126, 54), c = point(312, 228, 54);
  const road = (shared: boolean) => new RoadCorridor([], DEFAULT_OPTIONS, [
    { pads: [], access: [{ a, b }], elevated: true, barriers: [] },
    { pads: [], access: [{ a: shared ? b : { ...b }, b: c }], elevated: true, barriers: [] },
  ]);
  const full = road(true), split = road(false);
  const atEdge = (terrain: ServiceTerrain) => terrain.height(256, 120, 80, Infinity, 4);
  expect(atEdge(full.services)).not.toBe(atEdge(split.services));
  for (const x of [0, 1]) {
    const tile = structuredClone(full.services.forChunk(x, 0));
    expect(atEdge(new ServiceTerrain(tile))).toBe(atEdge(full.services));
    expect(full.signature(x, 0)).not.toBe(split.signature(x, 0));
    expect(full.signature(x, 0)).toBe(road(true).signature(x, 0));
  }
});

it('keeps the banks of rotated race facilities and garage pits at the edge of a terrain tile', () => {
  const pad = { x: 480, z: 128, y: 80, halfWidth: 80, halfLength: 180, heading: Math.atan2(180, 80), grade: 0, side: 1 };
  const excavation = { x: 417, z: 128, y: 80, halfWidth: 78, halfLength: 82, heading: Math.atan2(82, 78), bottom: 49 };
  for (const shape of [{ pads: [pad] }, { pads: [], excavation }]) {
    const full = new ServiceTerrain([{ ...shape, barriers: [], elevated: false, access: [] }]);
    const local = new ServiceTerrain(full.forChunk(0, 0));
    expect(full.shoreClearance(258, 128)).toBeLessThan(36);
    expect(local.shoreClearance(258, 128)).toBe(full.shoreClearance(258, 128));
  }
});

it('supports elevated service platforms without filling the natural valley or interrupting the main bridge', () => {
  const samples = route(), terrain = { sample: () => 20 };
  const sites = new ServicePlanner('services', terrain).detect(samples);
  const bridges = new BridgeDetector(terrain).detect(samples);
  expect(bridges).toHaveLength(1);
  const corridor = RoadCorridor.fromSamples(samples, bridges, DEFAULT_OPTIONS, [], sites.map(site => site.ground));
  for (const site of sites) for (const pad of site.ground.pads) {
    expect(corridor.height(pad.x, pad.z, 20)).toBe(20);
    expect(corridor.height(site.sample.position.x, site.sample.position.z, 20)).toBe(20);
  }
  const scene = new Scene(), mesh = new ServiceMesh(scene, DEFAULT_OPTIONS, terrain);
  mesh.update(sites, 1, 0, 0); scene.updateMatrixWorld(true);
  expect(mesh.structures.count).toBeGreaterThan(40);
  expect(mesh.railings.count).toBeGreaterThan(40);
  const pad = sites[0].ground.pads[0], p = padPoint(pad, 0, -60, -5);
  const ray = new Raycaster(new Vector3(p.x, p.y, p.z), new Vector3(0, -1, 0));
  expect(ray.intersectObject(mesh.structures)[0]).toBeDefined();
  mesh.dispose(); expect(scene.children).toHaveLength(0);
});

const route = () => {
  const start = new RoadGenerator('services', { sample: () => 200 }).start;
  start.position.y = 200;
  const segment = new RoadSegment(start, 0, 0, 50000);
  return Array.from({ length: 25001 }, (_, i) => segment.sample(i / 25000));
};

it('spaces service areas 10–20 km apart and reproduces placement in overlapping windows', () => {
  const samples = route(), planner = new ServicePlanner('services', { sample: () => 200 });
  const sites = planner.detect(samples);
  expect(sites).toHaveLength(3);
  for (let i = 1; i < sites.length; i++) {
    expect(sites[i].sample.distance - sites[i - 1].sample.distance).toBeGreaterThanOrEqual(10000);
    expect(sites[i].sample.distance - sites[i - 1].sample.distance).toBeLessThanOrEqual(20000);
  }
  const target = serviceTarget('services', 2);
  const replay = new ServicePlanner('services', { sample: () => 200 }).detect(samples.filter(p => Math.abs(p.distance - target) < 4000));
  expect(replay).toEqual([sites[1]]);
  expect(new ServicePlanner('services', { sample: () => 200 }).detect(samples.slice(0, 1000))).toEqual([]);
});

it('leaves a long buried road intact and invalidates service sites when tunnel coverage arrives', () => {
  const samples = route(), terrain = { sample: () => 800 };
  expect(new ServicePlanner('services', terrain).detect(samples)).toEqual([]);
  const planner = new ServicePlanner('services', { sample: () => 200 });
  expect(planner.detect(samples, []).length).toBeGreaterThan(0);
  expect(planner.detect(samples, [{ start: samples[0], end: samples.at(-1)!, samples, openStart: true, openEnd: true }])).toEqual([]);
});

it.each(['mountain', 'highway'] as const)('grounds %s parking and access roads without changing the main carriageway', roadType => {
  const options = { ...DEFAULT_OPTIONS, roadType }, samples = route();
  const site = new ServicePlanner('services', { sample: x => Math.abs(x - 128) < 30 ? 200 : 220 }, options).detect(samples)[0];
  expect(site.ground.pads).toHaveLength(roadType === 'highway' ? 2 : 1);
  const corridor = RoadCorridor.fromSamples(samples, [], options, [], [site.ground]);
  for (const pad of site.ground.pads) {
    expect(corridor.height(pad.x, pad.z, 220)).toBeCloseTo(pad.y - 0.14, 4);
    expect(corridor.serviceCover(pad.x, pad.z)).toBe(true);
    for (const dx of [-25, 25]) for (const dz of [-60, 60]) expect(corridor.height(pad.x + dx, pad.z + dz, 220)).toBeLessThan(pad.y);
  }
  expect(corridor.height(site.sample.position.x, site.sample.position.z, 220)).toBeCloseTo(199.92, 4);
  expect(site.ground.access.length).toBeGreaterThan(20);
});

it('builds parking, buildings and access pavement, then rebases and releases every batch', () => {
  const site = new ServicePlanner('services', { sample: () => 200 }).detect(route())[0];
  const scene = new Scene(), mesh = new ServiceMesh(scene, DEFAULT_OPTIONS, { sample: () => 200 });
  mesh.update([site], 1, 0, 0);
  scene.updateMatrixWorld(true);
  const pad = site.ground.pads[0], ray = new Raycaster(new Vector3(pad.x, pad.y + 10, pad.z), new Vector3(0, -1, 0));
  const ground = ray.intersectObject(mesh.pavement)[0];
  expect(ground).toBeDefined();
  expect(ground.point.y).toBeCloseTo(pad.y, 3);
  expect(mesh.buildings.count).toBeGreaterThan(50);
  const roofCenter = padPoint(pad, 15, 28, 20), roofEdge = padPoint(pad, 25, 28, 20);
  ray.set(new Vector3(roofCenter.x, roofCenter.y, roofCenter.z), new Vector3(0, -1, 0));
  const ridge = ray.intersectObject(mesh.roofs)[0];
  ray.set(new Vector3(roofEdge.x, roofEdge.y, roofEdge.z), new Vector3(0, -1, 0));
  expect(ridge.point.y - ray.intersectObject(mesh.roofs)[0].point.y).toBeGreaterThan(1);
  expect(mesh.landscaping.count).toBeGreaterThan(0);
  expect(mesh.treeTrunks.count).toBeGreaterThan(0);
  mesh.update([site], 1, 0, 0, false);
  expect(mesh.landscaping.visible).toBe(false); expect(mesh.treeTrunks.visible).toBe(false);
  expect(mesh.buildings.visible).toBe(true); expect(mesh.pavement.visible).toBe(true);
  mesh.update([site], 1, 0, 0, true);
  expect(mesh.landscaping.visible).toBe(true); expect(mesh.treeTrunks.visible).toBe(true);
  expect(mesh.lampPositions.length).toBeGreaterThan(0);
  const data = mesh.pavement.geometry.getAttribute('position').array.slice();
  mesh.update([site], 1, 5120, -5120);
  expect(mesh.pavement.geometry.getAttribute('position').array).toEqual(data);
  mesh.update([], 2, 5120, -5120);
  expect(mesh.pavement.visible).toBe(false);
  mesh.dispose();
  expect(scene.children).toHaveLength(0);
});

it.each([
  ...[
    ...(['alpine', 'forest', 'desert', 'dunes'] as const).map(terrain => ({ terrain, routeStyle: 1 as const })),
    { terrain: 'forest' as const, routeStyle: 3 as const }, { terrain: 'desert' as const, routeStyle: 5 as const },
  ].flatMap(style => (['mountain', 'highway'] as const).flatMap(roadType => [6, 8, 10].map(roadWidth => ({ ...style, roadType, roadWidth })))),
  ...(['mountain', 'highway'] as const).map(roadType => ({ terrain: 'alpine' as const, routeStyle: 5 as const, roadType, roadWidth: 10, maxGrade: 0.4 })),
  { terrain: 'karst' as const, routeStyle: 5 as const, roadType: 'highway' as const, roadWidth: 10, maxGrade: 0.4 },
  ...(['meadow', 'badlands'] as const).map(terrain => ({ terrain, routeStyle: 5 as const, roadType: 'highway' as const,
    roadWidth: 10, maxGrade: 0.4, elevationMode: 'cycles' as const, climbMin: 300, climbMax: 900 })),
])(
  'keeps real $terrain $routeStyle $roadType $roadWidth m pavement above rendered terrain and access lanes clear', choice => {
  const seed = 'CLOUD-ROAD-001', options = { ...DEFAULT_OPTIONS, ...choice }, terrain = new HeightFunction(seed, choice.terrain, choice.roadType);
  const spine = new RoadSpine(seed, terrain, options), planner = new ServicePlanner(seed, terrain, options);
  let sites: ReturnType<ServicePlanner['detect']> = [];
  for (let id = 1; id <= 32 && !sites.length; id++) {
    while (!spine.advanceToDistance(serviceTarget(seed, id) + SERVICE_SEARCH_RADIUS + 64)) { /* Search exposed service sites. */ }
    sites = planner.detect(spine.samples);
  }
  const site = sites[0];
  expect(site).toBeDefined();
  const bridges = new BridgeDetector(terrain, options).detect(spine.samples);
  const corridor = RoadCorridor.fromSamples(spine.samples, bridges, options, [], sites.map(site => site.ground));
  const generator = new TerrainGenerator(seed, options), chunks = new Map<string, Float32Array>();
  const ground = (x: number, z: number) => {
    const cx = Math.floor(x / 256), cz = Math.floor(z / 256), key = `${cx},${cz}`;
    if (!chunks.has(key)) chunks.set(key, generator.generate(cx, cz, 64, corridor.forChunk(cx, cz), corridor.services.forChunk(cx, cz)).positions);
    const positions = chunks.get(key)!, gx = (x - cx * 256) / 4, gz = (z - cz * 256) / 4;
    const col = Math.floor(gx), row = Math.floor(gz), tx = gx - col, tz = gz - row;
    const at = (dx: number, dz: number) => positions[((row + dz) * 65 + col + dx) * 3 + 1];
    const a = at(0, 0), b = at(1, 0), c = at(0, 1), d = at(1, 1);
    return tx + tz <= 1 ? a + (b - a) * tx + (c - a) * tz : d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
  };
  const scene = new Scene(), mesh = new ServiceMesh(scene, options, terrain), signs = new RoadSigns(scene, options);
  mesh.update(sites, 1, 0, 0); signs.update(spine.samples, [], sites, 1, 0, 0); scene.updateMatrixWorld(true);
  for (const pad of site.ground.pads) {
    for (const x of [-30, 0, 30]) for (const along of [-72, 0, 72]) {
      const p = padPoint(pad, x, along);
      expect(corridor.distance(p.x, p.z, 100)).toBeGreaterThan(corridor.roadHalfWidth + 10);
      expect(p.y - ground(p.x, p.z), JSON.stringify({ x, along, point: p,
        exactGap: p.y - corridor.height(p.x, p.z, terrain.sample(p.x, p.z)), roadDistance: corridor.distance(p.x, p.z, 100) })).toBeGreaterThan(0.02);
    }
    for (const offset of [-2.8, 0, 2.8]) {
      const a = padPoint(pad, -pad.side * 27 + offset, -72, 1), b = padPoint(pad, -pad.side * 27 + offset, 72, 1);
      const start = new Vector3(a.x, a.y, a.z), direction = new Vector3(b.x, b.y, b.z).sub(start);
      const ray = new Raycaster(start, direction.clone().normalize(), 0, direction.length());
      expect(ray.intersectObjects([mesh.buildings, signs.posts])).toHaveLength(0);
    }
  }
  const clearances: { gap: number; distance: number; exactGap: number }[] = [];
  for (let i = 0; i < site.ground.access.length; i += 4) {
    const { a, b } = site.ground.access[i], length = Math.hypot(b.x - a.x, b.z - a.z);
    for (const offset of [-1, 0, 1].map(side => side * Math.min(3, ((a.halfWidth ?? 3.5) + (b.halfWidth ?? 3.5)) / 2 - 0.1))) {
      const x = (a.x + b.x) / 2 + (a.z - b.z) / length * offset, z = (a.z + b.z) / 2 + (b.x - a.x) / length * offset;
      if (corridor.distance(x, z, 100) <= corridor.roadHalfWidth + 1) continue;
      const y = (a.y + b.y) / 2 + 0.015 + ((a.slopeX + b.slopeX) * (a.z - b.z) + (a.slopeZ + b.slopeZ) * (b.x - a.x)) / (2 * length) * offset;
      clearances.push({ gap: y - ground(x, z), distance: corridor.distance(x, z, 100), exactGap: y - corridor.height(x, z, terrain.sample(x, z)) });
    }
  }
  expect(Math.min(...clearances.map(p => p.gap)), JSON.stringify(clearances.filter(p => p.gap < 0.01))).toBeGreaterThan(0.01);
  if (!site.ground.elevated && site.ground.crossover?.kind !== 'under') expect(Math.max(...clearances.map(p => p.gap)), JSON.stringify(clearances.filter(p => p.gap > 1.4))).toBeLessThan(1.4);
  else expect(mesh.structures.count).toBeGreaterThan(0);
  mesh.dispose(); signs.dispose(); expect(scene.children).toHaveLength(0);
}, 20_000);
