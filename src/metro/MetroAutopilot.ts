import type { MetroStation } from './MetroLine';
import type { MetroPhysics } from './MetroPhysics';

const standardDriver = { style: '均衡', cruise: 1, dwell: 6, effort: 1, braking: 1 };

export class MetroAutopilot {
  private target?: MetroStation;
  private dwell = 0;
  private phase: 'running' | 'boarding' | 'closing' = 'running';
  active = false;

  constructor(private readonly train: MetroPhysics, readonly profile = standardDriver, private readonly runOut = false) {}

  get departureSeconds(): number | undefined {
    const train = this.train;
    if (!this.active || train.emergency || !train.powered || !train.hasSupply || train.derailed || train.freight) return;
    if (this.phase !== 'running') return Math.max(0, this.dwell) + train.doorSeconds();
    if (!train.destination && this.target && train.station?.id === this.target.id)
      return this.profile.dwell + train.doorSeconds(true);
  }

  get scheduledStop(): MetroStation | undefined { return this.target; }

  get serviceBraking() { return Math.min(this.train.freight ? .53 : .74, this.train.serviceDecel * .65) * this.profile.braking; }

  approachSpeed(distance: number, decel: number) {
    const delay = 1.1 * decel;
    return Math.sqrt(2 * decel * Math.max(.12, distance) + delay ** 2) - delay;
  }

  get skippedStation(): MetroStation | undefined {
    const next = this.train.nextStation;
    if (next && !this.train.destination && this.train.skippedLane(next) !== undefined) return next;
  }

  get nextStop(): MetroStation | undefined {
    if (this.train.destination) return this.target;
    const { train } = this, { line, nextStation: next } = train;
    if (!next) return;
    const stop = train.skippedLane(next) !== undefined ? line.nextStation(next.x, train.direction, train.serviceLane) : next;
    if (stop && (line.trackCount === 1 || line.platformLanes.includes(train.stationLane(stop)))) return stop;
  }

  private retarget() {
    if (this.active && this.phase === 'running'
      && (!this.target || (this.target.x - this.train.x) * this.train.direction > 4)) this.target = this.nextStop;
  }

  selectPlatform(number?: number): boolean {
    const { train } = this, { line, nextStation: next } = train;
    if (!next || !train.canRouteTo(next) || Math.abs(next.x - train.x) < train.stoppingDistance + 4) return false;
    const lanes = line.platformLanesAt(next.id);
    const previous = train.skippedLane(next) ?? train.stationLane(next);
    const lane = number !== undefined ? line.platformLanes[number - 1] : lanes.includes(previous) ? previous
      : lanes.find(l => line.throughLane(l) === line.throughLane(train.serviceLane));
    if (lane === undefined || !train.routeTo(next, lane)) return false;
    this.retarget();
    return true;
  }

  toggleSkip(): MetroStation | undefined {
    const { train } = this, { nextStation: next, direction, line } = train;
    if (!next || !train.canRouteTo(next)) return this.skippedStation;
    const lane = train.stationLane(next);
    if (train.skippedLane(next) !== undefined || !line.platformLanes.includes(lane)) this.selectPlatform();
    else if (line.nextStation(next.x, direction, train.serviceLane) && train.routeTo(next, lane, true)) this.retarget();
    return this.skippedStation;
  }

  private get returnLane(): number {
    const { train } = this;
    if (train.route === 'airport') return train.lane;
    if (train.line.airportMainLane(train.airportLane) === train.lane) return train.airportLane;
    return train.lane === 0 ? 0 : train.line.airport.freightLane;
  }

  directToAirport(): string | undefined {
    const { train } = this;
    if (!train.powered || train.emergency || !train.hasSupply || train.derailed) return '请先恢复动力并解除紧急制动。';
    if (!train.stoppingLane) return '直通线没有站台。';
    if (!train.outerLane) return '请先驶回正线一股道。';
    if (train.airportPlatform) return '已在目的站。';
    if (train.route !== 'main' && train.route !== 'airport') return '请先驶回正线。';
    const lane = this.returnLane, entry = train.line.airportJoin(lane) + train.length / 2 + 8;
    const turn = train.route === 'main' && train.x < entry || train.direction > 0 && !train.stopped;
    const destination = train.airportStop;
    const target = turn ? train.line.nextStation(Math.max(entry, train.x + train.stoppingDistance), 1, train.mainLane)! : destination;
    const distance = target.x - train.x;
    if (Math.abs(distance) < train.stoppingDistance + 4) return '制动距离不足，请选择更远的车站。';
    if (distance * train.direction < 0 && !train.reverse()) return '停车、关门并将牵引手柄归零后才能换向。';
    const skipped = train.skippedLane(target);
    if (skipped !== undefined && !train.routeTo(target, skipped)) return '进站道岔已锁定';
    train.depot = undefined;
    train.sidingSelected = false;
    if (!turn) train.enterAirport(lane);
    train.destination = destination;
    this.start(target);
  }

