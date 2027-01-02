import { railPose, railWorld } from '../src/metro/RailFrame';
import { expect, test } from 'vitest';
import { Box3, Group, Matrix4, Raycaster, Scene, Vector3, type InstancedMesh, type Mesh, type MeshBasicMaterial, type PointLight } from 'three';
import { readFile } from 'node:fs/promises';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';
import { DEFAULT_METRO_CONSIST, DEFAULT_RAIL_FREIGHT, DEFAULT_RAIL_GEOMETRY, DEFAULT_RAIL_TUNING, METRO_GAP_MAX,
  METRO_MODELS, inwardDoors, cabPartitionDepth, type MetroModelId, RAIL_CARGO_TYPES, carDoors, freightCount, freightLength, readMetroConsist, readMetroLayout, readRailFreight, sameMetroLayout,
  type RailCargo } from '../src/metro/MetroConfig';
import { MetroLine, ROAD_EDGE } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { MetroAutopilot } from '../src/metro/MetroAutopilot';
import { MetroSession } from '../src/metro/MetroSession';
import { MetroWorld } from '../src/metro/MetroWorld';
import { MetroCarKit } from '../src/metro/MetroCarKit';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';

function advance(train: MetroPhysics, seconds: number): void {
  for (let i = 0; i < seconds * 60; i++) train.step(1 / 60);
}

test('station streets connect to the existing access road and the subway stays clear through the tunnel', () => {
  const ground = 630, elevation = 200;
  const line = new MetroLine();
  for (const station of line.stations) {
    expect(line.roadSurface(station.x, ROAD_EDGE)).toBe(.3);
    expect(line.roadSurface(station.x, station.roadEnd + 1)).toBeUndefined();
    expect(line.terrainHeight(station.x, ROAD_EDGE, elevation, ground)).toBe(elevation);
    expect(line.terrainHeight(station.x, ROAD_EDGE - .01, elevation, ground)).toBeCloseTo(elevation);
    expect(line.terrainHeight(station.x, ROAD_EDGE - 820, elevation, ground)).toBe(ground);
  }
  for (let x = line.start; x <= line.firstSectionEnd; x += 5) {
    const point = line.track(x);
    expect(Math.abs(point.pitch)).toBeLessThan(.045);
    expect(line.terrainHeight(x, point.z, elevation, ground)).toBeCloseTo(elevation + point.y - .65);
    if (line.inTunnel(x)) expect(point.y + 4).toBeLessThan(-.9);
  }
  const middle = line.stations[1].x;
  expect(line.inTunnel(middle)).toBe(true);
  expect(line.roofSurface(middle, line.centerZ(middle))).toBeCloseTo(.345);
  expect(line.tunnelEnd - line.tunnelStart).toBeGreaterThan(500);
  const besideTrack = line.centerZ(line.stations[0].x);
  expect(line.terrainHeight(line.stations[0].x, besideTrack + 35, elevation, ground)).toBeLessThan(elevation + 10);
  expect(line.terrainHeight(line.stations[0].x, besideTrack + 700, elevation, ground)).toBe(ground);
});

test('train responds to throttle and brakes, protects open doors and can reverse after a stop', () => {
  const train = new MetroPhysics();
  train.toggleDoors();
  train.setNotch(4);
  advance(train, 2);
  expect(train.speed).toBe(0);
  expect(train.doorPosition).toBe(1);
  expect(train.reverse()).toBe(false);
  expect(train.toggleDoors()).toBe(true);
  train.setNotch(4);
  expect(train.notch).toBe(0);
  advance(train, 3.2);
  train.setNotch(4);
  advance(train, 14);
  expect(train.speed).toBeGreaterThan(12);
  expect(train.x).toBeGreaterThan(train.line.stations[0].x + 90);
  expect(train.toggleDoors()).toBe(false);
  expect(train.reverse()).toBe(false);
  train.toggleEmergency();
  train.toggleEmergency();
  expect(train.emergency).toBe(true);
  advance(train, 11);
  expect(train.speed).toBe(0);
  train.toggleEmergency();
  expect(train.reverse()).toBe(true);
  const position = train.x;
  train.setNotch(2);
  advance(train, 2);
  expect(train.x).toBeLessThan(position);
});

test('emergency braking builds, stops and holds on a sustained 40% downgrade', () => {
  const train = new MetroPhysics();
  train.line.grade = () => -.4;
  train.speed = 16;
  train.toggleEmergency();
  train.step(1 / 120);
  expect(train.brake).toBeGreaterThan(0);
  expect(train.brake).toBeLessThan(.2);
  advance(train, 15);
  expect(train.speed).toBe(0);
  const stoppedAt = train.x;
  advance(train, 2);
  expect(train.x).toBe(stoppedAt);
  expect(train.emergency).toBe(true);
  train.toggleEmergency();
  expect(train.emergency).toBe(false);
});

