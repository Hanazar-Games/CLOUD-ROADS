import { expect, it } from 'vitest';
import { highwayInterchange } from '../src/road/HighwayInterchange';
import { RoadGenerator } from '../src/road/RoadGenerator';
import { RoadSegment } from '../src/road/RoadSegment';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';
import { RoadSpine } from '../src/road/RoadSpine';
import { RoadNetwork } from '../src/road/RoadNetwork';
import { DrivingSurface } from '../src/vehicle/DrivingSurface';
import { VehiclePhysics } from '../src/vehicle/VehiclePhysics';
import { Matrix4, Raycaster, Scene, Vector3 } from 'three';
import { InterchangeMesh } from '../src/road/InterchangeMesh';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { roadProfile } from '../src/road/RoadProfile';
import { INTERCHANGE_EXTENT, junctionLead } from '../src/road/JunctionSchedule';
import { accessQuads } from '../src/road/SurfaceRibbon';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';

it('sends local ramps to each coastal terrain tile without changing the surface or copying collision rails', () => {
  const options = { ...DEFAULT_OPTIONS, terrain: 'ocean' as const, roadType: 'highway' as const, waterCoverage: 100 };
  const center = new RoadSegment(new RoadGenerator('tiles', { sample: () => 100 }, options).start, 0, 0).sample(0);
  const { ground } = highwayInterchange('tiles', center, options);
  const corridor = new RoadCorridor([], options, [ground]), generator = new TerrainGenerator('tiles', options);
  const barriers = ground.barriers.length;
  for (const { a } of [ground.access[0], ground.access[Math.floor(ground.access.length / 3)]]) {
    const x = Math.floor(a.x / 256), z = Math.floor(a.z / 256);
    const local = structuredClone(corridor.services.forChunk(x, z));
    expect(local).toHaveLength(1);
    expect(local[0].access.length).toBeGreaterThan(0);
    expect(local[0].access.length).toBeLessThan(ground.access.length / 5);
    expect(local[0].barriers).toHaveLength(0);
    const reference = generator.generate(x, z, 16, [], [ground]);
    expect(generator.generate(x, z, 16, [], local)).toEqual(reference);
  }
  expect(ground.barriers).toHaveLength(barriers);
  expect(barriers).toBeGreaterThan(0);
});

it('retains a ramp crossing a tile even when neither endpoint is inside its bounds', () => {
  const p = (x: number) => ({ x, y: 29, z: 128, slopeX: 0, slopeZ: 0 });
  const access = [{ a: p(-100), b: p(380) }];
  const corridor = new RoadCorridor([], DEFAULT_OPTIONS, [{ pads: [], access, elevated: true, barriers: [] }]);
  const worker = new RoadCorridor([], DEFAULT_OPTIONS, corridor.services.forChunk(0, 0));
  expect(worker.height(128, 128, 70)).toBe(27);
  expect(worker.height(128, 128, 70)).toBe(corridor.height(128, 128, 70));
});

it('tapers each ramp endpoint entirely onto its receiving carriageway without exposed dead ends', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const };
  const center = new RoadSegment(new RoadGenerator('taper', { sample: () => 100 }, options).start, 0, 0).sample(0);
  const plan = highwayInterchange('taper', center, options), width = roadProfile(options).outerHalfWidth;
  for (const ramp of plan.ramps) {
    const quads = accessQuads(ramp.points.slice(1).map((b, i) => ({ a: ramp.points[i], b })));
    for (const [direction, points] of [[ramp.from, [quads[0].leftA, quads[0].rightA]],
      [ramp.to, [quads.at(-1)!.leftB, quads.at(-1)!.rightB]]] as const) for (const p of points) {
      const dx = p.x - center.position.x, dz = p.z - center.position.z;
      const lateral = direction % 2 ? dx * Math.sin(center.heading) - dz * Math.cos(center.heading)
        : dx * Math.cos(center.heading) + dz * Math.sin(center.heading);
      expect(Math.abs(lateral)).toBeLessThanOrEqual(width);
      expect(Math.abs(lateral)).toBeGreaterThanOrEqual(2);
    }
  }
});

