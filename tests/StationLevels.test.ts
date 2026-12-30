import { expect, it } from 'vitest';
import { Group, Matrix4, Raycaster, Scene, Vector3, type InstancedMesh } from 'three';
import { WalkingPhysics } from '../src/walking/WalkingPhysics';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { railLocal, railPose, railWorld } from '../src/metro/RailFrame';
import { stationHall } from '../src/metro/StationHall';
import { StationTransit } from '../src/metro/StationTransit';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { TerrainSurface } from '../src/terrain/TerrainSurface';
import { DEFAULT_OPTIONS, WORLD_TRIPS } from '../src/world/WorldOptions';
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

it.each([800, 930])('paves level crossings over the airport ramp at %i m spacing', firstGap => {
  const line = new TerrainGenerator('CLOUD-METRO-CUSTOM', undefined, { firstGap, secondGap: 1600 }).height.metroLine;
  const station = line.stationAt(2), plan = line.hallPlan(station), scene = new Group();
  stationHall(scene, line, station, () => undefined, 197.6);
  scene.updateMatrixWorld(true);
  const transit = new StationTransit(line, 0), walker = new WalkingPhysics();
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, .3);
  const check = (dx: number, across: number, tactile = false) => {
    const x = station.x + dx, z = across + line.centerZ(x) - line.centerZ(station.x), p = railWorld(x, z);
    const y = line.concourseSurface(x, z)!;
    expect(y).toBeCloseTo(plan.street + .04);
    ray.ray.origin.set(dx, y + .15, z);
    const hits = ray.intersectObject(scene);
    expect(hits.some(hit => Math.abs(hit.point.y - y) < .001)).toBe(true);
    if (tactile) expect(hits[0].point.y - y).toBeCloseTo(.018, 3);
    walker.reset(p.x, y, p.z, 0);
    transit.update(walker, .05, () => {});
    expect(transit.constrain(walker, walker.x)).toBe(false);
    expect(transit.hint).toBe('沿黄色引导线前往站前路');
  };
  const farExits = plan.exits.slice(2).filter(exit => !exit.bridge && exit.crossing > 70);
  expect(farExits.length).toBeGreaterThan(0);
  for (const far of farExits) {
    const front = plan.exits[far.side < 0 ? 0 : 1];
    for (const z of [front.z, far.z]) {
      for (const d of [68.1, 78, far.crossing - 2.1, far.crossing + .8]) check(far.side * d, z + .65);
      for (const d of [68.1, 78, far.crossing - .5]) check(far.side * d, z, true);
    }
    check(far.side * far.crossing, (front.z + far.z) / 2, true);
    walker.y += 3;
    transit.update(walker, .05, () => {});
    expect(transit.hint).not.toContain('站前路');
  }
});

it.each([[800, 1], [930, -1]])('guards the full level walkway above the tracks at %i m spacing', (firstGap, side) => {
  const line = new TerrainGenerator('CLOUD-METRO-CUSTOM', undefined, { firstGap, secondGap: 1600 }).height.metroLine;
  const station = line.stationAt(2), plan = line.hallPlan(station), scene = new Group();
  const front = plan.exits[side < 0 ? 0 : 1], far = plan.exits[side < 0 ? 2 : 3];
  expect(far.bridge).toBe(0);
  expect(far.crossing).toBeGreaterThan(70);
  stationHall(scene, line, station, () => undefined, 197.6);
  scene.updateMatrixWorld(true);
  const y = plan.street + .04, mid = (front.z + far.z) / 2;
  const transit = new StationTransit(line, 0), walker = new WalkingPhysics();
  const guarded = (d: number, across: number, dd: number, dz: number) => {
    const at = (step: number) => {
      const x = station.x + side * (d + step * dd);
      return railWorld(x, across + step * dz + line.centerZ(x) - line.centerZ(station.x));
    };
    const prev = at(-.04), next = at(.01);
    walker.reset(next.x, y, next.z, 0);
    transit.update(walker, .05, () => {});
    expect(transit.constrain(walker, prev.x, prev.z)).toBe(true);
    const local = railLocal(walker.x, walker.z);
    expect(line.concourseSurface(local.x, local.z)).toBeCloseTo(y);
    const start = railLocal(prev.x, prev.z);
    const ray = new Raycaster(new Vector3(start.x - station.x - dd * side, y + .7, start.z - dz),
      new Vector3(dd * side, 0, dz), 0, 1.2);
    expect(ray.intersectObject(scene).length).toBeGreaterThan(0);
  };
  for (const sign of [-1, 1]) {
    guarded(far.crossing + sign * 2, mid, sign, 0);
    for (const z of [front.z, far.z]) guarded(78, z + sign * 1.8, 0, sign);
    guarded(far.crossing, (sign < 0 ? front.z : far.z) + sign * 1.8, 0, sign);
  }
});