test.each([
  ['freight', 'doors'], ['simple', 'air-apply'], ['simple', 'air-release'], ['simple', 'power'],
  ['moving', 'doors'], ['moving', 'reverse'], ['moving', 'power'],
])('keeps automatic operation on a %s train after invalid %s', (state, action) => {
  const train = new MetroPhysics(undefined, undefined, state === 'freight' ? DEFAULT_RAIL_FREIGHT : undefined);
  if (state === 'simple') train.setControls('simple');
  if (state === 'moving') train.speed = 10;
  const autopilot = new MetroAutopilot(train);
  expect(autopilot.start()).toBe(true);
  train.destination = train.line.stations[1];
  const session = Object.assign(Object.create(MetroSession.prototype), { subway: { train }, autopilot, sync() {} });
  session.perform(action);
  expect(autopilot.active).toBe(true);
  expect(train.destination).toBe(train.line.stations[1]);
  session.perform('up');
  expect(autopilot.active).toBe(false);
});

test('speed supervision slows the train in the tunnel and northbound track continues past the original stations', () => {
  const train = new MetroPhysics();
  train.resetAt(train.line.tunnelStart + 40);
  train.speed = 80 / 3.6;
  train.setNotch(4);
  advance(train, 7);
  expect(train.x).toBeLessThan(train.line.tunnelEnd);
  expect(train.speed * 3.6).toBeLessThan(61);
  advance(train, 180);
  expect(train.speed).toBeGreaterThan(0);
  expect(train.x).toBeGreaterThan(train.line.firstSectionEnd);
  expect(train.nextStation?.id).toBeGreaterThan(2);
});

test('traction builds smoothly at browser frame rates and braking blends out regeneration at low speed', () => {
  const fastFrames = new MetroPhysics(), slowFrames = new MetroPhysics();
  fastFrames.setNotch(4);
  slowFrames.setNotch(4);
  fastFrames.step(1 / 120);
  expect(fastFrames.traction).toBeLessThan(.04);
  for (let i = 0; i < 479; i++) fastFrames.step(1 / 120);
  for (let i = 0; i < 120; i++) slowFrames.step(1 / 30);
  expect(fastFrames.x).toBeCloseTo(slowFrames.x, 6);
  expect(fastFrames.speed).toBeCloseTo(slowFrames.speed, 6);

  const service = new MetroPhysics(), emergency = new MetroPhysics();
  service.speed = emergency.speed = 18;
  service.setNotch(-3);
  emergency.toggleEmergency();
  advance(service, 2);
  advance(emergency, 2);
  expect(service.regenerative).toBeGreaterThan(.7);
  expect(service.brake).toBeGreaterThan(service.regenerative);
  expect(emergency.regenerative).toBe(0);
  expect(emergency.speed).toBeLessThan(service.speed);
  advance(service, 15);
  expect(service.speed).toBe(0);
  expect(service.regenerative).toBe(0);
  expect(service.stoppingDistance).toBe(0);
});

test('the front of the full consist sets the approach curve and the rear must clear the tunnel', () => {
  const train = new MetroPhysics(new MetroLine({ firstGap: 800, secondGap: 800 }), { carLength: 24, cars: 8, doors: 5 });
  const { tunnelStart, tunnelEnd } = train.line, half = train.length / 2;
  train.x = tunnelStart - half - 15;
  expect(train.speedLimit * 3.6).toBeCloseTo(130);
  expect(train.permittedSpeed * 3.6).toBeLessThan(65);
  train.x = tunnelStart - half + .01;
  expect(train.speedLimit * 3.6).toBeCloseTo(60);
  train.x = tunnelEnd + half - .01;
  expect(train.speedLimit * 3.6).toBeCloseTo(60);
  train.x = tunnelEnd + half + .01;
  expect(train.speedLimit * 3.6).toBeCloseTo(130);
  train.direction = -1;
  train.x = tunnelEnd + half + 15;
  expect(train.permittedSpeed * 3.6).toBeLessThan(65);
  const grade = train.grade;
  train.direction = 1;
  expect(train.grade).toBeCloseTo(-grade);
});

test('independent station gaps move entrances, underground terrain and the end of the line', () => {
  const layout = { firstGap: 800, secondGap: 1600 };
  const generator = new TerrainGenerator('CLOUD-METRO-CUSTOM', DEFAULT_OPTIONS, layout);
  const line = generator.height.metroLine;
  const [first, middle, last] = line.stations;
  expect(middle.x - first.x).toBe(800);
  expect(last.x - middle.x).toBe(1600);
  expect(line.firstSectionEnd).toBe(last.x + 175);
  expect(line.roadSurface(middle.x, middle.roadEnd)).toBe(.3);
  expect(line.roofSurface(middle.x, line.centerZ(middle.x))).toBeCloseTo(.345);
  expect(line.roofSurface(new MetroLine().stations[1].x, 173)).toBeUndefined();
  const elevation = generator.height.airports[0].elevation;
  const position = railPose(line.track(middle.x));
  expect(generator.height.sample(position.x, position.z)).toBeCloseTo(elevation + line.railY(middle.x) - .65);
  const left = generator.generate(5, 7, 16, [], [], false).positions;
  const vertex = 3 * Array.from({ length: left.length / 3 }, (_, i) => i)
    .findIndex(i => left[i * 3] === 176 && left[i * 3 + 2] === 192);
  expect(vertex).toBeGreaterThanOrEqual(0);
  expect(left[vertex + 1]).toBeCloseTo(elevation + line.railY(1728) - .65);
});