it.each([-0.4, 0.4])('finishes leveling a %s grade before any highway merge', grade => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const, maxGrade: 0.4 };
  const generator = new RoadGenerator('steep-approach', { sample: () => 100 }, options);
  let point = { ...generator.start, distance: 20000 - junctionLead(options), grade };
  while (point.distance < 20000 - INTERCHANGE_EXTENT) point = generator.next(point).end;
  expect(point.grade).toBe(0);
});

it('provides four usable deck elevations, compact directional turns and no overlapping ramp decks', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const };
  const center = new RoadSegment(new RoadGenerator('stack-levels', { sample: () => 100 }, options).start, 0, 0).sample(0);
  const plan = highwayInterchange('stack-levels', center, options);
  const levels = new Set([0, plan.upperHeight - center.position.y, ...plan.ramps.filter(r => r.turn === 'left')
    .map(r => Math.round(Math.max(...r.points.map(p => p.y)) - center.position.y))]);
  expect(levels.size).toBe(4);
  for (const ramp of plan.ramps) for (let i = 2; i < ramp.points.length; i++) {
    const [a, b, c] = ramp.points.slice(i - 2, i + 1);
    const ab = Math.hypot(b.x - a.x, b.z - a.z), bc = Math.hypot(c.x - b.x, c.z - b.z), ac = Math.hypot(c.x - a.x, c.z - a.z);
    const cross = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
    if (cross > 0.001) expect(ab * bc * ac / (2 * cross)).toBeGreaterThan(options.rampRadius * .96);
  }
  for (const r of plan.ramps) {
    const along = center.heading + r.from * Math.PI / 2;
    let rotation = 0, last = along;
    for (const [i, p] of r.points.slice(1).entries()) {
      const a = r.points[i], heading = Math.atan2(p.x - a.x, a.z - p.z);
      rotation += Math.atan2(Math.sin(heading - last), Math.cos(heading - last));
      last = heading;
      expect(Math.hypot(p.x - center.position.x, p.z - center.position.z)).toBeLessThan(1200);
    }
    expect(rotation).toBeCloseTo((r.turn === 'right' ? 1 : -1) * Math.PI / 2, 2);
  }
  for (const [i, ramp] of plan.ramps.entries()) for (const other of plan.ramps.slice(i + 1)) {
    for (const a of ramp.points) for (const b of other.points) if (Math.hypot(a.x - b.x, a.z - b.z) < 10)
      expect(Math.abs(a.y - b.y)).toBeGreaterThan(7);
  }
});

it('keeps the full ramp width level with the carriageway until it clears the merge', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const };
  const center = new RoadSegment(new RoadGenerator('merge-level', { sample: () => 100 }, options).start, 0, 0).sample(0);
  const plan = highwayInterchange('merge-level', center, options), width = roadProfile(options).outerHalfWidth;
  for (const ramp of plan.ramps) for (const p of ramp.points) {
    const u = (p.x - center.position.x) * Math.cos(center.heading) + (p.z - center.position.z) * Math.sin(center.heading);
    const v = (p.x - center.position.x) * Math.sin(center.heading) - (p.z - center.position.z) * Math.cos(center.heading);
    if (Math.abs(u) < width + 4 && p.y < center.position.y + 7) expect(p.y).toBeCloseTo(center.position.y, 5);
    if (Math.abs(v) < width + 4 && p.y < plan.upperHeight + 7) expect(p.y).toBeCloseTo(plan.upperHeight, 5);
  }
});

