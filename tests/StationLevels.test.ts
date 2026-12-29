import { expect, it } from 'vitest';
import { Group, Matrix4, Scene, type InstancedMesh } from 'three';
import { WalkingPhysics } from '../src/walking/WalkingPhysics';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { railPose, railWorld } from '../src/metro/RailFrame';
import { stationHall } from '../src/metro/StationHall';
import { StationTransit } from '../src/metro/StationTransit';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { TerrainSurface } from '../src/terrain/TerrainSurface';
import { CHUNK_SIZE } from '../src/world/ChunkPlanner';

const route = (track: Record<string, unknown>, seed = 17) =>
  new MetroLine({ firstGap: 1400, secondGap: 1400, track: readRailGeometry(track) }, 200, undefined, seed);

it('validates independent rail climb, altitude and initial direction like the road controls', () => {
  for (const altitudeMode of ['fixed', 'random', 'cycles']) {
    expect(readRailGeometry({ altitudeMode, elevationDirection: 'down', climbMin: 150, climbMax: 350 }))
      .toMatchObject({ altitudeMode, elevationDirection: 'down', climbMin: 150, climbMax: 350 });
  }
  for (const bad of [{ climbMin: 400, climbMax: 200 }, { elevationDirection: 'invalid' }, { climbMin: 49 }])
    expect(readRailGeometry(bad)).toBeUndefined();
});

it('carries height through stations and reverses at seeded targets within the grade budget', () => {
  const values = (altitudeMode: string, elevationDirection = 'up', seed = 17) => {
    const line = route({ structure: 'surface', altitudeMode, elevationDirection, altitudeMin: 180, altitudeMax: 240,
      climbMin: 50, climbMax: 100, grade: 4, downhillGrade: 3 }, seed);
    expect(line.railY(line.airport.platformEnd, 'airport')).toBeCloseTo(.38);
    const heights = [];
    for (let x = 8500; x < 35500; x += 50) {
      const grade = line.grade(x);
      if (grade > .0401 || grade < -.0301) throw Error('grade ' + grade);
      heights.push(200 + line.railY(x));
    }
    return heights;
  };
  const fixed = values('fixed');
  expect(Math.min(...fixed)).toBeCloseTo(180, 0);
  expect(Math.max(...fixed)).toBeCloseTo(240, 0);
  expect(values('fixed', 'down')).not.toEqual(fixed);
  const random = values('random');
  expect(random).toEqual(values('random'));
  expect(random).not.toEqual(values('random', 'up', 91));
  expect(Math.max(...values('cycles'))).toBeGreaterThan(249);
});

it('prepares an independent long-distance profile incrementally without displacing the current station', () => {
  const track = { altitudeMode: 'random', altitudeMin: 130, altitudeMax: 350, structure: 'surface' };
  const a = route(track), b = route(track);
  const x = a.stationX(12), expected = a.railY(x);
  const far = a.stationX(450);
  const prepare = a.prepareJump(far);
  expect(prepare(0)).toBe(false);
  expect(a.railY(x)).toBe(expected);
  expect(prepare(Infinity)).toBe(true);
  expect(a.railY(far)).toBe(b.railY(far));
  expect(a.railY(x)).toBe(expected);
});

it.each([800, 930])('builds uphill stair and escalator treads by the airport ramp at %i m spacing', firstGap => {
  const line = new TerrainGenerator('CLOUD-METRO-CUSTOM', undefined, { firstGap, secondGap: 1600 }).height.metroLine;
  const station = line.stationAt(2), plan = line.hallPlan(station), scene = new Group();
  expect(plan.street).toBeGreaterThan(plan.lobby);
  stationHall(scene, line, station, () => undefined, 197.6);
  const rise = plan.street - plan.lobby, count = Math.ceil(rise / .16);
  for (const name of ['rail-exit-steps', 'rail-exit-escalators']) {
    const batch = scene.getObjectByName(name) as InstancedMesh;
    expect(batch.count).toBe(count * plan.exits.length);
    expect(batch.instanceMatrix.count).toBe(batch.count);
    const matrix = new Matrix4();
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, matrix);
      expect(matrix.elements[13]).toBeCloseTo(plan.lobby + (i % count) * rise / count);
    }
  }
});