test('dense door leaves rotate without stretching or colliding when open', () => {
  const scene = new Scene(), line = new MetroLine();
  const world = new MetroWorld(scene, 0, line, { carLength: 14, cars: 1, doors: 5 }, 'maglev');
  const update = () => world.update({ x: 0, z: 0 }, world.platform(line.stations[0]));
  update();
  const doors = scene.getObjectByName('metro-sliding-doors') as InstancedMesh;
  const matrix = new Matrix4();
  doors.geometry.computeBoundingBox();
  expect(world.train.toggleDoors()).toBe(true);
  for (let frame = 0; frame < 20; frame++) {
    advance(world.train, .1); update();
    let last = -Infinity;
    for (let i = 0; i < doors.count; i++) {
      doors.getMatrixAt(i, matrix);
      const size = new Vector3().setFromMatrixScale(matrix);
      expect(size.y).toBeCloseTo(1.93);
      expect(size.z).toBeCloseTo(.592);
      const box = doors.geometry.boundingBox!.clone().applyMatrix4(matrix);
      if (i % 2 === 0) expect(box.min.z).toBeGreaterThan(last);
      last = box.max.z;
    }
  }
  expect(world.train.doorPosition).toBe(1);
  expect(Math.abs(matrix.elements[10])).toBeLessThan(.01);
  world.dispose();
});

test('the longest train fits every station and renders the selected door count', () => {
  const scene = new Scene(), line = new MetroLine({ firstGap: 800, secondGap: 800 });
  const subway = new MetroWorld(scene, 0, line);
  const update = () => subway.update({ x: 0, z: 0 }, { ...railWorld(line.stations[0].x, 173), y: 0 });
  update();
  const track = scene.getObjectByName('metro-tracks');
  const originalCar = scene.getObjectByName('metro-car-1');
  subway.setConsist({ carLength: 24, cars: 8, doors: 5 });
  update();
  const train = subway.train;
  expect(train.length).toBeCloseTo(197.6);
  expect(scene.getObjectByName('metro-tracks')).toBe(track);
  expect(scene.getObjectByName('metro-car-1')).not.toBe(originalCar);
  const couplerCount = () => scene.getObjectByName('metro-train-and-platforms')?.children.filter(child => child.name === 'metro-coupler').length;
  expect(couplerCount()).toBe(7);
  expect(train.minX - train.length / 2).toBe(line.railStart + 3);
  expect(train.endDistance).toBe(Infinity);
  for (const station of line.stations) {
    train.resetAt(station.x);
    expect(train.station?.id).toBe(station.id);
    scene.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(scene.getObjectByName(`metro-station-${station.id}`)!);
    expect(bounds.min.z).toBeLessThan(subway.platform(station).z - train.length / 2);
    expect(bounds.max.z).toBeGreaterThan(subway.platform(station).z + train.length / 2);
  }
  const last = scene.getObjectByName('metro-car-8')!;
  const leaves = last.getObjectByName('metro-sliding-doors') as InstancedMesh;
  expect(leaves.count).toBe(10);
  const matrix = new Matrix4();
  const positions = () => Array.from({ length: leaves.count }, (_, i) => {
    leaves.getMatrixAt(i, matrix);
    return matrix.elements[14];
  });
  const closed = positions();
  train.toggleDoors();
  advance(train, 2);
  update();
  expect(positions().every((z, i) => z !== closed[i])).toBe(true);
  subway.setConsist({ carLength: 14, cars: 1, doors: 1 });
  expect(couplerCount()).toBe(0);
  expect(scene.getObjectByName('metro-car-8')).toBeUndefined();
  expect(scene.getObjectByName('metro-car-1')?.children.filter(child => child.name === 'metro-cab-lever')).toHaveLength(2);
  subway.dispose();
  expect(scene.children).toHaveLength(0);
});

test('platform lamps and sliding panels switch sides together and one light follows the viewer', () => {
  const scene = new Scene(), line = new MetroLine(), world = new MetroWorld(scene, 0, line);
  const { train } = world;
  const stop = line.stations.find(station => line.platformLanesAt(station.id).length > 1)!;
  const update = () => world.update({ x: 0, z: 0 }, railPose(line.track(stop.x, 'main', train.lane)));
  for (const lane of line.platformLanesAt(stop.id)) {
    train.lane = lane;
    train.resetAt(stop.x);
    update();
    const bank = scene.getObjectByName('metro-door-bank')!;
    const lamp = bank.getObjectByName('metro-door-lights')!.children[0] as Mesh;
    const color = () => (lamp.material as MeshBasicMaterial).color.getHex();
    expect(bank.scale.x).toBe(lane ? -1 : 1);
    expect(bank.getObjectByName('metro-sliding-doors')).toBeDefined();
    expect(train.toggleDoors()).toBe(true);
    advance(train, .5); update(); expect(color()).toBe(0xffa529);
    advance(train, 1.5); update(); expect(color()).toBe(0x57ffd0);
    train.toggleDoors(); update(); expect(color()).toBe(0xffa529);
    advance(train, 3.2); update(); expect(color()).toBe(0x33484b);
  }
  world.carInterior(0);
  const light = scene.getObjectByProperty('isPointLight', true) as PointLight;
  expect(light.parent?.name).toBe('metro-car-1');
  world.carInterior(1, true);
  expect(light.parent?.name).toBe('metro-car-2');
  world.carInterior(undefined);
  expect(light.visible).toBe(false);
  world.dispose();
});