it('marks both platform lift destinations and points uphill to street level', () => {
  const line = new TerrainGenerator('CLOUD-METRO-CUSTOM', undefined, { firstGap: 800, secondGap: 1600 }).height.metroLine;
  const labels: string[] = [];
  stationHall(new Group(), line, line.stationAt(2), text => { labels.push(text); return undefined; }, 197.6);
  expect(labels).toEqual(expect.arrayContaining([
    '↓  1F 站台  ·  ↓  M 候车厅', '↓  1F 站台  ·  ↑  2F 大厅', '↑  2F 大厅  ·  ↑  M 候车厅',
    '↑  街面', '↓  2F 大厅',
  ]));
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
  expect(transit.destination).toBe('2F 大厅');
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

it.each(['surface', 'underground', 'viaduct'])('uses a single 2F entrance for every track at a %s station', structure => {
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

it.each([1, 4])('connects the underground platform at station %i to the street and lobby', id => {
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425 }), station = line.stationAt(id);
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const plan = line.hallPlan(station), level = line.hallY(station.x), floor = line.platform(station).y;
  expect(plan.lobby).toBeCloseTo(plan.street + 4.7);
  expect(plan.street).toBeCloseTo(level);
  expect(level - floor).toBeGreaterThan(4.5);
  for (const exit of plan.exits) {
    expect(exit.flights).toHaveLength(1);
    for (let d = 38; d <= 64; d++) {
      const x = station.x + d * exit.side;
      const z = exit.flights[0].z + line.centerZ(x) - line.centerZ(station.x);
      expect(line.concourseSurface(x, z)).toBeCloseTo(plan.lobby - 4.7 * Math.max(0, Math.min(1, (d - 42) / 14)));
    }
  }
  expect(line.terrainHeight(station.x, plan.left + 7, 0, 800)).toBeLessThan(level);
  world.update({ x: 0, z: 0 }, railPose(line.track(station.x)));
  const hall = scene.getObjectByName('metro-station-' + id)!;
  expect(hall.getObjectByName('rail-exit-steps')).toBeDefined();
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

it('keeps the underground yard approach below the outer rail of a four-track main line', () => {
  const track = readRailGeometry({ tracks: 4, separation: 10, structure: 'underground', radius: 600, grade: 4,
    downhillGrade: 1, altitudeMode: 'cycles', platformLength: 650 });
  const generator = new TerrainGenerator('ALIGN-2570', { ...DEFAULT_OPTIONS, terrain: 'desert' }, { firstGap: 700, secondGap: 3500, track });
  const line = generator.height.metroLine, station = line.stationAt(0), ground = stationTerrain(generator, 0);
  for (let x = 2010; x <= line.turnout; x += 3) {
    const rail = line.track(x, 'main', 3), yard = line.track(x, 'yard');
    if (yard.z - rail.z <= 13) expect(yard.y).toBeCloseTo(rail.y, 5);
    for (const track of [rail, yard]) for (const offset of [-1.6, 0, 1.6]) {
      const height = ground(x - station.x, track.z - line.centerZ(x) + line.centerZ(station.x) + offset);
      expect(height).toBeLessThan(track.y);
    }
  }
});

it('keeps the hillside below descending switchbacks on the curved Glacier approach', () => {
  const track = readRailGeometry({ structure: 'viaduct', tracks: 1, stationExits: 4, platformLength: 650, radius: 140,
    grade: 1, downhillGrade: 6, curve: 120, curveBends: 2, rise: 35, fall: 25, syncRoadGrade: false, bedWidth: 3.8, flyovers: false });
  const seed = 'CLOUD-GLACIER';
  const generator = new TerrainGenerator(seed, { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) },
    { firstGap: 700, secondGap: 1600, spacing: 'fixed', track });
  const line = generator.height.metroLine, station = line.stationAt(2), ground = stationTerrain(generator, 2);
  const plan = line.hallPlan(station), scene = new Group(), matrix = new Matrix4(), point = new Vector3();
  stationHall(scene, line, station, () => undefined, 197.6);
  expect(plan.exits).toHaveLength(4);
  for (const name of ['rail-exit-steps', 'rail-exit-escalators']) {
    const batch = scene.getObjectByName(name) as InstancedMesh;
    let clearance = Infinity;
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, matrix);
      for (const end of [-.5, 0, .5]) for (const edge of [-.5, 0, .5]) {
        const { x, y, z } = point.set(end, .5, edge).applyMatrix4(matrix);
        clearance = Math.min(clearance, y - ground(x, z - line.centerZ(station.x + x) + line.centerZ(station.x)));
      }
    }
    expect(clearance, name).toBeGreaterThan(.05);
  }
  for (const exit of plan.exits) {
    expect(exit.flights.length).toBeGreaterThan(1);
    for (const offset of [-2.8, 0, 2.8]) expect(ground(63 * exit.side, exit.z + offset)).toBeCloseTo(plan.street, 1);
  }
});

it('clears the full width of the covered pedestrian paths above the airport tunnel', () => {
  const track = readRailGeometry({ radius: 600, grade: 12, curve: 0, depth: 6, tracks: 4, separation: 5.4, bedWidth: 3.8,
    structure: 'viaduct', platformLength: 650, stationExits: 4, curveBends: 2, downhillGrade: 12, rise: 4, fall: 25, altitudeMode: 'cycles' });
  const generator = new TerrainGenerator('ALIGN-71213', { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-GLACIER') },
    { firstGap: 700, secondGap: 3500, spacing: 'fixed', track });
  const line = generator.height.metroLine, plan = line.hallPlan(line.stationAt(4)), ground = stationTerrain(generator, 4);
  expect(plan.tunnel).toBe(true);
  expect(plan.exits).toHaveLength(4);
  for (const exit of plan.exits) {
    expect(exit.flights).toHaveLength(1);
    for (let d = 39; d <= 64; d++) for (const offset of [-2.825, 0, 2.825]) {
      expect(ground(exit.side * d, exit.z + offset), exit.code + ' at ' + d).toBeLessThan(plan.street + .01);
    }
  }
});

it.each([true, false])('places single-track exits beyond the actual rails with mainOnly=%s', mainOnly => {
  const track = readRailGeometry({ tracks: 1, separation: 10, stationExits: 4, mainOnly,
    structure: mainOnly ? 'ground' : 'surface' });
  const generator = new TerrainGenerator('CLOUD-METRO-CUSTOM', undefined, {
    firstGap: mainOnly ? 800 : 1400, secondGap: mainOnly ? 1600 : 1400, track,
  });
  const line = generator.height.metroLine, station = line.stationAt(mainOnly ? 2 : 8);
  const plan = line.hallPlan(station), ground = stationTerrain(generator, station.id);
  expect(!!line.passingSidingAt(station.id)).toBe(!mainOnly);
  expect(plan.tunnel).toBe(false);
  const outer = line.centerZ(station.x, 'main', mainOnly ? 0 : 1);
  for (const exit of plan.exits.slice(2)) {
    expect(exit.z - 5.65 / 2 - outer).toBeGreaterThan(2);
    expect(ground(exit.side * 66, exit.z)).toBeCloseTo(plan.street, 1);
  }
  for (let d = -80; d <= 80; d += 2)
    expect(ground(d, outer)).toBeLessThan(line.railY(station.x + d));
});

it.each([1, 2, 4])('keeps the first station exits clear of the yard curve with %i main tracks', tracks => {
  const track = readRailGeometry({ tracks, radius: 480, stationExits: 4, structure: 'surface', mainOnly: false });
  const line = new MetroLine({ firstGap: 1266, secondGap: 1266, spacing: 'fixed', track });
  const station = line.stationAt(0), plan = line.hallPlan(station);
  for (const exit of plan.exits.slice(2)) {
    for (let d = 39; d <= 68; d++) {
      const x = station.x + d * exit.side;
      const dz = exit.z + line.centerZ(x) - line.centerZ(station.x) - line.centerZ(x, 'yard');
      expect(Math.abs(dz) - 5.65 / 2).toBeGreaterThan(2);
    }
  }
});

it('keeps exit guidance and guardrail collision at the far end of a widened yard footbridge', () => {
  const track = readRailGeometry({ tracks: 1, radius: 480, stationExits: 4, structure: 'surface', mainOnly: false });
  const line = new MetroLine({ firstGap: 1266, secondGap: 1266, spacing: 'fixed', track });
  const station = line.stationAt(0), plan = line.hallPlan(station), far = plan.exits[3];
  const transit = new StationTransit(line, 0), person = new WalkingPhysics();
  const point = (d: number) => {
    const x = station.x + d;
    return railWorld(x, far.z + line.centerZ(x) - line.centerZ(station.x));
  };
  const landing = point(66);
  person.reset(landing.x, plan.street + .04, landing.z, 0);
  transit.update(person, .05, () => {});
  expect(transit.station?.id).toBe(0);
  expect(transit.hint).toContain('D');
  const inside = point(far.crossing + 1.97), outside = point(far.crossing + 2.01);
  person.reset(outside.x, plan.street + .04 + far.bridge, outside.z, 0);
  transit.update(person, .05, () => {});
  expect(transit.constrain(person, inside.x, inside.z)).toBe(true);
  expect(railLocal(person.x, person.z).x - station.x).toBeLessThan(far.crossing + 2);
});

it.each([
  { tracks: 1, radius: 480, bridgeHeight: 30 },
  { tracks: 2, radius: 600, bridgeHeight: 12, separation: 10, yardOffset: 24, grade: 1, syncRoadGrade: false },
])('keeps the $tracks-track viaduct walkway inside a yard lead that is still close to the ground', options => {
  const track = readRailGeometry({ ...options, stationExits: 4, structure: 'viaduct' });
  const line = new MetroLine({ firstGap: 1266, secondGap: 1266, spacing: 'fixed', track });
  const station = line.stationAt(0), plan = line.hallPlan(station);
  for (const exit of plan.exits.slice(2)) {
    const x = station.x + exit.side * exit.crossing;
    const edge = exit.z + line.centerZ(x) - line.centerZ(station.x) + 2.7;
    expect(line.railY(x, 'yard') - plan.street).toBeLessThan(4);
    expect(line.centerZ(x, 'yard') - edge).toBeGreaterThan(2);
  }
});

it('keeps the low yard ramp out of the street crossing under a six-metre viaduct', () => {
  const track = readRailGeometry({ tracks: 3, radius: 480, stationExits: 3, structure: 'viaduct', bridgeHeight: 6 });
  const line = new MetroLine({ firstGap: 1283, secondGap: 1631, track });
  const station = line.stationAt(0), plan = line.hallPlan(station), exit = plan.exits[2];
  for (const distance of [64, 66, 68]) {
    const x = station.x - distance, side = line.centerZ(x, 'yard') - line.centerZ(x);
    const across = exit.z - line.centerZ(station.x);
    if (side < across + 4.8) expect(line.railY(x, 'yard') - plan.street).toBeGreaterThan(4);
  }
  expect(line.railY(line.turnout, 'yard')).toBeCloseTo(line.railY(line.turnout));
});

it.each(['surface', 'ground', 'viaduct', 'underground'])('matches the %s maintenance apron and walking spawn to the yard track', structure => {
  const track = readRailGeometry({ structure, grade: 1, downhillGrade: 1, syncRoadGrade: false, radius: 100.1,
    altitudeMode: 'fixed', tracks: 4, separation: 10, yardOffset: 85, platformLength: 480, mainOnly: false });
  const line = new MetroLine({ firstGap: 780, secondGap: 780, spacing: 'fixed', track });
  const point = line.departure('yard', undefined, 1, 0, 644);
  expect(point.x).toBeGreaterThan(point.accessX);
  expect(point.y).toBeCloseTo(line.railY(point.accessX, 'yard') - .16);
  expect(line.roadSurface(point.accessX, point.z)).toBeCloseTo(point.y);
  for (let x = line.yardStart + 10; x <= line.yardSpawn + 49; x += 2)
    expect(line.roadSurface(x, line.centerZ(x, 'yard') - 11)).toBeCloseTo(line.railY(x, 'yard') - .16);
});

it('keeps the rear station exit and its street landing clear of a parallel yard lead', () => {
  const track = readRailGeometry({ tracks: 3, separation: 5.4, stationExits: 3, yardOffset: 24, radius: 140,
    structure: 'ground', depth: 10, syncRoadGrade: false, grade: 40, downhillGrade: 1, altitudeMode: 'cycles', platformLength: 650 });
  const generator = new TerrainGenerator('CLOUD-STEPPE', { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-STEPPE') },
    { firstGap: 1800, secondGap: 1100, track });
  const line = generator.height.metroLine, station = line.stationAt(0), plan = line.hallPlan(station);
  const ground = stationTerrain(generator, 0), exit = plan.exits[2];
  for (const offset of [-1.6, 0, 1.6]) expect(ground(exit.side * 66, exit.z + offset)).toBeCloseTo(plan.street, 1);
  for (let dx = -82; dx <= -38; dx++) {
    const x = station.x + dx, rail = line.track(x, 'yard');
    for (const offset of [-1.6, 0, 1.6])
      expect(ground(dx, rail.z - line.centerZ(x) + line.centerZ(station.x) + offset)).toBeLessThan(rail.y);
  }
});

it('cuts a wide yard lead into the hillside as the guide turns west', () => {
  const track = readRailGeometry({ tracks: 1, separation: 7, stationExits: 3, yardOffset: 85, radius: 100.1,
    structure: 'viaduct', bridgeHeight: 6, grade: 1, downhillGrade: 2, altitudeMode: 'fixed', platformLength: 80 });
  const generator = new TerrainGenerator('ALIGN-42', { ...DEFAULT_OPTIONS, terrain: 'mars', routeStyle: 5,
    roadType: 'highway', mountainHeight: 'range', mountainMin: 300, mountainMax: 5500, terrainRelief: .25,
    elevationMode: 'random', elevationDirection: 'random', altitudeMin: 0, altitudeMax: 6000, maxGrade: .4 },
    { firstGap: 700, secondGap: 1800, spacing: 'fixed', track });
  const line = generator.height.metroLine, station = line.stationAt(1), ground = stationTerrain(generator, 1);
  for (let x = 1700; x <= 1900; x += 2) {
    const rail = line.track(x, 'yard');
    for (const offset of [-1.6, 0, 1.6])
      expect(ground(x - station.x, rail.z - line.centerZ(x) + line.centerZ(station.x) + offset)).toBeLessThan(rail.y);
  }
});

it('keeps the airport line outside a wide elevated yard lead until it merges', () => {
  const track = readRailGeometry({ structure: 'viaduct', tracks: 4, separation: 10, yardOffset: 85, radius: 100.1,
    depth: 10, grade: 1, downhillGrade: 1, syncRoadGrade: false, altitudeMode: 'fixed', platformLength: 480,
    mainOnly: false, stationExits: 4 });
  const generator = new TerrainGenerator('CLOUD-ROAD-001', undefined, { firstGap: 780, secondGap: 780, spacing: 'fixed', track });
  const line = generator.height.metroLine, station = line.nearestStation(2773), ground = stationTerrain(generator, station.id);
  expect(line.turnout).toBeGreaterThan(2773);
  for (let x = 2610; x <= line.turnout; x++) {
    const lead = line.track(x, 'yard'), branch = line.track(x, 'airport');
    expect(branch.z - lead.z).toBeGreaterThan(line.geometry.bedWidth);
    for (const rail of [lead, branch]) {
      const across = rail.z - line.centerZ(x) + line.centerZ(station.x);
      for (const offset of [-1.6, 0, 1.6]) expect(ground(x - station.x, across + offset)).toBeLessThan(rail.y);
    }
  }
  expect(line.centerZ(line.turnout, 'yard')).toBeCloseTo(line.centerZ(line.turnout));
});

it('finishes the yard merge before the airport underpass on a tall, wide viaduct', () => {
  const track = readRailGeometry({ structure: 'viaduct', bridgeHeight: 80, radius: 1600, yardOffset: 85,
    grade: 4, downhillGrade: 40, mainOnly: false });
  const line = new MetroLine({ firstGap: 1400, secondGap: 1400, track });
  expect(line.turnout).toBeLessThan(line.airport.tunnelStart);
  expect(line.track(line.turnout, 'yard').z).toBeCloseTo(line.track(line.turnout).z);
});

it('leaves the outer track clear where the elevated yard lead crosses the second platform', () => {
  const track = readRailGeometry({ tracks: 2, radius: 480, structure: 'viaduct', bridgeHeight: 30 });
  const line = new MetroLine({ firstGap: 1105, secondGap: 1105, spacing: 'fixed', track });
  const station = line.stationAt(1);
  for (let d = -325; d <= 325; d += 5) {
    const x = station.x + d;
    expect(Math.abs(line.centerZ(x, 'yard') - line.platform(station, 1, x).z)).toBeGreaterThan(4.5);
  }
  expect(line.platformLanesAt(station.id)).toEqual([0, 1]);
  expect(line.hallPlan(station).platformLifts.map(lift => lift.lane)).toEqual([0, 1]);
  expect(line.nextStation(station.x - 50, 1, 1)!.id).toBe(station.id);
  expect(line.nextStation(station.x - 50, 1, 0)!.id).toBe(station.id);
  const mainOnly = new MetroLine({ ...line.layout, track: { ...track!, mainOnly: true } });
  expect(mainOnly.platformLanesAt(station.id)).toEqual([0, 1]);
});

it('keeps a wide-radius yard lead inside the first mixed-line bore with short station gaps', () => {
  const track = readRailGeometry({ tracks: 2, radius: 1600, yardOffset: 85, structure: 'ground' });
  const line = new MetroLine({ firstGap: 800, secondGap: 800, spacing: 'fixed', track });
  const mouth = line.stationX(1) - line.geometry.tunnelLength / 2;
  expect(line.centerZ(mouth, 'yard')).toBeLessThanOrEqual(line.centerZ(mouth, 'main', 1) + 2);
  expect(line.stationX(1) - line.stationX(0)).toBeCloseTo(800);
  expect(line.platformLanesAt(0)).toEqual([0, 1]);
});

it('supports the edges of rear exit pads on an oblique multi-track approach', () => {
  const track = readRailGeometry({ tracks: 3, separation: 10, stationExits: 4, structure: 'surface', radius: 100.1,
    bedWidth: 6.8, curveBends: 4, curve: 60, syncRoadGrade: false, grade: 4, downhillGrade: 1, rise: 4, fall: 25, flyovers: true });
  const generator = new TerrainGenerator('ALIGN-985', undefined, { firstGap: 700, secondGap: 700, track });
  const line = generator.height.metroLine, station = line.stationAt(2), plan = line.hallPlan(station);
  const ground = stationTerrain(generator, station.id);
  for (const exit of plan.exits.slice(2)) {
    for (const offset of [-1.6, 0, 1.6]) expect(ground(66 * exit.side, exit.z + offset)).toBeCloseTo(plan.street, 1);
  }
});

it.each([1234, 1240, 1242, 1559])('keeps complete exits clear of airport portals at %i m spacing', gap => {
  const track = readRailGeometry({ tracks: 1, separation: 10, stationExits: 4, mainOnly: true, structure: 'surface' });
  const generator = new TerrainGenerator('CLOUD-METRO-CUSTOM', { ...DEFAULT_OPTIONS, landmarkBridges: false },
    { firstGap: gap, secondGap: gap, track });
  const line = generator.height.metroLine;
  const station = line.nearestStation(gap === 1559 ? line.airport.tunnelEnd : line.airport.tunnelStart);
  const plan = line.hallPlan(station), ground = stationTerrain(generator, station.id);
  expect(station.x - line.stationX(station.id - 1)).toBe(gap);
  expect(line.stationX(station.id + 1) - station.x).toBe(gap);
  for (const exit of plan.exits) {
    for (const d of [42, 56, 61, 66, 68]) expect(line.inTunnel(station.x + exit.side * d)).toBe(plan.tunnel);
    const dx = exit.side * 66, x = station.x + dx;
    const z = exit.z + line.centerZ(x) - line.centerZ(station.x);
    expect(Math.max(ground(dx, exit.z), line.roofSurface(x, z) ?? -Infinity)).toBeCloseTo(plan.street, 1);
    expect(ground(dx, line.centerZ(station.x))).toBeLessThan(line.railY(x));
  }
});

it.each([[0, 6], [0, 10], [650, 6]])('supports both rear landings without lifting the tunnel floor at length %i and depth %i', (platformLength, depth) => {
  const track = readRailGeometry({ tracks: 3, separation: 10, stationExits: 4, radius: 600, curve: 60, curveBends: 2,
    depth, platformLength, structure: 'underground', mainOnly: true, syncRoadGrade: false, grade: 40, downhillGrade: 12 });
  const generator = new TerrainGenerator('ALIGN-30242', { ...DEFAULT_OPTIONS, terrain: 'autumn', routeStyle: 1,
    elevationMode: 'random', elevationDirection: 'down', altitudeMin: 0, altitudeMax: 3600, terrainRelief: .25, mountainDensity: .25,
    mountainHeight: 'range', mountainMin: 0, mountainMax: 3200, water: 'lakes', waterLevel: -1, waterCoverage: 60 },
    { firstGap: 780, secondGap: 1100, track });
  const line = generator.height.metroLine, station = line.stationAt(3), plan = line.hallPlan(station);
  const ground = stationTerrain(generator, station.id);
  for (const [dx, offset] of [[60.5, -7.1], [-63.75, -7.65], [80.875, -7.3]]) {
    expect(ground(dx, line.centerZ(station.x) + offset)).toBeLessThan(line.railY(station.x + dx) - .62);
  }
  const scene = new Group();
  stationHall(scene, line, station, () => undefined, 60);
  scene.updateMatrixWorld(true);
  const ray = new Raycaster(new Vector3(), new Vector3(0, 1, 0), 0, 3.1);
  for (const exit of plan.exits.slice(2)) for (const d of [63.625, 64.5, 66, 67.5]) {
    const dx = exit.side * d;
    const edge = d < 64 ? 2.81 : 2.65;
    for (const offset of [-edge, -1.6, 0, 1.6, edge]) {
      const across = exit.z + offset, y = ground(dx, across);
      ray.ray.origin.set(dx, plan.street - 3, across + line.centerZ(station.x + dx) - line.centerZ(station.x));
      expect(ray.intersectObject(scene)[0].point.y).toBeLessThanOrEqual(y);
      expect(y).toBeLessThan(plan.street + .01);
    }
    expect(ground(dx, line.centerZ(station.x) + plan.trackSpan + 1.6)).toBeLessThan(line.railY(station.x + dx));
  }
});

it('cuts volcanic terrain below the rear passage on top of the branch tunnel', () => {
  const track = readRailGeometry({ tracks: 4, separation: 7, bedWidth: 6.8, stationExits: 4, radius: 100.1, curve: 0,
    curveBends: 2, depth: 10, platformLength: 300, structure: 'ground', syncRoadGrade: false, grade: 4, downhillGrade: 1, rise: 4, fall: 4 });
  const generator = new TerrainGenerator('ALIGN-77882', { ...DEFAULT_OPTIONS, terrain: 'volcanic', routeStyle: 1,
    maxGrade: .25, elevationMode: 'fixed', altitudeMin: 120, altitudeMax: 4500, elevationDirection: 'up', mountainHeight: 'range',
    mountainMin: 1200, mountainMax: 5500, terrainRelief: 1.75, mountainDensity: 2, oneWay: true },
    { firstGap: 700, secondGap: 3500, spacing: 'fixed', track });
  const line = generator.height.metroLine, station = line.stationAt(8), plan = line.hallPlan(station);
  const ground = stationTerrain(generator, station.id);
  for (const exit of plan.exits.slice(2)) for (let d = 39; d <= 68; d++) for (const offset of [-2.825, 0, 2.825]) {
    expect(ground(exit.side * d, exit.z + offset)).toBeLessThan(plan.street + .01);
  }
});

it('keeps the uphill landing clear of terraced ground beyond the last step', () => {
  const track = readRailGeometry({ radius: 600, grade: 6, curve: 60, tracks: 3, separation: 7, bedWidth: 6.8,
    structure: 'viaduct', platformLength: 650, stationExits: 4, curveBends: 4, downhillGrade: 1,
    syncRoadGrade: false, rise: 4, fall: 4, mainOnly: false, tunnelMargin: 3.6, flyovers: false });
  const generator = new TerrainGenerator('ALIGN-134130', { ...DEFAULT_OPTIONS, terrain: 'terraces', roadWidth: 10,
    routeStyle: 4, maxGrade: .12, terrainRelief: 1.75, elevationMode: 'random', altitudeMin: 120, altitudeMax: 4500,
    mountainHeight: 'range', mountainMin: 1200, mountainMax: 5500, mountainDensity: 2, water: 'coast',
    waterLevel: -24, waterCoverage: 100 }, { firstGap: 800, secondGap: 3500, spacing: 'fixed', track });
  const line = generator.height.metroLine, plan = line.hallPlan(line.stationAt(3)), ground = stationTerrain(generator, 3);
  expect(plan.lobby).toBeLessThan(plan.street);
  for (const exit of plan.exits) for (let d = 64; d <= 68; d += .25) for (const offset of [-2.7, 0, 2.7]) {
    expect(ground(exit.side * d, exit.z + offset)).toBeLessThan(plan.street + .04);
  }
});

it('supports underground exits without filling the open airport trench beside them', () => {
  const track = readRailGeometry({ radius: 100.1, grade: 6, curve: 120, tracks: 4, separation: 5.4, bedWidth: 3.8,
    structure: 'underground', platformLength: 650, stationExits: 4, curveBends: 6, downhillGrade: 1,
    syncRoadGrade: false, rise: 4, fall: 25, mainOnly: true, tunnelMargin: 7, flyovers: true });
  const generator = new TerrainGenerator('ALIGN-429', { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-WILDS') },
    { firstGap: 800, secondGap: 1100, track });
  const line = generator.height.metroLine, station = line.stationAt(0), plan = line.hallPlan(station);
  const ground = stationTerrain(generator, 0);
  for (const exit of plan.exits.slice(2)) for (let d = 48; d <= 82; d += .5) {
    const dx = exit.side * d, x = station.x + dx;
    const edge = line.airportTunnelSection(x).inner + .3;
    expect(ground(dx, edge - line.centerZ(x) + line.centerZ(station.x))).toBeLessThan(line.railY(x, 'airport') - .62);
    if (d >= 64 && d <= 67) expect(ground(dx, exit.z)).toBeCloseTo(plan.street, 1);
  }
});

it.each([4.2, 7])('keeps terrain outside the sloping airport trench and bore with %f m margins', tunnelMargin => {
  const track = readRailGeometry({ tunnelMargin, tracks: 1, radius: 600, curve: 60, curveBends: 6, bedWidth: 3.8, structure: 'underground',
    mainOnly: true, grade: 1, downhillGrade: 6, syncRoadGrade: false, platformLength: 300, flyovers: true });
  const generator = new TerrainGenerator('ALIGN-31714', { ...DEFAULT_OPTIONS, terrain: 'mixed', roadType: 'highway',
    roadWidth: 12, routeStyle: 0, terrainRelief: 1.75, elevationMode: 'fixed', altitudeMin: 0, altitudeMax: 3600,
    elevationDirection: 'up', mountainHeight: 'range', mountainMin: 300, mountainMax: 5500 },
    { firstGap: 700, secondGap: 950, track });
  const line = generator.height.metroLine, station = line.stationAt(1), ground = stationTerrain(generator, 1);
  for (let x = 2290; x <= 2360; x += .5) {
    const { inner, outer } = line.airportTunnelSection(x);
    for (const z of [inner + .3, outer - .3]) {
      const across = z - line.centerZ(x) + line.centerZ(station.x);
      expect(ground(x - station.x, across)).toBeLessThan(line.railY(x, 'airport') - .62);
    }
  }
  const floor = .38 - line.airportDepth - .62;
  for (let x = 3578; x <= 3950; x += .5) {
    const { south, inner, outer } = line.airportTunnelSection(x);
    for (const z of [south - 1.02, inner + 1.02, outer - 1.02]) {
      const across = z - line.centerZ(x) + line.centerZ(station.x);
      expect(ground(x - station.x, across)).toBeLessThan(floor);
    }
  }
});

it('supports the inside edge of a diagonal underground exit without filling the bore', () => {
  const track = readRailGeometry({ tracks: 1, stationExits: 4, radius: 100.1, structure: 'underground', mainOnly: true });
  const generator = new TerrainGenerator('ALIGN-902', { ...DEFAULT_OPTIONS, routeStyle: 0, roadType: 'highway',
    maxGrade: .12, terrain: 'forest', elevationMode: 'fixed', altitudeMin: 3500, altitudeMax: 4500 },
    { firstGap: 800, secondGap: 950, track });
  const line = generator.height.metroLine, station = line.stationAt(3), plan = line.hallPlan(station);
  const ground = stationTerrain(generator, station.id);
  for (const exit of plan.exits) {
    for (const offset of [-1.6, 0, 1.6]) expect(ground(64.5 * exit.side, exit.z + offset)).toBeCloseTo(plan.street, 1);
    expect(ground(64.5 * exit.side, line.centerZ(station.x))).toBeLessThan(line.railY(station.x));
  }
});

it.each([
  { structure: 'surface', tracks: 3, separation: 10, id: 3, gap: 780 },
  { structure: 'underground', tracks: 4, separation: 7, id: 0, gap: 700 },
  { structure: 'underground', tracks: 4, separation: 10, id: 0, gap: 700 },
])('leaves room for the airport line beside rear $structure station exits with $tracks tracks at $separation m', ({ structure, tracks, separation, id, gap }) => {
  const track = readRailGeometry({ structure, tracks, separation, stationExits: 4, radius: 100.1, grade: 1,
    depth: 10, platformLength: 480, altitudeMode: 'fixed' });
  const generator = new TerrainGenerator('CLOUD-RIDGE', { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-RIDGE') },
    { firstGap: gap, secondGap: gap, spacing: 'fixed', track });
  const line = generator.height.metroLine, station = line.stationAt(id), plan = line.hallPlan(station);
  const ground = stationTerrain(generator, id), center = line.centerZ(station.x);
  expect(plan.exits).toHaveLength(4);
  for (const exit of plan.exits.slice(2)) {
    for (const offset of [-1.6, 0, 1.6])
      expect(ground(exit.side * 66, exit.z + offset)).toBeCloseTo(plan.street, 1);
    for (let d = 0; d <= 82; d++) {
      const dx = exit.side * d, x = station.x + dx;
      const rail = line.track(x, 'airport'), across = rail.z - line.centerZ(x) + center;
      expect(across - plan.right).toBeGreaterThan(3.5);
      for (const offset of [-1.6, 0, 1.6]) expect(ground(dx, across + offset)).toBeLessThan(rail.y - .5);
    }
  }
});

it('keeps the airport approach earthworks clear of all four main tracks on a shallow descent', () => {
  const track = readRailGeometry({ platformLength: 480, tracks: 4, altitudeMode: 'fixed', radius: 100.1, structure: 'surface', downhillGrade: 1 });
  const generator = new TerrainGenerator('CLOUD-COAST', { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-COAST') },
    { firstGap: 780, secondGap: 3500, spacing: 'fixed', track });
  const line = generator.height.metroLine, station = line.nearestStation(2621), ground = stationTerrain(generator, station.id);
  for (let x = 2580; x <= 2730; x++) {
    for (const route of ['main', 'airport'] as const) {
      for (let lane = 0; lane < (route === 'main' ? 4 : 1); lane++) {
        const rail = line.track(x, route, lane);
        const across = rail.z - line.centerZ(x) + line.centerZ(station.x);
        for (const offset of [-1.6, 0, 1.6]) {
          const bed = ground(x - station.x, across + offset);
          expect(bed).toBeLessThan(rail.y);
          if (lane === 3 || route === 'airport') expect(bed).toBeCloseTo(rail.y - .65, 3);
        }
      }
    }
  }
});

it('keeps raised exit pads off exposed tracks beside a curved station in a cutting', () => {
  const generator = new TerrainGenerator('ALIGN-126', { ...DEFAULT_OPTIONS, terrain: 'meadow', water: 'off',
    roadWidth: 6, routeStyle: 2, maxGrade: .01, terrainRelief: .25, elevationMode: 'cycles', mountainDensity: 2 },
    { firstGap: 700, secondGap: 950 });
  const line = generator.height.metroLine, station = line.stationAt(16), plan = line.hallPlan(station);
  const ground = stationTerrain(generator, station.id);
  expect(plan.tunnel).toBe(false);
  expect(plan.street - line.railY(station.x)).toBeGreaterThan(8);
  for (const lane of [0, 1]) {
    const rail = line.centerZ(station.x, 'main', lane);
    for (let dx = -82; dx <= 82; dx++) for (const offset of [-1.6, 0, 1.6])
      expect(ground(dx, rail + offset)).toBeLessThan(line.railY(station.x + dx));
  }
  for (const exit of plan.exits) expect(ground(exit.side * 66, exit.z)).toBeCloseTo(plan.street, 1);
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
