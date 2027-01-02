import { type InstancedMesh, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { World } from '../src/world/World';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { DEFAULT_OPTIONS, WORLD_TRIPS } from '../src/world/WorldOptions';
import { DrivingSurface } from '../src/vehicle/DrivingSurface';
import { DEFAULT_METRO_SETTINGS, readRailGeometry } from '../src/metro/MetroConfig';
import { railPose, railWorld } from '../src/metro/RailFrame';
import { CHUNK_SIZE, type ChunkRequest } from '../src/world/ChunkPlanner';

vi.mock('../src/terrain/TerrainWorkers', () => ({
  TerrainWorkers: class {
    capacity = 1;
    generate() { return new Promise(() => {}); }
    dispose() {}
  },
}));

const load = (world: World, camera: PerspectiveCamera, maxFrames = 1000) => {
  for (let frame = 0; frame < maxFrames; frame++) {
    world.update(camera);
    if (world.roadReady) return;
  }
  throw new Error('World did not finish its terrain and preloading corridor');
};

it('frames the caldera rim above its summit when opening the trip and returning home', () => {
  const seed = 'CLOUD-CALDERA', world = new World(new Scene(), seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) });
  try {
    const camera = new PerspectiveCamera(65, 1, .5, 7000);
    for (let i = 0; i < 2; i++) {
      world.resetCamera(camera);
      camera.updateMatrixWorld();
      const center = new Vector3(-790, 1060, -810);
      expect(camera.position.y).toBeGreaterThan(center.y + 250);
      center.project(camera);
      expect(Math.abs(center.x)).toBeLessThan(.25);
      expect(Math.abs(center.y)).toBeLessThan(.35);
      camera.position.set(0, 100, -5000);
      camera.rotation.y = Math.PI;
    }
  } finally { world.dispose(); }
});

it('keeps station crossings and the garage away from airport turns on a six-lane expressway', () => {
  const seed = 'CLOUD-MESA';
  const world = new World(new Scene(), seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed),
    roadType: 'highway', roadWidth: 12, roadLanes: 3, interchanges: false });
  try {
    const camera = new PerspectiveCamera();
    world.resetCamera(camera);
    camera.position.set(-107, world.road.generator.start.position.y + 595, 468);
    load(world, camera);
    const airport = world.connections.find(site => site.airport && site.ground.access.length)!;
    const crossings = world.connections.filter(site => site.crossroadSide);
    expect(airport.ground.access.filter(e => e.a.destination)).toHaveLength(8);
    const lights = world.serviceMesh.lampPositions.filter(p => Math.abs(p.z - 128) < 6 && p.x >= -300 && p.x <= 554);
    expect(lights.length).toBeGreaterThan(12);
    expect(lights.every(p => Math.abs(p.x - 128) > 140)).toBe(true);
    const { structures } = world.serviceMesh;
    const matrix = new Matrix4();
    for (let i = 0; i < structures.count; i++) {
      structures.getMatrixAt(i, matrix);
      if (matrix.elements[5] < 4) continue;
      const p = new Vector3().setFromMatrixPosition(matrix).add(structures.position);
      if (Math.abs(p.z - 128) > 160) continue;
      for (const route of world.network.routes) {
        const sample = route.road.nearest(p.x, p.z);
        if (!sample || sample.position.y > p.y + matrix.elements[5] / 2) continue;
        expect(Math.hypot(p.x - sample.position.x, p.z - sample.position.z)).toBeGreaterThan(18);
      }
    }
    expect(crossings.length).toBeGreaterThan(0);
    for (const site of crossings) {
      expect(site.sample.distance).toBeGreaterThan(airport.end + 70);
      expect(site.accessWindows).toHaveLength(2);
      expect(site.ground.access.some(e => e.a.direction)).toBe(false);
    }
    const garage = world.connections.find(site => site.id === -2);
    if (garage) expect(garage.start).toBeGreaterThan(airport.end);
    const surface = new DrivingSurface(world);
    for (const { a } of airport.ground.access) {
      if (!a.direction) continue;
      expect(surface.ceiling(a.x, a.z, a.y) - a.y).toBeGreaterThan(6);
    }
    const end = airport.ground.access.find(e => e.b.x === 560 && !e.b.direction)!.b;
    expect(end.halfWidth).toBeCloseTo(16.4);
    expect(world.airports.surface(end.x, end.z + 15)).toBeCloseTo(end.y + .015);
  } finally { world.dispose(); }
}, 30000);

it.each(['ground', 'surface', 'underground', 'viaduct'] as const)('levels the whole auto-extended %s station before generating terrain', structure => {
  const track = readRailGeometry({ structure, grade: 9, downhillGrade: 9, platformLength: 80, stationCurve: 100, tracks: 4 });
  const settings = { ...DEFAULT_METRO_SETTINGS, layout: { firstGap: 1200, secondGap: 1200, track }, consist: { cars: 25, carLength: 25, doors: 4 } };
  const world = new World(new Scene(), 'CLOUD-ROAD-001', DEFAULT_OPTIONS, settings);
  try {
    const { line, train } = world.metro;
    const worker = new TerrainGenerator(world.seed, world.options, line.layout).height.metroLine;
    let deviation = 0, climb = 0;
    for (const id of [0, 1, 2, 3, 5, 6, 9, 10, 11, 12, 21, 22]) {
      const station = line.stationAt(id), half = line.platformLength(station, train.length) / 2;
      expect(half).toBeCloseTo(train.length / 2, 6);
      const y = line.railY(station.x), floor = line.platform(station).y, lane = line.platformLanesAt(id).at(-1)!;
      climb += Math.abs(y - line.railY(line.stationX(id + 1)));
      for (const end of [station.x - half, station.x + half]) {
        const track = line.track(end, 'main', lane);
        expect(track.pitch).toBeCloseTo(0, 8);
        expect(track.bank).toBe(0);
      }
      for (let dx = -half; dx <= half; dx += 5) {
        const x = station.x + dx;
        const edge = line.platform(station, lane, x);
        deviation = Math.max(deviation, Math.abs(edge.y - floor), Math.abs(line.railY(x) - y),
          Math.abs(worker.railY(x) - y), Math.abs((line.pedestrianSurface(x, edge.z, train.length, floor + .05) ?? Infinity) - floor));
      }
    }
    expect(deviation).toBeLessThan(1e-6);
    expect(climb).toBeGreaterThan(1);
    expect(settings.layout.track!.platformLength).toBe(80);
  } finally { world.dispose(); }
});

