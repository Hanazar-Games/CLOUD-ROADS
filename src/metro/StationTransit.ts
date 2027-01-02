import type { WalkingPhysics } from '../walking/WalkingPhysics';
import type { MetroLine, MetroStation } from './MetroLine';
import { constrainRamp, RAMP_EXTENT } from './StationRamp';
import { parkingFloor } from './StationPlaza';
import { railLocal, railWorld } from './RailFrame';

export type StationEffect = 'security' | 'gate' | 'lift' | 'liftOpen' | 'liftClose' | 'liftStart';
export const GATE_OPEN = .75;
export const GATE_LANES = [-3.36, -1.68, 0, 1.68, 3.36];
type Hall = ReturnType<MetroLine['hallPlan']>;
type Landing = { index: number; from: number; levels: number[]; directions: number[] };
type Lift = Hall['lifts'][number];

export function liftDoorSide(lift: Lift, y: number) {
  if (lift.kind === 'parking' && y === lift.ticket && (lift.ticket !== lift.top || lift.x > 0)) return 1;
  return lift.kind === 'street' && y === lift.top ? 1 : lift.side;
}

export function liftLevels(lift: Lift) {
  if (lift.kind === 'parking' && lift.ticket !== lift.top) return [lift.top, lift.ticket, lift.middle, lift.bottom];
  return lift.kind === 'street' ? [lift.top, lift.bottom].sort((a, b) => b - a) : [lift.top, lift.middle, lift.bottom];
}

export function liftDirections(levels: number[], from: number) {
  return [1, -1].filter(direction => levels.some(y => (y - from) * direction > 0));
}

export function liftDestination(lift: Lift, to: number) {
  if (lift.kind === 'parking') {
    if (to === lift.ticket && liftDoorSide(lift, to) === 1) return '车站 ' + lift.floors.lobby + ' 售票口';
    return to === lift.top ? '站前广场' : lift.parking[to === lift.middle ? 0 : 1].name;
  }
  if (to === lift.top) return lift.floors.lobby + ' 大厅';
  if (lift.kind === 'street') return lift.floors.reception ? '1F 接待厅' : '街面';
  return to === lift.middle ? lift.floors.waiting + ' 候车厅' : lift.floors.platform + ' 站台';
}

const smooth = (t: number) => t * t * (3 - 2 * t);

export class StationTransit {
  station?: MetroStation;
  private plan?: Hall;
  private previous = NaN;
  private screened = false;
  private paid = false;
  private exiting = false;
  readonly gates = GATE_LANES.map(() => 0);
  readonly cars: { y: number; open: number }[] = [];
  private landing?: Landing;
  waiting = 0;
  private ride?: Landing & { direction: number; to?: number; phase: number; elapsed: number; initial: number; x: number; z: number };
  get riding() { return !!this.ride; }
  get choosing() { return this.ride?.phase === 3 && this.ride.to === undefined; }
  get destination() {
    const ride = this.ride;
    if (ride?.to !== undefined) return liftDestination(this.plan!.lifts[ride.index], ride.to);
  }
  get choices() {
    if (this.choosing) return this.ride!.levels.map(y => liftDestination(this.plan!.lifts[this.ride!.index], y));
    return this.landing?.directions.map(d => d > 0 ? '↑ 上行' : '↓ 下行') ?? [];
  }
  hint = '';

  constructor(private readonly line: MetroLine, private readonly elevation: number) {}

  reset() {
    this.station = this.plan = this.ride = this.landing = undefined;
    this.waiting = 0;
    this.screened = this.paid = this.exiting = false;
    this.previous = NaN;
    this.cars.length = 0;
    this.gates.fill(0);
    this.hint = '';
  }

  buttonPressed(index: number, from: number, direction: number) {
    return this.ride?.index === index && this.ride.from === from && this.ride.direction === direction && this.ride.phase < 3;
  }

  liftLight(index: number, floor: number) {
    const ride = this.ride;
    if (ride?.index === index) {
      if (ride.phase === 0 || ride.phase === 4) return (ride.phase === 0 ? ride.from : ride.to) === floor ? 'requested' : 'off';
      if (ride.phase === 3 && ride.to === floor) return 'requested';
    }
    return Math.abs(this.cars[index].y - floor) < .02 ? 'here' : 'off';
  }

