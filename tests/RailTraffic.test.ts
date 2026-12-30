import { readFile } from 'node:fs/promises';
import { Group, InstancedMesh, Scene } from 'three';
import { expect, test } from 'vitest';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';
import { MetroCarKit } from '../src/metro/MetroCarKit';
import { carDoors, DEFAULT_RAIL_FREIGHT, DEFAULT_RAIL_GEOMETRY, DEFAULT_RAIL_TUNING, FREIGHT_MODELS,
  METRO_MODELS, RAIL_CARGO_TYPES, readRailTraffic, type RailCargo } from '../src/metro/MetroConfig';
import { AIRPORT_PLATFORM_COUNT, MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { RailTraffic } from '../src/metro/RailTraffic';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { railPose } from '../src/metro/RailFrame';

const service = { count: 3, density: 100, stock: 'player', livery: 'player' } as const;
const consist = { cars: 5, doors: 4, carLength: 17 };

test('runs scheduled traffic on the lower deck for road spectators without moving the player train', () => {
  const height = new HeightFunction('CLOUD-ROAD-001'), line = height.metroLine, bridge = line.sharedBridge!;
  const scene = new Scene(), world = new MetroWorld(scene, height.airports[0].elevation, line);
  const player = world.train.x, mid = (bridge.start + bridge.end) / 2;
  const viewer = railPose({ ...line.track(mid), y: height.mainRoad.firstBridge!.position.y + 3 });
  world.stepBridgeTraffic(viewer, .05);
  world.update({ x: 0, z: 0 }, viewer);
  const train = world.opposingTrains[0], start = train.x;
  expect(start).toBeGreaterThan(bridge.start);
  expect(start).toBeLessThan(bridge.end);
  expect(scene.getObjectByName('metro-npc-train')?.visible).toBe(true);
  world.stepBridgeTraffic(viewer, .1);
  expect(train.x).toBeLessThan(start);
  expect(world.train.x).toBe(player);
  world.stepBridgeTraffic({ ...viewer, x: viewer.x + 2500 }, .1);
  expect(world.trafficCount).toBe(0);
  world.configureTraffic(false, service);
  world.stepBridgeTraffic(viewer, .05);
  expect(world.trafficCount).toBe(0);
  world.dispose();
});

test('assigns stable individual cruise speeds and driving styles without overriding signals', () => {
  const dispatch = (seed: number) => {
    const player = new MetroPhysics(new MetroLine({ firstGap: 1400, secondGap: 1400 }, 0, undefined, seed));
    player.resetAt(26000);
    const traffic = new RailTraffic();
    traffic.step(player, DEFAULT_RAIL_FREIGHT, { ...service, count: 6 }, .05);
    return traffic.services.map(({ driver }) => driver.profile);
  };
  const profiles = dispatch(27);
  expect(profiles).toEqual(dispatch(27));
  expect(profiles).not.toEqual(dispatch(28));
  expect(new Set(profiles.map(p => p.style)).size).toBeGreaterThan(1);
  expect(new Set(profiles.map(p => p.cruise)).size).toBe(6);
  expect(profiles.every(p => p.cruise > .6 && p.cruise <= 1 && p.dwell >= 4 && p.dwell <= 10)).toBe(true);
});

test('varies following headways by seed while preserving the dispatch gap', () => {
  const intervals = (seed: number) => {
    const player = new MetroPhysics(new MetroLine({ firstGap: 1400, secondGap: 1400 }, 0, undefined, seed));
    player.resetAt(25000);
    const traffic = new RailTraffic();
    traffic.step(player, DEFAULT_RAIL_FREIGHT, { ...service, count: 5 }, 0);
    return traffic.services.slice(1).map(({ train }, i) => {
      const ahead = traffic.services[i].train;
      return Math.round(train.x - ahead.x - (train.length + ahead.length) / 2);
    });
  };
  const gaps = intervals(42);
  expect(gaps).toEqual(intervals(42));
  expect(gaps).not.toEqual(intervals(21));
  expect(new Set(gaps).size).toBeGreaterThan(1);
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(300);
});

test('validates traffic independently of the player train', () => {
  expect(readRailTraffic(service)).toEqual(service);
  for (const invalid of [{ count: 7 }, { count: 1.5 }, { density: 0 }, { density: 101 }, { stock: 'constructor' }, { livery: 'bad' }])
    expect(readRailTraffic({ ...service, ...invalid })).toBeUndefined();
});

test('all twenty services use existing airport platforms and the maglev has no wheels', async () => {
  expect(Object.keys(METRO_MODELS)).toHaveLength(13);
  expect(Object.keys(FREIGHT_MODELS)).toHaveLength(7);
  const world = new MetroWorld(new Scene(), 0, new MetroLine());
  for (const stock of Object.keys(METRO_MODELS) as (keyof typeof METRO_MODELS)[]) {
    world.setModel(stock);
    expect(world.train.airportLane).toBeGreaterThanOrEqual(0);
    expect(world.train.airportLane).toBeLessThan(AIRPORT_PLATFORM_COUNT);
  }
  for (const model of ['tundra', 'canyon'] as const) {
    world.setService('freight', consist, { ...DEFAULT_RAIL_FREIGHT, model }, 'simulation');
    expect(world.train.airportLane).toBeLessThan(AIRPORT_PLATFORM_COUNT);
    expect(world.train.diesel).toBe(model === 'canyon');
  }
  world.dispose();
  const kit = await MetroCarKit.parse(Uint8Array.from(await readFile(new URL('../assets/metro/metro-car-kit.glb', import.meta.url))).buffer, 'maglev');
  const root = new Group(), { centers, width } = carDoors(consist, 'maglev', [-1]);
  const car = kit.buildCar(root, consist.carLength, centers, width, [-1]);
  expect(car.wheelsets).toHaveLength(0);
  expect(root.getObjectByName('rail-bogie')).toBeUndefined();
  expect(root.getObjectByName('maglev-suspension')).toBeDefined();
  disposeAircraftObject(root);
});

test('default opponents use the active freight consist even with a different stored preset', () => {
  const cargo = { ...DEFAULT_RAIL_FREIGHT, wagons: 13, locomotives: 2, wagonStyle: 'alternating' as const };
  const player = new MetroPhysics(new MetroLine(), consist, cargo);
  const traffic = new RailTraffic();
  traffic.step(player, DEFAULT_RAIL_FREIGHT, service, .05);
  expect(traffic.services[0].train.freight).toEqual(player.freight);
  expect(traffic.services[0].train.vehicleLengths).toEqual([...player.vehicleLengths].reverse());
});

test('default traffic upgrades a matching train from the loaded kit with independent doors', async () => {
  const line = new MetroLine(), scene = new Scene(), world = new MetroWorld(scene, 0, line, consist, 'steel');
  world.stepTraffic(.05);
  expect(world.opposingTrains).toHaveLength(4);
  expect(world.opposingTrains[1].consist).toEqual(consist);
  const npc = world.opposingTrain!;
  expect(npc.model).toBe('steel');
  const view = railPose(line.track(npc.x));
  world.update({ x: 0, z: 0 }, view);
  const opponent = () => scene.getObjectByName('metro-npc-train')!;
  const fallback = opponent();
  const data = await readFile(new URL('../assets/metro/metro-car-kit.glb', import.meta.url));
  const kit = await MetroCarKit.parse(Uint8Array.from(data).buffer, 'steel');
  Object.assign(world, { kit });
  world.setService('metro', consist, world.freight, 'simple', { ...DEFAULT_RAIL_TUNING, color: '#b84539' });
  world.stepTraffic(.05);
  world.update({ x: 0, z: 0 }, view);
  expect(opponent()).not.toBe(fallback);
  const detailed = opponent(), player = scene.getObjectByName('metro-train-and-platforms')!;
  const wheels = 'metro-glb-wheelset';
  expect(detailed.getObjectsByProperty('name', wheels).length).toBeGreaterThan(0);
  expect(detailed.getObjectsByProperty('name', wheels)).toHaveLength(player.getObjectsByProperty('name', wheels).length);
  const door = (group: typeof player) => group.getObjectByName('metro-sliding-doors') as InstancedMesh;
  expect(door(detailed).instanceMatrix).not.toBe(door(player).instanceMatrix);
  expect(door(detailed).geometry).not.toBe(door(player).geometry);
  world.update({ x: 0, z: 0 }, view);
  expect(opponent()).toBe(detailed);
  world.setTrainDetail(false);
  world.update({ x: 0, z: 0 }, view);
  expect(opponent().getObjectByName(wheels)).toBeUndefined();
  world.dispose();
});

test('multiple opposing trains mirror the custom layout, animate their doors and brake for one another', () => {
  const scene = new Scene(), line = new MetroLine({ firstGap: 800, secondGap: 800 });
  const world = new MetroWorld(scene, 0, line, consist, 'steel');
  world.setService('metro', consist, world.freight, 'simple', { ...DEFAULT_RAIL_TUNING, color: '#ae7755' });
  world.configureTraffic(true, service);
  world.stepTraffic(.05);
  const trains = world.opposingTrains;
  expect(trains).toHaveLength(3);
  for (const train of trains) {
    expect(train.consist).toEqual(consist);
    expect(train.tuning.color).toBe('#ae7755');
    expect(train.model).toBe('steel');
  }
  const gap = trains[1].x - trains[0].x;
  let minGap = Infinity, doors = false;
  for (let i = 0; i < 1700; i++) {
    world.stepTraffic(.1);
    for (let j = 1; j < trains.length; j++) minGap = Math.min(minGap, trains[j].x - trains[j - 1].x - trains[j].length);
    if (!doors && trains[0].doorPosition === 1) {
      world.update({ x: 0, z: 0 }, railPose(line.track(trains[0].x)));
      const npc = scene.getObjectByName('metro-npc-train')!;
      const panels = npc.getObjectsByProperty('name', 'metro-sliding-doors') as InstancedMesh[];
      expect(panels).toHaveLength(consist.cars);
      expect(panels.every(mesh => mesh.count === consist.doors * 2)).toBe(true);
      expect(npc.getObjectsByProperty('name', 'metro-coupler')).toHaveLength(consist.cars - 1);
      doors = true;
    }
  }
  expect(doors).toBe(true);
  expect(minGap).toBeGreaterThan(10);
  world.configureTraffic(true, { ...service, density: 10, stock: 'maglev' });
  world.stepTraffic(.05);
  expect(world.opposingTrains[1].x - world.opposingTrains[0].x).toBeGreaterThan(gap);
  expect(world.opposingTrain?.model).toBe('maglev');
  world.configureTraffic(false, service);
  expect(world.opposingTrains).toHaveLength(0);
  expect(scene.getObjectByName('metro-npc-train')).toBeUndefined();
  world.dispose();
});

test.each([1, -1] as const)('replacement trains spawn ahead of the player in direction %i', direction => {
  const world = new MetroWorld(new Scene(), 0, new MetroLine());
  world.configureTraffic(true, { ...service, count: 2, stock: 'mixed', livery: 'varied' });
  world.train.resetAt(25000);
  world.train.direction = direction;
  world.stepTraffic(.05);
  const [first, second] = world.opposingTrains;
  expect(second.tuning.bodyColor).not.toBe(first.tuning.bodyColor);
  world.train.resetAt(first.x + direction * 1550);
  world.stepTraffic(.05);
  const [previous, replacement] = world.opposingTrains;
  expect(previous).toBe(second);
  expect((replacement.x - world.train.x) * direction).toBeGreaterThan(250);
  world.dispose();
});

test('nearby freight upgrades and releases detail without changing the simulated service', () => {
  const scene = new Scene(), line = new MetroLine(), world = new MetroWorld(scene, 0, line, consist, 'jade', 'freight');
  world.stepTraffic(.05);
  const train = world.opposingTrain!;
  for (const distance of [800, 50, 800]) {
    world.update({ x: 0, z: 0 }, railPose(line.track(train.x - distance)));
    const npc = scene.getObjectByName('metro-npc-train')!;
    expect(!!npc.getObjectByName('rail-running-gear')).toBe(distance === 50);
    expect(world.opposingTrain).toBe(train);
  }
  world.dispose();
});

test('a mixed freight NPC renders every wagon and locomotive, with no single-track overhang', () => {
  const mix = Object.fromEntries(RAIL_CARGO_TYPES.map(type => [type, type === 'tank' ? 3 : type === 'timber' ? 2 : 0])) as Record<RailCargo, number>;
  const freight = { ...DEFAULT_RAIL_FREIGHT, model: 'canyon', locomotives: 2, mix } as const;
  const scene = new Scene(), line = new MetroLine();
  const world = new MetroWorld(scene, 0, line, consist, 'steel', 'freight', freight);
  world.stepTraffic(.05);
  const train = world.opposingTrain!;
  expect(train.cargos).toEqual(world.train.cargos);
  expect(train.vehicleLengths).toEqual([...world.train.vehicleLengths].reverse());
  expect(train.cargoAt(0)).toBeUndefined();
  expect(train.cargoAt(2)).toBe('timber');
  world.update({ x: 0, z: 0 }, railPose(line.track(train.x)));
  const npc = scene.getObjectByName('metro-npc-train')!;
  expect(npc.getObjectsByProperty('name', 'rail-freight-locomotive')).toHaveLength(2);
  expect(npc.children.filter(car => car.name.startsWith('rail-freight-wagon'))).toHaveLength(5);
  world.dispose();
  const single = new MetroLine({ firstGap: 800, secondGap: 800, track: { ...DEFAULT_RAIL_GEOMETRY, tracks: 1 } });
  const long = new MetroWorld(new Scene(), 0, single, { ...consist, cars: 25 });
  long.stepTraffic(.1);
  expect(long.opposingTrain).toBeUndefined();
  long.dispose();
});
