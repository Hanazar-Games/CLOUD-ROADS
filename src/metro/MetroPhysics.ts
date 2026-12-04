import { DEFAULT_METRO_CONSIST, carOffset, consistLength, type MetroConsist } from './MetroConfig';
import { MetroLine } from './MetroLine';

const MAX_NOTCH = 4;
const MAX_BRAKE = -3;
const STOPPED = .08;
const STEP = 1 / 120;
const SERVICE_BRAKES = [0, .45, .85, 1.35];
const EMERGENCY_BRAKE = 2.15;
const approachDeceleration = .82;

export const OPEN_TRACK_KMH = 80;
export const TUNNEL_KMH = 60;
const OPEN_TRACK = OPEN_TRACK_KMH / 3.6;
const TUNNEL = TUNNEL_KMH / 3.6;
const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, value));

export class MetroPhysics {
  x: number;
  readonly length: number;
  readonly minX: number;
  readonly maxX: number;
  private readonly driveMass: number;
  private readonly offsets: readonly number[];
  private accumulator = 0;
  speed = 0;
  direction: 1 | -1 = 1;
  notch = 0;
  doors = false;
  doorPosition = 0;
  emergency = false;
  traction = 0;
  brake = 0;
  regenerative = 0;
  acceleration = 0;
  protectionBrake = false;

  constructor(readonly line = new MetroLine(), readonly consist: MetroConsist = DEFAULT_METRO_CONSIST) {
    this.x = line.stations[0].x;
    this.length = consistLength(consist);
    this.minX = line.start + this.length / 2 + 3;
    this.maxX = line.end - this.length / 2 - 3;
    this.driveMass = DEFAULT_METRO_CONSIST.carLength / consist.carLength;
    this.offsets = Array.from({ length: consist.cars }, (_, index) => carOffset(consist, index));
  }

  get stopped(): boolean { return this.speed <= STOPPED; }
  get locked(): boolean { return this.doors || this.doorPosition > 0; }
  get station() { return this.stopped ? this.line.stations.find(station => Math.abs(this.x - station.x) <= 4) : undefined; }
  get nextStation() {
    const stations = this.line.stations;
    if (this.direction > 0) return stations.find(station => station.x > this.x + 4);
    for (let i = stations.length - 1; i >= 0; i--) if (stations[i].x < this.x - 4) return stations[i];
  }

  get grade(): number {
    let grade = 0;
    for (const offset of this.offsets) grade += this.line.grade(this.x + offset);
    return grade * this.direction / this.offsets.length;
  }

  get speedLimit(): number {
    const half = this.length / 2;
    return this.x + half >= this.line.tunnelStart && this.x - half <= this.line.tunnelEnd ? TUNNEL : OPEN_TRACK;
  }

  get endDistance(): number { return this.direction > 0 ? this.maxX - this.x : this.x - this.minX; }

  get permittedSpeed(): number {
    const portal = this.direction > 0 ? this.line.tunnelStart : this.line.tunnelEnd;
    const approach = (portal - this.x) * this.direction - this.length / 2;
    const tunnelTarget = approach > 0 ? Math.sqrt(TUNNEL ** 2 + 2 * approachDeceleration * approach) : OPEN_TRACK;
    return Math.min(this.speedLimit, tunnelTarget, Math.sqrt(2 * approachDeceleration * Math.max(0, this.endDistance - .25)));
  }

  get stoppingDistance(): number {
    const netBraking = Math.max(.35, SERVICE_BRAKES[3] + this.grade * 9.81);
    const buildup = Math.max(0, SERVICE_BRAKES[3] - this.brake) / 2.15;
    return this.speed ** 2 / (2 * netBraking) + this.speed * buildup * .5;
  }

  resetAt(x: number): void {
    this.x = clamp(x, this.minX, this.maxX);
    this.accumulator = this.speed = this.notch = this.traction = this.doorPosition = this.brake = this.regenerative = this.acceleration = 0;
    this.doors = this.emergency = this.protectionBrake = false;
  }

  setNotch(value: number): void {
    if (!Number.isFinite(value)) return;
    const requested = Math.round(value);
    this.notch = clamp(requested, MAX_BRAKE, this.locked || this.emergency ? 0 : MAX_NOTCH);
  }

  reverse(): boolean {
    if (!this.stopped || this.locked || this.notch !== 0 || this.emergency) return false;
    this.speed = 0;
    this.direction = this.direction > 0 ? -1 : 1;
    return true;
  }

  toggleDoors(): boolean {
    if (!this.station) return false;
    this.doors = !this.doors;
    this.speed = 0;
    this.notch = 0;
    this.traction = 0;
    return true;
  }

  toggleEmergency(): void {
    this.emergency = !this.emergency;
    this.notch = 0;
    this.traction = 0;
  }

  step(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.accumulator += Math.min(.15, dt);
    while (this.accumulator + 1e-10 >= STEP) {
      this.accumulator = Math.max(0, this.accumulator - STEP);
      this.integrate();
    }
  }

  private integrate(): void {
    const doorTarget = Number(this.doors);
    this.doorPosition += clamp(doorTarget - this.doorPosition, -STEP / 1.1, STEP / 1.1);
    const speed = this.speed, grade = this.grade * 9.81;
    const resistance = .035 + speed * .003 + speed ** 2 * .00065;
    const speedError = this.permittedSpeed - speed;
    const nearEnd = this.endDistance < .85;
    const protection = nearEnd ? SERVICE_BRAKES[3] : clamp(.10 - speedError * 1.65 - grade - resistance, 0, SERVICE_BRAKES[3])
      * clamp(1 - speedError, 0, 1);
    const service = SERVICE_BRAKES[Math.max(0, -this.notch)];
    this.protectionBrake = protection > Math.max(.14, service) && !this.emergency && !this.locked;
    const demand = this.emergency ? EMERGENCY_BRAKE : this.locked ? SERVICE_BRAKES[3] : Math.max(service, protection);
    this.brake += clamp(demand - this.brake, -2.8 * STEP, (this.emergency ? 6.5 : 2.15) * STEP);
    this.regenerative = this.emergency || this.locked ? 0 : Math.min(this.brake, .91) * clamp((speed - .8) / 4, 0, 1);

    const available = Math.min(1.38, 17.5 / Math.max(1, speed)) * this.driveMass;
    const taper = clamp((speedError + .09) / 1.25, 0, 1);
    const request = demand > .02 || this.notch <= 0 ? 0 : available * this.notch / MAX_NOTCH * taper;
    this.traction += clamp(request - this.traction, -2.5 * STEP, 1.55 * STEP);
    const net = this.traction - this.brake;
    const next = this.locked || (speed <= STOPPED && (request <= 0 || net <= grade + resistance)) ? 0 : Math.max(0, speed + (net - grade - resistance) * STEP);
    this.x = clamp(this.x + this.direction * (next + speed) * .5 * STEP, this.minX, this.maxX);
    this.speed = this.endDistance <= 0 ? 0 : next;
    this.acceleration = speed <= STOPPED && this.speed === 0 ? 0 : (this.speed - speed) / STEP;
  }
}
