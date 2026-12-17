import type { MetroStation } from './MetroLine';
import type { MetroPhysics } from './MetroPhysics';

const DWELL_SECONDS = 6;

export class MetroAutopilot {
  private target?: MetroStation;
  private dwell = 0;
  private phase: 'running' | 'boarding' | 'closing' = 'running';
  private skip?: { station: MetroStation; direction: number };
  active = false;

  constructor(private readonly train: MetroPhysics) {}

  get skippedStation(): MetroStation | undefined {
    const skip = this.skip;
    if (skip?.direction === this.train.direction && (skip.station.x - this.train.x) * skip.direction >= -4) return skip.station;
  }

  get nextStop(): MetroStation | undefined {
    if (!this.train.stoppingLane) return;
    if (this.train.destination) return this.target;
    const next = this.train.nextStation, skip = this.skippedStation;
    return next && skip?.id === next.id ? this.train.line.nextStation(next.x, this.train.direction) : next;
  }

  toggleSkip(): MetroStation | undefined {
    if (this.train.destination) return;
    const { nextStation, direction } = this.train;
    if (!this.train.stoppingLane || !nextStation || !this.train.line.nextStation(nextStation.x, direction)) return this.skippedStation;
    this.skip = this.skippedStation?.id === nextStation.id ? undefined : { station: nextStation, direction };
    if (this.active && this.phase === 'running'
      && (!this.target || (this.target.x - this.train.x) * direction > 4)) this.target = this.nextStop;
    return this.skippedStation;
  }

  directTo(number: number): string | undefined {
    const { train } = this, { line } = train;
    const destination = line.stationByNumber(number);
    if (!destination) return '请输入有效站号。';
    if (!train.stoppingLane) return '直通线没有站台。';
    if (!train.powered || train.emergency || !train.hasSupply || train.derailed) return '请先恢复动力并解除紧急制动。';
    if (train.station?.id === destination.id) return '已在目的站。';
    const entry = train.mainEntryX;
    // A lower-numbered stop behind the junction needs a complete reversal on the main line.
    const target = train.x <= entry && destination.x <= entry + 4 ? line.nextStation(entry, 1)! : destination;
    const distance = (target.x - train.x) * train.direction;
    if (Math.abs(distance) < train.stoppingDistance + 4) return '制动距离不足，请选择更远的车站。';
    if (distance < 0 && !train.reverse()) return '停车、关门并将牵引手柄归零后才能换向。';
    this.skip = undefined;
    train.destination = destination;
    this.start(target);
  }

  start(target = this.train.station ?? this.nextStop): boolean {
    const { train } = this;
    if (!train.powered || train.emergency || !train.hasSupply || train.derailed) return false;
    this.target = target;
    this.dwell = 0;
    this.phase = 'running';
    train.holdDrive(0);
    train.setAirBrake(0);
    this.active = true;
    if ((train.airportPlatform || train.locked) && !train.freight) {
      if (train.airportPlatform && !train.doors) train.toggleDoors();
      this.phase = 'boarding';
      this.dwell = DWELL_SECONDS;
    }
    return true;
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    this.train.destination = undefined;
    this.train.setNotch(0);
  }

  step(dt: number, waitInSiding = false): void {
    const { train } = this;
    if (!this.skippedStation) this.skip = undefined;
    if (!this.active) return;
    if (train.emergency || !train.powered) { this.stop(); return; }
    if (this.phase !== 'running') {
      this.stopAtPlatform(dt, waitInSiding);
      return;
    }
    const distance = this.target ? (this.target.x - train.x) * train.direction : train.endDistance;
    if (Math.abs(distance) <= 3.15 || this.target && train.station?.id === this.target.id) {
      if (!train.stopped) { train.setNotch(-3); return; }
      train.setNotch(0);
      if (train.destination && this.target?.id !== train.destination.id) {
        if (train.reverse()) this.target = train.destination;
        return;
      }
      if (this.target && !train.freight && !train.doors) train.toggleDoors();
      if (train.destination) { this.stop(); return; }
      this.phase = 'boarding';
      this.dwell = DWELL_SECONDS;
      return;
    }
    if (distance < -3.15 && train.destination) {
      train.setNotch(train.stopped ? 0 : -3);
      if (train.stopped) train.reverse();
      return;
    }
    if (distance < -3.5) this.target = this.nextStop;

    const decel = Math.max(.27, Math.min(.91, (train.freight ? .53 : .74) + train.grade * 9.81));
    const delay = .9 * decel;
    const stationSpeed = Math.sqrt(2 * decel * Math.max(.12, distance - .55) + delay ** 2) - delay;
    const cap = train.permittedSpeed;
    const target = Math.min(cap - Math.min(.55, cap * .1), stationSpeed);
    const error = target - train.speed;
    const traction = Math.min(train.maxNotch, Math.max(1, Math.ceil(error * train.maxNotch)));
    const descending = train.grade < -.018;
    train.setNotch(error < -.72 || descending && error < -.29 ? -3
      : error < -.3 || descending && error < -.09 ? -2 : error < -.1 ? -1 : error > .1 ? traction : 0);
  }

  private stopAtPlatform(dt: number, waitInSiding: boolean): void {
    const { train } = this;
    train.setNotch(0);
    if (this.phase === 'boarding') {
      if (train.doors && train.doorPosition < .99) return;
      this.dwell -= dt;
      if (this.dwell > 0) return;
      if (train.doors) train.toggleDoors();
      this.phase = 'closing';
    }
    if (train.locked || waitInSiding) return;
    this.target = this.nextStop;
    if (!this.target) {
      if (!train.reverse()) { this.stop(); return; }
      this.target = this.nextStop;
    }
    this.phase = 'running';
  }
}