test('spaces uniform doorways clear of each cab, even for short double-ended cars', () => {
  for (const model of Object.keys(METRO_MODELS) as MetroModelId[]) for (const carLength of [14, 18.4, 25])
    for (const ends of [[], [-1], [1], [-1, 1]]) for (let doors = 1; doors <= 5; doors++) {
      const { centers, width } = carDoors({ carLength, cars: 1, doors }, model, ends);
      expect(width).toBeLessThanOrEqual(1.68);
      expect(width).toBeGreaterThanOrEqual(1.1999);
      if (carLength >= 18 || ends.length < 2 || doors <= 3) expect(width).toBe(1.68);
      expect(centers).toHaveLength(doors);
      const halfSpan = (centers[doors - 1] - centers[0] + width) / 2;
      if (carLength / 2 - halfSpan >= cabPartitionDepth(model) + .08)
        expect(centers[0] + centers[doors - 1]).toBeCloseTo(0);
      for (let i = 1; i < doors; i++) {
        expect(centers[i] - centers[i - 1]).toBeCloseTo(centers[1] - centers[0], 8);
        expect(centers[i] - centers[i - 1]).toBeGreaterThan(width + .05);
      }
      for (const sign of ends) expect(carLength / 2 - sign * centers[sign < 0 ? 0 : doors - 1] - width / 2)
        .toBeGreaterThan(cabPartitionDepth(model));
    }
});

test('configuration protects the road corridor and leaves room for adjacent doors to slide', () => {
  expect(readMetroLayout({ firstGap: METRO_GAP_MAX + 1, secondGap: METRO_GAP_MAX })).toBeUndefined();
  expect(readMetroConsist({ carLength: 25, cars: 25, doors: 5 })?.carLength).toBe(25);
  expect(readMetroConsist({ carLength: 25.1, cars: 8, doors: 5 })).toBeUndefined();
  expect(readMetroConsist({ carLength: 18.41, cars: 3, doors: 3 })).toBeUndefined();
  const shortest = { carLength: 14, cars: 1, doors: 5 };
  expect(readMetroConsist(shortest)).toEqual(shortest);
  const { width, centers } = carDoors(shortest);
  expect(inwardDoors(centers)).toBe(true);
  expect(centers[4] + width / 2).toBeLessThan(shortest.carLength / 2);
  const roomy = carDoors({ ...shortest, carLength: 25 });
  expect(inwardDoors(roomy.centers)).toBe(false);
  expect(roomy.centers[4] + roomy.width).toBeLessThan(12.5);
});

test('custom track geometry shapes the shared terrain and the depot route joins the main line', () => {
  const track = { ...DEFAULT_RAIL_GEOMETRY, radius: 900, syncRoadGrade: false, grade: 3.2, depth: 9, tunnelLength: 420, speed: 96, tunnelSpeed: 48, yardOffset: 82 };
  const layout = { firstGap: 1100, secondGap: 900, track };
  expect(readMetroLayout(layout)).toEqual(layout);
  expect(readMetroLayout({ ...layout, track: { ...track, tunnelLength: NaN } })).toBeUndefined();
  expect(sameMetroLayout(layout, { ...layout, track: { ...track, radius: 1000 } })).toBe(false);
  const generator = new TerrainGenerator('CLOUD-RAIL-YARD', DEFAULT_OPTIONS, layout);
  const line = generator.height.metroLine, departure = line.departure('yard');
  expect(line.tunnelEnd - line.tunnelStart).toBe(420);
  expect(line.hallY(line.stationX(1)) - line.platform(line.stationAt(1)).y).toBeGreaterThan(4.5);
  for (let x = line.start; x < line.firstSectionEnd; x += 2) expect(Math.abs(line.grade(x))).toBeLessThanOrEqual(track.grade / 100 + 1e-8);
  expect(line.centerZ(departure.x, departure.route) - line.centerZ(departure.x)).toBe(track.yardOffset);
  expect(line.track(line.turnout, 'yard').z).toBe(line.track(line.turnout).z);
  expect(line.roadSurface(departure.x, departure.z)).toBe(departure.y);
  const rail = railPose(line.track(departure.x, departure.route)), elevation = generator.height.airports[0].elevation;
  expect(generator.height.sample(rail.x, rail.z)).toBeCloseTo(elevation + rail.y - .65);
  const train = new MetroPhysics(line);
  train.resetAt(departure.x, departure.route);
  train.setNotch(train.maxNotch);
  advance(train, 34);
  expect(train.speed * 3.6).toBeLessThanOrEqual(line.yardSpeed + .3);
  for (let seconds = 0; seconds < 300 && train.x - train.length / 2 <= line.turnout + 1; seconds++) advance(train, 1);
  advance(train, 5);
  expect(train.x - train.length / 2).toBeGreaterThan(line.turnout);
  expect(train.speed * 3.6).toBeGreaterThan(line.yardSpeed);
  expect(train.speedLimit * 3.6).toBeCloseTo(96);
  const main = line.departure('mainline');
  train.resetAt(main.x, main.route);
  expect(train.x).toBe(main.x);
  expect(train.speedLimit * 3.6).toBeCloseTo(96);
});

