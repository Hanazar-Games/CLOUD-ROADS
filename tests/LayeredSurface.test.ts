import { expect, it } from 'vitest';
import { VehiclePhysics } from '../src/vehicle/VehiclePhysics';
import { vehicleOffset } from '../src/vehicle/VehicleConfig';
import { DrivingSurface } from '../src/vehicle/DrivingSurface';
import { BridgeDetector } from '../src/bridge/BridgeDetector';
import { RoadSegment } from '../src/road/RoadSegment';
import { RoadSpine } from '../src/road/RoadSpine';
import { Garage } from '../src/garage/Garage';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';
import { type ServiceAccessPoint } from '../src/service/ServiceTerrain';
import { accessQuads, ribbonHeight } from '../src/road/SurfaceRibbon';
import { RoadCorridor } from '../src/road/RoadCorridor';

const point = (x: number, y: number, z: number): ServiceAccessPoint => ({ x, y, z, slopeX: 0, slopeZ: 0, halfWidth: 8 });

it('supports walking above a tunnel while keeping the underground road and ceiling separate', () => {
  const road = new RoadSpine('tunnel-layers', { sample: () => 100 });
  while (!road.update(0)) { /* build */ }
  const tunnels = [{ start: road.samples[0], end: road.samples.at(-1)!, samples: road.samples, openStart: true, openEnd: true }];
  const corridor = RoadCorridor.fromSamples(road.samples, [], DEFAULT_OPTIONS, tunnels);
  const surface = new DrivingSurface({ seed: 'tunnel-layers', options: DEFAULT_OPTIONS, road, tunnels, bridges: [], services: [],
    groundHeight: (x, z, ceiling = Infinity) => ceiling >= 200 ? 200 : corridor.height(x, z, 200) });
  const sample = road.samples[100], { x, y, z } = sample.position;
  expect(surface.sample(x, z, y + 0.5).height).toBeCloseTo(y);
  expect(surface.sample(x, z, 200.5).height).toBe(200);
  expect(surface.ceiling(x, z, 200)).toBe(Infinity);
  expect(surface.ceiling(x, z, y)).toBeCloseTo(y + 4.5);
  surface.level = 200; expect(surface.inTunnel(x, z)).toBe(false);
  surface.level = y; expect(surface.inTunnel(x, z)).toBe(true);
});

it('selects the deck above a garage instead of snapping down onto its roof', () => {
  const garage = new Garage('layers', { x: 1000, y: 100, z: 0 });
  const road = new RoadSpine('layers', { sample: () => 100 });
  while (!road.update(0)) { /* build */ }
  const ground = { pads: [], barriers: [], elevated: true, access: [
    { a: point(900, 100, 0), b: point(1100, 100, 0) },
    { a: point(900, 114, 0), b: point(1100, 114, 0) },
  ] };
  const surface = new DrivingSurface({ seed: 'layers', options: DEFAULT_OPTIONS, road, garage, services: [], bridges: [], tunnels: [],
    connections: [{ id: -2, sample: road.samples[0], start: 0, end: 100, ground }], groundHeight: () => 0 });
  expect(surface.sample(1000, 0, 114.5).height).toBeCloseTo(114.015);
  expect(surface.sample(1000, 0, 100.5).height).toBeCloseTo(100, 1);
  expect(surface.ceiling(1000, 0, 100)).toBeCloseTo(112.55);
});

