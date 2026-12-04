import { expect, test } from 'vitest';
import { Box3, Group, Matrix4, Scene, type InstancedMesh } from 'three';
import { readFile } from 'node:fs/promises';
import { METRO_GAP_MAX, carDoors, readMetroConsist, readMetroLayout } from '../src/metro/MetroConfig';
import { MetroLine, ROAD_EDGE } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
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
    expect(line.terrainHeight(station.x, ROAD_EDGE - .01, elevation, ground)).toBe(ground);
  }
  for (let x = line.start; x <= line.end; x += 5) {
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
  advance(train, 2);
  train.setNotch(4);
  advance(train, 14);
  expect(train.speed).toBeGreaterThan(12);
  expect(train.x).toBeGreaterThan(train.line.stations[0].x + 90);
  expect(train.toggleDoors()).toBe(false);
  expect(train.reverse()).toBe(false);
  train.toggleEmergency();
  advance(train, 11);
  expect(train.speed).toBe(0);
  train.toggleEmergency();
  expect(train.reverse()).toBe(true);
  const position = train.x;
  train.setNotch(2);
  advance(train, 2);
  expect(train.x).toBeLessThan(position);
});

test('speed supervision slows the train in the tunnel and stops all three cars before the end of the rails', () => {
  const train = new MetroPhysics();
  train.resetAt(train.line.tunnelStart + 40);
  train.speed = 80 / 3.6;
  train.setNotch(4);
  advance(train, 7);
  expect(train.x).toBeLessThan(train.line.tunnelEnd);
  expect(train.speed * 3.6).toBeLessThan(61);
  advance(train, 180);
  expect(train.speed).toBe(0);
  expect(train.x + train.length / 2).toBeLessThan(train.line.end);
  expect(train.x).toBeGreaterThan(train.line.stations[2].x);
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
  expect(train.speedLimit * 3.6).toBe(80);
  expect(train.permittedSpeed * 3.6).toBeLessThan(65);
  train.x = tunnelStart - half + .01;
  expect(train.speedLimit * 3.6).toBeCloseTo(60);
  train.x = tunnelEnd + half - .01;
  expect(train.speedLimit * 3.6).toBeCloseTo(60);
  train.x = tunnelEnd + half + .01;
  expect(train.speedLimit * 3.6).toBe(80);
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
  expect(line.end).toBe(last.x + 175);
  expect(line.roadSurface(middle.x, middle.roadEnd)).toBe(.3);
  expect(line.roofSurface(middle.x, line.centerZ(middle.x))).toBeCloseTo(.345);
  expect(line.roofSurface(new MetroLine().stations[1].x, 173)).toBeUndefined();
  const elevation = generator.height.airports[0].elevation;
  expect(generator.height.sample(middle.x, line.centerZ(middle.x))).toBeCloseTo(elevation + line.railY(middle.x) - .65);
  const left = generator.generate(6, 0, 16, [], [], false).positions;
  const vertex = 3 * Array.from({ length: left.length / 3 }, (_, i) => i)
    .findIndex(i => left[i * 3] === 192 && left[i * 3 + 2] === 176);
  expect(vertex).toBeGreaterThanOrEqual(0);
  expect(left[vertex + 1]).toBeCloseTo(elevation + line.railY(1728) - .65);
});

test('the longest train fits every station and renders the selected door count', () => {
  const scene = new Scene(), line = new MetroLine({ firstGap: 800, secondGap: 800 });
  const subway = new MetroWorld(scene, 0, line);
  const update = () => subway.update({ x: 0, z: 0 }, { x: line.stations[0].x, y: 0, z: 173 });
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
  expect(train.minX - train.length / 2).toBe(line.start + 3);
  expect(train.maxX + train.length / 2).toBe(line.end - 3);
  for (const station of line.stations) {
    train.resetAt(station.x);
    expect(train.station?.id).toBe(station.id);
    const bounds = new Box3().setFromObject(scene.getObjectByName(`metro-station-${station.id}`)!);
    expect(bounds.min.x).toBeLessThan(station.x - train.length / 2);
    expect(bounds.max.x).toBeGreaterThan(station.x + train.length / 2);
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

test('configuration protects the road corridor and leaves room for adjacent doors to slide', () => {
  expect(readMetroLayout({ firstGap: METRO_GAP_MAX, secondGap: METRO_GAP_MAX })).toBeUndefined();
  expect(readMetroConsist({ carLength: 24.1, cars: 8, doors: 5 })).toBeUndefined();
  expect(readMetroConsist({ carLength: 18.41, cars: 3, doors: 3 })).toBeUndefined();
  const shortest = { carLength: 14, cars: 1, doors: 5 };
  expect(readMetroConsist(shortest)).toEqual(shortest);
  const { width, centers } = carDoors(shortest);
  expect(2 * width).toBeLessThan(centers[1] - centers[0]);
  expect(centers[4] + width).toBeLessThan(shortest.carLength / 2);
});

test('the movable station ramp joins the street and underground platform without a roof over its opening', () => {
  const line = new MetroLine({ firstGap: 800, secondGap: 1600 });
  const subway = new MetroWorld(new Scene(), 200, line);
  const station = line.stations[1], { start, end, z, highY, lowY, halfWidth } = line.ramp;
  const platform = subway.platform(station), entrance = subway.entrance(station);
  expect(subway.surface(entrance.x, entrance.z)).toBeCloseTo(entrance.y);
  expect(subway.surface(end, z)).toBeCloseTo(200 + highY);
  expect(subway.surface(end - .01, z)).toBeCloseTo(200 + highY, 2);
  expect(subway.surface(start + .01, z)).toBeCloseTo(200 + lowY, 2);
  expect(subway.surface(start, z, platform.y + .4)).toBeCloseTo(platform.y);
  expect(subway.surface((start + end) / 2, z, platform.y + .4)).toBeCloseTo(platform.y);
  expect(line.roofSurface((start + end) / 2, z)).toBeUndefined();
  expect(subway.sheltered(platform.x, platform.y + 1.65, platform.z)).toBe(true);
  expect(subway.sheltered(platform.x, 201, platform.z)).toBe(false);
  const walker = { x: start + 12, y: 200 + line.rampHeight(start + 12), z: z + halfWidth };
  expect(subway.constrainWalker(walker, z + halfWidth - .36)).toBe(true);
  expect(walker.z).toBeLessThan(z + halfWidth - .3);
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
    const bounds = new Box3().setFromObject(root.getObjectByName('metro-glb-body')!);
    expect(bounds.min.z).toBeCloseTo(-consist.carLength / 2, 0);
    expect(bounds.max.z).toBeCloseTo(consist.carLength / 2, 0);
    expect(bounds.max.y).toBeGreaterThan(3.8);
  }
});
