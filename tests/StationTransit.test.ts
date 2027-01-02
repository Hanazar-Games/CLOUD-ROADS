import { expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { Raycaster, Scene, Vector3, type Mesh, type MeshBasicMaterial } from 'three';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroStationKit } from '../src/metro/MetroStationKit';
import { MetroWorld } from '../src/metro/MetroWorld';
import { railLocal, railWorld } from '../src/metro/RailFrame';
import { WalkingPhysics } from '../src/walking/WalkingPhysics';

function setup(structure = 'underground', platformLength = 0) {
  const line = new MetroLine({ firstGap: 1400, secondGap: 1400, track: readRailGeometry({ structure, bridgeHeight: 12, platformLength }) });
  const station = line.stationAt(1), plan = line.hallPlan(station);
  const scene = new Scene(), world = new MetroWorld(scene, 200, line), transit = world.transit;
  const person = new WalkingPhysics(), effects: string[] = [];
  const move = (dx: number, across: number, y: number) => {
    const x = station.x + dx;
    const point = railWorld(x, across + line.centerZ(x) - line.centerZ(station.x));
    person.reset(point.x, 200 + y, point.z, 0);
  };
  const tick = (dt = .05) => transit.update(person, dt, event => effects.push(event));
  const blocked = (dx: number, across: number, y = plan.lobby) => {
    move(dx, across, y);
    tick();
    return world.constrainWalker(person, person.x);
  };
  return { scene, line, station, plan, person, transit, effects, move, tick, world, blocked };
}

it('sounds each lift door stroke once, including a return to the same floor', () => {
  const { plan, move, tick, transit, effects, world } = setup('buried');
  const lift = plan.parkingLifts[0];
  move(lift.x, lift.z - 2.36, lift.top);
  tick();
  for (const to of [lift.top, lift.middle]) {
    expect(transit.call()).toBe(true);
    for (let i = 0; i < 80 && !transit.choosing; i++) { tick(0); tick(); }
    expect(effects.splice(0)).toEqual(['liftOpen']);
    tick(3);
    expect(transit.selectFloor(to)).toBe(true);
    for (let i = 0; i < 500 && transit.riding; i++) { tick(0); tick(); }
    tick();
    expect(effects.splice(0)).toEqual(to === lift.top ? ['liftClose'] : ['liftClose', 'liftStart', 'lift', 'liftOpen', 'liftClose']);
  }
  world.dispose();
});

it('lights only the requested deck when the cab passes through garage B3', () => {
  const { plan, move, tick, transit, world } = setup('buried');
  const lift = plan.parkingLifts[0], index = plan.lifts.indexOf(lift);
  move(lift.x, lift.z - 2.36, lift.top);
  tick();
  expect(transit.liftLight(index, lift.top)).toBe('here');
  expect(transit.call()).toBe(true);
  for (let i = 0; i < 80 && !transit.choosing; i++) tick();
  expect(transit.selectFloor(lift.bottom)).toBe(true);
  expect(transit.liftLight(index, lift.bottom)).toBe('requested');
  const car = transit.cars[index];
  for (let i = 0; i < 400 && car.y > lift.middle + .2; i++) tick();
  for (let i = 0; i < 100 && car.y > lift.middle; i++) tick(.002);
  expect(Math.abs(car.y - lift.middle)).toBeLessThan(.02);
  expect(transit.liftLight(index, lift.middle)).toBe('off');
  expect(transit.liftLight(index, lift.bottom)).toBe('requested');
  for (let i = 0; i < 300 && transit.riding; i++) tick();
  expect(transit.liftLight(index, lift.bottom)).toBe('here');
  world.dispose();
});