test('freight load changes acceleration, pneumatic braking builds gradually, and changing controls keeps the moving train on rail', () => {
  const line = new MetroLine();
  const load = { ...DEFAULT_RAIL_FREIGHT, wagons: 8, wagonLength: 18, load: 75, cargo: 'ore' } as const;
  const empty = new MetroPhysics(line, DEFAULT_METRO_CONSIST, { ...load, load: 0 });
  const train = new MetroPhysics(line, DEFAULT_METRO_CONSIST, load);
  expect(train.massTonnes).toBe(907);
  expect(train.maxNotch).toBe(8);
  expect(train.toggleDoors()).toBe(false);
  for (const freight of [empty, train]) {
    freight.setNotch(freight.maxNotch);
    advance(freight, 15);
  }
  expect(train.speed).toBeLessThan(empty.speed);
  const beforeBrake = train.speed;
  train.setNotch(0);
  train.setAirBrake(5);
  advance(train, .5);
  expect(train.pipePressure).toBeLessThan(500);
  expect(train.pipePressure).toBeGreaterThan(400);
  advance(train, 2);
  expect(train.brake).toBeGreaterThan(.35);
  expect(train.speed).toBeLessThan(beforeBrake);
  expect(train.regenerative).toBe(0);
  const position = train.x, speed = train.speed;
  train.setControls('simple');
  expect(train.x).toBe(position);
  expect(train.speed).toBe(speed);
  expect(train.airNotch).toBe(0);
  train.holdDrive(1);
  expect(train.notch).toBe(8);
  train.holdDrive(0);
  expect(train.notch).toBe(0);
  const scene = new Scene(), world = new MetroWorld(scene, 0, line, DEFAULT_METRO_CONSIST, 'standard', 'freight', load);
  const departure = line.departure('yard');
  world.train.resetAt(departure.x, departure.route);
  world.update({ x: 0, z: 0 }, railPose(departure));
  expect(scene.getObjectByName('rail-yard-tracks')).toBeDefined();
  expect(scene.getObjectByName('rail-maintenance-yard')).toBeDefined();
  const wagonX = world.train.x + world.train.carOffset(7);
  const wagon = scene.getObjectByName('rail-freight-wagon-8')!;
  expect(wagon.position.z).toBe(line.centerZ(wagonX, 'yard'));
  world.update({ x: 0, z: 0 }, { ...railWorld(wagonX, wagon.position.z), y: wagon.position.y + 2 });
  expect(wagon.children.map(model => model.visible)).toEqual([true, false]);
  world.update({ x: 0, z: 0 }, { ...railWorld(wagonX, wagon.position.z + 150), y: wagon.position.y + 2 });
  expect(wagon.children.map(model => model.visible)).toEqual([false, true]);
  expect(scene.getObjectByName('rail-freight-locomotive')?.children.filter(child => child.name === 'metro-cab-lever')).toHaveLength(2);
  world.dispose();
});

test('the movable station ramp joins the street and underground platform without a roof over its opening', () => {
  const line = new MetroLine({ firstGap: 800, secondGap: 1600 });
  const subway = new MetroWorld(new Scene(), 200, line);
  const station = line.stations[1], { start, end, z, highY, lowY, halfWidth } = line.ramp;
  const platform = subway.platform(station), entrance = subway.entrance(station);
  const surface = (along: number, ceiling = 200 + highY + .4) => subway.surface(platform.x, railWorld(along, z).z, ceiling);
  expect(subway.surface(entrance.x, entrance.z)).toBeCloseTo(entrance.y);
  expect(surface(end)).toBeCloseTo(200 + highY);
  expect(surface(end - .01)).toBeCloseTo(200 + highY, 2);
  expect(surface(start + .01)).toBeCloseTo(200 + lowY, 2);
  expect(surface(start, platform.y + .4)).toBeCloseTo(platform.y);
  expect(surface((start + end) / 2, platform.y + .4)).toBeCloseTo(platform.y);
  expect(line.roofSurface((start + end) / 2, z)).toBeUndefined();
  expect(subway.sheltered(platform.x, platform.y + 1.65, platform.z)).toBe(true);
  expect(subway.sheltered(platform.x, 201, platform.z)).toBe(false);
  const walker = { ...railWorld(start + 12, z + halfWidth), y: 200 + line.rampHeight(start + 12) };
  expect(subway.constrainWalker(walker, platform.x + halfWidth - .36)).toBe(true);
  expect(walker.x).toBeLessThan(platform.x + halfWidth - .3);
});