  pressButton({ index, from, direction, to }: { index: number; from?: number; direction?: number; to?: number }) {
    if (to !== undefined) return this.ride?.index === index && this.selectFloor(to);
    const landing = this.landing;
    if (!landing || landing.index !== index || landing.from !== from || !landing.directions.includes(direction!)) return false;
    return this.call(landing.directions[1] === direction);
  }

  activate(index: number) {
    if (this.choosing) return this.selectFloor(index === Math.max(2, this.ride!.levels.length) ? this.ride!.from : this.ride!.levels[index]);
    return index < 2 && this.call(index === 1);
  }

  call(alternate = false) {
    const landing = this.landing, direction = landing?.directions[alternate ? 1 : 0];
    if (!landing || !direction || this.ride) return false;
    const { from, index } = landing;
    const levels = landing.levels.filter(y => y !== from).sort((a, b) => {
      const priority = (y: number) => (y - from) * direction > 0 ? Math.abs(y - from) : Infinity;
      return priority(a) - priority(b);
    });
    this.ride = { ...landing, direction, levels, phase: 0, elapsed: 0, initial: this.cars[index].y, x: NaN, z: NaN };
    this.landing = undefined;
    return true;
  }

  selectFloor(to: number) {
    const ride = this.ride;
    if (!ride || !this.choosing || to !== ride.from && !ride.levels.includes(to)) return false;
    ride.to = to;
    if (to === ride.from) ride.phase = 6;
    return true;
  }