it.each((['three', 'four'] as const).flatMap(interchangeLayout =>
  Array.from({ length: interchangeLayout === 'three' ? 4 : 8 }, (_, index) => ({ interchangeLayout, index }))
))('drives a long semi continuously through $interchangeLayout-way ramp $index', ({ interchangeLayout, index }) => {
  const options = { ...DEFAULT_OPTIONS, interchangeLayout, roadType: 'highway' as const, routeStyle: 0 as const, maxGrade: 0 };
  const terrain = { sample: () => 100 }, road = new RoadSpine('drive-stack', terrain, options), network = new RoadNetwork('drive-stack', terrain, options, road);
  while (!road.advanceToDistance(24000)) { /* Load the approach. */ }
  const center = road.segments.find(s => s.start.distance <= 20000 && s.end.distance >= 20000)!.atDistance(20000);
  for (let i = 0; i < 30; i++) network.update(center.position.x, center.position.z, center.position.y + 1, 4000);
  const plan = network.junctions[0].interchange!, ramp = plan.ramps[index], points = ramp.points;
  const connections = [{ id: -1, sample: center, start: 19000, end: 21000, ground: plan.ground }];
  const surface = new DrivingSurface({ seed: 'drive-stack', options, road, network, bridges: [], tunnels: [], services: [], connections, groundHeight: terrain.sample });
  const car = new VehiclePhysics('semi20'), start = points[0]; surface.level = start.y;
  car.reset(start.x, start.z, center.heading + ramp.from * Math.PI / 2, surface.sample);
  car.ignition = 'running'; car.parked = false; car.speed = 8;
  let nearest = 0, hits = 0;
  for (let frame = 0; frame < 18000 && nearest < points.length - 4; frame++) {
    while (nearest < points.length - 1 && Math.hypot(car.x - points[nearest + 1].x, car.z - points[nearest + 1].z)
      < Math.hypot(car.x - points[nearest].x, car.z - points[nearest].z)) nearest++;
    const target = points[Math.min(points.length - 1, nearest + 4)], dx = target.x - car.x, dz = target.z - car.z;
    const error = Math.atan2(Math.sin(Math.atan2(dx, -dz) - car.heading), Math.cos(Math.atan2(dx, -dz) - car.heading));
    const steer = Math.atan(2 * car.wheelbase * Math.sin(error) / Math.hypot(dx, dz)) * (1 + Math.abs(car.speed) / 28) / car.profile.steer;
    const x = car.x, z = car.z; surface.level = car.y - car.profile.radius - car.profile.rest;
    car.update(1 / 30, { throttle: car.speed < 10 ? 0.5 : 0, steer, handbrake: false }, surface.sample);
    if (surface.constrain(car, x, z)) hits++;
    expect(car.y).toBeGreaterThan(points[nearest].y - 1);
  }
  expect(nearest).toBeGreaterThanOrEqual(points.length - 4); expect(hits).toBe(0);
}, 45000);

it('builds both cross-highway directions and supports every ramp without guardrails across its mouth', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const, routeStyle: 0 as const, maxGrade: 0 };
  const terrain = { sample: () => 100 }, road = new RoadSpine('full-interchange', terrain, options), network = new RoadNetwork('full-interchange', terrain, options, road);
  while (!road.advanceToDistance(24000)) { /* Load the full interchange window. */ }
  const center = road.segments.find(s => s.start.distance <= 20000 && s.end.distance >= 20000)!.atDistance(20000);
  for (let i = 0; i < 30; i++) network.update(center.position.x, center.position.z, center.position.y + 1, 4000);
  const junction = network.junctions[0], plan = junction.interchange!;
  const openings = road.openings.length;
  expect(plan).toBeDefined(); expect(junction.exits).toHaveLength(2);
  const connections = [{ id: -1, sample: center, start: 19400, end: 20600, ground: plan.ground }];
  const surface = new DrivingSurface({ seed: 'full-interchange', options, road, network, bridges: [], tunnels: [], services: [], connections, groundHeight: terrain.sample });
  for (const ramp of plan.ramps) {
    const car = new VehiclePhysics('semi20');
    for (let i = 1; i < ramp.points.length - 1; i += 3) {
      const a = ramp.points[i], b = ramp.points[i + 1]; surface.level = a.y;
      expect(surface.sample(a.x, a.z).height).toBeCloseTo(a.y, 1);
      car.reset(a.x, a.z, Math.atan2(b.x - a.x, a.z - b.z), surface.sample);
      expect(surface.constrain(car, car.x, car.z), `${ramp.from} ${ramp.turn} at ${i}`).toBe(false);
    }
  }
  const upper = network.routes.find(r => r.id === junction.exits[0])!;
  const point = upper.road.samples.find(p => p.distance > 900)!;
  for (let i = 0; i < 50; i++) network.update(point.position.x, point.position.z, point.position.y + 1, 4000);
  expect(network.active.id).toBe(upper.id);
  expect(upper.road.samples.at(-1)!.distance).toBeGreaterThan(4000);
  const replay = upper.road.fork();
  while (!replay.advanceToDistance(16000)) { /* Stream beyond the interchange cache. */ }
  const distant = replay.segments.find(s => s.start.distance <= 12000 && s.end.distance >= 12000)!.atDistance(12000);
  for (let i = 0; i < 200; i++) network.update(distant.position.x, distant.position.z, distant.position.y + 1, 4000);
  expect(network.junctions.some(j => j.id === junction.id)).toBe(false);
  expect(road.openings).toHaveLength(0);
  expect(upper.road.openings.filter(range => range.start < 3100)).toHaveLength(0);
  for (let i = 0; i < 200; i++) network.update(point.position.x, point.position.z, point.position.y + 1, 4000);
  expect(network.active.id).toBe(upper.id);
  expect(network.junctions.find(j => j.id === junction.id)?.interchange).toEqual(plan);
  expect(road.openings).toHaveLength(openings);
});