it('uses the same seasonal materials for interchange decks, rails and road markings as service areas', () => {
  const world = new World(new Scene(), 'CLOUD-OCEAN', { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-OCEAN') });
  const { interchangeMesh: ramps, serviceMesh: service } = world;
  expect(ramps.slabs.material).toBe(ramps.decks.material);
  for (const [mesh, source] of [[ramps.decks, service.structures], [ramps.rails, service.railings],
    [ramps.markings, service.markings], [ramps.pavement, service.pavement]] as const) {
    expect(mesh.material.customProgramCacheKey()).toBe(source.material.customProgramCacheKey());
  }
  world.dispose();
});

it('preserves both airport tunnel bores across distant terrain rings without increasing cruise detail', () => {
  const track = readRailGeometry({ tracks: 1, radius: 600, curve: 60, curveBends: 6, bedWidth: 3.8, structure: 'underground',
    mainOnly: true, grade: 1, downhillGrade: 6, syncRoadGrade: false, platformLength: 300, flyovers: true });
  const world = new World(new Scene(), 'ALIGN-31714', { ...DEFAULT_OPTIONS, terrain: 'mixed', roadType: 'highway',
    roadWidth: 12, routeStyle: 0, terrainRelief: 1.75, elevationMode: 'fixed', altitudeMin: 0, altitudeMax: 3600,
    elevationDirection: 'up', mountainHeight: 'range', mountainMin: 300, mountainMax: 5500 },
    { ...DEFAULT_METRO_SETTINGS, layout: { firstGap: 700, secondGap: 950, track } });
  const { chunks, metro: { line } } = world;
  const corridor = new RoadCorridor([]);
  const tileKey = ({ x, z }: { x: number; z: number }) => `${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`;
  const plan = ({ x, z }: { x: number; z: number }) => {
    chunks.update(x, z, { x: 0, z: -1 }, corridor);
    return Reflect.get(chunks, 'desired') as Map<string, ChunkRequest>;
  };
  try {
    const start = plan({ x: 128, z: 128 });
    expect([...start.values()].filter(tile => tile.cells === 64)).toHaveLength(25);
    expect(plan(railPose(line.track(3440))).get('2,-2')?.cells).toBe(64);
    const tiles = plan(railPose(line.track(3198)));
    expect(tiles.get('1,-3')?.cells).toBe(64);
    expect(tiles.get('-3,-3')?.cells).toBe(8);
    const { inner, outer } = line.airportTunnelSection(3664);
    expect(tiles.get(tileKey(railWorld(3664, (inner + outer) / 2)))?.cells).toBe(64);
    const entrance = railPose(line.track(line.airport.platformEnd + 50, 'airport'));
    const trench = plan(entrance);
    const far = railPose(line.track(line.airport.platformEnd + 1250, 'airport'));
    expect(trench.get(tileKey(far))?.cells).toBe(64);
    chunks.setFlightStreaming(1500, 220);
    expect([...plan(railPose(line.track(3198))).values()].every(tile => tile.cells === 8)).toBe(true);
  } finally { world.dispose(); }
});

it('turns out of the airport toward the longitudinal garage road without laying a second road', () => {
  const scene = new Scene(), world = new World(scene, 'CLOUD-ROAD-001');
  const { line } = world.metro, { platformEnd, join } = line.airport;
  const camera = new PerspectiveCamera();
  const spawn = world.metro.platform(line.stationAt(0));
  camera.position.set(spawn.x, spawn.y + 2, spawn.z);
  world.update(camera);
  scene.updateMatrixWorld(true);
  const root = scene.getObjectByName('cloud-metro-line')!;
  const point = (s: number) => {
    const p = line.track(s, 'airport');
    const v = root.localToWorld(new Vector3(p.x, p.y, p.z));
    return { x: v.x + world.origin.x, z: v.z + world.origin.z };
  };
  const start = point(platformEnd), turn = point(platformEnd + 500), exit = point(join), far = point(join + 16000);
  expect(start.x).toBeGreaterThan(3000);
  expect(start.x - turn.x).toBeGreaterThan(160);
  expect(start.x - exit.x).toBeGreaterThan(1300);
  expect(far.z - exit.z).toBeLessThan(-15000);
  const road = world.road;
  while (!road.update(exit.z)) { /* stream the airport end of the road */ }
  const main = road.nearest(exit.x, exit.z)!.position;
  expect(Math.hypot(exit.x - main.x, exit.z - main.z)).toBeLessThan(450);
  expect(Math.abs(far.x - exit.x)).toBeLessThan(900);
  expect(world.network.routes.map(r => r.id)).toEqual(['root', 'back']);
  expect(world.metro.surface(spawn.x, spawn.z, spawn.y + .1)).toBeCloseTo(spawn.y);
  world.dispose();
});

it('keeps the station approach rendered, drivable and clear of terrain after streaming back from the road', () => {
  const world = new World(new Scene(), 'CLOUD-ROAD-001'), camera = new PerspectiveCamera();
  const surface = new DrivingSurface(world), line = world.metro.line, station = line.stationAt(0);
  const spawn = world.metro.entrance(station);
  camera.position.set(spawn.x, spawn.y + 2, spawn.z);
  load(world, camera);
  const road = () => world.connections.find(site => site.stationId === 0)!;
  const site = road();
  expect(site).toBeDefined();
  expect(world.serviceMesh.pavement.visible).toBe(true);
  for (const { a } of site.ground.access) {
    surface.level = a.y + .015;
    expect(surface.sample(a.x, a.z).height).toBeCloseTo(a.y + .015, 2);
    expect(world.sampleGround(a.x, a.z).height).toBeLessThan(a.y + .02);
  }
  for (const p of [site.sample.position, spawn]) {
    camera.position.set(p.x - world.origin.x, p.y + 2, p.z - world.origin.z);
    load(world, camera);
    expect(road().sample.distance).toBeCloseTo(site.sample.distance);
    expect(road().ground.access).toEqual(site.ground.access);
  }
  world.dispose();
});

it('seats roadside trees during a stationary metro terrain upload without rebuilding the road', () => {
  const seed = 'CLOUD-ISLES', options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) };
  const world = new World(new Scene(), seed, options), camera = new PerspectiveCamera();
  camera.position.set(224, 60, -2682);
  load(world, camera);
  const { trunks } = world.roadside, matrix = new Matrix4();
  const base = (index: number) => {
    trunks.getMatrixAt(index, matrix);
    return new Vector3(0, -.5, 0).applyMatrix4(matrix).add(trunks.position);
  };
  const tree = Array.from({ length: trunks.count }, (_, i) => i).find(i => {
    const p = base(i);
    return !world['corridor'].serviceCover(p.x + world.origin.x, p.z + world.origin.z);
  });
  expect(tree).toBeDefined();
  const point = base(tree!), initial = point.y;
  const treeX = point.x + world.origin.x, treeZ = point.z + world.origin.z;
  expect(world['corridor'].serviceCover(treeX, treeZ)).toBe(false);
  let revision = world.chunks.surfaceRevision;
  vi.spyOn(world.chunks, 'surfaceRevision', 'get').mockImplementation(() => revision);
  vi.spyOn(world.chunks, 'update').mockImplementationOnce(() => { revision++; });
  vi.spyOn(world.chunks, 'renderedHeight').mockImplementation((x, z) =>
    Math.hypot(x - treeX, z - treeZ) < .1 ? initial - 1 : undefined);
  const rebuild = vi.spyOn(world.roadside, 'update');
  world.update(camera, true, undefined, undefined, true);
  expect(base(tree!).y).toBeLessThan(initial - 1);
  expect(rebuild).not.toHaveBeenCalled();
  world.dispose();
});

