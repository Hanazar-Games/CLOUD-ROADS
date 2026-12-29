import { expect, it } from 'vitest';
import { Scene } from 'three';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { railLocal, railWorld } from '../src/metro/RailFrame';
import { WalkingPhysics } from '../src/walking/WalkingPhysics';

function setup(structure = 'underground') {
  const line = new MetroLine({ firstGap: 1400, secondGap: 1400, track: readRailGeometry({ structure, bridgeHeight: 12 }) });
  const station = line.stationAt(1), plan = line.hallPlan(station);
  const scene = new Scene(), world = new MetroWorld(scene, 200, line), transit = world.transit;
  const person = new WalkingPhysics(), effects: string[] = [];
  const move = (dx: number, across: number, y: number) => {
    const x = station.x + dx;
    const point = railWorld(x, across + line.centerZ(x) - line.centerZ(station.x));
    person.reset(point.x, 200 + y + plan.rise(dx), point.z, 0);
  };
  const tick = (dt = .05) => transit.update(person, dt, event => effects.push(event));
  const blocked = (dx: number, across: number, y = plan.lobby) => {
    move(dx, across, y);
    tick();
    return world.constrainWalker(person, person.x);
  };
  return { scene, line, station, plan, person, transit, effects, move, tick, world, blocked };
}

it('calls, boards and rides separate public and paid lifts in both directions', () => {
  const { scene, station, plan, person, transit, effects, move, tick, world } = setup();
  expect(plan.lifts).toHaveLength(plan.openings.length / 2 + 1);
  for (const [index, lift] of plan.lifts.entries()) for (const from of [lift.top, lift.bottom]) {
    const to = from === lift.top ? lift.bottom : lift.top;
    move(lift.x, lift.z + lift.side * 1.8, from);
    person.heading = -lift.side * Math.PI / 2;
    tick();
    expect(transit.call()).toBe(true);
    expect(transit.call()).toBe(false);
    let midway = false;
    for (let i = 0; i < 260 && transit.riding; i++) {
      tick();
      const y = person.y - 200 - plan.rise(lift.x);
      if (y > lift.bottom + 1 && y < lift.top - 1) {
        expect(railLocal(person.x, person.z).x).toBeCloseTo(station.x + lift.x);
        world.update({ x: 0, z: 0 }, person);
        const cab = scene.getObjectByName('metro-station-1')!.getObjectByName('station-cab-' + index)!;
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
    expect(person.y).toBeCloseTo(200 + to + plan.rise(lift.x));
    expect(world.surface(person.x, person.z, person.y + .3)).toBeCloseTo(person.y, 1);
  }
  expect(effects.filter(e => e === 'lift').length).toBeGreaterThanOrEqual(2 * plan.lifts.length);
  world.dispose();
});

it.each(['surface', 'viaduct'])('takes a street lift straight to the protected 3F entrance at a %s station', structure => {
  const { plan, person, transit, effects, move, tick, world, blocked } = setup(structure);
  const lift = plan.streetLift!;
  expect(lift).toMatchObject({ bottom: plan.street, top: plan.lobby });
  move(lift.x, lift.z - 2.36, plan.street);
  for (const y of [plan.lobby, plan.street]) {
    tick();
    expect(transit.destination).toContain(y === plan.lobby ? '3F' : '街面');
    expect(transit.call()).toBe(true);
    for (let i = 0; i < 650 && transit.riding; i++) tick();
    expect(transit.riding).toBe(false);
    expect(person.y).toBeCloseTo(200 + y + plan.rise(lift.x));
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
  expect(transit.hint).toContain('3F');
  expect(blocked(39.1, plan.exits[1].z, plan.level)).toBe(true);
  expect(railLocal(person.x, person.z).x - transit.station!.x).toBeGreaterThan(39);
  world.dispose();
});

it('keeps only the underground street entrance and configured 3F side exits open', () => {
  const { plan, blocked, world } = setup();
  expect(blocked(0, plan.left)).toBe(false);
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

it('guides passengers from the platform to the exit gates and back up to 3F', () => {
  const { plan, move, tick, transit, world } = setup();
  move(0, plan.openings[0].z, plan.floor);
  tick();
  expect(transit.hint).toContain('出站');
  move(34, plan.openings[0].z, plan.level);
  tick();
  expect(transit.hint).toContain('出闸');
  move(0, plan.gateZ + .5, plan.level);
  tick(.25);
  move(0, plan.gateZ - .5, plan.level);
  tick();
  expect(transit.hint).toContain('3F');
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
  move(8, plan.left + .1, lift.bottom);
  tick();
  expect(world.constrainWalker(person, person.x + .1)).toBe(true);
  expect(railLocal(person.x, person.z).z).toBeGreaterThan(plan.left + .3);
  world.dispose();
});

it('routes foot traffic through security and an opening gate without replaying sounds at rest', () => {
  const { line, station, plan, person, transit, effects, move, tick, world } = setup();
  const level = line.hallY(station.x);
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
  expect(transit.hint).toContain('3F');
  move(0, plan.left + 1, plan.lobby);
  tick();
  expect(transit.hint).toContain('3F');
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