it('waits inside the open cab for a floor choice, with separate call and cabin controls', () => {
  const { plan, move, tick, transit, person, world, station, scene } = setup('buried');
  const lift = plan.streetLift;
  move(0, lift.z + 2.36, lift.bottom);
  tick();
  expect(transit.choices).toEqual(['↓ 下行']);
  expect(transit.destination).toBeUndefined();
  expect(transit.selectFloor(lift.top)).toBe(false);
  expect(transit.call()).toBe(true);
  expect(transit.selectFloor(lift.top)).toBe(false);
  for (let i = 0; i < 300 && !transit.choosing; i++) tick();
  expect(transit.choosing).toBe(true);
  expect(transit.choices).toEqual(['B1 大厅']);
  expect(railLocal(person.x, person.z).z).toBeCloseTo(lift.z);
  tick(30);
  expect(person.y).toBeCloseTo(200 + lift.bottom);
  expect(transit.selectFloor(plan.floor)).toBe(false);
  expect(transit.selectFloor(plan.lobby + .01)).toBe(false);
  world.update({ x: 0, z: 0 }, person);
  scene.updateMatrixWorld(true);
  const index = plan.lifts.indexOf(lift);
  const cab = scene.getObjectByName('metro-station-' + station.id)!.getObjectByName('station-cab-' + index)!;
  const key = cab.getObjectsByProperty('name', 'station-lift-button').find(b => b.userData.to === lift.top)!;
  expect(key.position.y).toBeLessThan(1.86);
  expect(key.position.y).toBeGreaterThan(1.46);
  expect(key.getObjectByName('station-lift-key-light')).toBeDefined();
  const eye = new Vector3(person.x, person.y + 1.65, person.z);
  expect(world.pressLiftButton(new Raycaster(eye, key.getWorldPosition(new Vector3()).sub(eye).normalize()))).toBe(true);
  expect(transit.destination).toBe('B1 大厅');
  expect(transit.selectFloor(lift.bottom)).toBe(false);
  for (let i = 0; i < 300 && transit.riding; i++) tick();
  expect(person.y).toBeCloseTo(200 + plan.lobby);
  expect(railLocal(person.x, person.z).z).toBeLessThan(plan.securityZ);
  world.dispose();
});

it.each(['buried', 'underground', 'viaduct', 'surface'])('connects the public %s taxi plaza to both parking floors without bypassing the gates', structure => {
  const { plan, line, station, move, tick, transit, world, person, blocked } = setup(structure);
  const { parkingLifts: [lift], plaza, parking } = plan;
  expect(plaza.y).toBe(Math.max(plan.lobby, plan.street));
  if (structure === 'buried') {
    expect(parking[0].y).toBeLessThan(plan.level - 4);
    expect(parking[1].y).toBeGreaterThan(plan.floor);
  } else expect(parking[0].y).toBeLessThan(plan.floor - 4);
  expect(parking[1].y).toBeLessThan(parking[0].y - 3);
  expect(line.concourseSurface(station.x, plaza.curb - 2)).toBeCloseTo(plan.street);
  expect(line.concourseSurface(station.x, plaza.curb - 2, plaza.y + .5)).toBeCloseTo(plaza.y);
  expect(blocked(24, plan.left, plaza.y)).toBe(false);
  for (const { x, z } of [...plaza.seats, ...plaza.taxis]) expect(blocked(x, z, plaza.y)).toBe(true);
  move(lift.x, lift.z + lift.side * 2.36, lift.top);
  for (const to of [lift.middle, lift.bottom, lift.top]) {
    tick();
    expect(transit.destination).toBeUndefined();
    if (to === lift.bottom) expect(transit.choices).toEqual(['↑ 上行', '↓ 下行']);
    expect(transit.call(to === lift.bottom)).toBe(true);
    for (let i = 0; i < 2000 && !transit.choosing; i++) tick();
    expect(transit.selectFloor(to)).toBe(true);
    for (let i = 0; i < 2000 && transit.riding; i++) tick();
    expect(person.y).toBeCloseTo(200 + to);
    expect(world.surface(person.x, person.z, person.y + .45)).toBeCloseTo(person.y, 1);
    if (to !== lift.top) {
      expect(line.stationCeiling(station.x, plan.left + 5, to)).toBeGreaterThan(to + 2.5);
      expect(blocked(0, plan.garage.back, to)).toBe(true);
      move(lift.x, lift.z + lift.side * 2.36, to);
    }
  }
  const paid = plan.platformLifts[0];
  move(paid.x, paid.z + paid.side * 2.36, paid.top);
  tick();
  expect(transit.call()).toBe(false);
  world.dispose();
});

