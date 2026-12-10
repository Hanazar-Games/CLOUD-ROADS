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
    const next = this.train.nextStation, skip = this.skippedStation;
    return next && skip?.id === next.id ? this.train.line.nextStation(next.x, this.train.direction) : next;
  }

  toggleSkip(): MetroStation | undefined {
    const { nextStation, direction } = this.train;
    if (!this.train.stoppingLane || !nextStation || !this.train.line.nextStation(nextStation.x, direction)) return this.skippedStation;
    this.skip = this.skippedStation?.id === nextStation.id ? undefined : { station: nextStation, direction };
    if (this.active && this.phase === 'running'
      && (!this.target || (this.target.x - this.train.x) * direction > 4)) this.target = this.nextStop;
    return this.skippedStation;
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
    if (train.airportPlatform && !train.freight) {
      if (!train.doors) train.toggleDoors();
      this.phase = 'boarding';
      this.dwell = DWELL_SECONDS;
    }
    return true;
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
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
    if (Math.abs(distance) <= 3.15) {
      if (!train.stopped) { train.setNotch(-3); return; }
      train.setNotch(0);
      if (this.target && !train.freight && !train.doors) train.toggleDoors();
      this.phase = 'boarding';
      this.dwell = DWELL_SECONDS;
      return;
    }
    if (distance < -3.5) this.target = this.nextStop;

    const decel = Math.max(.27, Math.min(.91, (train.freight ? .53 : .74) + train.grade * 9.81));
    const delay = .9 * decel;
    const stationSpeed = Math.sqrt(2 * decel * Math.max(.12, distance - .55) + delay ** 2) - delay;
    const target = Math.min(Math.max(0, Math.min(train.signalSpeed, train.permittedSpeed) - .55), stationSpeed);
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