test('the local GLB assembles two cabs on a short car and expands to a long middle car with five door pairs', async () => {
  const data = await readFile(new URL('../assets/metro/metro-car-kit.glb', import.meta.url));
  const model = await MetroCarKit.parse(Uint8Array.from(data).buffer);
  const short = { carLength: 14, cars: 1, doors: 1 }, long = { carLength: 24, cars: 8, doors: 5 };
  for (const [consist, ends] of [[short, [-1, 1]], [long, []]] as const) {
    const root = new Group(), { centers, width } = carDoors(consist);
    const details = model.buildCar(root, consist.carLength, centers, width, ends);
    expect(details.lamps).toHaveLength(ends.length);
    expect(details.wheelsets).toHaveLength(4);
    expect(details.doors.panels[0].mesh.count).toBe(consist.doors * 2);
    const bounds = new Box3().setFromObject(root);
    expect(bounds.min.z).toBeCloseTo(-consist.carLength / 2, 0);
    expect(bounds.max.z).toBeCloseTo(consist.carLength / 2, 0);
    expect(bounds.max.y).toBeGreaterThan(3.8);
  }
});

test.each(['vintage', 'express'] as const)('the %s GLB fits both ends of a configurable car', async model => {
  const [base, shell] = await Promise.all(['metro-car-kit', `${model}-cab`].map(async name => {
    const file = await readFile(new URL(`../assets/metro/${name}.glb`, import.meta.url));
    return Uint8Array.from(file).buffer;
  }));
  const kit = await MetroCarKit.parse(base, model, shell);
  const config = { carLength: 14, cars: 1, doors: 5 }, { centers, width } = carDoors(config, model, [-1, 1]);
  const car = new Group(), details = kit.buildCar(car, config.carLength, centers, width, [-1, 1]);
  expect(details.lamps).toHaveLength(2);
  expect(details.lamps[0].head.emissive.getHex()).toBeGreaterThan(0);
  expect(details.doors.panels[0].mesh.count).toBe(10);
  const shellBounds = new Box3().setFromObject(car);
  expect(shellBounds.min.z).toBeCloseTo(-7, 0);
  expect(shellBounds.max.z).toBeCloseTo(7, 0);
  expect(shellBounds.max.y).toBeLessThan(4);
});

test('station lookup and scenery continue without keeping old chunks in memory', () => {
  const line = new MetroLine({ firstGap: 900, secondGap: 1300, track: { ...DEFAULT_RAIL_GEOMETRY, tracks: 4 } });
  const station = line.stationAt(1000), tunnel = line.stationAt(299);
  expect(station.name).toBe('云海1001');
  expect(line.stationAt(999).x + 1300).toBe(station.x);
  expect(line.nearestStation(station.x + 70).id).toBe(station.id);
  expect(line.nextStation(station.x, 1)?.id).toBe(1001);
  expect(line.nextStation(station.x, -1)?.id).toBe(999);
  expect(line.roofSurface(tunnel.x, line.centerZ(tunnel.x, 'main', 3))).toBeDefined();
  expect(line.inRampOpening(tunnel.x + 15, line.platform(tunnel).z)).toBe(true);
  expect(line.track(station.x, 'main', 3).z).toBeGreaterThan(line.track(station.x, 'main', 2).z);
  const scene = new Scene(), subway = new MetroWorld(scene, 0, line);
  subway.update({ x: 0, z: 0 }, railPose(line.track(line.stationX(0))));
  expect(scene.getObjectByName('metro-station-0')).toBeDefined();
  subway.update({ x: station.x, z: 0 }, railPose(line.track(station.x)));
  expect(scene.getObjectByName('metro-station-1000')).toBeDefined();
  expect(scene.getObjectByName('metro-station-0')).toBeUndefined();
  expect(scene.getObjectByName('metro-parallel-4')).toBeDefined();
  expect(scene.getObjectByName('cloud-metro-line')?.children.filter(child => child.name.startsWith('metro-section-'))).toHaveLength(7);
  subway.dispose();
});

test('automatic operation stops and boards at newly generated stations with the existing train physics', () => {
  const train = new MetroPhysics(new MetroLine({ firstGap: 800, secondGap: 800 }));
  const autopilot = new MetroAutopilot(train), calls = new Set<number>();
  expect(autopilot.start()).toBe(true);
  for (let frame = 0; frame < 60 * 520; frame++) {
    autopilot.step(1 / 60);
    train.step(1 / 60);
    if (train.doors && train.station) calls.add(train.station.id);
    if (calls.has(6)) break;
  }
  expect([...calls]).toEqual([0, 1, 2, 3, 4, 5, 6]);
  expect(train.x).toBeGreaterThan(train.line.firstSectionEnd);
  autopilot.stop();
  expect(train.notch).toBe(0);
});

test('single-track NPCs approach and wait on a siding while double-track NPCs pass on the parallel main line', () => {
  for (const tracks of [1, 2]) {
    const line = new MetroLine({ firstGap: 800, secondGap: 800, track: { ...DEFAULT_RAIL_GEOMETRY, tracks } });
    const scene = new Scene(), subway = new MetroWorld(scene, 0, line);
    for (let frame = 0; frame < 60 * 115; frame++) subway.stepTraffic(1 / 60);
    const npc = subway.opposingTrain!;
    expect(npc.lane).toBe(1);
    if (tracks === 1) {
      expect(npc.station?.id).toBe(1);
      expect(npc.stopped).toBe(true);
      expect(line.track(npc.x, 'main', 1).z - line.track(npc.x).z).toBeCloseTo(5.4);
      expect(line.track(npc.x + 240, 'main', 1).z).toBe(line.track(npc.x + 240).z);
    } else {
      expect(npc.x).toBeLessThan(line.stationX(1));
      expect(line.track(npc.x, 'main', 1).z - line.track(npc.x).z).toBeCloseTo(5.4);
    }
    subway.update({ x: npc.x, z: 0 }, railPose(line.track(npc.x)));
    expect(scene.getObjectByName('metro-npc-train')).toBeDefined();
    subway.npcTraffic = false;
    subway.stepTraffic(1 / 60);
    expect(scene.getObjectByName('metro-npc-train')).toBeUndefined();
    subway.dispose();
  }
});

