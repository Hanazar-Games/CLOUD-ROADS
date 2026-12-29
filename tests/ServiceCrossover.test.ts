import { expect, it, vi } from 'vitest';
import { ServicePlanner } from '../src/service/ServicePlanner';
import { ServiceTerrain, crossoverShelter } from '../src/service/ServiceTerrain';
import { RoadGenerator } from '../src/road/RoadGenerator';
import { RoadSegment } from '../src/road/RoadSegment';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';
import { DrivingSurface } from '../src/vehicle/DrivingSurface';
import { RoadSpine } from '../src/road/RoadSpine';
import { ServiceMesh } from '../src/service/ServiceMesh';
import { InstancedBufferAttribute, Matrix4, Scene, Raycaster, ShaderLib, Vector3 } from 'three';
import { roadProfile } from '../src/road/RoadProfile';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { VehiclePhysics } from '../src/vehicle/VehiclePhysics';
import { serviceCrossover } from '../src/service/ServiceCrossover';
import { seasonMaterial } from '../src/season/SeasonMaterial';
import { SeasonState } from '../src/season/SeasonState';

const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const };
const start = new RoadGenerator('crossover', { sample: () => 200 }).start;
start.position = { x: 0, y: 200, z: 0 }; start.heading = start.grade = 0;
const segment = new RoadSegment(start, 0, 0, 20000);
const samples = Array.from({ length: 10001 }, (_, i) => segment.sample(i / 10000));

it('sends crossover surfaces through the tile without including remote spans and collision barriers', () => {
  const p = (z: number) => ({ x: 128, y: 40, z, slopeX: 0, slopeZ: 0 });
  const access = [{ a: p(-110), b: p(380) }, { a: p(380), b: p(400) }];
  const corridor = new ServiceTerrain([{ access: [], pads: [], barriers: [], elevated: false,
    crossover: { kind: 'under', access, supports: [p(340)], barriers: access, deck: 40 } }]);
  const local = corridor.forChunk(0, 0);
  expect(local[0]?.crossover?.access).toEqual([access[0]]);
  expect(local[0].crossover?.barriers).toHaveLength(0);
  expect(new ServiceTerrain(local).height(128, 128, 70, 100, 4)).toBeCloseTo(39.3);
});

it('restores adjacent access foundations after cutting a return ramp without burying the lower road', () => {
  const edge = (x: number, y: number) => ({ a: { x, y, z: 0, slopeX: 0, slopeZ: 0 }, b: { x, y, z: 40, slopeX: 0, slopeZ: 0 } });
  const terrain = new ServiceTerrain([{ pads: [], access: [edge(13, 20)], elevated: false, barriers: [],
    crossover: { kind: 'under', deck: 0, access: [edge(0, 0)], supports: [], barriers: [] } }]);
  expect(terrain.height(13, 20, 50, 100, 4)).toBeCloseTo(19.62);
  expect(terrain.height(0, 20, 50, 100, 4)).toBeCloseTo(-0.7);
  expect(terrain.height(13, 20, 0, 100, 4)).toBeLessThanOrEqual(5);
});

