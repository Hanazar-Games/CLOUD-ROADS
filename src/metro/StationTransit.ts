import type { WalkingPhysics } from '../walking/WalkingPhysics';
import type { MetroLine, MetroStation } from './MetroLine';
import { railLocal, railWorld } from './RailFrame';

export type StationEffect = 'security' | 'gate' | 'lift';
export const GATE_LANES = [-3.36, -1.68, 0, 1.68, 3.36];
type Hall = ReturnType<MetroLine['hallPlan']>;
type Stop = { index: number; from: number; to: number; destination: string };
type Lift = Hall['lifts'][number];

export function liftDoorSide(lift: Lift, y: number) {
  return lift.kind === 'street' && y === lift.top ? 1 : lift.side;
}

export function liftDestination(lift: Lift, up: boolean) {
  if (up) return lift.kind === 'platform' ? '2F 安检 · 检票' : '3F 大厅';
  return lift.kind === 'street' ? '街面' : lift.kind === 'public' ? '2F 安检 · 检票' : '1F 站台';
}

const smooth = (t: number) => t * t * (3 - 2 * t);

export class StationTransit {
  station?: MetroStation;
  private plan?: Hall;
  private previous = NaN;
  private screened = false;
  private exiting = false;
  readonly gates = GATE_LANES.map(() => 0);
  readonly cars: { y: number; open: number }[] = [];
  private stop?: Stop;
  private ride?: Stop & { phase: number; elapsed: number; initial: number; x: number; z: number };
  get riding() { return !!this.ride; }
  get destination() { return this.ride?.destination ?? this.stop?.destination; }
  hint = '';

  constructor(private readonly line: MetroLine, private readonly elevation: number) {}

  reset() {
    this.station = this.plan = this.ride = this.stop = undefined;
    this.screened = this.exiting = false;
    this.previous = NaN;
    this.cars.length = 0;
    this.gates.fill(0);
    this.hint = '';
  }

  call() {
    if (!this.stop || this.ride) return false;
    this.ride = { ...this.stop, phase: 0, elapsed: 0, initial: this.cars[this.stop.index].y, x: NaN, z: NaN };
    return true;
  }

