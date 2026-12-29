import { describe, expect, it } from 'vitest';
import { VehiclePhysics, type VehicleInput, type SurfaceSampler } from '../src/vehicle/VehiclePhysics';

const flat: SurfaceSampler = () => ({ height: 0, grip: 1 });
const idle: VehicleInput = { throttle: 0, steer: 0, handbrake: false };
const forward = { ...idle, throttle: 1 };
function run(car: VehiclePhysics, seconds: number, input = idle, surface = flat, fps = 60) {
  for (let i = 0; i < seconds * fps; i++) car.update(1 / fps, input, surface);
}
function create(surface = flat) { const car = new VehiclePhysics(); car.reset(0, 0, 0, surface); car.ignition = 'running'; return car; }

describe('VehiclePhysics', () => {
  it.each([0, .1, -.4])('settles the road train on grade %s independently of absolute elevation', grade => {
    const place = (height: number) => {
      const car = new VehiclePhysics('roadTrain');
      car.reset(0, 0, 0, (x, z) => ({ height: height - z * grade + x * .05, grip: 1 }));
      return car;
    };
    const low = place(0), high = place(5000);
    expect(high.pitch).toBeCloseTo(Math.atan(grade), 8);
    expect(high.roll).toBeCloseTo(low.roll, 8);
    expect(high.y - low.y).toBeCloseTo(5000, 8);
    expect(high.groundedWheelFraction).toBe(1);
    high.trailers.forEach((trailer, i) => expect(trailer.pitch).toBeCloseTo(low.trailers[i].pitch, 8));
  });

  it('adds grounded combustion engine braking after lift-off without braking airborne wheels', () => {
    const on = create(), off = create(); off.ignition = 'off';
    for (const car of [on, off]) { car.parked = false; car.speed = 15; car.transmission.mode = 'manual'; car.transmission.gear = 3; }
    run(on, 2); run(off, 2);
    expect(on.speed).toBeLessThan(off.speed - 0.3);
    for (const car of [on, off]) {
      car.y = 100; car.speed = 15; car.parked = false; car.wheels.forEach(w => w.grounded = false);
    }
    run(on, 0.1); run(off, 0.1);
    expect(on.speed).toBeCloseTo(off.speed, 8);
  });
  it('supports proportional service braking while preserving full keyboard and handbrake force', () => {
    const gentle = create(), hard = create();
    for (const car of [gentle, hard]) { car.speed = 20; car.parked = false; }
    run(gentle, 0.5, { ...idle, throttle: -0.25 }); run(hard, 0.5, { ...idle, throttle: -1 });
    expect(gentle.speed).toBeGreaterThan(hard.speed + 2);
    expect(gentle.speed).toBeLessThan(20);
  });
  it('preserves tangential contact velocity, dissipates sliding through grip and clears it on parking', () => {
    const dry = create(), wet = create();
    for (const car of [dry, wet]) {
      car.heading = 0.5; car.speed = 20; car.parked = false;
      const speed = car.motionSpeed;
      car.slideMotion(0, 0, -1, 0, 1 / 120, flat);
      expect(car.motionSpeed).toBeLessThan(speed);
      expect(Math.sin(car.heading) * car.speed + Math.cos(car.heading) * car.lateralSpeed).toBeCloseTo(0, 9);
      expect(car.lateralSpeed).toBeLessThan(-1);
      expect(car.impact).toBeGreaterThan(1); expect(car.scrape).toBeGreaterThan(1);
    }
    run(dry, 0.2); run(wet, 0.2, idle, () => ({ height: 0, grip: 0.3 }));
    expect(Math.abs(wet.lateralSpeed)).toBeGreaterThan(Math.abs(dry.lateralSpeed));
    wet.park(); expect(wet.motionSpeed).toBe(0); expect(wet.impact + wet.scrape).toBe(0);
  });

  it('resolves collisions at every fixed step independently of rendering rate', () => {
    const simulate = (fps: number) => {
      const car = create(); car.parked = false; car.speed = 60;
      let hits = 0;
      for (let i = 0; i < fps; i++) car.update(1 / fps, idle, flat, (body, x, z, dt) => {
        expect(dt).toBeCloseTo(1 / 120);
        expect(Math.hypot(body.x - x, body.z - z)).toBeLessThan(0.51);
        if (body.z < -2) { body.z = -2; body.speed = 0; hits++; return true; }
        return false;
      });
      expect(hits).toBe(1);
      expect(car.trip).toBeCloseTo(2, 6);
      return car;
    };
    const a = simulate(20), b = simulate(144);
    expect(a.z).toBe(b.z); expect(a.trip).toBe(b.trip);
  });

  it('progressively limits fast steering without losing low-speed manoeuvrability or self-centering', () => {
    const slow = create(), fast = create();
    slow.speed = 8; fast.speed = 36; slow.parked = fast.parked = false;
    run(slow, 0.6, { ...idle, steer: 1 }); run(fast, 0.6, { ...idle, steer: 1 });
    expect(slow.steering).toBeGreaterThan(0.35);
    expect(fast.steering).toBeLessThan(0.06);
    expect(fast.steering).toBeGreaterThan(0.005);
    const partial = create(); partial.speed = 36; partial.parked = false;
    run(partial, 0.6, { ...idle, steer: 0.2 });
    expect(partial.heading).toBeLessThan(fast.heading * 0.3);
    run(fast, 0.5); expect(fast.steering).toBe(0);
  });

  it('keeps rapid high-speed steering reversals independent of frame rate', () => {
    const a = create(), b = create();
    for (const car of [a, b]) { car.speed = 36; car.parked = false; }
    for (const steer of [1, -1, 0, 0.3]) {
      run(a, 1, { ...idle, steer }, flat, 30); run(b, 1, { ...idle, steer }, flat, 144);
    }
    for (const field of ['x', 'z', 'speed', 'heading', 'steering'] as const) expect(a[field]).toBeCloseTo(b[field], 8);
  });

  it('climbs and brakes on the maximum selectable 40% slope with all wheels supported', () => {
    const slope: SurfaceSampler = (_x, z) => ({ height: 400 - z * 0.4, grip: 1 });
    const car = create(slope);
    run(car, 8, forward, slope);
    expect(car.z).toBeLessThan(-30);
    expect(car.y).toBeGreaterThan(412);
    expect(car.pitch).toBeCloseTo(Math.atan(0.4), 1);
    for (const wheel of car.wheels) {
      expect(Number.isFinite(wheel.height)).toBe(true);
      expect(wheel.compression).toBeGreaterThan(0);
    }
    run(car, 4, { ...idle, handbrake: true }, slope);
    expect(car.speed).toBe(0);
    const stopped = car.z;
    run(car, 3, { ...idle, handbrake: true }, slope);
    expect(car.z).toBe(stopped);
  });

  it('accelerates, brakes without instantly reversing, then reverses at a limited speed', () => {
    const car = create();
    run(car, 4, forward);
    expect(car.speed).toBeGreaterThan(10);
    expect(car.z).toBeLessThan(-20);
    const speed = car.speed;
    run(car, 0.5, { ...idle, throttle: -1 });
    expect(car.speed).toBeGreaterThan(0);
    expect(car.speed).toBeLessThan(speed);
    run(car, 8, { ...idle, throttle: -1 });
    expect(car.speed).toBeLessThan(-1);
    expect(car.speed).toBeGreaterThanOrEqual(-8);
    run(car, 3, { ...idle, handbrake: true });
    expect(car.speed).toBe(0);
  });

  it('steers both directions and reverses steering when reversing', () => {
    const right = create(), left = create(), reverse = create();
    run(right, 3, { ...forward, steer: 1 });
    run(left, 3, { ...forward, steer: -1 });
    run(reverse, 3, { ...forward, throttle: -1, steer: 1 });
    expect(right.x).toBeGreaterThan(1);
    expect(left.x).toBeLessThan(-1);
    expect(right.heading).toBeCloseTo(-left.heading, 8);
    expect(reverse.heading).toBeLessThan(0);
  });

  it('uses fixed steps independent of rendering rate', () => {
    const a = create(), b = create();
    run(a, 5, { ...forward, steer: 0.2 }, flat, 30);
    run(b, 5, { ...forward, steer: 0.2 }, flat, 144);
    for (const field of ['x', 'y', 'z', 'speed', 'heading', 'pitch', 'roll'] as const) expect(a[field]).toBeCloseTo(b[field], 8);
  });

  it('rests on four independent contacts and damps a one-wheel bump', () => {
    const car = create(), height = car.y;
    const bump: SurfaceSampler = (x, z) => ({ height: x > 0 && z < 0 ? 0.15 : 0, grip: 1 });
    run(car, 0.3, idle, bump);
    expect(car.y).toBeGreaterThan(height);
    expect(car.pitch).toBeGreaterThan(0);
    expect(car.roll).toBeGreaterThan(0);
    expect(car.wheels[1].height).toBeCloseTo(0.49);
    expect(car.wheels[0].height).toBeCloseTo(0.34);
    run(car, 5);
    expect(car.y).toBeCloseTo(height, 3);
    expect(car.pitch).toBeCloseTo(0, 3);
    expect(car.roll).toBeCloseTo(0, 3);
  });

  it.each(['sedan', 'roadTrain'] as const)('keeps %s wheel contact while coasting down a uniform 40% grade', kind => {
    const slope: SurfaceSampler = (_, z) => ({ height: 3000 + .4 * z, grip: 1 });
    const car = new VehiclePhysics(kind);
    car.reset(0, 0, 0, slope); car.parked = false;
    let contact = 1;
    for (let frame = 0; frame < 480; frame++) {
      car.update(1 / 60, idle, slope);
      contact = Math.min(contact, car.groundedWheelFraction);
    }
    expect(car.speed).toBeGreaterThan(20);
    expect(contact).toBe(1);
  });

  it.each([-.2, .2, -.4, .4])('retains traction under acceleration and braking on a constant %s grade', grade => {
    const road: SurfaceSampler = (_, z) => ({ height: 500 - z * grade, grip: 1 });
    const car = new VehiclePhysics('supercar');
    car.reset(0, 0, 0, road); car.ignition = 'running';
    const brake = { ...idle, throttle: -1 };
    let minGrip = 1, peak = 0;
    for (let frame = 0; frame < 18 * 120; frame++) {
      if (frame === 15 * 120) peak = car.speed;
      car.update(1 / 120, frame < 15 * 120 ? forward : brake, road);
      minGrip = Math.min(minGrip, car.groundedWheelFraction);
    }
    expect(minGrip).toBe(1);
    expect(peak).toBeGreaterThan(10);
    expect(car.speed).toBeLessThan(peak - 5);
  });

  it('responds to suspension tuning and holds safely after reset on a slope', () => {
    const slope: SurfaceSampler = (x, z) => ({ height: x * 0.04 - z * 0.12, grip: 1 });
    const soft = create(), firm = create();
    soft.suspension = 1; firm.suspension = 5;
    const raised: SurfaceSampler = () => ({ height: 0.1, grip: 1 });
    run(soft, 0.15, idle, raised); run(firm, 0.15, idle, raised);
    expect(firm.y).toBeGreaterThan(soft.y);
    soft.reset(100, -200, 0, slope);
    const position = { x: soft.x, z: soft.z };
    run(soft, 5, idle, slope);
    expect(soft.x).toBe(position.x); expect(soft.z).toBe(position.z);
    expect(soft.pitch).toBeCloseTo(Math.atan(0.12), 2);
    expect(soft.roll).toBeCloseTo(Math.atan(0.04), 2);
    expect(soft.trip).toBe(0); expect(soft.speed).toBe(0);
  });

  it('limits traction on wet roads and stays finite over repeated rough contact changes', () => {
    const dry = create(), wet = create();
    run(dry, 4, forward); run(wet, 4, forward, () => ({ height: 0, grip: 0.5 }));
    expect(wet.speed).toBeLessThan(dry.speed);
    const rough: SurfaceSampler = (x, z) => ({ height: 0.2 * Math.sin(x * 2) + 0.25 * Math.sin(z * 0.7), grip: 0.5 });
    for (let i = 0; i < 60; i++) run(wet, 0.5, { throttle: i % 3 ? 1 : -1, steer: i % 2 ? 1 : -1, handbrake: i % 7 === 0 }, rough);
    for (const value of [wet.x, wet.y, wet.z, wet.pitch, wet.roll, wet.speed, ...wet.wheels.map(wheel => wheel.compression)]) expect(Number.isFinite(value)).toBe(true);
    expect(Math.abs(wet.pitch)).toBeLessThanOrEqual(0.55); expect(Math.abs(wet.roll)).toBeLessThanOrEqual(0.5);
  });
});