it('opens both garage lifts on the unpaid side and rejects paid floors even from the cab', () => {
  const { plan, move, tick, person, transit, world, blocked } = setup('buried');
  expect(plan.parkingLifts).toHaveLength(2);
  for (const lift of plan.parkingLifts) {
    expect(blocked(lift.x, lift.z, lift.bottom)).toBe(true);
    move(lift.x, lift.z - 2.36, lift.bottom);
    tick();
    expect(transit.call()).toBe(true);
    expect(transit.selectFloor(plan.lobby)).toBe(false);
    for (let i = 0; i < 1000 && !transit.choosing; i++) tick();
    expect(transit.choices).toEqual(['车库 B3', '车站 B1 售票口', '站前广场']);
    expect(transit.selectFloor(plan.level)).toBe(false);
    expect(transit.pressButton({ index: plan.lifts.indexOf(lift), to: plan.floor })).toBe(false);
    expect(transit.pressButton({ index: 0, to: plan.floor })).toBe(false);
    expect(transit.activate(1)).toBe(true);
    for (let i = 0; i < 1000 && transit.riding; i++) tick();
    expect(person.y).toBeCloseTo(200 + plan.lobby);
    const across = railLocal(person.x, person.z).z;
    expect(across).toBeGreaterThan(plan.left);
    expect(across).toBeLessThan(plan.securityZ);
    tick();
    expect(transit.choices).toEqual(['↑ 上行', '↓ 下行']);
    const paid = plan.platformLifts[0];
    move(paid.x, paid.z + paid.side * 2.36, plan.lobby);
    tick();
    expect(transit.call()).toBe(false);
  }
  world.dispose();
});

it.each(['underground', 'viaduct'])('keeps the %s sidewalk clear between the canopy supports and forecourt bollards', structure => {
  const { station, plan, line, world, blocked, person, tick } = setup(structure);
  const court = line.stationForecourt(station);
  const atCourt = (dx: number) => {
    const point = railWorld(station.x + dx, court.startZ + .64);
    person.reset(point.x, 200 + court.startY, point.z, 0);
    tick();
    return world.constrainWalker(person, person.x);
  };
  for (const side of [-1, 1]) {
    expect.soft(blocked(side * 4.1, plan.path, plan.street)).toBe(false);
    expect.soft(blocked(side * 3, plan.left - .49, plan.street)).toBe(true);
    expect.soft(atCourt(side * 4.65)).toBe(true);
  }
  expect(atCourt(0)).toBe(false);
  world.dispose();
});

it('boards from the 1F reception using the actual call button and keeps unpaid riders outside the B1 gates', () => {
  const { world, scene, plan, station, transit, person, tick, move, blocked } = setup('buried');
  const start = world.entrance(station);
  person.reset(start.x, start.y, start.z, start.heading);
  tick();
  expect(person.y).toBeCloseTo(200 + plan.street + .04);
  expect(transit.hint).toContain('1F');
  expect(transit.choices).toEqual(['↓ 下行']);
  world.update({ x: 0, z: 0 }, person);
  scene.updateMatrixWorld(true);
  const root = scene.getObjectByName('metro-station-1')!;
  expect(root.getObjectByName('rail-reception')).toBeDefined();
  const button = root.getObjectsByProperty('name', 'station-lift-button')
    .find(b => b.userData.from === plan.street && b.userData.index === plan.platformLifts.length)!;
  const eye = new Vector3(start.x, start.y + 1.65, start.z);
  const ray = new Raycaster(eye, button.getWorldPosition(new Vector3()).sub(eye).normalize(), 0, 4);
  expect(world.pressLiftButton(ray)).toBe(true);
  expect(world.pressLiftButton(ray)).toBe(false);
  for (let i = 0; i < 250 && !transit.choosing; i++) tick();
  expect(transit.selectFloor(plan.lobby)).toBe(true);
  for (let i = 0; i < 250 && transit.riding; i++) tick();
  expect(person.y).toBeCloseTo(200 + plan.lobby);
  expect(railLocal(person.x, person.z).z).toBeLessThan(plan.securityZ);
  const lift = plan.platformLifts[0];
  move(lift.x, lift.z + 1.8, lift.top);
  tick();
  expect(transit.call()).toBe(false);
  expect(blocked(0, plan.reception!.z, plan.street)).toBe(true);
  world.dispose();
});