it.each([800, 930])('keeps rising exits clear and accessible in both directions at %i m spacing', firstGap => {
  const line = new TerrainGenerator('CLOUD-METRO-CUSTOM', undefined, { firstGap, secondGap: 1600 }).height.metroLine;
  const station = line.stationAt(2), plan = line.hallPlan(station), exit = plan.exits[1];
  const person = new WalkingPhysics(), transit = new StationTransit(line, 0);
  const move = (dx: number, across: number, y: number) => {
    const x = station.x + dx, z = across + line.centerZ(x) - line.centerZ(station.x), p = railWorld(x, z);
    person.reset(p.x, y, p.z, 0);
    transit.update(person, .05, () => {});
    return line.stationCeiling(x, z, y);
  };
  expect(move(41, exit.z, plan.lobby)).toBeCloseTo(plan.street + 3.45);
  expect(transit.hint).toContain(exit.code);
  move(41, exit.z + 2.64, plan.lobby);
  expect(transit.constrain(person, person.x)).toBe(true);
  const lift = plan.streetLift!;
  move(lift.x, lift.z - 2.36, plan.street);
  expect(transit.destination).toBe('3F 大厅');
  move(lift.x, lift.z + 2.36, plan.lobby);
  expect(transit.destination).toBe('街面');
});

it.each([6, 12, 80])('connects each exit of a %i m viaduct to the pavement via alternating flights', bridgeHeight => {
  const line = route({ structure: 'viaduct', tracks: 4, bridgeHeight, stationCurve: 80 });
  const scene = new Scene(), world = new MetroWorld(scene, 200, line), station = line.stationAt(16);
  world.update({ x: 0, z: 0 }, railPose(line.track(station.x)));
  const hall = scene.getObjectByName('metro-station-16')!.getObjectByName('rail-hall-metro')!;
  expect(hall.getObjectByName('rail-lobby')).toBeDefined();
  expect(hall.getObjectByName('rail-exit-steps')).toBeDefined();
  const stairs = hall.getObjectByName('rail-exit-escalators') as InstancedMesh;
  const detail = hall.getObjectByName('rail-hall-details')!;
  expect(detail.visible).toBe(true);
  world.update({ x: 0, z: 0 }, railPose(line.track(station.x + 450)));
  expect(detail.visible).toBe(false);
  world.update({ x: 0, z: 0 }, railPose(line.track(station.x)));
  expect(detail.visible).toBe(true);
  expect(stairs.count).toBeGreaterThan(4 * 60);
  expect(stairs.instanceMatrix.count).toBe(stairs.count);
  const plan = line.hallPlan(station);
  expect(plan.exits).toHaveLength(4);
  const height = (dx: number, across: number, ceiling: number) => {
    const x = station.x + dx, z = across + line.centerZ(x) - line.centerZ(station.x);
    const p = railWorld(x, z);
    return world.surface(p.x, p.z, 200 + ceiling + .3)! - 200;
  };
  for (const exit of plan.exits) {
    let y = line.lobbyY(station.x);
    const x = station.x + exit.side * 48;
    expect(line.stationCeiling(x, exit.z + line.centerZ(x) - line.centerZ(station.x), y - 1)).toBeGreaterThan(y);
    expect(exit.flights.length).toBeGreaterThanOrEqual(3);
    for (const [i, flight] of exit.flights.entries()) {
      expect(flight.top).toBeCloseTo(y);
      expect(flight.top - flight.bottom).toBeLessThanOrEqual(6.00001);
      expect(Math.sign(flight.to - flight.from)).toBe(i % 2 ? -exit.side : exit.side);
      for (let j = 0; j <= 100; j++) {
        const dx = flight.from + (flight.to - flight.from) * j / 100;
        y = flight.top + (flight.bottom - flight.top) * j / 100;
        expect(height(dx, flight.z, y)).toBeCloseTo(y);
      }
    }
    const at = station.x + exit.side * 63, z = exit.z + line.centerZ(at) - line.centerZ(station.x);
    expect(height(exit.side * 63, exit.z, y)).toBeCloseTo(y);
    expect(line.terrainHeight(at, z, 200, 830)).toBeCloseTo(200 + y, 1);
    expect(y).toBeLessThan(line.railY(station.x) - bridgeHeight + .1);
  }
  world.dispose();
});

