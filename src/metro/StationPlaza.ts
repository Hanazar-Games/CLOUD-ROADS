import type { MetroLine } from './MetroLine';
import { RAMP_EXTENT, stationRamp } from './StationRamp';
import { railLocal } from './RailFrame';

type Rect = { x: number; z: number; w: number; d: number };
const HALF_WIDTH = 37;
export const DEEP_GARAGE_HALF = 64;

export function stationPlaza(left: number, right: number, street: number, lobby: number, floor: number, waiting?: number) {
  const y = Math.max(street, lobby);
  const deep = waiting !== undefined;
  // Spread the two parking rows end to end to keep the paid stairwells outside the garage.
  const garage = { half: deep ? DEEP_GARAGE_HALF : HALF_WIDTH, front: left - 12,
    back: deep ? left + 13.6 : Math.min(right - 2, left + 42), clearance: 3.48, deep };
  const plaza = { y, half: HALF_WIDTH, elevated: y > street, front: garage.front, door: 24, curb: left - 3.5,
    barriers: y > street ? parkingWalls({ ...garage, back: left }) : [],
    seats: [-30, -12, 12, 30].map(x => ({ x, z: left - 1.06, w: 4.3, d: .74 })),
    taxis: [-18, 18].map(x => ({ x, z: left - 5.12, w: 4.65, d: 1.86 })) };
  const first = deep ? waiting - 4.6 : Math.min(floor - 6, street - 4.6);
  const guide = { x: 0, z: left - 1.03, w: 4.4, d: .19 };
  const parking = [first, first - 4.2].map((y, i) => {
    const rows = deep ? [garage.back - 3.4, garage.back - 3.4] : [left + 5, garage.back - 5];
    const slots = rows.flatMap((z, row) => Array.from({ length: 20 }, (_, j) => ({
      x: (j - 9.5) * 3 + (deep ? (row ? 31 : -31) : 0), z, w: 1.86, d: 4.65, occupied: (j + i * 2 + row) % 4 === 1,
      code: (row ? 'B' : 'A') + String(20 - j).padStart(2, '0'),
    })));
    const columns = deep ? [-54, -42, -36, -12, 12, 36, 42, 54].map(x => ({ x, z: left + 1, w: .65, d: .65 }))
      : [-30, -15, 0, 15, 30].flatMap(x => rows.map(z => ({ x, z: z + (z === rows[0] ? 3.6 : -3.6), w: .65, d: .65 })));
    const code = 'B' + (i + (deep ? 3 : 1));
    return { y, code, name: '车库 ' + code, slots, columns, obstacles: [guide, ...columns, ...slots.filter(s => s.occupied)] };
  });
  const ramp = stationRamp(garage.front, street, first, parking[1].y);
  const walls = parkingWalls(garage, ramp);
  const carLift = { x: 30, z: left - 5.84, w: 7.6, d: 4.5 };
  const carStops = [y, y > street ? street : undefined, ...parking.map(p => p.y)];
  return { plaza, garage, guide, ramp, parking, carLift, walls, carStops };
}

export type PlazaPlan = ReturnType<typeof stationPlaza>;

export function plazaPosition(line: MetroLine, worldX: number, worldZ: number, margin = 0) {
  const { x, z } = railLocal(worldX, worldZ);
  if (x < line.openStart) return;
  const id = line.nearestStationId(x), center = line.stationX(id), dx = x - center;
  if (Math.abs(dx) > DEEP_GARAGE_HALF + margin) return;
  const across = z - line.centerZ(x) + line.centerZ(center);
  const plan = line.hallPlan(line.stationAt(id));
  if (dx < -Math.max(RAMP_EXTENT, plan.garage.half) - margin || dx > plan.garage.half + margin) return;
  if (across >= plan.ramp.z - plan.ramp.outer - margin && across <= plan.garage.back + margin)
    return { dx, across, plan };
}

export function parkingFloor(plan: PlazaPlan, dx: number, across: number, ceiling: number, margin = 0) {
  const { garage } = plan;
  if (Math.abs(dx) > garage.half + margin || across < garage.front - margin || across > garage.back + margin) return;
  return plan.parking.find(p => ceiling >= p.y - .02 && ceiling < p.y + garage.clearance + .4);
}

function parkingWalls({ half, front, back }: { half: number; front: number; back: number }, ramp?: { x: number; half: number }): Rect[] {
  const walls = [-1, 1].map(side => ({ x: side * half, z: (front + back) / 2, w: .24, d: back - front }));
  if (ramp) {
    walls.push({ x: 0, z: back, w: 2 * half, d: .24 });
    for (const side of [-1, 1]) {
      const end = ramp.x + side * ramp.half;
      walls.push({ x: (end + side * half) / 2, z: front, w: half - side * end, d: .24 });
    }
  } else walls.push({ x: 0, z: front, w: 2 * half, d: .24 });
  return walls;
}