  directToTerminal(): string | undefined {
    if (this.train.mainLane !== 0 || this.train.route !== 'main') return '请先驶回正线一股道。';
    return this.direct(this.train.line.terminal);
  }

  directTo(number: number): string | undefined {
    return this.direct(this.train.line.stationByNumber(number));
  }

  private direct(destination?: MetroStation): string | undefined {
    const { train } = this, { line } = train;
    if (!destination) return '请输入有效站号。';
    if (!train.stoppingLane) return '直通线没有站台。';
    if (!train.powered || train.emergency || !train.hasSupply || train.derailed) return '请先恢复动力并解除紧急制动。';
    const skipped = train.skippedLane(destination);
    const lane = skipped ?? train.stationLane(destination);
    if (destination.id >= 0 && line.trackCount > 1 && !line.platformLanesAt(destination.id).includes(lane)) return '机场接轨区外侧股道直通，请选择入口侧站台。';
    if (train.station?.id === destination.id) return '已在目的站。';
    const entry = train.mainEntryX;
    // A lower-numbered stop behind the junction needs a complete reversal on the main line.
    const target = train.x <= entry && destination.x <= entry + 4 ? line.nextStation(entry, 1, train.mainLane)! : destination;
    const distance = (target.x - train.x) * train.direction;
    if (Math.abs(distance) < train.stoppingDistance + 4) return '制动距离不足，请选择更远的车站。';
    if (skipped !== undefined && !train.routeTo(destination, lane)) return '进站道岔已锁定';
    if (distance < 0 && !train.reverse()) return '停车、关门并将牵引手柄归零后才能换向。';
    train.destination = destination;
    this.start(target);
  }

  start(target = this.train.airportBound ? this.nextStop : this.train.station ?? this.nextStop): boolean {
    const { train } = this;
    if (!train.powered || train.emergency || !train.hasSupply || train.derailed) return false;
    this.target = target;
    this.dwell = 0;
    this.phase = 'running';
    train.holdDrive(0);
    train.setAirBrake(0);
    this.active = true;
    if (train.airportPlatform || train.locked) {
      if (train.airportPlatform && !train.freight && !train.doors) train.toggleDoors();
      this.phase = train.doors ? 'boarding' : 'closing';
      if (train.doors) this.dwell = this.profile.dwell;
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
    if (!this.active) return;
    if (train.emergency || !train.powered) { this.stop(); return; }
    if (this.phase !== 'running') {
      this.stopAtPlatform(dt, waitInSiding);
      return;
    }
    const distance = this.target ? (this.target.x - train.x) * train.direction : train.endDistance;
    const stopAt = this.target && !train.freight ? .22 : 3.15;
    if (distance >= -3.15 && distance <= stopAt || this.target && train.station?.id === this.target.id) {
      if (!train.stopped) { train.setNotch(-3); return; }
      train.setNotch(0);
      if (train.destination && this.target?.id !== train.destination.id) {
        if (train.reverse()) {
          if (train.destination.id === -1) train.enterAirport(this.returnLane);
          this.target = train.destination;
        }
        return;
      }
      if (this.target && !train.freight && !train.doors) train.toggleDoors();
      if (train.destination || this.target?.id === -1) { this.stop(); return; }
      this.phase = 'boarding';
      this.dwell = this.profile.dwell;
      return;
    }
    if (distance < -3.15 && train.destination) {
      train.setNotch(train.stopped ? 0 : -3);
      if (train.stopped) train.reverse();
      return;
    }
    if (distance < -3.5) this.target = this.nextStop;

    const service = this.serviceBraking;
    const decel = Math.max(Math.min(.27, service * .5), Math.min(.91, service + train.grade * 9.81));
    const stationSpeed = this.approachSpeed(distance, decel);
    const cap = train.permittedSpeed * this.profile.cruise;
    const target = Math.min(cap - Math.min(.55, cap * .1), stationSpeed);
    const error = target - train.speed;
    const traction = Math.min(Math.round(train.maxNotch * this.profile.effort), Math.max(1, Math.ceil(error * train.maxNotch)));
    const descending = train.grade < -.018;
    train.setNotch(error < -.72 || descending && error < -.29 ? -3
      : error < -.3 || descending && error < -.09 ? -2 : error < -.1 ? -1 : error > .1 ? traction : 0);
  }

  private stopAtPlatform(dt: number, waitInSiding: boolean): void {
    const { train } = this;
    train.setNotch(0);
    if (this.phase === 'boarding') {
      if (train.doors && train.doorPosition < 1) return;
      this.dwell -= dt;
      if (this.dwell > 0) return;
      if (train.doors) train.toggleDoors();
      this.phase = 'closing';
    }
    if (train.locked || waitInSiding) return;
    this.target = this.nextStop;
    if (!this.target && !this.runOut && !train.nextStation) {
      if (!train.reverse()) { this.stop(); return; }
      this.target = this.nextStop;
    }
    this.phase = 'running';
  }
}