it('serves all three floors in the same accessible cab only after passing the top-floor gates', () => {
  const { scene, station, plan, person, transit, effects, move, tick, world } = setup();
  const lift = plan.platformLifts[0];
  expect(lift.top).toBe(plan.lobby);
  expect(lift.bottom).toBe(plan.floor);
  move(lift.x, lift.z + 1.8, lift.top);
  tick();
  expect(transit.call()).toBe(false);
  for (const z of [plan.securityZ - .5, plan.securityZ + .1, plan.gateZ - .8, plan.gateZ + .1]) {
    move(0, z, plan.lobby);
    tick(.25);
  }
  expect(effects).toEqual(['security', 'gate']);
  tick(1.25);
  tick(0);
  expect(transit.waiting).toBe(1.25);
  for (const [from, to] of [[lift.top, plan.level], [plan.level, lift.bottom],
    [lift.bottom, lift.top], [lift.top, lift.bottom], [lift.bottom, plan.level], [plan.level, lift.top]]) {
    move(lift.x, lift.z + lift.side * 1.8, from);
    person.heading = -lift.side * Math.PI / 2;
    tick();
    expect(transit.call(from === lift.middle && to < from)).toBe(true);
    expect(transit.call()).toBe(false);
    for (let i = 0; i < 200 && !transit.choosing; i++) tick();
    expect(transit.selectFloor(to)).toBe(true);
    let midway = false;
    for (let i = 0; i < 350 && transit.riding; i++) {
      tick();
      const y = person.y - 200;
      if (!midway && y > Math.min(from, to) + 1 && y < Math.max(from, to) - 1) {
        expect(railLocal(person.x, person.z).x).toBeCloseTo(station.x + lift.x);
        world.update({ x: 0, z: 0 }, person);
        const cab = scene.getObjectByName('metro-station-1')!.getObjectByName('station-cab-0')!;
        expect(cab.position.y).toBeCloseTo(person.y - 200);
        const paused = person.y;
        tick(0);
        expect(person.y).toBe(paused);
        midway = true;
      }
    }
    expect(midway).toBe(true);
    expect(transit.riding).toBe(false);
    expect(Math.sin(person.heading)).toBeCloseTo(lift.side);
    expect(person.y).toBeCloseTo(200 + to);
    expect(world.surface(person.x, person.z, person.y + .3)).toBeCloseTo(person.y, 1);
  }
  expect(effects.filter(e => e === 'lift')).toHaveLength(6);
  move(0, plan.openings[0].z, plan.floor);
  tick();
  const elapsed = transit.waiting;
  tick(2);
  expect(transit.waiting).toBeCloseTo(elapsed + 2);
  world.dispose();
});

it('adds a second pair of escalators to every platform above 200 m and moves security to 2F', () => {
  const { scene, station, line, world, plan } = setup();
  const point = railWorld(station.x, line.centerZ(station.x));
  world.update({ x: 0, z: 0 }, { ...point, y: 200 + plan.lobby });
  const hall = scene.getObjectByName('metro-station-1')!;
  expect(hall.getObjectByName('rail-security')!.position.y).toBeCloseTo(plan.lobby + .48);
  expect(hall.getObjectByName('rail-gates')!.position.y).toBeCloseTo(plan.lobby + .56);
  expect(hall.getObjectByName('rail-lounge-seat')!.position.y).toBeCloseTo(plan.level + .46);
  expect(hall.getObjectByName('rail-restroom')!.position.y).toBeCloseTo(plan.level + 3.5);
  expect(hall.getObjectsByProperty('name', 'station-lift-doors')).toHaveLength(plan.platformLifts.length * 3 + 8);
  for (const [cars, pairs] of [[9, 1], [10, 2]]) {
    world.setConsist({ ...world.train.consist, cars, carLength: 20 });
    const updated = scene.getObjectByName('metro-station-1')!;
    expect(updated.getObjectsByProperty('name', 'rail-escalator')).toHaveLength(pairs * 2 * plan.platformLifts.length);
  }
  world.dispose();
});

it('keeps the rear entrance corridor public and the top-floor stairs inside the gate line', () => {
  const { plan, blocked, world } = setup();
  for (const side of [-1, 1]) {
    for (const z of [plan.securityZ, plan.gateZ, plan.right - 5]) {
      expect(blocked(side * 32, z)).toBe(false);
    }
    expect(blocked(side * 30, plan.right - 5)).toBe(true);
    expect(plan.transfers[0].z).toBeGreaterThan(plan.gateZ + 2);
  }
  world.dispose();
});

