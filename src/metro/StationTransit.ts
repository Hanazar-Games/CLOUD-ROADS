import type { WalkingPhysics } from '../walking/WalkingPhysics';
import type { MetroLine, MetroStation } from './MetroLine';
import { railLocal, railWorld } from './RailFrame';

export type StationEffect = 'security' | 'gate' | 'lift';
export const GATE_LANES = [-3.36, -1.68, 0, 1.68, 3.36];
type Hall = ReturnType<MetroLine['hallPlan']>;
type Stop = { index: number; from: number; to: number; destination: string };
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
    if (Math.abs(dx) > 40) return false;
    const plan = this.plan, height = body.y - this.elevation - plan.rise(dx);
    const across = z - this.line.centerZ(x) + this.line.centerZ(this.station.x);
    for (const lift of plan.lifts) {
      if (height < lift.bottom - .4 || height > lift.top + 2.5) continue;
      const a = dx - lift.x, b = across - lift.z;
      if (Math.abs(a) >= 1.32 || Math.abs(b) >= 1.28) continue;
      if (Math.abs(a) > Math.abs(b)) body.z -= Math.sign(a) * 1.32 - a;
      else body.x += (Math.sign(b) || lift.side) * 1.28 - b;
      return true;
    }
    const level = plan.lifts[0].bottom;
    if (height < level - .35 || height > level + 2.5 || across < plan.left - 1 || across > plan.right + 1) return false;
    if (across < plan.left + .36 || across > plan.right - .36) {
      body.x += Math.max(plan.left + .36, Math.min(plan.right - .36, across)) - across;
      return true;
    }
    if (Math.abs(dx) > 38.55) {
      body.z += dx - Math.sign(dx) * 38.55;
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
    if (Math.abs(dx) > 43 || Math.abs(z - this.line.centerZ(x)) > this.line.extraWidth + 32) {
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
    const height = person.y - this.elevation - plan.rise(dx), level = plan.lifts[0].bottom;
    const ticketing = height >= level - .4 && height <= level + 2.5;
    this.stop = undefined;
    this.hint = '';
    for (const [index, lift] of plan.lifts.entries()) {
      const front = (across - lift.z) * lift.side;
      if (Math.abs(dx - lift.x) > 1.2 || front < 1.1 || front > 3.2 || !person.grounded) continue;
      const up = Math.abs(height - lift.bottom) < .35;
      if (!up && Math.abs(height - lift.top) >= .35) continue;
      const destination = up === lift.upper ? (up ? '大厅' : '站台') : '安检 · 检票';
      this.stop = { index, from: up ? lift.bottom : lift.top, to: up ? lift.top : lift.bottom, destination };
    }
    if (ticketing && Math.abs(dx) < 39) {
      const { securityZ, gateZ } = plan;
      const passed = (row: number) => (this.previous < row && across >= row) || (this.previous >= row && across < row);
      const lane = GATE_LANES.findIndex(x => Math.abs(x - dx) < .6);
      if (lane >= 0 && passed(securityZ) && across >= securityZ) { this.screened = true; sound('security'); }
      if (across < securityZ) this.screened = this.exiting = false;
      if (lane >= 0 && passed(gateZ) && this.gates[lane] >= .75) {
        this.exiting = across < gateZ;
        sound('gate');
      }
      if (across >= gateZ) this.screened = true;
      if (across < gateZ && across > plan.left) this.hint = this.exiting ? '出站 · 前往大厅' : this.screened ? '安检通过 · 请沿通道检票' : '请从安检门通过';
      else if (across >= gateZ && across < plan.right) this.hint = '检票层 · 乘电梯或走两端楼梯前往站台';
      this.previous = across;
    } else {
      this.previous = NaN;
      if (plan.tunnel && Math.abs(height - plan.lobby) < .35 && across >= plan.left - 6 && across < plan.right)
        this.hint = 'G 导览大厅 · 乘电梯或走两侧楼梯到 B1 安检';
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
    const duration = [Math.abs(initial - from) / 2.6, .48, 1, .48, Math.abs(to - from) / 2.2, .48, .85, .48][phase];
    ride.elapsed += dt;
    const t = smooth(Math.min(1, ride.elapsed / Math.max(.001, duration)));
    if (Number.isNaN(ride.x)) { ride.x = person.x; ride.z = person.z; }
    if (phase === 0) car.y = initial + (from - initial) * t;
    if (phase === 1 || phase === 5) car.open = t;
    if (phase === 3 || phase === 7) car.open = 1 - t;
    if (phase === 4) {
      car.y = from + (to - from) * t;
      const turn = lift.side * Math.PI / 2 - person.heading;
      const last = smooth(Math.max(0, (ride.elapsed - dt) / duration));
      person.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (t - last) / (1 - last);
    }
    if (phase >= 2 && phase <= 6) {
      const px = phase === 2 ? ride.x + (cab.x - ride.x) * t : phase === 6 ? cab.x + lift.side * 2.36 * t : cab.x;
      const pz = phase === 2 ? ride.z + (cab.z - ride.z) * t : cab.z;
      person.reset(px, this.elevation + car.y + plan.rise(lift.x), pz, person.heading);
    } else person.releaseInput();
    if (t < 1) return;
    if (phase === 4 || phase === 0 && initial !== from) sound('lift');
    ride.elapsed = 0;
    if (++ride.phase === 8) {
      this.ride = this.stop = undefined;
      this.previous = NaN;
    }
  }
}
