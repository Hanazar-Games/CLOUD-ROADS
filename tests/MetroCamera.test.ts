import { expect, test } from 'vitest';
import { Euler, Object3D, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { exteriorBlend, MetroCameraControls, sideView } from '../src/metro/MetroCamera';
import { MetroLine } from '../src/metro/MetroLine';
import { cabPartitionDepth, DEFAULT_RAIL_FREIGHT, DEFAULT_RAIL_GEOMETRY, METRO_CABS } from '../src/metro/MetroConfig';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { MetroSession } from '../src/metro/MetroSession';
import { railLocal, RAIL_ROTATION } from '../src/metro/RailFrame';

test.each(['cab', 'passengers'])('keeps the %s eye and look direction inside the moving car frame', view => {
  const cab = view === 'cab', train = new MetroPhysics(), profile = METRO_CABS[train.model];
  const origin = { x: 8192, z: -4096 }, elevation = 540;
  const camera = new PerspectiveCamera(), viewControls = new MetroCameraControls();
  const session: MetroSession = Object.assign(Object.create(MetroSession.prototype), {
    subway: { train, cabProfile: profile, elevation, line: train.line, sheltered: () => false },
    origin, camera, view, viewControls, paused: true, hudTime: 0, pitchLoad: 0, rollLoad: 0, transfer: 0,
    freeDelta: new Vector3(), sound: { update() {} },
  });
  const car = new Object3D(), up = new Vector3(0, 1, 0);
  for (const direction of [1, -1] as const) {
    train.direction = direction;
    const index = cab ? train.drivingCabIndex : Math.floor((train.consist.cars - 1) / 2);
    const body = train.carFrame(index).body;
    const length = train.vehicleLengths[index];
    const aisle = Math.min(length * .27, length / 2 - cabPartitionDepth(train.model) - .75);
    const seat = new Vector3(cab ? -.22 * direction : .43, cab ? profile.eyeHeight : 2.4,
      direction * (cab ? profile.eyeDepth - length / 2 : aisle));
    for (const [grade, bank, derailSide] of [[-.33, 0, 0], [.4, .11, 0], [-.4, -.1, 1], [.2, .08, -1]]) {
      Object.assign(body, { heading: 1.18, pitch: Math.atan(grade), bank });
      train.derailed = derailSide !== 0; train.derailSide = derailSide;
      car.position.set(body.x, body.y, body.z + derailSide * 1.75);
      car.rotation.set(body.pitch, -body.heading, derailSide * .23 || bank, 'YXZ');
      car.updateMatrixWorld();
      for (const yaw of [0, 1.5, -2.6]) {
        viewControls.yaw = yaw;
        const { observer, interiorCar } = session.update(0);
        const point = railLocal(observer.x, observer.z);
        expect(interiorCar).toBe(index);
        expect(car.worldToLocal(new Vector3(point.x, observer.y - elevation, point.z)).distanceTo(seat)).toBeLessThan(1e-8);
        const expected = new Quaternion().setFromAxisAngle(up, RAIL_ROTATION).multiply(car.quaternion)
          .multiply(new Quaternion().setFromEuler(new Euler(cab ? -.17 : -.06, yaw + (direction < 0 ? Math.PI : 0), 0, 'YXZ')));
        expect(camera.quaternion.angleTo(expected)).toBeLessThan(1e-6);
      }
    }
  }
});

function exterior(train: MetroPhysics, view: 'side' | 'follow' | 'front' | 'top') {
  const elevation = 540, camera = new PerspectiveCamera(), viewControls = new MetroCameraControls();
  const session: MetroSession = Object.assign(Object.create(MetroSession.prototype), {
    subway: { train, elevation, line: train.line, sheltered: () => false },
    origin: { x: 8192, z: -4096 }, camera, view, viewControls, paused: true, hudTime: 0, transfer: 0,
    target: new Vector3(), freeDelta: new Vector3(), sound: { update() {} },
  });
  return () => {
    const { observer } = session.update(0);
    return { ...railLocal(observer.x, observer.z), y: observer.y - elevation };
  };
}

test.each(['surface', 'underground', 'viaduct'] as const)('frames the train below the %s station roof on both outer tracks', structure => {
  for (const tracks of [1, 4]) {
    const line = new MetroLine({ firstGap: 1600, secondGap: 1600, track: { ...DEFAULT_RAIL_GEOMETRY, tracks, structure } });
    const station = line.stationAt(14);
    for (const cars of [1, 3, 25]) {
      const train = new MetroPhysics(line, { carLength: 25, cars, doors: 4 });
      train.x = station.x;
      for (const direction of [1, -1] as const) {
        train.direction = direction;
        train.lane = direction > 0 ? 0 : tracks - 1;
        for (const view of ['side', 'top', 'follow', 'front'] as const) {
          const eye = exterior(train, view)();
          const rail = line.track(eye.x, train.route, train.lane);
          const across = (eye.z - rail.z) * (train.lane ? -1 : 1);
          const height = eye.y - rail.y;
          if (view === 'side') {
            const nose = train.trackAtOffset(direction * train.length / 2);
            expect(direction * (eye.x - nose.x)).toBeGreaterThan(1);
            expect(across).toBeGreaterThan(1.7);
          }
          if (view === 'top') {
            expect(height).toBeGreaterThan(4.5);
            expect(Math.abs(eye.x - train.trackAtOffset(direction * train.length / 2).x)).toBeLessThan(3);
          }
          expect(Math.abs(across)).toBeLessThan(2.35);
          expect(height).toBeLessThan(6);
          expect(height).toBeGreaterThan(1.8);
        }
      }
    }
  }
});

test.each(['side', 'top'] as const)('blends the %s view across a platform without sweeping down a long freight train', view => {
  const train = new MetroPhysics(undefined, undefined, { ...DEFAULT_RAIL_FREIGHT, wagons: 90 });
  const { line } = train, eye = exterior(train, view);
  const stop = line.stationAt(14);
  let previous: ReturnType<typeof eye> | undefined;
  let closest = Infinity, farthest = 0;
  for (let d = -560; d <= 560; d += 2) {
    train.x = stop.x + d - train.length / 2;
    const p = eye(), distance = view === 'side' ? Math.abs(p.z - line.centerZ(p.x)) : p.y - line.railY(p.x);
    closest = Math.min(closest, distance);
    farthest = Math.max(farthest, distance);
    if (previous) expect(Math.hypot(p.x - previous.x, p.y - previous.y, p.z - previous.z)).toBeLessThan(5);
    previous = p;
  }
  expect(closest).toBeLessThan(view === 'side' ? 2.35 : 6);
  expect(farthest).toBeGreaterThan(20);
});

test('does not pull an airport consist across to a mainline tunnel at the same mileage', () => {
  const train = new MetroPhysics(undefined, { carLength: 25, cars: 25, doors: 4 });
  train.route = 'airport';
  train.x = train.airportStop.x;
  for (const direction of [1, -1] as const) {
    train.direction = direction;
    const eye = exterior(train, direction > 0 ? 'follow' : 'front')();
    expect(train.line.railBore(eye.x)).toBeDefined();
    expect(Math.abs(eye.z - train.line.centerZ(eye.x, train.route))).toBeLessThan(3);
  }
});

test.each(['side', 'top', 'follow', 'front'] as const)('keeps %s continuous at portals, the airport roof and the terminal junction', view => {
  const line = new MetroLine({ firstGap: 1100, secondGap: 1100, track: { ...DEFAULT_RAIL_GEOMETRY, tracks: 4 } });
  const train = new MetroPhysics(line), eye = exterior(train, view);
  const half = train.length / 2;
  for (const direction of [1, -1] as const) {
    train.direction = direction;
    const offset = direction * (view === 'follow' ? -half - 13 : view === 'front' ? half + 14 : half);
    const cross = (at: number) => {
      let previous: ReturnType<typeof eye> | undefined;
      for (let d = -6; d <= 6; d += .25) {
        train.x = at + d;
        const p = eye();
        if (previous) expect(Math.hypot(p.x - previous.x, p.y - previous.y, p.z - previous.z), String(at)).toBeLessThan(.65);
        previous = p;
      }
    };
    train.route = 'main';
    train.lane = 0;
    cross(line.link.coveredEnd - offset);
    cross(line.openStart - offset);
    cross(line.stationX(1) - line.geometry.tunnelLength / 2 - offset);
    train.lane = 3;
    cross(line.openStart - offset);
    train.route = 'airport';
    train.lane = 0;
    for (const d of [26, 120]) cross(line.airport.platformEnd + d - offset);
    cross(line.airport.tunnelStart - offset);
  }
});

test('side camera sees the leading end from under the airport canopy and pulls back on departure', () => {
  const line = new MetroLine();
  for (const half of [7, 28, 749]) {
    const blend = (past: number) => exteriorBlend(line, line.airport.platformEnd + past, half * 2, true);
    const platform = sideView(half, 1, blend(-26));
    expect(platform.eye).toBeGreaterThan(half);
    expect(platform.focus).toBeLessThan(half);
    expect(platform.lateral).toBeLessThan(6);
    expect(platform.height).toBeLessThan(5);
    const open = sideView(half, 1, 1);
    expect(sideView(half, 1, blend(160))).toEqual(open);
    expect(sideView(half, 1, blend(45)).lateral).toBeGreaterThan(platform.lateral);
    expect(open.lateral).toBeGreaterThan(20);
    expect(sideView(half, -1, blend(-26)).eye).toBe(-platform.eye);
  }
});

test('looks through a full turn without the former cab yaw limit', () => {
  const controls = new MetroCameraControls();
  controls.rotate(400, 0);
  expect(controls.yaw).toBeCloseTo(-1.6);
  controls.rotate(2 * Math.PI / .004, 0);
  expect(controls.yaw).toBeCloseTo(-1.6);
  controls.rotate(0, 10000);
  expect(controls.pitch).toBeGreaterThan(-Math.PI / 2);
  controls.rotate(NaN, Infinity);
  expect(Number.isFinite(controls.yaw + controls.pitch)).toBe(true);
});

test('orbits the train and zooms while keeping the camera aimed at the target', () => {
  const controls = new MetroCameraControls(), camera = new PerspectiveCamera();
  const target = new Vector3(500, 3, -700), original = new Vector3(520, 11, -700);
  camera.position.copy(original);
  controls.rotate(300, -60);
  controls.zoomBy(400);
  controls.orbit(camera, target);
  expect(camera.position.distanceTo(original)).toBeGreaterThan(10);
  expect(camera.position.distanceTo(target)).toBeCloseTo(original.distanceTo(target) * controls.zoom);
  expect(camera.getWorldDirection(new Vector3()).dot(target.clone().sub(camera.position).normalize())).toBeCloseTo(1);
  controls.reset();
  camera.position.copy(original);
  controls.orbit(camera, target);
  expect(camera.position.distanceTo(original)).toBeLessThan(1e-8);
});

test('bounds camera zoom and rejects invalid scroll input', () => {
  const controls = new MetroCameraControls();
  controls.zoomBy(-1e8);
  expect(controls.zoom).toBeGreaterThanOrEqual(.35);
  controls.zoomBy(1e8);
  expect(controls.zoom).toBeLessThanOrEqual(3);
  const zoom = controls.zoom;
  controls.zoomBy(NaN);
  expect(controls.zoom).toBe(zoom);
  controls.reset();
  expect([controls.yaw, controls.pitch, controls.zoom]).toEqual([0, 0, 1]);
});