  constrain(body: { x: number; y: number; z: number }, previousX: number, previousZ = body.z) {
    if (!this.station || !this.plan || this.ride) return false;
    const { x, z } = railLocal(body.x, body.z), dx = x - this.station.x;
    const distance = Math.abs(dx);
    const plan = this.plan, height = body.y - this.elevation;
    const across = z - this.line.centerZ(x) + this.line.centerZ(this.station.x);
    const solid = (cx: number, cz: number, width: number, depth: number, lateral = across) => {
      const a = dx - cx, b = lateral - cz;
      const along = width / 2 + .31 - Math.abs(a), side = depth / 2 + .31 - Math.abs(b);
      if (along <= 0 || side <= 0) return false;
      if (along < side) body.z += a - (Math.sign(a + body.z - previousZ) || 1) * (width / 2 + .31);
      else body.x += (Math.sign(b + previousX - body.x) || 1) * (depth / 2 + .31) - b;
      return true;
    };
    const point = { x: dx, z: across };
    if (constrainRamp(plan.ramp, point, height, .42)) {
      body.x += point.z - across;
      body.z -= point.x - dx;
      return true;
    }
    const parking = parkingFloor(plan, dx, across, height, .5);
    if (parking) {
      for (const rect of plan.walls) if (solid(rect.x, rect.z, rect.w, rect.d)) return true;
      for (const rect of parking.obstacles) if (solid(rect.x, rect.z, rect.w, rect.d)) return true;
      return plan.parkingLifts.some(lift => solid(lift.x, lift.z, 2.08, 1.98));
    }
    const atPlaza = Math.abs(height - plan.plaza.y) < 2.5;
    if (plan.plaza.elevated && Math.abs(height - plan.street) < 1.2) {
      for (const x of [9, 27]) if (solid(dx < 0 ? -x : x, plan.left - .75, .85, .95)) return true;
    }
    if (atPlaza) {
      if (plan.plaza.elevated)
        for (const p of plan.canopyPosts) if (p.x > 3 && solid(dx < 0 ? -p.x : p.x, p.z, .24, .24)) return true;
      for (const seat of plan.plaza.seats) if (solid(seat.x, seat.z, seat.w, seat.d)) return true;
      for (const car of plan.plaza.taxis) if (solid(car.x, car.z, car.w, car.d)) return true;
      for (const rect of plan.plaza.barriers) if (solid(rect.x, rect.z, rect.w, rect.d)) return true;
    }
    if (distance > 64) {
      const near = plan.exits[dx < 0 ? 0 : 1], far = plan.exits[dx < 0 ? 2 : 3];
      if (Math.abs(height - plan.street) < 2) {
        if (solid(near.side * 67.25, near.z + 1.5, .13, .13)) return true;
        if (far) for (const edge of [-2.46, 2.46]) if (solid(far.side * 67.5, far.z + edge, .2, .2)) return true;
      }
      if (!far || far.crossing <= 70 || distance < 68 || distance > far.crossing + 2.4) return false;
      const mid = (near.z + far.z) / 2;
      const crossing = far.side * far.crossing, span = far.z - near.z;
      const t = Math.min(1, (distance - 68) / (far.crossing - 70));
      for (const z of [near.z, far.z]) {
        if (far.bridge && height < plan.street + far.bridge && solid(crossing, z, 1.6, 1.8)) return true;
        if (Math.abs(height - plan.street - t * far.bridge) > 1.7) continue;
        for (const sign of [-1, 1]) {
          const end = sign * (z - mid) > 0 ? far.crossing + 2 : far.crossing - 2;
          if (solid(far.side * (68 + end) / 2, z + sign * 1.8, end - 68, .15)) return true;
        }
      }
      return Math.abs(height - plan.street - far.bridge) < 1.7 &&
        (solid(crossing + far.side * 2, mid, .2, span + 3.6) || solid(crossing - far.side * 2, mid, .2, span - 3.6));
    }
    if (Math.abs(height - plan.street) < 1.2) {
      const desk = plan.reception;
      if (desk && (solid(desk.x, desk.z, desk.w, desk.d) || solid(0, plan.right, 78, .16))) return true;
      for (const p of plan.planters) if (solid(p.x, p.z, p.w, p.d)) return true;
      const side = dx < 0 ? -1 : 1, { bollard } = plan;
      if (solid(side * bollard.x, bollard.z, bollard.width, bollard.width, z)) return true;
      for (const p of plan.canopyPosts) if (solid(side * p.x, p.z, p.width, p.width)) return true;
      const post = 10 + Math.round((distance - 10) / 13) * 13;
      if (post >= 10 && post <= 62 && solid(Math.sign(dx) * post, plan.path - 1.45, .2, .2)) return true;
    }
    if (distance >= 39 && height >= plan.exitLow - .4 && height <= plan.exitHigh + 3.5) {
      const exit = plan.exits.find(e => dx * e.side > 0 && Math.abs(across - e.z) < 3.1);
      if (exit) {
        const offset = across - exit.z;
        const wall = offset < 0 ? -2.72 : 2.72;
        const divider = exit.flights.length && distance >= 42 && distance <= 56;
        if (Math.abs(offset - wall) < .36 || divider && Math.abs(offset) < .36) {
          const edge = Math.abs(offset) < .36 ? 0 : wall;
          body.x += edge + (Math.sign(offset - edge + previousX - body.x) || -1) * .36 - offset;
          return true;
        }
        if (exit.flights.length && Math.abs(offset) < 2.72) {
          const upper = Math.abs(height - plan.lobby) < .35;
          const atStreet = Math.abs(height - plan.street) <= 2.5;
          if (offset > -.36 && ((upper && Math.abs(distance - 42) < .36) || (atStreet && Math.abs(distance - 56) < .36))) {
            body.z += dx - exit.side * (distance < 49 ? 41.64 : 56.36);
            return true;
          }
          if ((!upper && distance < 39.36) || (!atStreet && Math.abs(distance - 59) < .36)) {
            body.z += dx - exit.side * (distance < 40 ? 39.36 : 58.64);
            return true;
          }
        }
      }
      if (distance > 40) return false;
    }
    for (const lift of plan.lifts) {
      if (height < Math.min(lift.bottom, lift.top) - .4 || height > Math.max(lift.bottom, lift.top) + 2.5) continue;
      const a = dx - lift.x, b = across - lift.z;
      if (Math.abs(a) >= 1.32 || Math.abs(b) >= 1.28) continue;
      if (Math.abs(a) > Math.abs(b)) body.z -= Math.sign(a) * 1.32 - a;
      else body.x += (Math.sign(b) || lift.side) * 1.28 - b;
      return true;
    }
    const { lobby, level, left, right } = plan;
    if (height >= plan.floor - 1.69 && height < plan.eaves)
      for (const p of plan.columns) if (solid(p.x, p.z, .94, .94)) return true;
    if (height >= Math.min(plan.floor, plan.street) - 1.1 && height <= lobby + 4.8) {
      for (const along of [-36, -12, 12, 36]) for (const z of [left + 1, right - 1])
        if (solid(along, z, .61, .64)) return true;
    }
    const stairs = plan.transfers[dx < 0 ? 0 : 1];
    const start = Math.abs(stairs.from), end = Math.abs(stairs.to);
    if (distance > start - .36 && distance < end && height < lobby + 2.5) {
      const offset = across - stairs.z;
      if (height >= lobby - .35 && distance < start + .36 && Math.abs(offset) < stairs.halfWidth + .36) {
        body.z += dx - Math.sign(dx) * (start - .36);
        return true;
      }
      const step = level + (lobby - level) * (distance - start) / (end - start);
      const edge = Math.sign(offset) * stairs.halfWidth;
      if (distance >= start && height >= step - .35 && edge && Math.abs(offset - edge) < .36) {
        body.x += edge + (Math.sign(offset - edge + previousX - body.x) || -Math.sign(edge)) * .36 - offset;
        return true;
      }
    }
    const atLobby = height >= lobby - .35 && height < lobby + 4.85;
    if (!atLobby && (height < level - .35 || height >= lobby - .35)) return false;
    if (!atLobby) {
      for (const fixture of plan.fixtures) if (solid(fixture.x, fixture.z, fixture.w, fixture.d)) return true;
    } else {
      for (const side of [-1, 1]) {
        if (solid(side * 7.1, left + 13.2, 4.64, .56)) return true;
        if (solid(side * 30, (plan.securityZ + right) / 2, .12, right - plan.securityZ)) return true;
        if (solid(side * 18, left + 1.15, side < 0 ? 9.4 : 4.76, side < 0 ? 2 : 1.14)) return true;
      }
    }
    if (distance <= 39) for (const wall of [left, right]) {
      if (Math.abs(across - wall) >= .36) continue;
      if (atPlaza && wall === left && Math.abs(distance - plan.plaza.door) < 2.45) continue;
      const before = across + previousX - body.x - wall;
      body.x += wall + (Math.sign(before) || (wall === left ? 1 : -1)) * .36 - across;
      return true;
    }
    if (across < left || across > right) return false;
    if (Math.abs(distance - 39) < .45) {
      if (atLobby && plan.exits.some(exit => dx * exit.side > 0 && Math.abs(across - exit.z) < 2.36)) return false;
      body.z += dx - Math.sign(dx) * (distance > 39 ? 39.45 : 38.55);
      return true;
    }
    if (distance > 39) return false;
    if (!atLobby) for (const gap of plan.openings) {
      if (Math.abs(across - gap.z) >= gap.halfWidth + .36) continue;
      const foot = gap.start > 0 ? gap.start : gap.end;
      const entrance = gap.start > 0 ? gap.end : gap.start;
      if (!this.paid && Math.abs(dx - entrance) < .36 && Math.abs(dx + body.z - previousZ) > distance) {
        body.z += dx - entrance - Math.sign(entrance) * .36;
        return true;
      }
      if (Math.abs(dx - foot) >= .36) continue;
      body.z += dx - foot + Math.sign(foot) * .36;
      return true;
    }
    if (!atLobby || distance > 30) return false;
    const lane = GATE_LANES.findIndex(x => Math.abs(x - dx) <= .51);
    for (const row of [plan.securityZ, plan.gateZ]) {
      const gate = row === plan.gateZ;
      const clearance = lane < 0 ? gate ? 1.28 : Math.abs(dx) < 6.2 ? 2.28 : .34 : .35;
      if (Math.abs(across - row) >= clearance || lane >= 0 && (!gate || this.gates[lane] >= GATE_OPEN)) continue;
      const before = across + previousX - body.x - row;
      body.x += row + (Math.sign(before) || -1) * clearance - across;
      return true;
    }
    return false;
  }

