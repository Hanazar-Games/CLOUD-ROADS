import { expect, it, vi } from 'vitest';
import { BufferAttribute, BufferGeometry, DoubleSide, InstancedMesh, Mesh, MeshBasicMaterial, Raycaster, Scene, Vector3 } from 'three';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { createTerrainLayout } from '../src/terrain/TerrainTopology';
import { CHUNK_SIZE } from '../src/world/ChunkPlanner';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { AirportWorld } from '../src/aviation/AirportWorld';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { MetroAutopilot } from '../src/metro/MetroAutopilot';
import { MetroWorld } from '../src/metro/MetroWorld';
import { railWorld, railPose } from '../src/metro/RailFrame';
import { readRailGeometry } from '../src/metro/MetroConfig';

it('extends the main line to the central terminal without discontinuities, even on the tightest grade', () => {
  for (const setup of [{}, { structure: 'viaduct', bridgeHeight: 80, radius: 1600, grade: 1, downhillGrade: 1 }]) {
    const line = new MetroLine({ firstGap: 1400, secondGap: 1400, track: readRailGeometry(setup) });
    const terminal = line.terminal, end = line.track(terminal.x);
    expect(railWorld(end.x, end.z)).toMatchObject({ x: 5448, z: -272 });
    expect(end.y).toBeLessThan(-8);
    expect(line.nextStation(line.stationX(0), -1)?.id).toBe(terminal.id);
    expect(line.nextStation(terminal.x, 1)?.id).toBe(0);
    for (let x = terminal.x; x < line.openStart + 5; x += 13) {
      const a = line.track(x), b = line.track(line.advance(x, 3, 'main', 0));
      expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeCloseTo(3, 3);
      expect(Math.abs(line.grade(x))).toBeLessThanOrEqual(line.geometry.grade / 100 + .00001);
      expect(Math.abs(line.curvature(x, 'main', 0))).toBeLessThanOrEqual(1 / line.geometry.radius + .00001);
    }
  }
});

it('follows the real vault, platform and open portal when checking shelter and pressure', () => {
  const line = new MetroLine(), world = new MetroWorld(new Scene(), 180, line);
  const check = (s: number, across: number, h: number) => {
    const p = line.track(s);
    const x = p.x + across * Math.cos(p.heading), z = p.z + across * Math.sin(p.heading);
    const point = railWorld(x, z);
    return world.sheltered(point.x, world.elevation + p.y + h, point.z);
  };
  for (const s of [line.openStart - 50, (line.openStart + line.terminal.x) / 2]) {
    expect(check(s, 0, 5.5)).toBe(true);
    expect(check(s, 0, 5.85)).toBe(false);
    expect(check(s, line.linkRadius - .15, 4.8)).toBe(false);
    expect(check(s, -line.linkRadius - .4, 2)).toBe(false);
  }
  expect(check(line.terminal.x, -7, 3)).toBe(true);
  expect(check(line.terminal.x, 7, 3)).toBe(false);
  expect(check(line.openStart + .5, 0, 2)).toBe(false);
  for (const d of [-48, -1, 0, 1, 48]) expect(line.portalDistance(line.openStart + d)).toBeCloseTo(Math.abs(d));
  world.dispose();
});

it('keeps the visible tunnel mouth free of soil and trees without removing the surrounding ground', () => {
  const terrain = new TerrainGenerator('CLOUD-TERMINAL', { ...DEFAULT_OPTIONS, water: 'off' });
  const line = terrain.height.metroLine, elevation = terrain.height.airports[0].elevation;
  const t = line.track(line.openStart - 96);
  const p = railWorld(t.x, t.z), cx = Math.floor(p.x / CHUNK_SIZE), cz = Math.floor(p.z / CHUNK_SIZE);
  vi.spyOn(terrain.height, 'surface').mockReturnValue(elevation + t.y + 1);
  const data = terrain.generate(cx, cz, 64);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(data.positions, 3));
  geometry.setIndex(new BufferAttribute(data.indices ?? createTerrainLayout(64).indices, 1));
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }));
  const cast = (across: number, distance: number) => new Raycaster(
    new Vector3(p.x - cx * CHUNK_SIZE + across, elevation + t.y + 5.6, p.z - cz * CHUNK_SIZE), new Vector3(0, -1, 0), 0, distance,
  ).intersectObject(mesh);
  expect(cast(0, 5.9)).toHaveLength(0);
  expect(cast(12, 250)).not.toHaveLength(0);
  expect(line.clearsVegetation(t.x, t.z)).toBe(true);
  mesh.material.dispose(); geometry.dispose();
});

it('runs a complete automatic service from the terminal to 001 and back on the same rails', () => {
  const line = new MetroLine(), train = new MetroPhysics(line), auto = new MetroAutopilot(train);
  const spawn = line.departure('terminal', undefined, 1, 0, train.length);
  train.resetAt(spawn.x, spawn.route);
  expect(train.station?.id).toBe(line.terminal.id);
  const drive = () => {
    for (let i = 0; i < 11000 && auto.active; i++) { auto.step(.1); train.step(.1); }
    expect(auto.active).toBe(false);
    expect(train.doors).toBe(true);
  };
  expect(auto.directTo(1)).toBeUndefined();
  drive();
  expect(train.station?.id).toBe(0);
  train.toggleDoors();
  for (let i = 0; i < 65; i++) train.step(.1);
  expect(auto.directToTerminal()).toBeUndefined();
  drive();
  expect(train.station?.id).toBe(line.terminal.id);
});