test('mixed freight supports 102 total vehicles and multiple engines actually improve acceleration', () => {
  const mix = Object.fromEntries(RAIL_CARGO_TYPES.map((type, index) => [type, index < 8 ? 10 : 9])) as Record<RailCargo, number>;
  const freight = { ...DEFAULT_RAIL_FREIGHT, model: 'summit' as const, mix, wagonLength: 18, load: 55 };
  const line = new MetroLine();
  const one = new MetroPhysics(line, DEFAULT_METRO_CONSIST, { ...freight, locomotives: 1 });
  const four = new MetroPhysics(line, DEFAULT_METRO_CONSIST, { ...freight, locomotives: 4 });
  expect(freightCount(freight)).toBe(98);
  expect(four.vehicleLengths).toHaveLength(102);
  expect(four.length).toBeCloseTo(freightLength({ ...freight, locomotives: 4 }));
  expect(four.length).toBeCloseTo(1916.8);
  expect(readMetroConsist({ cars: 25, doors: 3, carLength: 18 })).toBeDefined();
  expect(readMetroConsist({ cars: 26, doors: 3, carLength: 18 })).toBeUndefined();
  expect(readRailFreight({ ...freight, mix: { ...mix, timber: 21 } })).toBeUndefined();
  for (const train of [one, four]) {
    const departure = line.departure('airport', line.stations[0], 1, 9, train.length);
    train.lane = 9;
    train.resetAt(departure.x, departure.route);
    train.setNotch(8);
    advance(train, 15);
  }
  expect(one.speed).toBeLessThan(four.speed);
  expect(four.speed).toBeGreaterThan(.65);
  const airport = line.departure('airport', line.stations[0], 1, 9, four.length);
  four.resetAt(airport.x, airport.route);
  expect(four.airportPlatform).toBe(true);
  expect(four.x - four.length / 2).toBeGreaterThan(line.airport.start);
});

test('electrification gates electric traction and derailments require an explicit opt-in', () => {
  const layout = { firstGap: 1359, secondGap: 1425, track: { ...DEFAULT_RAIL_GEOMETRY, supply: 'none' as const } };
  const line = new MetroLine(layout);
  const electric = new MetroPhysics(line);
  const diesel = new MetroPhysics(line, DEFAULT_METRO_CONSIST, { ...DEFAULT_RAIL_FREIGHT, model: 'delta' });
  electric.setNotch(4); diesel.setNotch(8);
  advance(electric, 4); advance(diesel, 4);
  expect(electric.speed).toBe(0);
  expect(diesel.speed).toBeGreaterThan(1);

  const liveLine = new MetroLine();
  const normal = new MetroPhysics(liveLine);
  normal.resetAt(-1000);
  normal.setNotch(4);
  advance(normal, 44);
  expect(normal.speed * 3.6).toBeGreaterThan(120);
  expect(normal.speed * 3.6).toBeLessThan(131);
  const tuning = { ...DEFAULT_RAIL_TUNING, speedMode: 'unrestricted' as const, maxSpeed: 180 };
  const train = new MetroPhysics(liveLine, DEFAULT_METRO_CONSIST, undefined, tuning);
  train.lane = 9; train.resetAt(liveLine.airport.platformEnd + 70, 'airport');
  expect(train.signalSpeed).toBeLessThanOrEqual(35 / 3.6);
  expect(train.permittedSpeed).toBe(Infinity);
  train.speed = 66;
  advance(train, 1);
  expect(train.derailed).toBe(false);
  expect(train.speed).toBeGreaterThan(50);

  train.tuning = { ...tuning, derailment: true };
  train.resetAt(liveLine.airport.platformEnd + 70, 'airport');
  train.speed = 66;
  advance(train, 1);
  expect(train.derailed).toBe(true);
  expect(train.speed).toBe(0);
  const stoppedAt = train.x;
  train.tuning = tuning;
  expect(train.derailed).toBe(false);
  expect(train.derailSide).toBe(0);
  expect(train.emergency).toBe(false);
  expect(train.x).toBe(stoppedAt);
  expect(train.route).toBe('airport');
  train.setNotch(4);
  advance(train, 2);
  expect(train.speed).toBeGreaterThan(0);
  train.resetAt(liveLine.airport.platformEnd - 100, 'airport');
  expect(train.derailed).toBe(false);
});