it.each(['surface', 'underground', 'viaduct'])('uses a single 3F entrance for every track at a %s station', structure => {
  const line = route({ structure, tracks: 4 }), station = line.stationAt(1), plan = line.hallPlan(station);
  const world = new MetroWorld(new Scene(), 200, line), entrance = world.entrance(station);
  expect(entrance.y).toBeCloseTo(200 + plan.lobby);
  expect(world.surface(entrance.x, entrance.z, entrance.y + .3)).toBeCloseTo(entrance.y);
  for (const lane of line.platformLanesAt(station.id)) {
    const start = line.departure('station', station, 1, lane);
    expect(start.z).toBeGreaterThan(plan.left);
    expect(start.z).toBeLessThan(plan.securityZ);
    expect(railPose({ ...start, y: start.y + 200 })).toEqual(entrance);
  }
  const access = line.stationAccess(station);
  expect(station.roadEnd).toBeLessThanOrEqual(plan.path);
  expect(access.startY).toBeCloseTo(plan.street);
  expect(access.endY).toBeCloseTo(plan.street);
  expect(access.endZ).toBeLessThanOrEqual(plan.left);
  expect(line.pedestrianSurface(station.x, plan.left + 5, 96, plan.street + 2)).toBeUndefined();
  world.dispose();
});

it('keeps the selected depth outside the airport road clearance envelope', () => {
  const values = [6, 8.4, 10].map(depth => {
    const line = route({ depth, grade: 4, structure: 'underground' });
    const outside = line.stationX(12);
    expect(line.railY(3584)).toBeGreaterThan(-13.7);
    for (let x = line.stationX(0); x <= outside; x += 3)
      if (Math.abs(line.grade(x)) > .0401) throw Error('grade ' + line.grade(x));
    return line.datum(outside) + .38 - line.railY(outside);
  });
  expect(values).toEqual([11.4, 13.8, 15.4]);
});

it.each([1, 4])('aligns underground station %i with the street above both clear lower levels', id => {
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425 }), station = line.stationAt(id);
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const plan = line.hallPlan(station), level = line.hallY(station.x), floor = line.platform(station).y;
  expect(plan.lobby).toBeCloseTo(plan.street);
  expect(plan.street - level).toBeCloseTo(5.4);
  expect(level - floor).toBeGreaterThan(4.5);
  for (const exit of plan.exits) {
    expect(exit.flights).toHaveLength(0);
    for (let d = 38; d <= 64; d++) {
      const x = station.x + d * exit.side;
      const z = exit.z + line.centerZ(x) - line.centerZ(station.x);
      expect(line.concourseSurface(x, z)).toBeCloseTo(plan.street);
    }
  }
  expect(line.terrainHeight(station.x, plan.left + 7, 0, 800)).toBeLessThan(level);
  world.update({ x: 0, z: 0 }, railPose(line.track(station.x)));
  const hall = scene.getObjectByName('metro-station-' + id)!;
  expect(hall.getObjectByName('rail-exit-steps')).toBeUndefined();
  expect(hall.getObjectsByProperty('name', 'rail-exit')).toHaveLength(plan.exits.length);
  world.dispose();
});

function stationTerrain(generator: TerrainGenerator, id: number) {
  const line = generator.height.metroLine, station = line.stationAt(id), tiles = new Map<string, TerrainSurface>();
  return (dx: number, across: number) => {
    const at = station.x + dx;
    const { x, z } = railWorld(at, across + line.centerZ(at) - line.centerZ(station.x));
    const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE), key = cx + ',' + cz;
    if (!tiles.has(key)) tiles.set(key, new TerrainSurface(64, generator.generate(cx, cz, 64, [], [], false).positions));
    return tiles.get(key)!.sample(x - cx * CHUNK_SIZE, z - cz * CHUNK_SIZE).height - generator.height.airports[0].elevation;
  };
}

