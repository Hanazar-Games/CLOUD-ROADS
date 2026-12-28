import { expect, it } from 'vitest';
import { Scene } from 'three';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { railLocal, railWorld } from '../src/metro/RailFrame';
import { WalkingPhysics } from '../src/walking/WalkingPhysics';

function setup() {
  const line = new MetroLine(), station = line.stationAt(1), plan = line.hallPlan(station);
  const scene = new Scene(), world = new MetroWorld(scene, 200, line), transit = world.transit;
  const person = new WalkingPhysics(), effects: string[] = [];
  const move = (dx: number, across: number, y: number) => {
    const x = station.x + dx;
    const point = railWorld(x, across + line.centerZ(x) - line.centerZ(station.x));
    person.reset(point.x, 200 + y + plan.rise(dx), point.z, 0);
  };
  const tick = (dt = .05) => transit.update(person, dt, event => effects.push(event));
  return { scene, line, station, plan, person, transit, effects, move, tick, world };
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
  transit.reset();
  move(0, plan.gateZ - .8, level);
  tick();
  expect(walk(0, plan.gateZ + .1)).toBeLessThan(plan.gateZ);
  world.dispose();
});
