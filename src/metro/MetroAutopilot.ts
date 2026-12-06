import type { MetroStation } from './MetroLine';
import type { MetroPhysics } from './MetroPhysics';

const DWELL_SECONDS = 6;

export class MetroAutopilot {
  private target?: MetroStation;
  private dwell = 0;
  private phase: 'running' | 'boarding' | 'closing' = 'running';
  active = false;

  constructor(private readonly train: MetroPhysics) {}

  start(target = this.train.station ?? this.train.nextStation): boolean {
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
    if (distance < -3.5) this.target = train.nextStation;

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
    this.target = train.nextStation;
    if (!this.target) {
      if (!train.reverse()) { this.stop(); return; }
      this.target = train.nextStation;
    }
    this.phase = 'running';
  }
}