it.each([800, 930])('clears the rendered lobby and uphill flights up to the street at %i m spacing', firstGap => {
  const generator = new TerrainGenerator('CLOUD-METRO-CUSTOM', undefined, { firstGap, secondGap: 1600 });
  const line = generator.height.metroLine, station = line.stationAt(2), plan = line.hallPlan(station);
  const ground = stationTerrain(generator, station.id);
  for (const dx of [-38, -20, 0, 20, 38]) {
    expect(ground(dx, plan.left + 3.1)).toBeLessThan(plan.level);
    for (const lane of line.platformLanesAt(station.id))
      expect(ground(dx, line.platform(station, lane).z)).toBeLessThan(line.railY(station.x + dx));
  }
  for (const exit of plan.exits) {
    for (let d = 39; d <= 55; d++) {
      const step = plan.lobby + Math.max(0, d - 42) / 14 * (plan.street - plan.lobby);
      for (const offset of [-2, -1.4, -.6]) expect(ground(exit.side * d, exit.z + offset)).toBeLessThan(step);
    }
    expect(ground(exit.side * 66, exit.z)).toBeCloseTo(plan.street, 1);
  }
});

it('keeps the rendered terrain below both underground platforms while supporting the four exits', () => {
  const generator = new TerrainGenerator('CLOUD-ROAD-001'), line = generator.height.metroLine;
  const station = line.stationAt(1), plan = line.hallPlan(station), ground = stationTerrain(generator, station.id);
  for (const lane of line.platformLanesAt(station.id)) {
    const platform = line.platform(station, lane);
    for (let dx = -70; dx <= 70; dx += 2) for (const dz of [-2.4, 0, 2.4])
      expect(ground(dx, platform.z + dz)).toBeLessThan(line.railY(station.x + dx));
  }
  for (const exit of plan.exits) {
    for (const dx of [61, 63, 64]) expect(ground(exit.side * dx, exit.z)).toBeCloseTo(plan.street, 1);
    for (const dz of [-1.9, 0, 1.9]) {
      const street = plan.street;
      expect(Math.abs(ground(exit.side * 68, exit.z + dz) - street)).toBeLessThan(.35);
    }
  }
});

it('supports exits on the airport turnout roof without raising the soil through the tracks', () => {
  const generator = new TerrainGenerator('RAIL-ELEVATION', undefined, { firstGap: 1359, secondGap: 1425 });
  const line = generator.height.metroLine, station = line.stationAt(4), plan = line.hallPlan(station);
  for (const exit of plan.exits.slice(2)) for (const dx of [61, 63, 64]) {
    const x = station.x + exit.side * dx, z = exit.z + line.centerZ(x) - line.centerZ(station.x);
    const ground = line.terrainHeight(x, z, 0, 500);
    expect(Math.max(ground, line.roofSurface(x, z) ?? -Infinity)).toBeCloseTo(plan.street, 1);
    const lane = line.centerZ(x, 'airport');
    expect(line.terrainHeight(x, lane, 0, 500)).toBeLessThan(line.railY(x, 'airport'));
  }
});

it.each([2, 3, 4])('provides exterior landings only at the configured %i doors', stationExits => {
  const line = route({ structure: 'underground', stationExits });
  const station = line.stationAt(1), plan = line.hallPlan(station);
  for (const side of [-1, 1]) for (const z of [plan.left + 3.2, plan.right - 3.2]) {
    const active = plan.exits.some(exit => exit.side === side && exit.z === z);
    for (const d of [64.1, 66, 67.9]) {
      const x = station.x + side * d;
      const floor = line.concourseSurface(x, z + line.centerZ(x) - line.centerZ(station.x));
      if (active) expect(floor).toBeCloseTo(plan.street + .04);
      else expect(floor).toBeUndefined();
    }
  }
});

it('keeps exit landings level where an 80 m viaduct descends toward the airport', () => {
  const line = route({ structure: 'viaduct', bridgeHeight: 80, grade: 4, downhillGrade: 5 });
  const station = line.stationAt(0), plan = line.hallPlan(station);
  for (const exit of plan.exits) {
    const at = (dx: number) => line.concourseSurface(station.x + dx, exit.z)!;
    expect(at(exit.side * 42) - at(exit.side * 56)).toBeLessThanOrEqual(6.0001);
    expect(at(exit.side * 61)).toBeCloseTo(at(exit.side * 64));
  }
});

