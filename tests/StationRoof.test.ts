import { Color, Group, Raycaster, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { airportRailTunnel } from '../src/metro/AirportRailTunnel';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine, TUNNEL_CEILING, TUNNEL_ROOF } from '../src/metro/MetroLine';
import { stationHall } from '../src/metro/StationHall';

function route(gap: number, stationExits = 4) {
  const track = readRailGeometry({ tracks: 4, mainOnly: true, structure: 'ground', separation: 10, stationExits });
  return new MetroLine({ firstGap: gap, secondGap: gap, track });
}

it.each(['metro', 'terminal'])('covers the four-level %s reception with a glazed roof above the B1 slab', stationStyle => {
  const track = readRailGeometry({ tracks: 8, structure: 'buried', stationStyle });
  const line = new MetroLine({ firstGap: 1400, secondGap: 1400, track }), station = line.stationAt(3);
  const plan = line.hallPlan(station), root = new Group();
  stationHall(root, line, station, () => undefined, 120);
  root.updateMatrixWorld(true);
  expect(line.geometry.stationStyle).toBe(stationStyle);
  expect(root.getObjectByName('rail-reception')).toBeDefined();
  const glazing = root.getObjectByName('rail-skylight')!;
  expect(glazing).toBeDefined();
  const center = (plan.left + plan.right) / 2;
  for (const { x, z } of plan.planters) {
    const across = z + line.centerZ(station.x + x) - line.centerZ(station.x);
    const ray = new Raycaster(new Vector3(x, plan.street + 2, across - 2), new Vector3(0, 0, 1));
    const distance = ray.intersectObject(root)[0]?.distance;
    expect(distance).toBeGreaterThan(1.5);
    expect(distance).toBeLessThan(2);
  }
  for (const x of [-21, 21]) {
    const z = center + .6 + line.centerZ(station.x + x) - line.centerZ(station.x);
    const ray = new Raycaster(new Vector3(x, plan.street + 1.65, z), new Vector3(0, 1, 0));
    const first = ray.intersectObject(root)[0];
    expect(first.object).toBe(glazing);
    expect(first.distance).toBeGreaterThan(stationStyle === 'terminal' ? 8 : 3.5);
    expect(line.stationCeiling(station.x + x, z, first.point.y - .15)).toBeDefined();
    expect(line.stationCeiling(station.x + x, z, first.point.y + .5)).toBeUndefined();
    expect(line.stationCeiling(station.x + x, z, plan.lobby + 1.65)).toBeCloseTo(plan.lobby + 4.85);
  }
});

it('keeps the lightbox trim tight against the station name on a skewed facade', () => {
  const track = readRailGeometry({ structure: 'buried' });
  const line = new MetroLine({ firstGap: 1400, secondGap: 1400, track }), root = new Group();
  line.platformBend = () => x => x * .36;
  stationHall(root, line, line.stationAt(3), () => undefined, 120);
  root.updateMatrixWorld(true);
  const entrance = root.getObjectByName('rail-reception')!;
  for (const side of [-1, 1]) {
    const origin = entrance.localToWorld(new Vector3(side * 7.84, .64, -1));
    const ray = new Raycaster(origin, new Vector3(0, 0, 1).applyQuaternion(entrance.quaternion));
    expect(ray.intersectObject(root)[0].distance).toBeCloseTo(.75, 2);
  }
});

it('glazes the middle of each exit canopy and keeps a solid roof over its sides', () => {
  const line = route(1400), station = line.stationAt(3), plan = line.hallPlan(station);
  const hall = new Group();
  stationHall(hall, line, station, () => undefined, 120);
  hall.updateMatrixWorld(true);
  const ray = new Raycaster(new Vector3(), new Vector3(0, 1, 0));
  for (const exit of plan.exits) {
    const x = exit.side * 45.25, z = exit.z + line.centerZ(station.x + x) - line.centerZ(station.x);
    for (const dz of [.43, -1.84]) {
      ray.ray.origin.set(x, plan.exitHigh + 2.1, z + dz);
      const hit = ray.intersectObject(hall)[0];
      expect(hit.object).toMatchObject({ material: { transparent: Math.abs(dz) < 1 } });
      expect(hit.point.y).toBeCloseTo(line.stationCeiling(station.x + x, z + dz, ray.ray.origin.y)!, 2);
    }
    ray.ray.origin.set(exit.side * 46.5, plan.exitHigh + 2.1, exit.z + line.centerZ(station.x + exit.side * 46.5) - line.centerZ(station.x));
    expect(ray.intersectObject(hall)[0].object).toMatchObject({ material: { transparent: false } });
  }
});