test('a short airport platform fits a single double-ended train and leaves no overhanging freight engines', () => {
  const consist = { cars: 1, doors: 3, carLength: 14 };
  const line = new MetroLine({ firstGap: 1400, secondGap: 1400, bayLength: 14, platformReserve: 14 });
  const world = new MetroWorld(new Scene(), 0, line, consist);
  const terminal = world['createAirportPlatforms']();
  try {
    const train = terminal.getObjectByName('airport-parked-train-1')!;
    expect(train.children).toHaveLength(1);
    expect(train.getObjectsByProperty('name', 'metro-nose-glazing')).toHaveLength(2);
    expect(terminal.getObjectByName('airport-parked-train-8')).toBeUndefined();
  } finally {
    disposeAircraftObject(terminal);
    world.dispose();
  }
});

test('the airport station and ten parked trains share the railway terrain and electrification', () => {
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425, track: { ...DEFAULT_RAIL_GEOMETRY, supply: 'third' } });
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const departure = line.departure('airport', line.stations[0], 1, 9, world.train.length);
  world.update({ x: departure.accessX, z: 0 }, { ...railWorld(departure.accessX, departure.z), y: departure.y + 2 });
  const terminal = scene.getObjectByName('airport-rail-terminal')!;
  for (let i = 1; i <= 10; i++) {
    const parked = terminal.getObjectByName(`airport-parked-train-${i}`)!;
    expect(parked.children).toHaveLength(3);
    const last = parked.children.at(-1)!;
    expect(terminal.position.x + last.position.x - last.userData.halfLength + .4).toBeGreaterThanOrEqual(line.airport.platformStart - .001);
  }
  const express = scene.getObjectByName('airport-parked-train-3');
  expect(express?.getObjectByName('rail-staged-metro-express')).toBeDefined();
  const freight = scene.getObjectByName('airport-parked-train-8');
  expect(freight?.getObjectByName('rail-locomotive-shell-delta')).toBeDefined();
  expect(freight?.getObjectByName('rail-cargo-timber')).toBeDefined();
  expect(scene.getObjectByName('airport-rail-terminal')).toBeDefined();
  expect(scene.getObjectByName('rail-third-rail')).toBeDefined();
  expect(scene.getObjectByName('rail-overhead-wire')).toBeUndefined();
  const access = railWorld(departure.accessX, departure.z);
  expect(world.surface(access.x, access.z)).toBe(.35);
  expect(line.roofSurface(4608, line.centerZ(4608))).toBeDefined();
  const { train } = world;
  train.lane = 9;
  train.resetAt(departure.x, departure.route);
  const pilot = new MetroAutopilot(train);
  expect(pilot.start()).toBe(true);
  expect(train.doors).toBe(true);
  expect(train.nextStation!.x).toBeGreaterThan(line.airport.join);
  world.dispose();
});

test.each([{ firstGap: 1359, secondGap: 1425 }, { firstGap: 1300, secondGap: 1405 }])(
  'airport underpass exits stay open, including across scenery chunks: %j', layout => {
    const line = new MetroLine(layout), station = line.stationAt(4);
    expect(line.inTunnel(station.x)).toBe(true);
    const ramp = line.stationRamp(station), x = station.x + 15;
    expect(line.rampAt(x)).toEqual(ramp);
    expect(line.roofSurface(x, ramp.z)).toBeUndefined();
    const scene = new Scene(), world = new MetroWorld(scene, 0, line);
    world.update({ x: 0, z: 0 }, railPose(line.track(station.x)));
    const opening = railWorld(x, ramp.z);
    expect(world.surface(opening.x, opening.z, line.rampHeight(x) + .2)).toBeCloseTo(line.rampHeight(x));
    scene.updateMatrixWorld(true);
    const underpasses: Group[] = [];
    scene.traverse(object => { if (object.name === 'airport-rail-underpass') underpasses.push(object as Group); });
    const ray = new Raycaster(new Vector3(opening.x, 10, opening.z), new Vector3(0, -1, 0));
    const ceiling = ray.intersectObjects(underpasses, true).filter(hit => hit.point.y > line.rampHeight(x) + .2);
    expect(ceiling).toHaveLength(0);
    world.dispose();
});

test.each(['overhead', 'third'] as const)('airport rails, ballast and %s supply stay connected through curves', supply => {
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425, track: { ...DEFAULT_RAIL_GEOMETRY, supply } });
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const x = (line.airport.platformEnd + line.airport.join) / 2;
  world.update({ x: 0, z: 0 }, railPose(line.track(x, 'airport', 9)));
  const first = new Matrix4(), next = new Matrix4();
  let largestGap = -Infinity;
  scene.traverse(object => {
    if (object.name !== 'airport-rail-10') return;
    for (const [child, stride] of [[0, 1], [2, 2], [3, 1]] as const) {
      const mesh = object.children[child] as InstancedMesh;
      for (let index = 0; index + stride < mesh.count; index += stride) {
        mesh.getMatrixAt(index, first);
        mesh.getMatrixAt(index + stride, next);
        const end = first.elements[12] + Math.abs(first.elements[8]) / 2;
        const start = next.elements[12] - Math.abs(next.elements[8]) / 2;
        largestGap = Math.max(largestGap, start - end);
      }
    }
  });
  expect(largestGap).toBeLessThan(.02);
  expect(largestGap).toBeGreaterThan(-Infinity);
  world.dispose();
});