it('provides deterministic, gently graded return roads in both grade-separated directions', () => {
  const kinds = new Set<string>();
  for (let seed = 0; seed < 12; seed++) {
    const sites = new ServicePlanner(`return-${seed}`, { sample: () => 200 }, options).detect(samples);
    const site = sites[0], cross = site.ground.crossover!;
    expect(cross).toBeDefined(); kinds.add(cross.kind);
    expect(new ServicePlanner(`return-${seed}`, { sample: () => 200 }, options).detect(samples)).toEqual(sites);
    expect(cross.access[0].a.y).toBeCloseTo(200);
    expect(cross.access.at(-1)!.b.y).toBeCloseTo(200);
    expect(cross.access[0].a.x).toBeGreaterThan(0);
    expect(cross.access.at(-1)!.b.x).toBeLessThan(0);
    for (const { a, b } of cross.access) {
      expect(Math.abs(b.y - a.y) / Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThanOrEqual(0.12);
      if (Math.abs(a.x) < 15) expect(Math.abs(a.y - 200)).toBeGreaterThanOrEqual(10);
    }
    const terrain = new ServiceTerrain([site.ground]);
    const point = cross.access[Math.floor(cross.access.length / 2)].a;
    const floor = terrain.height(point.x, point.z, 199.92, 0, 15);
    expect(crossoverShelter(cross, point.x, point.y + 1.7, point.z)).toBe(cross.kind === 'under' ? 1 : 0);
    expect(crossoverShelter(cross, point.x, 201.7, point.z)).toBe(0);
    if (cross.kind === 'under') expect(floor).toBeLessThan(point.y);
    else expect(floor).toBe(199.92);
  }
  expect([...kinds].sort()).toEqual(['over', 'under']);
});

it('does not connect a one-way highway to a nonexistent opposing carriageway', () => {
  const site = new ServicePlanner('return-0', { sample: () => 200 }, { ...options, oneWay: true }).detect(samples)[0];
  expect(site.ground.crossover).toBeUndefined();
});

it('keeps crossover markings dry under the roof, fades them at portals and restores snow after rebuilding outdoors', () => {
  const terrain = { sample: () => 200 }, mesh = new ServiceMesh(new Scene(), options, terrain);
  const site = new ServicePlanner('return-1', terrain, options).detect(samples)[0], cross = site.ground.crossover!;
  expect(cross.kind).toBe('under');
  mesh.update([site], 1, 0, 0);
  const { material, geometry } = mesh.markings;
  const mask = geometry.getAttribute('markingExposure') as InstancedBufferAttribute;
  expect(mask).toBeInstanceOf(InstancedBufferAttribute);
  const matrix = new Matrix4(), point = new Vector3(), middle = cross.access[Math.floor(cross.access.length / 2)].a;
  let sheltered = 0, fading = 0, exposed = 0;
  for (let i = 0; i < mesh.markings.count; i++) {
    mesh.markings.getMatrixAt(i, matrix);
    point.setFromMatrixPosition(matrix).add(mesh.markings.position);
    if (point.y < cross.roof! && Math.hypot(point.x - middle.x, point.z - middle.z) < 14) {
      expect(mask.getX(i) + mask.getY(i)).toBe(0);
      sheltered++;
    }
    if (Math.abs(mask.getX(i) - mask.getY(i)) > .2) fading++;
    if (point.y > cross.roof!) {
      expect(mask.getX(i) + mask.getY(i)).toBe(2);
      exposed++;
    }
  }
  expect(sheltered).toBeGreaterThan(10);
  expect(fading).toBeGreaterThan(10);
  expect(exposed).toBeGreaterThan(10);
  seasonMaterial(material, new SeasonState('alpine'), 'pavement');
  const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<typeof material.onBeforeCompile>[0];
  material.onBeforeCompile(shader, null!);
  expect(shader.vertexShader).toContain('mix(markingExposure.x, markingExposure.y, 0.5 - position.z)');
  expect(shader.fragmentShader).toContain('seasonalSnow *= vSeasonExposure');
  expect(shader.fragmentShader).toContain('retroFacing');
  const version = mask.version;
  mesh.update([site], 1, 2000, -1800);
  expect(mask.version).toBe(version);
  mesh.update([new ServicePlanner('return-0', terrain, options).detect(samples)[0]], 2, 0, 0);
  expect(mask.array.slice(0, mesh.markings.count * 2).every(value => value === 255)).toBe(true);
  mesh.dispose();
});

it('rejects return ramps that intersect a service entrance at a different height', () => {
  const site = new ServicePlanner('return-0', { sample: () => 200 }, options).detect(samples)[0];
  const connections = site.ground.access.map(({ a, b }) => ({ a: { ...a, y: a.y + 3 }, b: { ...b, y: b.y + 3 } }));
  expect(serviceCrossover('return-0', site.id, site.ground.pads, samples, roadProfile(options).outerHalfWidth, connections)).toBeUndefined();
});

it.each(['return-0', 'return-1'])('keeps each deck independent and renders a continuous driveable crossing (%s)', seed => {
  const sites = new ServicePlanner(seed, { sample: () => 200 }, options).detect(samples), site = sites[0], cross = site.ground.crossover!;
  const road = new RoadSpine(seed, { sample: () => 200 }, options), terrain = new ServiceTerrain([site.ground]);
  road.segments.push(segment);
  vi.spyOn(road, 'nearest').mockImplementation((_x, z) => segment.sample(-z / 20000));
  const surface = new DrivingSurface({ seed, road, options, services: sites, bridges: [], tunnels: [], groundHeight: (x, z) => terrain.height(x, z, 199.92, Math.abs(x), 15) });
  const scene = new Scene(), mesh = new ServiceMesh(scene, options, { sample: () => 200 });
  mesh.update(sites, 1, 0, 0); scene.updateMatrixWorld(true);
  const ray = new Raycaster(), width = roadProfile(options).outerHalfWidth;
  const exposure = mesh.pavement.geometry.getAttribute('seasonExposure');
  expect(exposure?.count).toBe(mesh.pavement.geometry.getAttribute('position').count);
  for (const { a, b } of cross.access) {
    const p = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
    surface.level = p.y;
    expect(surface.sample(p.x, p.z).height).toBeCloseTo(p.y + 0.015, 1);
    expect(surface.sample(p.x, p.z, p.y + 0.3).height).toBeCloseTo(p.y + 0.015, 1);
    const body = { ...p };
    expect(surface.constrainWalker(body, a.x, a.z)).toBe(false);
    ray.set(new Vector3(p.x, p.y + 0.8, p.z), new Vector3(0, -1, 0));
    const hit = ray.intersectObject(mesh.pavement)[0];
    expect(hit?.point.y).toBeCloseTo(p.y + 0.015, 2);
    expect(exposure.getX(hit.face!.a)).toBeCloseTo(1 - crossoverShelter(cross, a.x, a.y + 1, a.z), 2);
    expect(exposure.getX(hit.face!.c)).toBeCloseTo(1 - crossoverShelter(cross, b.x, b.y + 1, b.z), 2);
    if (Math.abs(p.x) < width && Math.abs(p.x) > 3) {
      surface.level = 200; expect(surface.sample(p.x, p.z).height).toBeCloseTo(200);
      if (cross.kind === 'over') expect(surface.ceiling(p.x, p.z, 200)).toBeGreaterThan(209);
      else expect(surface.ceiling(p.x, p.z, p.y)).toBeCloseTo(cross.roof!);
    }
  }
  if (cross.kind === 'under') {
    const p = cross.access[Math.floor(cross.access.length / 2)].a;
    const corridor = RoadCorridor.fromSamples(samples, [], options, [], [site.ground]);
    expect(corridor.crossesBelow({ ...samples[0], position: { ...p, y: 200 } }, 10)).toBe(true);
  }
  const path = [cross.access[0].a, ...cross.access.map(e => e.b)], car = new VehiclePhysics('sedan');
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[i - 1], p = path[i], b = path[i + 1], length = Math.hypot(b.x - a.x, b.z - a.z);
    surface.level = p.y;
    for (const side of [-1, 1]) expect(surface.sample(p.x + (a.z - b.z) / length * 3 * side,
      p.z + (b.x - a.x) / length * 3 * side).height).toBeCloseTo(p.y + 0.015, 1);
  }
  surface.level = path[0].y; car.reset(path[0].x + 1.6, path[0].z, 0, surface.sample); car.ignition = 'running';
  let progress = 0, collisions = 0;
  for (let frame = 0; frame < 7500 && progress < path.length - 4; frame++) {
    for (let i = progress + 1; i < Math.min(progress + 7, path.length); i++)
      if (Math.hypot(path[i].x - car.x, path[i].z - car.z) < Math.hypot(path[progress].x - car.x, path[progress].z - car.z)) progress = i;
    const target = path[Math.min(path.length - 1, progress + 3)], next = path[Math.min(path.length - 1, progress + 4)];
    const heading = Math.atan2(next.x - target.x, target.z - next.z);
    const dx = target.x + Math.cos(heading) * 1.6 - car.x, dz = target.z + Math.sin(heading) * 1.6 - car.z;
    const error = Math.atan2(Math.sin(Math.atan2(dx, -dz) - car.heading), Math.cos(Math.atan2(dx, -dz) - car.heading));
    const steer = Math.atan(2 * car.wheelbase * Math.sin(error) / Math.max(1, Math.hypot(dx, dz))) / car.steeringLock;
    surface.level = car.y - car.profile.radius - car.profile.rest;
    if (car.update(1 / 30, { throttle: Math.max(-1, Math.min(1, (5 - car.speed) * 0.9)), steer, handbrake: false }, surface.sample, surface.constrain)) collisions++;
  }
  expect(progress).toBeGreaterThanOrEqual(path.length - 4);
  expect(collisions).toBe(0);
  expect(Math.cos(car.heading)).toBeLessThan(-0.98);
  mesh.dispose(); expect(scene.children).toHaveLength(0);
}, 10000);