it('matches both sides of the curved airport deck taper, including a chunk with no station center', () => {
  const line = route(1385);
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, 1);
  for (const [start, end] of [[4844, 5612], [5025, 5041]]) {
    const tunnel = airportRailTunnel(line, start, end)!;
    tunnel.updateMatrixWorld();
    const check = (x: number, z: number) => {
      ray.ray.origin.set(x, 1, z);
      const top = ray.intersectObject(tunnel)[0]?.point.y;
      const y = line.roofSurface(x, z);
      if (y === undefined) expect(top).toBeUndefined();
      else expect(top).toBeCloseTo(y, 4);
    };
    check(5036, 248);
    check(5031, 238);
    for (let x = 5025.2; x < 5036; x += .41) {
      const { deck } = line.airportTunnelSection(x);
      check(x, deck - .003);
      check(x, deck + .003);
    }
  }
});

it.each([
  [1356, 4972, 253, .3],
  [1356, 4972, 254.5, .3],
  [1356, 4986, 253, .3],
  [1385, 5063.8, 241.6, TUNNEL_ROOF],
  [1800, 6313, 219.9, TUNNEL_ROOF],
])('matches the exposed roof outside exit C at %i m station spacing, x=%f z=%f', (gap, x, z, y) => {
  const line = route(gap);
  expect(line.concourseSurface(x, z)).toBeUndefined();
  expect(line.roofSurface(x, z)).toBe(y);
  const ray = new Raycaster(new Vector3(x, 1, z), new Vector3(0, -1, 0), 0, 1);
  for (const start of [x - 30, x - .25]) {
    const tunnel = airportRailTunnel(line, start, x + 30)!;
    tunnel.updateMatrixWorld();
    expect(ray.intersectObject(tunnel)[0]?.point.y).toBeCloseTo(y, 4);
  }
});

it.each([3, 4])('recesses only the occupied airport roof passages across chunk seams with %i exits', stationExits => {
  const line = route(1400, stationExits);
  const station = line.stationAt(3), plan = line.hallPlan(station), hall = new Group();
  stationHall(hall, line, station, () => undefined, 197.6);
  hall.position.x = station.x;
  hall.updateMatrixWorld();
  const pieces = [[-75, -50], [-50, 50], [50, 75]].map(([a, b]) => airportRailTunnel(line, station.x + a, station.x + b)!);
  for (const piece of pieces) piece.updateMatrixWorld();
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, 1);
  for (const side of [-1, 1]) {
    const active = side < 0 || stationExits === 4;
    for (const d of [39, 40, 50, 61, 66, 68, 70]) {
      const x = station.x + side * d, z = plan.exits[2].z + line.centerZ(x) - line.centerZ(station.x);
      for (const offset of [-4, -2.3, 0, 2.3, 4]) {
        const passage = active && d <= 68 && Math.abs(offset) < 3;
        ray.ray.origin.set(x, 1, z + offset);
        const roof = ray.intersectObjects(pieces)[0].point.y;
        expect(roof).toBeCloseTo(passage ? plan.street : TUNNEL_ROOF, 4);
        expect(line.roofSurface(x, z + offset)).toBeCloseTo(roof, 4);
        expect(line.boreCeiling(x, z + offset)).toBe(TUNNEL_CEILING);
        if (!passage) continue;
        if (d < 56) {
          const exit = plan.exits[side < 0 ? 2 : 3];
          const across = z - 1.94;
          const y = line.concourseSurface(x, across)!;
          ray.ray.origin.set(x, y + .5, across);
          expect(Math.abs(ray.intersectObject(hall)[0].point.y - y)).toBeLessThan(.18);
          expect(exit.flights).toHaveLength(1);
        } else {
          const floor = ray.intersectObject(hall)[0];
          expect(floor.point.y).toBeGreaterThan(roof);
          if (!offset && d < 68) {
            if (d < 65) ray.ray.origin.z -= 1.35;
            expect(ray.intersectObject(hall)[0].object).toMatchObject({ material: { color: new Color(0xf5bc41) } });
          }
        }
      }
    }
  }
});