it('connects all four approaches to both crossing directions with continuous one-way ramps', () => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const };
  const start = new RoadGenerator('interchange', { sample: () => 100 }, options).start;
  const center = new RoadSegment(start, 0, 0, 96).sample(0.5);
  const plan = highwayInterchange('test', center, options);
  expect(plan.ramps).toHaveLength(8); expect(plan.upperHeight - center.position.y).toBeGreaterThanOrEqual(12);
  for (let from = 0; from < 4; from++) {
    const turns = plan.ramps.filter(r => r.from === from);
    expect(turns.map(r => r.to).sort()).toEqual([(from + 1) % 4, (from + 3) % 4].sort());
    for (const ramp of turns) {
      const a = ramp.points[0], b = ramp.points.at(-1)!;
      expect(a.y).toBeCloseTo(from % 2 ? plan.upperHeight : center.position.y);
      expect(b.y).toBeCloseTo(ramp.to % 2 ? plan.upperHeight : center.position.y);
      for (let i = 1; i < ramp.points.length; i++) {
        const p = ramp.points[i - 1], q = ramp.points[i], length = Math.hypot(q.x - p.x, q.z - p.z);
        expect(length).toBeGreaterThan(0); expect(length).toBeLessThan(8);
        expect(Math.abs(q.y - p.y) / length).toBeLessThan(0.06);
      }
    }
  }
  expect(plan.ground.access.length).toBeGreaterThan(300);
  expect(plan.ground.barriers.length).toBeGreaterThan(300);
  const scene = new Scene(), model = new InterchangeMesh(scene), corridor = new RoadCorridor([], options, [plan.ground]);
  const origin = { x: 32000, z: -32000 };
  model.update([plan], origin, corridor, { sample: () => 60 }); scene.updateMatrixWorld(true);
  for (const ramp of plan.ramps) {
    const a = ramp.points[40], b = ramp.points[41];
    const ray = new Raycaster(new Vector3((a.x + b.x) / 2 - origin.x, 200, (a.z + b.z) / 2 - origin.z), new Vector3(0, -1, 0));
    const hit = ray.intersectObject(model.pavement)[0];
    expect(hit?.point.y).toBeCloseTo((a.y + b.y) / 2 + 0.015, 2);
  }
  expect(model.markings.material.polygonOffset).toBe(true);
  expect(model.markings.material.polygonOffsetFactor).toBeLessThan(model.pavement.material.polygonOffsetFactor);
  const matrix = new Matrix4();
  for (const mesh of [model.markings, model.rails, model.decks]) {
    mesh.getMatrixAt(0, matrix);
    expect(matrix.determinant()).toBeGreaterThan(0);
  }
  expect(scene.children).toHaveLength(5);
  const detailedRails = model.rails.count, pavementCount = model.pavement.geometry.getAttribute('position').count;
  model.update([plan], origin, corridor, { sample: () => 60 }, 0);
  expect(model.rails.count).toBeLessThan(detailedRails * 0.25);
  expect(model.pavement.geometry.getAttribute('position').count).toBe(pavementCount);
  const other = highwayInterchange('second', { ...center, position: { ...center.position, x: center.position.x + 10000 } }, options);
  model.update([plan, other], origin, corridor, { sample: () => 60 });
  expect(model.rails.count).toBeGreaterThan(detailedRails);
  expect(model.rails.count).toBeLessThanOrEqual(model.rails.instanceMatrix.count);
  expect(scene.children).toHaveLength(5);
  model.update([], origin, corridor, { sample: () => 60 }); expect(scene.children.every(o => !o.visible)).toBe(true);
  model.dispose(); expect(scene.children).toHaveLength(0);
});