it.each(['surface', 'viaduct'])('takes a street lift straight to the protected 2F entrance at a %s station', structure => {
  const { plan, person, transit, effects, move, tick, world, blocked } = setup(structure);
  const lift = plan.streetLift!;
  expect(lift).toMatchObject({ bottom: plan.street, top: plan.lobby });
  move(lift.x, lift.z - 2.36, plan.street);
  for (const y of [plan.lobby, plan.street]) {
    tick();
    expect(transit.choices).toEqual([y === plan.lobby ? '↑ 上行' : '↓ 下行']);
    expect(transit.call()).toBe(true);
    for (let i = 0; i < 650 && !transit.choosing; i++) tick();
    expect(transit.selectFloor(y)).toBe(true);
    for (let i = 0; i < 650 && transit.riding; i++) tick();
    expect(transit.riding).toBe(false);
    expect(person.y).toBeCloseTo(200 + y);
    expect(Math.sin(person.heading)).toBeCloseTo(y === plan.lobby ? 1 : -1);
    const across = railLocal(person.x, person.z).z;
    if (y === plan.lobby) expect(across).toBeGreaterThan(plan.left);
    else expect(across).toBeLessThan(plan.left);
    expect(world.surface(person.x, person.z, person.y + .3)).toBeCloseTo(person.y, 1);
    expect(world.constrainWalker(person, person.x)).toBe(false);
  }
  expect(effects).not.toContain('gate');
  expect(blocked(0, plan.left + .1)).toBe(true);
  expect(blocked(1.5, plan.left + .1)).toBe(true);
  expect(blocked(8, plan.left + .1)).toBe(true);
  expect(blocked(8, plan.right - .1)).toBe(true);
  expect(blocked(38.9, plan.gateZ)).toBe(true);
  for (const exit of plan.exits) expect(blocked(39 * exit.side, exit.z)).toBe(false);
  expect(blocked(0, plan.left + 1)).toBe(false);
  expect(transit.hint).toContain('2F');
  expect(blocked(39.1, plan.exits[1].z, plan.level)).toBe(true);
  expect(railLocal(person.x, person.z).x - transit.station!.x).toBeGreaterThan(39);
  world.dispose();
});

it('protects the street lift shaft and keeps the configured 2F side exits open', () => {
  const { plan, blocked, world } = setup();
  expect(blocked(0, plan.left)).toBe(true);
  expect(blocked(4, plan.left - .1)).toBe(true);
  expect(blocked(4, plan.left + .1)).toBe(true);
  for (const exit of plan.exits) expect(blocked(exit.side * 39, exit.z)).toBe(false);
  expect(blocked(-38.9, plan.gateZ)).toBe(true);
  world.dispose();
});

it.each(['underground', 'surface', 'viaduct'])('keeps all %s exit passages open along their length and closed at the glass sides', structure => {
  const { plan, blocked, world, transit } = setup(structure);
  for (const exit of plan.exits) {
    for (const sign of [-1, 1]) {
      expect(blocked(61 * exit.side, exit.z + sign * 2.64, plan.street)).toBe(true);
      expect(blocked(61 * exit.side, exit.z + sign * 2.93, plan.street)).toBe(true);
    }
    expect(blocked(61 * exit.side, exit.z, plan.street)).toBe(false);
    expect(transit.hint).toContain(exit.code);
    expect(blocked(65 * exit.side, exit.z + 2.64, plan.street)).toBe(false);
    for (const [i, f] of exit.flights.entries()) {
      const middle = (f.top + f.bottom) / 2;
      expect(blocked(49 * exit.side, f.z, middle)).toBe(false);
      expect(blocked(49 * exit.side, exit.z + (i % 2 ? .1 : -.1), middle)).toBe(true);
      expect(blocked((i % 2 ? 57.5 : 40.5) * exit.side, exit.z, f.top)).toBe(false);
      if (i) expect(blocked((i % 2 ? 58.9 : 39.1) * exit.side, exit.z, f.top)).toBe(true);
    }
    if (exit.flights.length) {
      expect(blocked(41.9 * exit.side, exit.z + 1.36)).toBe(true);
      expect(blocked(56.1 * exit.side, exit.z + 1.36, plan.street)).toBe(true);
      expect(blocked(56.1 * exit.side, exit.z - 1.36, plan.street)).toBe(false);
    }
  }
  world.dispose();
});