it('leaves the terminal after automatic boarding and keeps the return curve clear of opposing trains', () => {
  const line = new MetroLine(), train = new MetroPhysics(line), auto = new MetroAutopilot(train);
  train.resetAt(line.terminal.x);
  auto.start();
  for (let i = 0; i < 200; i++) { auto.step(.1); train.step(.1); }
  expect(auto.active).toBe(true);
  expect(train.speed).toBeGreaterThan(1);
  expect(auto.nextStop?.id).toBe(0);
  const world = new MetroWorld(new Scene(), 0, line);
  world.train.resetAt(line.openStart - 400);
  world.stepTraffic(.1);
  expect(world.trafficCount).toBe(0);
  world.dispose();
});

it('follows railway mileage around the return bend for both the ballast and the distant rails', () => {
  const scene = new Scene(), line = new MetroLine(), world = new MetroWorld(scene, 0, line);
  const x = (line.terminal.x + line.openStart) / 2;
  world.train.resetAt(x);
  world.update({ x: 0, z: 0 }, railPose(line.track(x)));
  const tubes = scene.getObjectsByProperty('name', 'terminal-rail-tube');
  const tube = tubes[0];
  const nearby = tubes.filter(section => section.getObjectByName('rail-detailed-profile')!.visible);
  expect(nearby.length).toBeGreaterThan(0);
  expect(nearby.length).toBeLessThan(tubes.length);
  for (const section of tubes) {
    expect(section.getObjectByName('rail-distant-profile')!.visible).toBe(!nearby.includes(section));
    expect(section.getObjectByName('rail-track-sleepers')!.visible).toBe(nearby.includes(section));
  }
  expect(tube).toBeDefined();
  const arch = tube.getObjectByName('terminal-rail-vault') as InstancedMesh;
  expect(arch.count).toBeGreaterThan(0);
  expect(arch.geometry.getAttribute('stripMeter').count).toBe(arch.count);
  const lamps = tube.getObjectByName('terminal-side-lamps') as InstancedMesh;
  const data = lamps.instanceMatrix.array, spacing = line.geometry.tunnelLightSpacing;
  const at = (i: number) => line.link.mileage(data[i * 16 + 12], data[i * 16 + 14]);
  for (let i = 2; i < lamps.count; i += 2) expect(at(i) - at(i - 2)).toBeCloseTo(spacing, 2);
  const position = arch.geometry.getAttribute('position');
  let edge = Infinity, middle = Infinity, clearance = Infinity;
  for (let i = 0; i < position.count; i++) {
    const across = Math.abs(position.getX(i)), y = position.getY(i);
    if (across > 3.8) edge = Math.min(edge, y);
    if (across <= 2) clearance = Math.min(clearance, y);
    if (across < .01) middle = Math.min(middle, y);
  }
  expect(middle).toBeLessThan(6);
  expect(edge).toBeLessThan(middle - 1);
  expect(clearance).toBeGreaterThan(4.5);
  for (const name of ['rail-ballast-formation', 'rail-detailed-profile', 'rail-distant-profile', 'rail-track-sleepers']) {
    const mesh = tube.getObjectByName(name) as InstancedMesh;
    const metres = mesh.geometry.getAttribute('stripMeter');
    expect(metres.count).toBe(mesh.count);
    expect(metres.getX(0)).toBeCloseTo(0, -1);
    expect(metres.getX(mesh.count - 1)).toBeGreaterThan(750);
    for (let i = 1; i < mesh.count; i++) expect(metres.getX(i)).toBeGreaterThanOrEqual(metres.getX(i - 1) - .01);
  }
  world.dispose();
});

it('models the platform, track and open concourse while retaining the terminal walls', () => {
  const height = new HeightFunction('CLOUD-TERMINAL'), scene = new Scene();
  const airports = new AirportWorld(scene, height, (x, z) => height.sample(x, z));
  const site = airports.sites[0], line = height.metroLine, world = new MetroWorld(scene, site.elevation, line);
  world.train.resetAt(line.terminal.x);
  const track = line.track(world.train.x);
  world.update({ x: 0, z: 0 }, railPose({ ...track, y: track.y + site.elevation }));
  for (const name of ['terminal-rail-platform', 'terminal-rail-tube', 'airport-check-in-hall', 'airport-baggage-claim'])
    expect(scene.getObjectByName(name)).toBeDefined();
  const floor = site.elevation + .34;
  const walk = (x: number, z: number) => airports.constrain({ x: site.worldX + x, z: site.worldZ + z }, site.worldX + 772, site.worldZ + z, .42, floor, 1.75);
  expect(walk(845, -500)).toBe(false);
  expect(walk(847, -500)).toBe(true); // lift doors
  expect(walk(847, -800)).toBe(true);
  expect(walk(1050, -504)).toBe(true);
  const platform = world.platform(line.terminal);
  expect(world.surface(platform.x, platform.z, platform.y + .3)).toBeCloseTo(platform.y);
  for (const sign of [-1, 1]) {
    const edge = railWorld(line.link.x + sign * world.train.length / 2, line.link.z + 4);
    const walker = { ...edge, y: platform.y };
    expect(world.constrainWalker(walker, walker.x)).toBe(true);
    expect((walker.z - edge.z) * sign).toBeGreaterThan(.3);
  }
  world.dispose(); airports.dispose();
});
