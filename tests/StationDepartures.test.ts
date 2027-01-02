import { CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Scene } from 'three';
import { expect, test } from 'vitest';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { StationTransit } from '../src/metro/StationTransit';
import { stationHall } from '../src/metro/StationHall';
import { MetroAutopilot } from '../src/metro/MetroAutopilot';
import { DEFAULT_METRO_SETTINGS, serviceLayout } from '../src/metro/MetroConfig';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';

test.each([1, 3])('a %i-car platform shows departures facing the waiting area, not beyond the end wall', cars => {
  const layout = serviceLayout({ ...DEFAULT_METRO_SETTINGS, consist: { ...DEFAULT_METRO_SETTINGS.consist, cars } });
  const line = new MetroLine(layout), station = line.stationAt(0), plan = line.hallPlan(station);
  const root = new Group();
  stationHall(root, line, station, (_, w, h) => new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial()), layout.bayLength!);
  const screens = root.getObjectsByProperty('name', 'station-departures').filter(m => m.position.y < plan.level);
  expect(screens).toHaveLength(plan.platforms.length * 2);
  for (const screen of screens) {
    expect(Math.abs(screen.position.x)).toBeLessThan(Math.min(plan.openings[1].start, layout.bayLength! / 2));
    expect(screen.position.x * Math.sin(screen.rotation.y)).toBeLessThan(0);
    expect(screen.position.y - plan.floor).toBeGreaterThan(2.6);
  }
  disposeAircraftObject(root);
});

test('station boards describe departures only for real passenger services, including a manual departure and the next arrival', () => {
  const line = new MetroLine(), world = new MetroWorld(new Scene(), 0, line);
  const station = line.stationAt(8);
  world.train.resetAt(station.x);
  const driver = new MetroAutopilot(world.train);
  world.stepTraffic(.05);
  expect(world.trafficCount).toBe(4);
  const board = () => world.departureInfo(station, driver);
  expect(board().departure).toContain('手动发车');
  expect(board().next).toMatch(/2.*\d+:\d\d/);
  expect(driver.start()).toBe(true);
  driver.step(.05);
  expect(board().departure).toMatch(/00:\d\d/);
  const first = board().departure;
  for (let i = 0; i < 75; i++) { driver.step(.05); world.train.step(.05); }
  expect(board().departure).not.toBe(first);
  expect(world.departureInfo(line.stationAt(7), driver).departure).toBe('');
  world.configureTraffic(false, world.trafficSettings);
  expect(board().next).toBe('');
  expect(world.departureInfo(undefined).departure).toBe('');
  world.dispose();
});

test('a stopped NPC has its own departure while the following ETA remains on the board', () => {
  const line = new MetroLine(), world = new MetroWorld(new Scene(), 0, line);
  const station = line.stationAt(8);
  world.train.resetAt(station.x);
  let stop = false;
  for (let i = 0; i < 2000; i++) {
    world.stepTraffic(.1);
    if (!world.opposingTrains.some(t => t.station?.id === station.id && t.doors)) continue;
    const info = world.departureInfo(station);
    expect(info.standing).toMatch(/2.*00:\d\d/);
    expect(info.next).toMatch(/2.*\d+:\d\d/);
    stop = true;
    break;
  }
  expect(stop).toBe(true);
  world.dispose();
});

test('one live timetable texture feeds both entrances, every platform and the waiting room, clearing stale services', () => {
  const root = new Group(), line = new MetroLine(), station = line.stationAt(8);
  const drawn: string[] = [];
  const ctx = { fillRect() {}, fillText(value: string) { drawn.push(value); } };
  const display = stationHall(root, line, station, (text, width, height) => {
    if (text) return;
    const canvas = { getContext: () => ctx } as unknown as HTMLCanvasElement;
    return new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map: new CanvasTexture(canvas) }));
  }, 240);
  const boards = root.getObjectsByProperty('name', 'station-departures') as Mesh<PlaneGeometry, MeshBasicMaterial>[];
  const { openings, left, street } = line.hallPlan(station);
  const outside = boards.filter(board => board.position.z < left);
  expect(outside.map(board => Math.sign(board.position.x))).toEqual([-1, 1]);
  for (const face of outside) {
    for (const shaft of line.hallPlan(station).parkingLifts)
      expect(Math.abs(face.position.x - shaft.x)).toBeGreaterThan(face.geometry.parameters.width * face.scale.x / 2 + 1.1);
    expect(Math.cos(face.rotation.y)).toBeLessThan(-.95);
    expect(face.position.y - face.geometry.parameters.height * face.scale.y / 2 - street).toBeGreaterThan(2.1);
  }
  expect(boards).toHaveLength(openings.length * 2 + 4);
  for (const gap of openings) {
    const end = Math.sign(gap.start) * 35;
    const faces = boards.filter(board => Math.abs(board.position.x - end) < .2 && Math.abs(board.position.z - gap.z) < 2);
    expect(faces).toHaveLength(2);
    for (const face of faces) {
      const half = face.geometry.parameters.width * face.scale.x / 2;
      const exposed = Math.abs(face.position.x - end) - half * Math.abs(Math.cos(face.rotation.y));
      expect(exposed).toBeGreaterThan(.08);
      expect((face.position.x - end) * Math.sin(face.rotation.y)).toBeGreaterThan(0);
    }
  }
  expect(new Set(boards.map(b => b.material.map)).size).toBe(1);
  const info = { departure: '00:12', standing: '2号站台 · 00:03', next: '2号站台 · ≈ 01:45' };
  display(undefined, '13:45', info);
  expect(drawn).toEqual(expect.arrayContaining(['13:45', info.departure, info.standing, info.next]));
  drawn.length = 0;
  display(undefined, '13:45', info);
  expect(drawn).toHaveLength(0);
  const transit = new StationTransit(line, 0);
  for (const lift of line.hallPlan(station).lifts) transit.cars.push({ y: lift.top, open: 0 });
  transit.waiting = 32;
  display(transit, '13:45');
  expect(drawn.filter(row => row === '候车 00:32')).toHaveLength(2);
  expect(drawn).toContain(info.next);
  drawn.length = 0;
  display(undefined, '13:45', { departure: '', standing: '', next: '' });
  expect(drawn).toContain('暂无班次');
  expect(drawn).not.toContain(info.next);
});