it('protects the closed ends and sides of stairwells while keeping both landings walkable', () => {
  const { plan, blocked, world } = setup();
  for (const { from, to, z, halfWidth } of plan.transfers) {
    expect(blocked(from, z, plan.lobby)).toBe(true);
    expect(blocked(from, z, plan.level)).toBe(false);
    expect(blocked(to, z, plan.lobby)).toBe(false);
    for (const side of [-1, 1]) {
      const rail = z + side * (halfWidth + .1);
      expect(blocked((from + to) / 2, rail, plan.lobby)).toBe(true);
      expect(blocked((from + to) / 2, rail, plan.level)).toBe(false);
    }
  }
  for (const { start, end, z } of plan.openings) {
    const entrance = start > 0 ? end : start, foot = start > 0 ? start : end;
    expect(blocked(foot, z, plan.level)).toBe(true);
    expect(blocked(foot, z, plan.floor)).toBe(false);
    expect(blocked(entrance, z, plan.level)).toBe(false);
  }
  world.dispose();
});

it('requires a valid gate crossing to descend from the paid area, including after leaving it', () => {
  const { plan, move, tick, transit, person, world, effects } = setup();
  const lift = plan.platformLifts[0];
  const approach = (dx: number, z: number, y = plan.lobby) => { move(dx, z, y); tick(.25); };
  const denied = () => {
    approach(lift.x, lift.z + lift.side * 1.8);
    expect(transit.call()).toBe(false);
    for (const gap of plan.openings) {
      const sign = Math.sign(gap.start);
      approach(sign * 33.05, gap.z, plan.level);
      expect(world.constrainWalker(person, person.x, person.z - sign * .08)).toBe(true);
    }
  };
  denied();
  approach(0, plan.gateZ + .6);
  expect(transit.gates.every(value => !value)).toBe(true);
  for (const z of [plan.securityZ - .5, plan.securityZ + .1, plan.gateZ - .8, plan.gateZ + .1]) approach(0, z);
  approach(lift.x, lift.z + lift.side * 1.8);
  expect(transit.choices).toEqual(['↓ 下行']);
  approach(0, plan.gateZ + .6);
  approach(0, plan.gateZ - .3);
  expect(effects).toEqual(['security', 'gate', 'gate']);
  denied();
  world.dispose();
});

it('shows passage only on the lane that finished opening', () => {
  const { scene, plan, person, move, tick, world } = setup();
  const lamp = (lane: number) => {
    world.update({ x: 0, z: 0 }, person);
    const strip = scene.getObjectByName('metro-station-1')!.getObjectByName('station-gate-' + lane)!.children[0].children[0] as Mesh;
    return (strip.material as MeshBasicMaterial).color.getHex();
  };
  move(0, plan.securityZ - .5, plan.lobby); tick();
  expect(lamp(2)).toBe(0xf5bc41);
  move(0, plan.securityZ + .1, plan.lobby); tick();
  move(0, plan.gateZ - .7, plan.lobby); tick(.06);
  expect(lamp(2)).toBe(0xf5bc41);
  tick(.15);
  expect(lamp(2)).toBe(0x36efbe);
  expect(lamp(1)).toBe(0xf5bc41);
  world.dispose();
});

it('guides passengers from the platform to the exit gates and back up to 2F', () => {
  const { plan, move, tick, transit, world } = setup();
  move(0, plan.openings[0].z, plan.floor);
  tick();
  expect(transit.hint).toContain('出站');
  move(34, plan.openings[0].z, plan.level);
  tick();
  expect(transit.hint).toContain('出闸');
  move(0, plan.gateZ + .5, plan.lobby);
  tick(.25);
  move(0, plan.gateZ - .5, plan.lobby);
  tick();
  expect(transit.hint).toContain('2F');
  world.dispose();
});

it.each(['surface', 'underground', 'viaduct'])('seals the back, base and ends of a %s platform and its ticket facilities', structure => {
  const { line, station, plan, blocked, world } = setup(structure, 102);
  const platform = line.platform(station);
  const back = platform.z - line.platformWidth(station) / 2;
  expect(blocked(14, platform.z, platform.y - 1)).toBe(true);
  expect(blocked(14, platform.z, platform.y)).toBe(false);
  for (const y of [platform.y - 1, platform.y, platform.y + 2]) expect(blocked(14, back, y)).toBe(true);
  for (const sign of [-1, 1]) expect(blocked(sign * (line.platformLength(station, world.train.length) / 2 - .22), platform.z, platform.y)).toBe(true);
  expect(blocked(33.9, plan.left + 2.5, plan.level)).toBe(true);
  expect(blocked(-33.9, plan.left + 2.5, plan.level)).toBe(true);
  expect(blocked(17, plan.gateZ, plan.lobby + 2.65)).toBe(true);
  world.dispose();
});