it.each([.4, -.4])('keeps each trailer on the correct deck at grade %s', grade => {
  const road = new RoadSpine('layers', { sample: () => 0 });
  while (!road.update(0)) { /* build */ }
  const ramp = (z: number) => ({ ...point(1000, 200 + z * grade, z), slopeZ: grade });
  const ground = { pads: [], barriers: [], elevated: true, access: [{ a: ramp(-80), b: ramp(80) }] };
  const surface = new DrivingSurface({ seed: 'layers', options: DEFAULT_OPTIONS, road, bridges: [], services: [], tunnels: [],
    connections: [{ id: -2, sample: road.samples[0], start: 0, end: 100, ground }], groundHeight: (_x, z) => 195 + z * grade });
  const car = new VehiclePhysics('roadTrain');
  surface.level = 200;
  car.reset(1000, 0, 0, surface.sample);
  for (const trailer of car.trailers) expect(trailer.pitch).toBeCloseTo(-Math.atan(grade), 6);
  car.parked = false; car.speed = 6;
  for (let frame = 0; frame < 60; frame++) {
    surface.level = car.y - car.profile.radius - car.profile.rest;
    car.update(1 / 60, { throttle: 0, steer: 0, handbrake: false }, surface.sample);
  }
  for (const [i, trailer] of car.trailers.entries()) {
    for (const [j, wheel] of trailer.wheels.entries()) {
      const p = car.profile.trailers![i].wheels[j];
      const z = trailer.z + vehicleOffset(p.x, p.along, trailer.pitch, trailer.roll).z;
      expect(wheel.height - car.profile.radius).toBeCloseTo(200.015 + z * grade, 2);
    }
  }
});

it.each([.4, -.4])('keeps long wheelbases above the valley floor on grade %s', grade => {
  const terrain = { sample: (x: number, z: number) => 200 - z * grade - 2.7 + .28 * (x - 1000) };
  const road = new RoadSpine('layers', terrain);
  road.segments.push(new RoadSegment({ ...road.generator.start, position: { x: 1000, y: 200 - 48 * grade, z: 48 }, heading: 0, grade }, 0, grade));
  const bridges = new BridgeDetector(terrain).detect(road.samples);
  expect(bridges).toHaveLength(1);
  const corridor = RoadCorridor.fromSamples(road.samples, bridges);
  const surface = new DrivingSurface({ seed: 'layers', options: DEFAULT_OPTIONS, road, bridges, services: [], tunnels: [],
    groundHeight: (x, z) => corridor.height(x, z, terrain.sample(x, z), true) });
  for (const kind of ['crane', 'coach15'] as const) {
    const car = new VehiclePhysics(kind);
    surface.level = 200;
    car.reset(1000, 0, 0, surface.sample);
    expect(car.pitch, kind).toBeCloseTo(Math.atan(grade), 5);
    for (let i = 0; i < 60; i++) car.update(1 / 60, { throttle: 0, steer: 0, handbrake: false }, surface.sample);
    expect(car.groundedWheelFraction, kind).toBe(1);
    expect(car.looseWheelFraction, kind).toBe(0);
  }
});

it('places trailer wheels at their settled locations when spawning across a grade change', () => {
  const car = new VehiclePhysics('roadTrain');
  const road = (z: number) => 100 - .005 * z ** 2;
  car.reset(0, 0, 0, (_, z) => ({ height: road(z), grip: 1 }));
  for (const [i, trailer] of car.trailers.entries()) {
    for (const [j, wheel] of trailer.wheels.entries()) {
      const p = car.profile.trailers![i].wheels[j];
      const z = trailer.z + vehicleOffset(p.x, p.along, trailer.pitch, trailer.roll).z;
      expect(wheel.height - car.profile.radius).toBeGreaterThanOrEqual(road(z) - .001);
    }
  }
});

it('shares the entire miter joint between adjacent curved ramp segments', () => {
  const a = point(0, 100, 0), b = point(0, 101, -4), c = point(4, 102, -8);
  const [first, second] = accessQuads([{ a, b }, { a: b, b: c }]);
  expect(first.leftB).toEqual(second.leftA); expect(first.rightB).toEqual(second.rightA);
  for (let t = 0.05; t < 1; t += 0.05) {
    const x = first.leftB.x + (first.rightB.x - first.leftB.x) * t, z = first.leftB.z + (first.rightB.z - first.leftB.z) * t;
    expect(ribbonHeight(first, x, z)).toBeCloseTo(101); expect(ribbonHeight(second, x, z)).toBeCloseTo(101);
  }
});