it('seats railway piers in the upload frame and leaves unchanged terrain alone', () => {
  const track = readRailGeometry({ structure: 'viaduct' });
  const scene = new Scene(), world = new World(scene, 'PIER-UPLOAD', DEFAULT_OPTIONS, {
    ...DEFAULT_METRO_SETTINGS, layout: { ...DEFAULT_METRO_SETTINGS.layout, track },
  });
  const camera = new PerspectiveCamera(), at = railPose(world.metro.line.track(8560));
  const elevation = world.metro.elevation;
  camera.position.set(at.x, elevation + at.y + 5, at.z);
  load(world, camera);
  const piers = scene.getObjectByName('rail-bridge-piers')!.children[0] as InstancedMesh;
  const heights = () => {
    const base = new Matrix4(), shaft = new Matrix4();
    piers.getMatrixAt(0, base);
    piers.getMatrixAt(2, shaft);
    return { base: base.elements[13], top: shaft.elements[13] + shaft.elements[5] / 2 };
  };
  const top = heights().top;
  let revision = world.chunks.surfaceRevision;
  vi.spyOn(world.chunks, 'surfaceRevision', 'get').mockImplementation(() => revision);
  const sample = vi.spyOn(world.chunks, 'renderedHeight');
  const upload = vi.spyOn(world.chunks, 'update').mockImplementation(() => {});
  for (const [mode, height] of [['normal', -150], ['stream', -200], ['flight', -250]] as const) {
    upload.mockImplementationOnce(() => { revision++; sample.mockReturnValue(elevation + height); });
    const update = () => world.update(camera, true, undefined, undefined, mode === 'stream', undefined, mode === 'flight');
    update();
    expect(heights().base).toBeCloseTo(height + .3, 3);
    expect(heights().top).toBeCloseTo(top, 4);
    sample.mockClear();
    update();
    expect(sample).not.toHaveBeenCalled();
  }
  world.dispose();
});

it('streams the original garage road at a distant station without an additional road', () => {
  const track = readRailGeometry({ structure: 'viaduct', roadOffset: 90, roadVariation: 70 });
  const world = new World(new Scene(), 'DISTANT-PLATFORM', DEFAULT_OPTIONS, {
    ...DEFAULT_METRO_SETTINGS, layout: { ...DEFAULT_METRO_SETTINGS.layout, track },
  });
  const camera = new PerspectiveCamera(), { line } = world.metro;
  const station = line.stationAt(120), point = railPose(line.track(station.x));
  camera.position.set(point.x, world.metro.elevation + point.y + 5, point.z);
  // The 194 km jump can use the entire frame budget on a single segment.
  load(world, camera, 2500);
  expect(world.road.generated).toBeLessThanOrEqual(2500);
  expect(world.network.active.id).toBe('root');
  expect(world.network.routes.some(route => route.id === 'rail-corridor')).toBe(false);
  expect(world.roadMesh.mesh.visible).toBe(true);
  const garage = world.road.nearest(point.x, point.z)!.position;
  expect(Math.hypot(garage.x - point.x, garage.z - point.z)).toBeLessThan(500);
  const platform = world.metro.platform(station);
  expect(world.metro.surface(platform.x, platform.z, platform.y + .1)).toBeCloseTo(platform.y);
  world.dispose();
}, 30000);