it('keeps only the ramp opening clear where a short platform ends', () => {
  const { station, line, blocked, world, move, person, tick } = setup('surface');
  const p = line.platform(station);
  for (const sign of [-1, 1]) {
    const dx = sign * (world.train.length / 2 - .22);
    const y = line.rampHeight(station.x + dx);
    expect(blocked(dx, p.z, y)).toBe(false);
    expect(blocked(dx, p.z + 1.94, p.y)).toBe(true);
    expect(blocked(dx, p.z, p.y)).toBe(true);
    const outer = sign * 30;
    move(outer, p.z + 1.52, line.rampHeight(station.x + outer));
    tick();
    expect(world.constrainWalker(person, person.x - .4)).toBe(true);
  }
  world.dispose();
});

it('shows footbridge directions only on the elevated crossing and its access stairs', () => {
  const { plan, transit, move, tick, world } = setup('surface');
  const far = plan.exits[2], front = plan.exits[0], mid = (far.z + front.z) / 2;
  expect(far.bridge).toBeGreaterThan(0);
  const hint = (d: number, z: number, height: number) => {
    move(far.side * d, z, plan.street + .04 + height);
    tick();
    return transit.hint;
  };
  const stair = (68 + far.crossing - 2) / 2;
  expect(hint(stair, far.z, far.bridge / 2)).toContain('过街天桥');
  expect(hint(stair, mid, far.bridge / 2)).not.toContain('过街天桥');
  expect(hint(far.crossing, mid, far.bridge)).toContain('过街天桥');
  expect(hint(far.crossing, mid, 0)).not.toContain('过街天桥');
  world.dispose();
});

it.each(['surface', 'underground', 'viaduct'])('walks from each rear %s exit to the road-side pavement above or below the tracks', structure => {
  const { line, station, plan, person, move, tick, world } = setup(structure);
  const surface = {
    sample(x: number, z: number, y?: number) { return { height: world.surface(x, z, y) ?? -100 }; },
    constrainWalker: world.constrainWalker.bind(world),
  };
  const walk = (dx: number, across: number) => {
    const target = railWorld(station.x + dx, across + line.centerZ(station.x + dx) - line.centerZ(station.x));
    for (let i = 0; i < 950; i++) {
      const along = person.z - target.z, right = target.x - person.x;
      if (Math.hypot(along, right) < .09) break;
      tick(1 / 60);
      person.update(1 / 60, { forward: along * 2, lateral: right * 2, run: true, sprint: false, jump: false }, surface);
      expect(person.y).toBeGreaterThan(200 + plan.street - .2);
    }
    expect(Math.hypot(person.x - target.x, person.z - target.z), [dx, across].join(',')).toBeLessThan(.12);
  };
  for (const exit of plan.exits.slice(2)) {
    const front = plan.exits.find(e => e.side === exit.side)!;
    move(exit.side * 63, exit.z, plan.street);
    walk(exit.side * exit.crossing, exit.z);
    walk(exit.side * exit.crossing, front.z);
    walk(exit.side * 66, front.z);
    walk(exit.side * 66, plan.path - 1.15);
    expect(person.y - 200).toBeCloseTo(plan.street, 1);
  }
  world.dispose();
});

it('keeps platform seats, bins and the road sign solid without narrowing the walking route', async () => {
  const { station, line, blocked, world, plan } = setup('surface', 102);
  const data = await readFile(new URL('../assets/metro/station-kit.glb', import.meta.url));
  world['stationKit'] = await MetroStationKit.parse(Uint8Array.from(data).buffer);
  const x = -line.platformLength(station, world.train.length) / 2 + 11;
  const p = line.platform(station);
  for (const dx of [x, x + 2.35]) {
    expect(blocked(dx, p.z - line.platformWidth(station) / 2 + .68, p.y)).toBe(true);
    expect(blocked(dx, p.z, p.y)).toBe(false);
  }
  expect(blocked(67.25, plan.exits[1].z + 1.5, plan.street)).toBe(true);
  expect(blocked(67.25, plan.exits[1].z, plan.street)).toBe(false);
  world.dispose();
});