  update(person: WalkingPhysics, dt: number, sound: (event: StationEffect) => void) {
    if (this.paid && !this.exiting) this.waiting += dt;
    if (this.ride) {
      if (this.choosing) return;
      if (dt > 0) this.travel(person, dt, sound);
      return;
    }
    const { x, z } = railLocal(person.x, person.z);
    const id = this.line.nearestStationId(x), center = this.line.stationX(id), dx = x - center;
    const offset = z - this.line.centerZ(x), limit = this.line.stationTrackSpan(center) + 38;
    const onApproach = offset < -limit && (Math.abs(dx) <= 6 && z >= this.line.stationForecourt(this.line.stationAt(id)).startZ
      || dx >= -RAMP_EXTENT - 2 && dx <= -6 && offset >= -limit - 50);
    if (Math.abs(dx) > (this.paid ? 325 : 98) || (Math.abs(offset) > limit && !onApproach)) {
      if (this.station) this.reset();
      return;
    }
    if (this.station?.id !== id) {
      this.reset();
      this.station = this.line.stationAt(id);
      this.plan = this.line.hallPlan(this.station);
      for (const lift of this.plan.lifts) this.cars.push({ y: lift.top, open: 0 });
    }
    const plan = this.plan!, across = z - this.line.centerZ(x) + this.line.centerZ(this.station.x);
    const height = person.y - this.elevation, { level, left, right, floors } = plan;
    const ticketing = height >= plan.lobby - .4 && height <= plan.lobby + 2.5 && Math.abs(dx) < 30 && across >= left && across <= right;
    this.landing = undefined;
    this.hint = '';
    for (const [index, lift] of plan.lifts.entries()) {
      if (Math.abs(dx - lift.x) > 1.2 || !person.grounded) continue;
      const floors = liftLevels(lift);
      const from = floors.find(y => {
        const front = (across - lift.z) * liftDoorSide(lift, y);
        return Math.abs(height - y) < .35 && front >= 1.1 && front <= 3.2;
      });
      if (from === undefined || lift.kind === 'platform' && from !== lift.bottom && !this.paid) continue;
      this.landing = { index, from, levels: floors, directions: liftDirections(floors, from) };
    }
    const parking = parkingFloor(plan, dx, across, height);
    if (parking) {
      this.previous = NaN;
      this.hint = parking.name + ' · 乘直梯前往广场或售票口';
    } else if (ticketing) {
      const { securityZ, gateZ } = plan;
      const passed = (row: number) => (this.previous < row && across >= row) || (this.previous >= row && across < row);
      const lane = GATE_LANES.findIndex(x => Math.abs(x - dx) < .6);
      if (lane >= 0 && passed(securityZ) && across >= securityZ) {
        this.screened = true;
        this.exiting = false;
        sound('security');
      }
      if (across < securityZ) this.screened = false;
      if (across <= left + 4) this.exiting = false;
      if (lane >= 0 && passed(gateZ) && this.gates[lane] >= GATE_OPEN && (across < gateZ ? this.paid : this.screened)) {
        this.exiting = across < gateZ;
        this.paid = !this.exiting;
        this.screened = false;
        this.waiting = 0;
        sound('gate');
      }
      if (across < securityZ) this.hint = this.exiting
        ? `${floors.lobby} 出站 · 沿绿色指引前往出口` : `${floors.lobby} 进出站大厅 · 请从安检门通过`;
      else if (across < gateZ) this.hint = this.exiting ? `${floors.lobby} 出站 · 沿绿色指引前往出口` : this.screened ? '安检通过 · 请沿通道检票' : '请从安检门通过';
      else this.hint = this.exiting ? `${floors.lobby} 出站 · 请先出闸` : `${floors.lobby} 检票口 · 下至 ${floors.waiting} 候车厅或 ${floors.platform} 站台`;
      this.previous = across;
    } else {
      this.previous = NaN;
      const exit = Math.abs(dx) >= 39 && Math.abs(dx) <= 68 && plan.exits.find(e => dx * e.side > 0 && Math.abs(across - e.z) <= 2.72);
      const far = plan.exits[dx < 0 ? 2 : 3];
      if (exit && height >= plan.exitLow - .4 && height <= plan.exitHigh + 2.5) {
        const guide = exit.flights.length ? `${floors.lobby} 大厅 ↔ 街面` : `${floors.lobby} 大厅 · 街面`;
        this.hint = exit.code + ' · ' + guide;
      } else if (far && Math.abs(dx) > 68 && Math.abs(dx) <= far.crossing + 2 &&
        Math.abs(height - (this.line.concourseSurface(x, z) ?? Infinity)) < .4) {
        this.hint = far.bridge ? '过街天桥 · 沿黄色引导线前往站前路' : '沿黄色引导线前往站前路';
      } else if (Math.abs(dx) < 39 && Math.abs(height - plan.lobby) < .35 && across >= left && across < right) {
        this.hint = `${floors.lobby} 进出站大厅 · 请从安检门通过`;
        this.screened = false;
      } else if (Math.abs(dx) < 39 && Math.abs(height - level) < .35 && across >= left && across < right) {
        this.hint = this.exiting ? `${floors.waiting} 候车厅 · 请上 ${floors.lobby} 出闸` : `${floors.waiting} 候车厅 · 沿两端站台入口下至 ${floors.platform}`;
      } else if (plan.reception && Math.abs(height - plan.street) < .35 && Math.abs(dx) < 39 && across >= left && across < right) {
        this.hint = '1F 接待厅 · 乘电梯或走两侧扶梯至 B1 安检检票';
      } else if (Math.abs(height - plan.plaza.y) < .35 && across < left && across >= plan.plaza.front && Math.abs(dx) <= plan.plaza.half) {
        this.hint = '站前广场 · 出租车接送 · 车库 ' + plan.parking.map(p => p.code).join(' / ');
      } else if (Math.abs(height - plan.street) < .35 && across < left) {
        this.hint = `进站 · 乘直梯或走两侧楼梯到 ${floors.lobby} 大厅`;
      } else if (Math.abs(dx) < 39 && Math.abs(height - plan.floor) < .35 &&
        plan.platforms.some(p => Math.abs(across - p.z) <= p.halfWidth)) {
        if (!this.paid) this.paid = this.exiting = true;
        this.hint = `${floors.platform} 站台 · 出站请上 ${floors.lobby} 出闸`;
      }
    }
    for (let i = 0; i < this.gates.length; i++) {
      const open = ticketing && (this.screened || this.paid) && Math.abs(across - plan.gateZ) < 2.55 && Math.abs(dx - GATE_LANES[i]) < .79;
      this.gates[i] = Math.max(0, Math.min(1, this.gates[i] + (open ? 5 : -3) * dt));
    }
  }