it('keeps contact at the carved coast even below the original hillside', () => {
  const seed = 'CLOUD-COAST', options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) };
  const world = new World(new Scene(), seed, options);
  const tile = new TerrainGenerator(seed, options).generate(0, -2, 64);
  const corridor = new RoadCorridor([], options);
  let checked = 0;
  for (let i = 0; i < tile.positions.length; i += 3) {
    const x = tile.positions[i], y = tile.positions[i + 1], z = tile.positions[i + 2] - 512;
    const shore = world.height.water!.distance(x, z, corridor);
    if (shore < 0 || shore > 16 || world.height.sample(x, z) < y + 2) continue;
    expect(world.groundHeight(x, z, y + 1)).toBeCloseTo(y, 4);
    checked++;
  }
  expect(checked).toBeGreaterThan(0);
  world.dispose();
});

it('keeps surf close to the shoreline and reports the visible surface at sea', () => {
  const world = new World(new Scene(), 'CLOUD-OCEAN', { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-OCEAN') });
  const water = world.height.water!, z = -1200;
  let x = 128;
  while (x > -500 && water.distance(x, z) > 0) x--;
  expect(world.shoreAmbience(x, water.level + 2, z).surf).toBeGreaterThan(.75);
  expect(world.shoreAmbience(x, water.level + 250, z).surf).toBe(0);
  expect(world.shoreAmbience(-4000, water.level + 5, z)).toEqual({ surf: 0, offshore: true });
  expect(world.shoreAmbience(128, water.level + 5, z).offshore).toBe(false);
  const surface = world.sampleGround(-4000, z);
  expect(surface.height).toBe(water.level);
  expect(surface.water).toBe(true);
  expect(surface.normalY).toBe(1);
  expect(world.groundHeight(-4000, z)).toBeLessThan(surface.height);
  world.dispose();
});

it('measures cloud-view clearance above a river from the water surface', () => {
  const seed = 'CLOUD-RIVER', world = new World(new Scene(), seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) });
  const camera = new PerspectiveCamera(), water = world.height.water!;
  const z = -540;
  let x = -700;
  while (x < 0 && water.distance(x, z) >= -25) x++;
  expect(x).toBeLessThan(0);
  expect(world.shoreAmbience(x, water.level + 2, z).surf).toBeGreaterThan(0);
  camera.position.set(x, water.level + 200, z);
  world.roadReady = true;
  expect(world.inspectValley(camera, water.level + 79)).toBeDefined();
  const p = camera.position;
  expect(p.y - world.sampleGround(p.x, p.z).height).toBeGreaterThanOrEqual(80);
  world.dispose();
});

it('lets walkers and cars cross above the sea without letting them walk into deep water', () => {
  const seed = 'CLOUD-OCEAN', world = new World(new Scene(), seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) });
  const start = world.height.mainRoad.firstBridge!, { x, y } = start.position, field = world.height.water!;
  const center = start.position.z - world.options.landmarkLength / 2;
  expect(world.sampleGround(x, center).water).toBe(true);
  for (const height of [y, y - 14.53]) {
    const body = { x, y: height, z: center };
    expect(world.constrainShore(body, x, center + 40, .42)).toBe(false);
    expect(body.z).toBe(center);
  }
  let bank = center;
  while (bank < start.position.z && field.distance(x, bank) < 1) bank++;
  const walker = { x, y: field.level, z: bank - 10 };
  expect(field.distance(walker.x, walker.z)).toBeLessThan(-1.8);
  expect(world.constrainShore(walker, x, bank, .42)).toBe(true);
  expect(walker.z).toBe(bank);
  world.dispose();
});

it('keeps the offset single-track walkway open above the ocean after streaming a narrow road', () => {
  const seed = 'CLOUD-OCEAN', options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed), roadType: 'avenue' as const };
  const world = new World(new Scene(), seed, options, { ...DEFAULT_METRO_SETTINGS,
    layout: { ...DEFAULT_METRO_SETTINGS.layout, track: readRailGeometry({ tracks: 1 }) } });
  const x = 135.5, start = world.height.mainRoad.firstBridge!.position;
  let z = start.z - world.options.landmarkLength / 2;
  while (z < start.z && world.height.water!.distance(x, z) < -5) z++;
  const y = world.metro.surface(x, z)!;
  const camera = new PerspectiveCamera();
  camera.position.set(x, y + 2, z);
  load(world, camera);
  expect(world.sampleGround(x, z).water).toBe(true);
  expect(y).toBeGreaterThan(world.height.water!.level + 3);
  const walker = { x, y, z };
  expect(new DrivingSurface(world).constrainWalker(walker, x, z + .25)).toBe(false);
  expect(walker.z).toBe(z);
  world.dispose();
});

it('measures flight clearance to the ocean surface and keeps the seabed separate', () => {
  const seed = 'CLOUD-OCEAN', world = new World(new Scene(), seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) });
  const site = world.airports.sites[0], water = world.height.water!;
  expect(world.groundHeight(-4000, -1200)).toBeLessThan(water.level);
  expect(site.terrainHeight(-4000 - site.worldX, -1200 - site.worldZ)).toBe(water.level);
  expect(site.isWater(-4000 - site.worldX, -1200 - site.worldZ)).toBe(true);
  expect(site.isWater(0, 0)).toBe(false);
  const roof = vi.spyOn(world.chunks.waterfront, 'roofHeight').mockReturnValue(85);
  for (const airport of world.airports.sites) {
    expect(airport.waterfrontRoof?.(65 - airport.worldX, -1200 - airport.worldZ, 7, 12)).toBe(85);
    expect(roof).toHaveBeenLastCalledWith(65, -1200, 7, 12);
  }
  world.dispose();
});

