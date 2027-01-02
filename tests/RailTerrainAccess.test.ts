import { expect, it } from 'vitest';
import { Scene } from 'three';
import { MetroWorld } from '../src/metro/MetroWorld';
import { DEFAULT_METRO_LAYOUT, DEFAULT_RAIL_GEOMETRY, readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { RAIL_ORIGIN, railPose, railWorld } from '../src/metro/RailFrame';
import { RailTunnelLand } from '../src/metro/RailTunnelLand';
import { WalkingPhysics } from '../src/walking/WalkingPhysics';
import { liftDestination, StationTransit } from '../src/metro/StationTransit';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';

it('defaults to sweeping rail curves and compact directional interchange ramps', () => {
  expect(DEFAULT_RAIL_GEOMETRY.radius).toBe(320);
  expect(DEFAULT_OPTIONS.rampRadius).toBe(200);
});

it.each([6, 8.4, 10])('joins buried stations under a ridge without false portals or gaps at depth %f', depth => {
  const track = readRailGeometry({ structure: 'buried', tracks: 6, mainOnly: true, depth });
  const line = new MetroLine({ firstGap: 1400, secondGap: 1400, track }, 0, DEFAULT_OPTIONS, 1, undefined, '', () => 63);
  const stop = line.stationX(12), half = line.geometry.tunnelLength / 2;
  for (let x = stop; x < line.stationX(13); x += 16) {
    expect(line.inTunnel(x)).toBe(true);
    expect(line.portalDistance(x)).toBeGreaterThan(50);
    expect(line.boreCeiling(x, line.centerZ(x))! - line.railY(x)).toBeGreaterThan(4.9);
  }
  const z = line.centerZ(stop + half);
  expect(line.boreCeiling(stop + half - .01, z)).toBeCloseTo(line.boreCeiling(stop + half + .01, z)!, 2);
  expect(line.roofSurface(stop + half - .01, z)).toBeCloseTo(line.roofSurface(stop + half + .01, z)!, 2);
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  try {
    world.update({ x: 0, z: 0 }, railPose(line.track(stop + 700)));
    const tunnels = scene.getObjectsByProperty('name', 'metro-tunnel').filter(g => g.position.x >= stop && g.position.x <= stop + 1400);
    expect(tunnels.length).toBeGreaterThan(2);
    for (const root of tunnels) {
      expect(root.getObjectByName('rail-bore-lining')).toBeDefined();
      expect(root.getObjectByName('rail-portal-markers')).toBeUndefined();
    }
  } finally { world.dispose(); }
});

it('preserves a sustained ridge with a separate walkable surface and clear bore', () => {
  const layout = { ...DEFAULT_METRO_LAYOUT, track: { ...DEFAULT_RAIL_GEOMETRY, mainOnly: true } };
  const ref = new MetroLine(layout), x = (ref.stationX(14) + ref.stationX(15)) / 2;
  const mountain = (half: number) => new MetroLine(layout, 0, DEFAULT_OPTIONS, 1, undefined, '', (_, z) =>
    Math.abs(RAIL_ORIGIN.z - z - x) < half ? 42 : 0);
  const line = mountain(245), land = new RailTunnelLand(line), z = line.centerZ(x);
  expect(line.inTunnel(x)).toBe(true);
  expect(line.railY(x)).toBeCloseTo(ref.railY(x));
  expect(line.boreCeiling(x, z)).toBeGreaterThan(line.railY(x) + 5);
  expect(land.surface(x, z)).toBeCloseTo(42, 0);
  expect(line.portalDistance(x)).toBeGreaterThan(170);
  expect(line.tunnelApproach(x - 300, 1)).toBeLessThan(110);
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  try {
    world.update({ x: 0, z: 0 }, railPose(line.track(x)));
    const root = scene.getObjectsByProperty('name', 'metro-tunnel').find(g => Math.abs(g.position.x - x) < 70);
    expect(root?.getObjectByName('rail-bore-lining')).toBeDefined();
    expect(root?.getObjectByName('rail-tunnel-land')).toBeDefined();
  } finally { world.dispose(); }
  expect(mountain(42).inTunnel(x)).toBe(false);
  expect(mountain(0).inTunnel(x)).toBe(false);
});

it('eases tall mountain portals without raising the street or creating a vertical cap', () => {
  const line = new MetroLine({ ...DEFAULT_METRO_LAYOUT, track: { ...DEFAULT_RAIL_GEOMETRY, mainOnly: true } },
    0, DEFAULT_OPTIONS, 1, undefined, '', () => 600);
  const land = new RailTunnelLand(line), [ridge] = line.mountainsIn(line.stationX(14), line.stationX(15));
  expect(ridge).toBeDefined();
  for (let x = ridge.start + 4; x < ridge.end; x += 4) {
    const z = line.centerZ(x);
    expect(land.surface(x, z)).toBeLessThan(line.railY(x) + 8 + Math.min(x - ridge.start, ridge.end - x) * 1.5);
    expect(land.surface(x, z - 58)).toBeUndefined();
  }
});

it('takes the street lift to B1 and back without granting access to the paid area', () => {
  const track = readRailGeometry({ structure: 'buried', tracks: 4 });
  const line = new MetroLine({ ...DEFAULT_METRO_LAYOUT, track }), station = line.stationAt(8), plan = line.hallPlan(station);
  const transit = new StationTransit(line, 0), person = new WalkingPhysics();
  const enter = (x: number, z: number, y: number) => {
    const p = railWorld(station.x + x, z + line.centerZ(station.x + x) - line.centerZ(station.x));
    person.reset(p.x, y, p.z, 0);
    transit.update(person, .05, () => {});
  };
  const ride = (destination: string, y: number) => {
    expect(transit.destination).toBeUndefined();
    expect(transit.call()).toBe(true);
    for (let i = 0; i < 400 && !transit.choosing; i++) transit.update(person, .05, () => {});
    expect(transit.choices).toEqual([destination]);
    expect(transit.activate(0)).toBe(true);
    for (let i = 0; i < 400 && transit.riding; i++) transit.update(person, .05, () => {});
    expect(transit.riding).toBe(false);
    expect(person.y).toBeCloseTo(y);
  };
  const rear = (plan.left + plan.right) / 2 + (plan.right - plan.left) / 4;
  enter(16, rear, plan.street + .04);
  expect(transit.constrain(person, person.x - 1.7, person.z)).toBe(true);
  enter(0, rear, plan.street + .04);
  expect(transit.constrain(person, person.x - .2, person.z)).toBe(false);
  const { streetLift, platformLifts } = plan;
  enter(streetLift.x, streetLift.z + 2.36, plan.street);
  ride('B1 大厅', plan.lobby);
  for (const lift of platformLifts) {
    enter(lift.x, lift.z + lift.side * 2.36, plan.lobby);
    expect(transit.call()).toBe(false);
  }
  enter(streetLift.x, streetLift.z + 2.36, plan.lobby);
  ride('1F 接待厅', plan.street);
});

it('keeps the entire buried station below its walkable plaza, with street access', () => {
  const track = readRailGeometry({ ...DEFAULT_RAIL_GEOMETRY, structure: 'buried' })!;
  expect(track).toBeDefined();
  const line = new MetroLine({ ...DEFAULT_METRO_LAYOUT, track });
  for (const id of [0, 3, 7, 12]) {
    const station = line.stationAt(id), plan = line.hallPlan(station);
    expect(plan.street - plan.lobby).toBeGreaterThan(5);
    expect(plan.floors.platform).toBe('B5');
    expect(liftDestination(plan.streetLift, plan.lobby)).toContain('B1');
    expect(plan.exits.every(e => e.flights.at(-1)?.bottom === plan.street)).toBe(true);
    const z = line.centerZ(station.x);
    expect(line.concourseSurface(station.x, z)).toBeCloseTo(plan.street, 1);
    expect(line.concourseSurface(station.x, z, plan.lobby + .5)).toBeCloseTo(plan.lobby);
    for (const dx of [-60, -45, 45, 60]) {
      const along = station.x + dx;
      expect(line.concourseSurface(along, line.centerZ(along))).toBeCloseTo(plan.street, 1);
      expect(line.roofSurface(along, line.centerZ(along))).toBeLessThan(plan.street - .08);
    }
    expect(line.railY(station.x - 24)).toBeCloseTo(line.railY(station.x + 24));
  }
});