it('keeps walkers below the actual underside of long elevated platforms, including past the hall', () => {
  const line = route({ structure: 'viaduct', bridgeHeight: 8, tracks: 4, platformLength: 300 });
  const station = line.stationAt(8);
  for (const lane of line.platformLanesAt(station.id)) for (const dx of [-130, 0, 130]) {
    const x = station.x + dx, p = line.platform(station, lane, x);
    expect(line.stationCeiling(x, p.z, p.y - 5)).toBeCloseTo(p.y - 1.16);
    const overhead = line.stationCeiling(x, p.z, p.y) ?? Infinity;
    expect(overhead).toBeGreaterThan(p.y + 2.5);
  }
});

it('walks the entire switchback from the lobby to the street and back without changing floors unexpectedly', () => {
  const line = route({ structure: 'viaduct', bridgeHeight: 12, stationCurve: 0 }), station = line.stationAt(0);
  const world = new MetroWorld(new Scene(), 200, line), plan = line.hallPlan(station), exit = plan.exits[1];
  const walker = new WalkingPhysics(), origin = railWorld(station.x + 40.5, exit.flights[0].z);
  walker.reset(origin.x, 200 + plan.lobby, origin.z, 0);
  const surface = {
    sample(x: number, z: number, y?: number) { return { height: world.surface(x, z, y) ?? -100 }; },
    constrainWalker: world.constrainWalker.bind(world),
  };
  const walk = (dx: number, across: number) => {
    const target = railWorld(station.x + dx, across);
    for (let i = 0; i < 360; i++) {
      const along = walker.z - target.z, right = target.x - walker.x;
      if (Math.hypot(along, right) < .07) break;
      world.transit.update(walker, 1 / 60, () => {});
      walker.update(1 / 60, { forward: along * 2, lateral: right * 2, run: true, sprint: false, jump: false }, surface);
    }
    expect(Math.hypot(walker.x - target.x, walker.z - target.z)).toBeLessThan(.1);
  };
  for (const f of exit.flights) {
    walk(f.from < f.to ? 40.5 : 57.5, f.z);
    walk(f.to > f.from ? 57.5 : 40.5, f.z);
    expect(walker.y - 200).toBeCloseTo(f.bottom);
  }
  walk(63, exit.z);
  expect(walker.y - 200).toBeCloseTo(plan.street);
  const path = railWorld(station.x + 30, plan.left - 2);
  expect(world.surface(path.x, path.z, walker.y + .4)).toBeCloseTo(walker.y, 1);
  for (const f of [...exit.flights].reverse()) {
    walk(f.to > f.from ? 57.5 : 40.5, f.z);
    walk(f.from < f.to ? 40.5 : 57.5, f.z);
    expect(walker.y - 200).toBeCloseTo(f.top);
  }
  walk(37, exit.flights[0].z);
  expect(walker.y - 200).toBeCloseTo(plan.lobby);
  world.dispose();
});

it.each(['surface', 'underground', 'viaduct'])('keeps three traversable levels and open stairwells at a %s station', structure => {
  const line = route({ structure, stationStyle: 'terminal' }), station = line.stationAt(1);
  const plan = line.hallPlan(station), x = station.x, level = line.hallY(x), lobby = line.lobbyY(x);
  expect(lobby - level).toBeGreaterThan(4);
  expect(level - line.platform(station).y).toBeGreaterThan(4);
  expect(line.concourseSurface(x, plan.left + 7, level + .3)).toBeCloseTo(level);
  expect(line.concourseSurface(x, plan.left + 7, lobby + .3)).toBeCloseTo(lobby);
  for (const y of [level, lobby]) expect(line.stationCeiling(x, plan.left + 7, y + 1.7)).toBeGreaterThan(y + 3.5);
  expect(line.stationCeiling(x, plan.left + 7, lobby + 15)).toBeUndefined();
  for (const transfer of plan.transfers) for (let i = 0; i <= 30; i++) {
    const dx = transfer.from + (transfer.to - transfer.from) * i / 30;
    const y = level + (lobby - level) * i / 30;
    const z = transfer.z + line.centerZ(x + dx) - line.centerZ(x);
    expect(line.concourseSurface(x + dx, z, y + .3)).toBeCloseTo(y);
  }
});