it('drives through the buried airport link without snapping to terrain or the railway above', () => {
  const world = new World(new Scene(), 'CLOUD-ROAD-001');
  const surface = new DrivingSurface(world), z = 128;
  const initial = world.airports.surface(960, z)!;
  expect(surface.ceiling(960, z, initial) - initial).toBeGreaterThan(6);
  const camera = new PerspectiveCamera();
  world.resetCamera(camera);
  load(world, camera);
  const links = world.connections.filter(s => s.airport);
  expect(links).toHaveLength(2);
  for (const link of links) expect(link.accessWindows?.map(w => w.side).sort()).toEqual([-1, -1, 1, 1]);
  const ramps = links.flatMap(s => s.ground.access);
  expect(ramps.some(({ b }) => b.x === 560 && b.z === z && b.halfWidth === 10)).toBe(true);
  for (const { a } of ramps) {
    surface.level = a.y + .015;
    expect(surface.sample(a.x, a.z).height).toBeCloseTo(a.y + .015, 2);
  }
  for (let x = 560; x <= 3980; x += 4) {
    const road = world.airports.surface(x, z)!;
    expect(surface.sample(x, z, road + .5).height).toBeCloseTo(road);
    expect(world.groundHeight(x, z, road + 2)).toBeCloseTo(road);
    if (x < 764 || x > 3456) continue;
    surface.level = road;
    expect(surface.sample(x, z).height).toBeCloseTo(road);
    expect(surface.inTunnel(x, z)).toBe(true);
    expect(surface.ceiling(x, z, road) - road, `headroom at x=${x}`).toBeGreaterThan(6);
    expect(world.groundHeight(x, z)).toBeGreaterThan(road + 8);
  }
  world.dispose();
}, 30000);

it('starts above the original road and shares airport pavement with ground vehicles', () => {
  const world = new World(new Scene(), 'STARTING-HUB'), camera = new PerspectiveCamera();
  world.resetCamera(camera);
  const site = world.airports.sites[0];
  expect(camera.position.x).toBe(128);
  expect(camera.position.z).toBe(128);
  const x = site.worldX, z = site.worldZ + site.runway.center;
  expect(world.groundHeight(x, z)).toBeCloseTo(site.elevation + .45);
  expect(world.sampleGround(x, z).height).toBeCloseTo(site.elevation);
  const surface = new DrivingSurface(world);
  expect(surface.sample(x, z)).toEqual({ height: site.elevation + .45, grip: 1 });
  world.dispose();
});