  private travel(person: WalkingPhysics, dt: number, sound: (event: StationEffect) => void) {
    const ride = this.ride!, { index, phase, initial, from } = ride;
    const to = ride.to ?? from;
    const plan = this.plan!, lift = plan.lifts[index], car = this.cars[index];
    const x = this.station!.x + lift.x;
    const cab = railWorld(x, lift.z + this.line.centerZ(x) - this.line.centerZ(this.station!.x));
    const side = liftDoorSide(lift, to);
    const speed = lift.kind !== 'platform' ? Math.min(7, 2.2 + Math.abs(lift.top - lift.bottom) / 14) : 2.2;
    const duration = [Math.abs(initial - from) / (speed + .4), .48, 1, .48, Math.abs(to - from) / speed, .48, .85, .48][phase];
    if (!ride.elapsed && phase % 2) sound(phase === 1 || phase === 5 ? 'liftOpen' : 'liftClose');
    if (!ride.elapsed && phase === 4 && from !== to) sound('liftStart');
    ride.elapsed += dt;
    const t = smooth(Math.min(1, ride.elapsed / Math.max(.001, duration)));
    if (Number.isNaN(ride.x)) { ride.x = person.x; ride.z = person.z; }
    if (phase === 0) car.y = initial + (from - initial) * t;
    if (phase === 1 || phase === 5) car.open = t;
    if (phase === 3 || phase === 7) car.open = 1 - t;
    if (phase === 4) car.y = from + (to - from) * t;
    if (phase === 2 || phase === 4 || phase === 6 && from === to) {
      const turn = (phase === 2 ? 0 : side * Math.PI / 2) - person.heading;
      const last = smooth(Math.max(0, (ride.elapsed - dt) / duration));
      person.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (t - last) / (1 - last);
    }
    if (phase >= 2 && phase <= 6) {
      const px = phase === 2 ? ride.x + (cab.x - ride.x) * t : phase === 6 ? cab.x + side * 2.36 * t : cab.x;
      const pz = phase === 2 ? ride.z + (cab.z - ride.z) * t : cab.z;
      person.reset(px, this.elevation + car.y, pz, person.heading);
    } else person.releaseInput();
    if (t < 1) return;
    if (phase === 4) car.y = to;
    if (phase === 4 || phase === 0 && Math.abs(initial - from) > .01) sound('lift');
    ride.elapsed = 0;
    if (++ride.phase === 8) {
      if (lift.kind !== 'platform') {
        this.paid = this.screened = this.exiting = false;
        this.gates.fill(0);
        this.waiting = 0;
      }
      this.ride = undefined;
      this.hint = '';
      this.previous = NaN;
    }
  }
}