  constrain(body: { x: number; y: number; z: number }, previousX: number) {
    if (!this.station || !this.plan || this.ride) return false;
    const { x, z } = railLocal(body.x, body.z), dx = x - this.station.x;
    const distance = Math.abs(dx);
    if (distance > 64) return false;
    const plan = this.plan, height = body.y - this.elevation - plan.rise(dx);
    const across = z - this.line.centerZ(x) + this.line.centerZ(this.station.x);
    if (distance >= 39 && height >= plan.street - .4 && height <= plan.lobby + 3.5) {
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
          const upper = height >= plan.lobby - .35;
          const atStreet = height <= plan.street + 2.5;
          if (offset > -.36 && ((upper && Math.abs(distance - 42) < .36) || (atStreet && Math.abs(distance - 56) < .36))) {
            body.z += dx - exit.side * (upper ? 41.64 : 56.36);
            return true;
          }
          if ((!upper && distance < 39.36) || (height > plan.street + 2.5 && Math.abs(distance - 59) < .36)) {
            body.z += dx - exit.side * (distance < 40 ? 39.36 : 58.64);
            return true;
          }
        }
      }
      if (distance > 40) return false;
    }
    for (const lift of plan.lifts) {
      if (height < lift.bottom - .4 || height > lift.top + 2.5) continue;
      const a = dx - lift.x, b = across - lift.z;
      if (Math.abs(a) >= 1.32 || Math.abs(b) >= 1.28) continue;
      if (Math.abs(a) > Math.abs(b)) body.z -= Math.sign(a) * 1.32 - a;
      else body.x += (Math.sign(b) || lift.side) * 1.28 - b;
      return true;
    }
    const { lobby, level, left, right } = plan;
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
    const atLobby = height >= lobby - .35 && height < lobby + 2.5;
    if (!atLobby && (height < level - .35 || height > level + 2.5)) return false;
    if (distance <= 39) for (const wall of [left, right]) {
      if (Math.abs(across - wall) >= .36 || atLobby && wall === left && plan.tunnel && distance <= 2.64) continue;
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
    if (atLobby || distance > 39) return false;
    for (const gap of plan.openings) {
      const foot = gap.start > 0 ? gap.start : gap.end;
      if (Math.abs(dx - foot) >= .36 || Math.abs(across - gap.z) >= gap.halfWidth + .36) continue;
      body.z += dx - foot + Math.sign(foot) * .36;
      return true;
    }
    const lane = GATE_LANES.findIndex(x => Math.abs(x - dx) <= .51);
    for (const row of [plan.securityZ, plan.gateZ]) {
      const gate = row === plan.gateZ;
      const clearance = lane < 0 ? gate ? 1.28 : Math.abs(dx) < 6.2 ? 2.28 : .34 : .35;
      if (Math.abs(across - row) >= clearance || lane >= 0 && (!gate || this.gates[lane] >= .75)) continue;
      const before = across + previousX - body.x - row;
      body.x += row + (Math.sign(before) || -1) * clearance - across;
      return true;
    }
    return false;
  }

  update(person: WalkingPhysics, dt: number, sound: (event: StationEffect) => void) {
    if (this.ride) {
      if (dt > 0) this.travel(person, dt, sound);
      return;
    }
    const { x, z } = railLocal(person.x, person.z);
    const id = this.line.nearestStationId(x), dx = x - this.line.stationX(id);
    if (Math.abs(dx) > 68 || Math.abs(z - this.line.centerZ(x)) > this.line.extraWidth + 32) {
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
    const height = person.y - this.elevation - plan.rise(dx), { level, left, right } = plan;
    const ticketing = height >= level - .4 && height <= level + 2.5 && Math.abs(dx) < 39 && across >= left && across <= right;
    this.stop = undefined;
    this.hint = '';
    for (const [index, lift] of plan.lifts.entries()) {
      if (Math.abs(dx - lift.x) > 1.2 || !person.grounded) continue;
      const up = Math.abs(height - lift.bottom) < .35, from = up ? lift.bottom : lift.top;
      if (Math.abs(height - from) >= .35) continue;
      const front = (across - lift.z) * liftDoorSide(lift, from);
      if (front < 1.1 || front > 3.2) continue;
      this.stop = { index, from, to: up ? lift.top : lift.bottom, destination: liftDestination(lift, up) };
    }
    if (ticketing) {
      const { securityZ, gateZ } = plan;
      const passed = (row: number) => (this.previous < row && across >= row) || (this.previous >= row && across < row);
      const lane = GATE_LANES.findIndex(x => Math.abs(x - dx) < .6);
      if (lane >= 0 && passed(securityZ) && across >= securityZ) {
        this.screened = true;
        this.exiting = false;
        sound('security');
      }
      if (across < securityZ) this.screened = false;
      if (lane >= 0 && passed(gateZ) && this.gates[lane] >= .75) {
        this.exiting = across < gateZ;
        sound('gate');
      }
      if (across >= gateZ) this.screened = true;
      if (across < gateZ) this.hint = this.exiting ? '出站 · 请上 3F 大厅' : this.screened ? '安检通过 · 请沿通道检票' : '请从安检门通过';
      else this.hint = this.exiting ? '2F 检票层 · 出闸后上 3F 大厅' : '2F 检票层 · 乘电梯或走两端楼梯前往 1F 站台';
      this.previous = across;
    } else {
      this.previous = NaN;
      const exit = Math.abs(dx) >= 39 && plan.exits.find(e => dx * e.side > 0 && Math.abs(across - e.z) <= 2.72);
      if (exit && height >= plan.street - .4 && height <= plan.lobby + 2.5) {
        const guide = exit.flights.length ? '3F 大厅 ↔ 街面' : '3F 大厅 · 街面';
        this.hint = exit.code + ' · ' + guide;
      } else if (Math.abs(dx) < 39 && Math.abs(height - plan.lobby) < .35 && across >= left - (plan.tunnel ? 4 : 0) && across < right) {
        this.hint = '3F 进出站大厅 · 进站下至 2F 安检，出站沿绿色指引';
        this.screened = this.exiting = false;
      } else if (plan.streetLift && Math.abs(height - plan.street) < .35 && across < left) {
        this.hint = '进站 · 乘直梯或走两侧楼梯到 3F 大厅';
      } else if (Math.abs(height - plan.floor) < .35 && plan.openings.some(g => Math.abs(across - g.z) < 3)) {
        this.exiting = true;
        this.hint = '1F 站台 · 出站请先上 2F 检票层';
      }
    }
    for (let i = 0; i < this.gates.length; i++) {
      const open = ticketing && this.screened && Math.abs(across - plan.gateZ) < 2.55 && Math.abs(dx - GATE_LANES[i]) < .79;
      this.gates[i] = Math.max(0, Math.min(1, this.gates[i] + (open ? 5 : -3) * dt));
    }
  }

  private travel(person: WalkingPhysics, dt: number, sound: (event: StationEffect) => void) {
    const ride = this.ride!, { index, phase, initial, from, to } = ride;
    const plan = this.plan!, lift = plan.lifts[index], car = this.cars[index];
    const x = this.station!.x + lift.x;
    const cab = railWorld(x, lift.z + this.line.centerZ(x) - this.line.centerZ(this.station!.x));
    const side = liftDoorSide(lift, to);
    const speed = lift.kind === 'street' ? Math.min(7, 2.2 + (lift.top - lift.bottom) / 14) : 2.2;
    const duration = [Math.abs(initial - from) / (speed + .4), .48, 1, .48, Math.abs(to - from) / speed, .48, .85, .48][phase];
    ride.elapsed += dt;
    const t = smooth(Math.min(1, ride.elapsed / Math.max(.001, duration)));
    if (Number.isNaN(ride.x)) { ride.x = person.x; ride.z = person.z; }
    if (phase === 0) car.y = initial + (from - initial) * t;
    if (phase === 1 || phase === 5) car.open = t;
    if (phase === 3 || phase === 7) car.open = 1 - t;
    if (phase === 4) {
      car.y = from + (to - from) * t;
      const turn = side * Math.PI / 2 - person.heading;
      const last = smooth(Math.max(0, (ride.elapsed - dt) / duration));
      person.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (t - last) / (1 - last);
    }
    if (phase >= 2 && phase <= 6) {
      const px = phase === 2 ? ride.x + (cab.x - ride.x) * t : phase === 6 ? cab.x + side * 2.36 * t : cab.x;
      const pz = phase === 2 ? ride.z + (cab.z - ride.z) * t : cab.z;
      person.reset(px, this.elevation + car.y + plan.rise(lift.x), pz, person.heading);
    } else person.releaseInput();
    if (t < 1) return;
    if (phase === 4 || phase === 0 && initial !== from) sound('lift');
    ride.elapsed = 0;
    if (++ride.phase === 8) {
      this.ride = this.stop = undefined;
      this.hint = '';
      this.previous = NaN;
    }
  }
}