it('keeps the light count stable when the primary garage is culled on the ocean route', () => {
  const scene = new Scene(), world = new World(scene, 'CLOUD-OCEAN', { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-OCEAN') });
  const camera = new PerspectiveCamera();
  world.resetCamera(camera);
  load(world, camera);
  const counts = () => {
    const lights = { PointLight: 0, HemisphereLight: 0 };
    scene.traverseVisible(o => { if (o.type === 'PointLight' || o.type === 'HemisphereLight') lights[o.type]++; });
    return lights;
  };
  const expected = counts(), garage = world.garage.position;
  expect(world.garageMesh.root.visible).toBe(true);
  const fill = scene.getObjectByProperty('type', 'HemisphereLight');
  camera.position.set(garage.x - world.origin.x, garage.y - 4, garage.z - world.origin.z);
  world.update(camera, false);
  expect(fill).toMatchObject({ intensity: 1.7 });
  camera.position.x += 150;
  world.update(camera, false, undefined, undefined, true);
  expect(fill).toMatchObject({ intensity: 0 });
  camera.position.set(garage.x - world.origin.x, garage.y + 1, garage.z - world.origin.z - 2000);
  load(world, camera);
  expect(world.garageMesh.root.visible).toBe(false);
  expect(counts()).toEqual(expected);
  world.dispose();
  expect(scene.children).toHaveLength(0);
});

it.each(['alpine', 'forest', 'desert', 'mars'] as const)('gives the standalone garage a road entrance in %s terrain', terrain => {
  const scene = new Scene(), world = new World(scene, `GARAGE-${terrain}`, { ...DEFAULT_OPTIONS, terrain });
  const camera = new PerspectiveCamera(); world.resetCamera(camera); load(world, camera);
  expect(world.garage.ground.access.length).toBeGreaterThan(512);
  expect(world.connections.some(site => site.ground === world.garage.ground && site.accessWindows?.length === 4)).toBe(true);
  const last = world.garage.point(64, -80);
  expect(world.garage.ground.access.some(({ b }) => Math.hypot(b.x - last.x, b.y - last.y, b.z - last.z) < 0.01)).toBe(true);
  expect(world.garage.surface(last.x, last.z, last.y)).toBeCloseTo(last.y);
  world.dispose(); expect(scene.children).toHaveLength(0);
});

it('streams a reproducible valley crossing and keeps its viewing control safe during loading', () => {
  const scene = new Scene(), world = new World(scene, 'VALLEY-1', { ...DEFAULT_OPTIONS, landmarkBridges: false, valleyWidth: 0, terrain: 'forest', terrainFollow: 0.5, bridgeHeight: 1000 });
  const camera = new PerspectiveCamera(); world.resetCamera(camera);
  expect(world.inspectCrossing(camera)).toBeUndefined();
  for (let z = 128; z > -30000 && !world.crossings.length; z -= 4000) {
    camera.position.set(128 - world.origin.x, world.height.sample(128, z) + 450, z - world.origin.z);
    load(world, camera);
  }
  expect(world.crossings.length).toBeGreaterThan(0);
  expect(world.crossings.length).toBeLessThanOrEqual(3);
  const origin = { x: camera.position.x + world.origin.x, y: camera.position.y, z: camera.position.z + world.origin.z };
  const site = world.crossings[0];
  expect(world.inspectCrossing(camera)).toBeDefined();
  load(world, camera);
  expect(world.crossings.some(candidate => candidate.id === site.id)).toBe(true);
  world.resetCamera(camera); camera.position.set(origin.x, origin.y, origin.z); load(world, camera);
  expect(world.crossings[0].samples).toEqual(site.samples);
  world.dispose(); expect(scene.children).toHaveLength(0);
}, 20000);

it('preloads along the driving direction even when the camera looks the other way', () => {
  const world = new World(new Scene(), 'CLOUD-ROAD-001'), camera = new PerspectiveCamera();
  world.resetCamera(camera);
  const update = vi.spyOn(world.chunks, 'update');
  world.update(camera, true, Math.PI);
  const forward = update.mock.calls.at(-1)![2];
  expect(forward.x).toBeCloseTo(0);
  expect(forward.z).toBeCloseTo(1);
  world.dispose();
});

it('keeps flight terrain centered on the aircraft and streams before distant roads finish', () => {
  const world = new World(new Scene(), 'FLIGHT-CENTER'), camera = new PerspectiveCamera();
  world.resetCamera(camera); camera.position.y = 6000;
  const update = vi.spyOn(world.chunks, 'update');
  world.update(camera, false, 0, { x: 4608, y: 700, z: 228 }, true);
  const [x, z, , corridor] = update.mock.calls.at(-1)!;
  expect([x, z]).toEqual([4608, 228]); expect(corridor).not.toBeNull();
  world.dispose();
});

it('skips ground roads and renders only the basic terrain path at cruise altitude', () => {
  const scene = new Scene(), world = new World(scene, 'FLIGHT-ONLY'), camera = new PerspectiveCamera();
  const scenery = scene.getObjectByName('ground-scenery')!;
  const generateRoads = vi.spyOn(world.network, 'update');
  const updateTerrain = vi.spyOn(world.chunks, 'update');
  const position = { x: 128, y: 5500, z: 128 };
  world.update(camera, false, 0, position, false, 200, true);
  expect(generateRoads).not.toHaveBeenCalled();
  expect(scenery.visible).toBe(false);
  const basic = updateTerrain.mock.calls.at(-1)![3]!;
  expect(basic.forChunk(0, 0)).toHaveLength(0);
  expect(basic.services.forChunk(0, 0)).toHaveLength(0);
  world.update(camera, false, 0, { ...position, y: 450 }, true, 70);
  expect(generateRoads).toHaveBeenCalledOnce();
  expect(scenery.visible).toBe(true);
  expect(updateTerrain.mock.calls.at(-1)![3]).not.toBe(basic);
  world.dispose();
});

it('pauses and cancels service searches, visits consecutive sites and replays the first location', () => {
  const scene = new Scene(), world = new World(scene, 'CLOUD-ROAD-001'), camera = new PerspectiveCamera();
  world.resetCamera(camera);
  load(world, camera);
  const initial = camera.position.clone();
  world.requestServiceView();
  for (let i = 0; i < 5; i++) world.update(camera, false);
  expect(world.serviceSearchProgress).toBe(0);
  expect(camera.position).toEqual(initial);
  world.resetCamera(camera);
  expect(world.serviceSearchProgress).toBeNull();
  const visit = () => {
    let frames = 0;
    while (!world.roadReady && frames++ < 2000) world.update(camera);
    expect(world.roadReady).toBe(true);
    world.requestServiceView();
    while (world.serviceSearchProgress !== null && frames++ < 2000) world.update(camera);
    expect(world.serviceSearchProgress).toBeNull();
    expect(world.serviceView).toBeDefined();
    expect(world.roadReady).toBe(false);
    world.requestServiceView();
    expect(world.serviceSearchProgress).toBeNull();
    do { world.update(camera); } while (!world.roadReady && frames++ < 4000);
    expect(world.services).toHaveLength(1);
    expect(world.tunnels.some(span => span.start.distance < world.services[0].end + 160 && span.end.distance > world.services[0].start - 160)).toBe(false);
    return world.services[0];
  };
  const first = visit(), firstPosition = camera.position.clone().add({ x: world.origin.x, y: 0, z: world.origin.z });
  const second = visit();
  expect(second.sample.distance - first.sample.distance).toBeGreaterThanOrEqual(10000);
  expect(second.sample.distance - first.sample.distance).toBeLessThanOrEqual(20000 * (second.id - first.id));
  world.resetCamera(camera);
  expect(world.roadReady).toBe(false);
  world.update(camera);
  expect(visit()).toEqual(first);
  expect(camera.position.clone().add({ x: world.origin.x, y: 0, z: world.origin.z })).toEqual(firstPosition);
  world.dispose(); expect(scene.children).toHaveLength(0);
}, 20000);

it('reports the rendered ground biome through road coupling, bridges and origin rebases', () => {
  const world = new World(new Scene(), 'CLOUD-ROAD-001', { ...DEFAULT_OPTIONS, terrain: 'forest' });
  const camera = new PerspectiveCamera();
  world.resetCamera(camera);
  camera.position.set(128, world.height.sample(128, 128) + 450, 128);
  load(world, camera);
  const sample = world.roadSample!;
  const x = Math.round(sample.position.x / 4) * 4, z = Math.round(sample.position.z / 4) * 4;
  const cx = Math.floor(x / 256), cz = Math.floor(z / 256);
  const corridor = RoadCorridor.fromSamples(world.road.samples, world.bridges);
  const data = new TerrainGenerator(world.seed, world.options).generate(cx, cz, 64, corridor.edges);
  const index = (((z - cz * 256) / 4) * 65 + (x - cx * 256) / 4) * 3;
  const ground = world.sampleGround(x, z);
  expect(Math.fround(ground.height)).toBe(data.positions[index + 1]);
  expect(new Float32Array(ground.biome.color)).toEqual(data.colors.slice(index, index + 3));
  camera.position.set(6000, 6000, 128);
  world.update(camera);
  expect(world.origin.count).toBe(1);
  expect(world.sampleGround(x, z)).toEqual(ground);
  const bridge = world.bridges[0];
  const middle = bridge.samples[Math.floor(bridge.samples.length / 2)].position;
  expect(world.sampleGround(middle.x, middle.z).height).toBe(world.height.sample(middle.x, middle.z));
  world.dispose();
});

it('shelters the lower highway through a stacked interchange after switching to the upper road', () => {
  const options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-OCEAN'), rampRadius: 260 };
  const world = new World(new Scene(), 'CLOUD-OCEAN', options), camera = new PerspectiveCamera();
  while (!world.road.advanceToDistance(24000)) { /* Load the full junction. */ }
  const center = world.road.segments.find(s => s.start.distance <= 20000 && s.end.distance >= 20000)!.atDistance(20000);
  const { x, y, z } = center.position;
  camera.position.set(x, y + 1.5, z);
  load(world, camera);
  const plan = world.network.junctions[0].interchange!;
  expect(plan.center.position).toEqual(center.position);
  const below = (mesh: typeof world.roadMesh) => {
    const { geometry, position } = mesh.mesh;
    const points = geometry.getAttribute('position'), mask = geometry.getAttribute('seasonExposure');
    const states = new Set<string>();
    const last = geometry.index!.getX(geometry.drawRange.count - 1);
    for (let i = 0; i <= last; i++) {
      const dx = points.getX(i) + position.x + world.origin.x - x, dz = points.getZ(i) + position.z + world.origin.z - z;
      if (Math.abs(points.getY(i) - y) >= .1 || Math.hypot(dx, dz) >= 30) continue;
      const across = Math.abs(dx * Math.sin(center.heading) - dz * Math.cos(center.heading));
      const expected = Math.min(1, Math.max(0, .5 + (across - plan.upperHalfWidth) / 8));
      expect(mask.getX(i)).toBeCloseTo(expected, 3);
      states.add(expected === 0 ? 'dry' : expected === 1 ? 'exposed' : 'edge');
    }
    expect(states).toEqual(new Set(['dry', 'edge', 'exposed']));
  };
  below(world.roadMesh);
  expect(world.weatherShelter).toBe(1);
  expect(world.shelter).toBe(0);
  expect(world.tunnelCover).toBe(0);
  world.season.set('winter');
  const wheels = new DrivingSurface(world);
  wheels.level = y; wheels.wet = 1;
  const entry = camera.position.clone();
  camera.position.z += 35;
  world.update(camera, false, undefined, undefined, true);
  expect(world.weatherShelter).toBe(0);
  camera.position.copy(entry);
  world.update(camera, false, undefined, undefined, true);
  expect(world.weatherShelter).toBe(1);
  expect(wheels.inTunnel(x, z)).toBe(false);
  expect(wheels.underOverpass(x, z)).toBe(true);
  expect(world.traffic.covered!(center.position)).toBe(true);
  expect(wheels.sample(x, z).grip).toBe(1);
  const point = world.network.routes.find(r => r.id === world.network.junctions[0].exits[0])!.road.samples[50].position;
  camera.position.set(point.x - world.origin.x, point.y + 1.5, point.z - world.origin.z);
  load(world, camera);
  expect(world.network.active.id).toBe(world.network.junctions[0].exits[0]);
  below(world['extraRoads'].get('root')!);
  expect(world.weatherShelter).toBe(0);
  expect(world.shelter).toBe(0);
  wheels.level = point.y;
  expect(wheels.underOverpass(point.x, point.z)).toBe(false);
  expect(world.traffic.covered!(point)).toBe(false);
  expect(wheels.sample(point.x, point.z).grip).toBeLessThan(1);
  expect(wheels.underOverpass(x, z)).toBe(false);
  world.dispose();
});

it('recognizes tunnel shelter only inside the bore, including after rebasing', () => {
  const scene = new Scene(), world = new World(scene, 'CLOUD-ROAD-001'), camera = new PerspectiveCamera();
  load(world, camera);
  expect(world.inspectTunnel(camera)).toBeDefined();
  world.update(camera);
  expect(world.shelter).toBe(0);
  const span = world.tunnels[0], sample = span.samples[Math.floor(span.samples.length / 2)];
  camera.position.set(sample.position.x, sample.position.y + 3, sample.position.z);
  world.update(camera);
  expect(world.shelter).toBe(1);
  expect(world.tunnelCover).toBe(1);
  expect(world.weatherShelter).toBe(1);
  const before = world.shelter;
  world.origin.x = 5120; world.origin.z = -5120;
  camera.position.x -= world.origin.x; camera.position.z -= world.origin.z;
  world.update(camera);
  expect(world.shelter).toBe(before);
  camera.position.y += 20;
  world.update(camera);
  expect(world.shelter).toBe(0);
  expect(world.tunnelCover).toBe(0);
  world.dispose();
  expect(scene.children).toHaveLength(0);
});

it('places the hairpin overview above terrain and aims at the turn', () => {
  const world = new World(new Scene(), 'CLOUD-ROAD-001', { ...DEFAULT_OPTIONS, routeStyle: 3 });
  const camera = new PerspectiveCamera();
  world.resetCamera(camera);
  load(world, camera);
  const target = world.road.segments.find((segment) => segment.kind === 'hairpin')!.sample(0.5);
  const view = world.inspectHairpin(camera)!;
  const corridor = RoadCorridor.fromSamples(world.road.samples, world.bridges);
  const x = camera.position.x + world.origin.x, z = camera.position.z + world.origin.z;
  const ground = corridor.height(x, z, world.height.sample(x, z));
  expect(camera.position.y - ground).toBeGreaterThanOrEqual(79.99);
  expect(view.heading).toBeCloseTo(target.heading, 8);
  expect(view.pitch).toBeCloseTo(-Math.atan2(camera.position.y - target.position.y, Math.hypot(x - target.position.x, z - target.position.z)), 8);
  world.dispose();
});

it('keeps the karst bridge overview sightline above intervening peaks', () => {
  const world = new World(new Scene(), 'CLOUD-ROAD-001', { ...DEFAULT_OPTIONS, terrain: 'karst', routeStyle: 5,
    maxGrade: 0.25, elevationMode: 'cycles', climbMin: 1000, climbMax: 1500 });
  const camera = new PerspectiveCamera(); world.resetCamera(camera); load(world, camera);
  const view = world.inspectBridge(camera)!;
  const corridor = RoadCorridor.fromSamples(world.road.samples, world.bridges, world.options);
  const x = camera.position.x + world.origin.x, z = camera.position.z + world.origin.z;
  const direction = { x: Math.sin(view.heading), y: Math.tan(view.pitch), z: -Math.cos(view.heading) };
  for (let distance = 0; distance <= 140; distance += 4) {
    const px = x + direction.x * distance, pz = z + direction.z * distance;
    expect(camera.position.y + direction.y * distance).toBeGreaterThan(corridor.height(px, pz, world.height.sample(px, pz)) + 1);
  }
  world.dispose();
});

it('frames a detected bridge above terrain and releases its meshes with the world', () => {
  const scene = new Scene(), world = new World(scene, 'CLOUD-ROAD-001', { ...DEFAULT_OPTIONS, terrain: 'forest' });
  const camera = new PerspectiveCamera();
  world.resetCamera(camera);
  camera.position.set(128, world.height.sample(128, 128) + 450, 128);
  load(world, camera);
  expect(world.bridges.length).toBeGreaterThan(0);
  expect(world.bridgeMesh.deck.visible).toBe(true);
  const positions = world.bridgeMesh.deck.geometry.getAttribute('position').array.slice();
  const generating = vi.spyOn(world.road, 'update').mockReturnValue(false);
  world.update(camera);
  expect(world.bridgeMesh.deck.visible).toBe(true);
  expect(world.bridgeMesh.deck.geometry.getAttribute('position').array).toEqual(positions);
  const position = camera.position.clone();
  expect(world.inspectRoad(camera)).toBeUndefined();
  expect(world.inspectHairpin(camera)).toBeUndefined();
  expect(world.inspectBridge(camera)).toBeUndefined();
  expect(world.inspectValley(camera, 1720)).toBeUndefined();
  expect(camera.position).toEqual(position);
  generating.mockRestore();
  world.update(camera);
  const view = world.inspectBridge(camera)!;
  const corridor = RoadCorridor.fromSamples(world.road.samples, world.bridges);
  const { x, y, z } = camera.position;
  expect(y - corridor.height(x, z, world.height.sample(x, z))).toBeGreaterThanOrEqual(79.99);
  expect(Number.isFinite(view.heading) && Number.isFinite(view.pitch)).toBe(true);
  expect(view.pitch).toBeLessThan(0);
  world.dispose();
  expect(scene.children).toHaveLength(0);
});

it('finds a safe cloud approach above coupled valley terrain, including after a rebase', () => {
  const world = new World(new Scene(), 'CLOUD-ROAD-001'), camera = new PerspectiveCamera();
  world.resetCamera(camera);
  load(world, camera);
  const view = world.inspectValley(camera, 1720);
  expect(view).toBeDefined();
  expect(camera.position.y).toBe(1720);
  expect(camera.position.y - world.sampleGround(camera.position.x, camera.position.z).height).toBeGreaterThanOrEqual(80);
  const position = camera.position.clone();
  world.origin.x = 10240;
  world.origin.z = -10240;
  camera.position.x -= world.origin.x;
  camera.position.z -= world.origin.z;
  expect(world.inspectValley(camera, 1720)).toBeDefined();
  expect(camera.position.x + world.origin.x).toBe(position.x);
  expect(camera.position.z + world.origin.z).toBe(position.z);
  const local = camera.position.clone();
  vi.spyOn(world.height, 'sample').mockReturnValue(4000);
  const highGround = vi.spyOn(RoadCorridor.prototype, 'height').mockReturnValue(4000);
  expect(world.inspectValley(camera, 1720)).toBeUndefined();
  expect(camera.position).toEqual(local);
  highGround.mockRestore();
  world.dispose();
});

it('ends an unsuccessful pass search when fixed altitude keeps the road underground', () => {
  const world = new World(new Scene(), 'BURIED', { ...DEFAULT_OPTIONS, elevationMode: 'fixed', altitudeMin: 0, altitudeMax: 0,
    mountainHeight: 'range', mountainMin: 500, mountainMax: 500, mountainDensity: 2 });
  const camera = new PerspectiveCamera();
  world.resetCamera(camera); load(world, camera);
  const home = camera.position.clone();
  world.requestPassView();
  expect(world.searching).toBe(true);
  for (let i = 0; world.searching && i < 1500; i++) world['advanceServiceView'](camera);
  expect(world.searching).toBe(false);
  expect(camera.position).toEqual(home);
  expect(world.serviceView).toBeUndefined();
  world.dispose();
});

it('pauses pass searches, visits consecutive saddles and deterministically returns after cancellation', () => {
  const scene = new Scene(), world = new World(scene, 'CLOUD-ROAD-001'), camera = new PerspectiveCamera();
  world.resetCamera(camera);
  world.requestPassView();
  expect(world.searching).toBe(false);
  load(world, camera);
  world.requestPassView();
  const home = camera.position.clone();
  world.update(camera, false);
  expect(world.passSearchProgress).toBe(0);
  expect(camera.position).toEqual(home);
  world.resetCamera(camera);
  expect(world.searching).toBe(false);
  const visit = () => {
    let frames = 0;
    while (!world.roadReady && frames++ < 3000) world.update(camera);
    expect(world.roadReady).toBe(true);
    world.requestPassView();
    while (world.searching && frames++ < 3000) world.update(camera);
    expect(world.searching).toBe(false);
    expect(world.serviceView).toBeDefined();
    expect(world.roadReady).toBe(false);
    world.requestPassView();
    expect(world.searching).toBe(false);
    do { world.update(camera); } while (!world.roadReady && frames++ < 6000);
    expect(world.roadReady).toBe(true);
    expect(world.routeStage).toBe('垭口');
    expect(world.passes).toHaveLength(1);
    const pass = world.passes[0];
    expect(world.tunnels.some(span => span.start.distance <= pass.distance && span.end.distance >= pass.distance)).toBe(false);
    const position = camera.position.clone().add({ x: world.origin.x, y: 0, z: world.origin.z });
    expect(position.y - world.sampleGround(position.x, position.z).height).toBeGreaterThan(30);
    return position;
  };
  const first = visit(), second = visit();
  expect(first.z - second.z).toBeGreaterThan(25000);
  world.resetCamera(camera); world.update(camera);
  expect(visit()).toEqual(first);
  world.dispose(); expect(scene.children).toHaveLength(0);
}, 20000);