it('keeps walkers out of occupied rolling stock on a curve and clear of the platform path', () => {
  const { station, person, world } = setup('surface');
  world.train.resetAt(station.x);
  const body = world.train.carTrack(0);
  const p = railWorld(body.x, body.z);
  person.reset(p.x, 200 + body.y + .5, p.z, 0);
  expect(world.constrainWalker(person, p.x)).toBe(true);
  expect(Math.hypot(person.x - p.x, person.z - p.z)).toBeGreaterThan(1.5);
  const platform = world.platform(station);
  expect(world.constrainWalker({ ...platform }, platform.x)).toBe(false);
  world.dispose();
});

it('guards the street-facing edge of each surface platform without blocking the train side', () => {
  const { line, station, person, move, tick, world } = setup('surface');
  for (const lane of line.platformLanesAt(station.id)) {
    const { z, y } = line.platform(station, lane);
    const edge = (lane ? 1 : -1) * (line.platformWidth(station) / 2 - .1);
    move(0, z + edge, y);
    tick();
    expect(world.constrainWalker(person, person.x - edge)).toBe(true);
    move(0, z - edge, y);
    tick();
    expect(world.constrainWalker(person, person.x + edge)).toBe(false);
  }
  world.dispose();
});

it('slides the doors only at the occupied landing and keeps the ticketing floor enclosed', () => {
  const { station, plan, person, transit, scene, world, tick, move } = setup();
  const lift = plan.lifts[0];
  for (const z of [plan.securityZ - .5, plan.securityZ + .1, plan.gateZ - .8, plan.gateZ + .1]) {
    move(0, z, plan.lobby);
    tick(.25);
  }
  move(lift.x, lift.z + 2, lift.top);
  tick();
  expect(transit.call()).toBe(true);
  for (let i = 0; i < 13; i++) tick();
  world.update({ x: 0, z: 0 }, person);
  const [upper, lower] = scene.getObjectByName('metro-station-' + station.id)!.getObjectsByProperty('name', 'station-lift-doors');
  expect(Math.abs(upper.children[0].position.x)).toBeGreaterThan(.75);
  expect(upper.children[0].scale.x).toBe(1);
  expect(Math.abs(lower.children[0].position.x)).toBeLessThan(.4);
  transit.reset();
  move(8, plan.left + .1, plan.level);
  tick();
  expect(world.constrainWalker(person, person.x + .1)).toBe(true);
  expect(railLocal(person.x, person.z).z).toBeGreaterThan(plan.left + .3);
  world.dispose();
});

it('routes foot traffic through security and an opening gate without replaying sounds at rest', () => {
  const { line, station, plan, person, transit, effects, move, tick, world } = setup();
  const level = plan.lobby;
  const walk = (dx: number, z: number) => {
    const previousX = person.x;
    move(dx, z, level);
    world.constrainWalker(person, previousX);
    tick();
    return railLocal(person.x, person.z).z - line.centerZ(station.x + dx) + line.centerZ(station.x);
  };
  move(13, plan.securityZ - .5, level);
  tick();
  expect(walk(13, plan.securityZ + .1)).toBeLessThan(plan.securityZ);
  for (let z = plan.securityZ - 1; z < plan.gateZ + 1.3; z += .1) expect(walk(0, z)).toBeCloseTo(z);
  for (let i = 0; i < 15; i++) tick();
  expect(effects).toEqual(['security', 'gate']);
  for (let z = plan.gateZ + 1.2; z >= plan.securityZ - 1; z -= .1) walk(0, z);
  expect(effects).toEqual(['security', 'gate', 'gate']);
  expect(transit.hint).toContain('2F');
  move(0, plan.left + 1, plan.lobby);
  tick();
  expect(transit.hint).toContain('2F');
  expect(transit.hint).toContain('出站');
  walk(0, plan.securityZ - .5);
  expect(transit.hint).toContain('安检');
  walk(0, plan.securityZ + .1);
  expect(effects).toEqual(['security', 'gate', 'gate', 'security']);
  transit.reset();
  move(0, plan.gateZ - .8, level);
  tick();
  expect(walk(0, plan.gateZ + .1)).toBeLessThan(plan.gateZ);
  world.dispose();
});
