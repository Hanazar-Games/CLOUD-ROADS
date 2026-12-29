import { suspensionTuning, vehicleOffset, vehicleProfiles, type Suspension, type VehicleKind, type VehicleProfile, type WheelPoint } from './VehicleConfig';
import { Transmission, type Powertrain } from './Transmission';
import { VehicleEquipment } from './VehicleEquipment';
import type { CollisionEvent } from './VehicleContact';
export interface VehicleInput { throttle: number; steer: number; handbrake: boolean }
export interface SurfaceContact { height: number; grip: number; loose?: true }
export type SurfaceSampler = (x: number, z: number, ceiling?: number, level?: number) => SurfaceContact;
export type MotionConstraint = (car: VehiclePhysics, previousX: number, previousZ: number, dt: number) => boolean;
export interface WheelState { height: number; compression: number; grounded: boolean }
export interface TrailerState { x: number; y: number; z: number; heading: number; pitch: number; roll: number; wheels: WheelState[] }
export interface VehicleBody { x: number; y: number; z: number; heading: number; pitch: number; roll: number; front: number; rear: number }
const STEP = 1 / 120;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const approach = (value: number, target: number, delta: number) => value + clamp(target - value, -delta, delta);
const angle = (value: number) => Math.atan2(Math.sin(value), Math.cos(value));
const wheel = (): WheelState => ({ height: 0, compression: 0, grounded: true });
export const steeringTuning = {
  directness: [0, 0, 1], returnSpeed: [1.2, 0.25, 3], reversalSpeed: [1.25, 0.5, 2.5],
  highSpeedRadius: [70, 50, 400], assistStart: [40, 20, 80],
  leanResponse: [1, 0.5, 2], leanLimit: [40, 20, 50], countersteer: [0.65, 0, 1],
} as const;
export type SteeringTuning = { -readonly [K in keyof typeof steeringTuning]: number };
export const driftDefaults = { driftMinSpeed: 40 / 3.6, driftDelay: 0.35, stabilityAssist: 0.8 } as const;

export class VehiclePhysics {
  readonly profile: Readonly<VehicleProfile>;
  readonly transmission: Transmission;
  readonly equipment = new VehicleEquipment();
  private reverseSelected = false;
  x = 0; y = 0; z = 0; heading = 0;
  gravity = 9.81;
  regeneration = 2;
  regenerating = false;
  trailerBrake = false;
  impact = 0; scrape = 0;
  collision?: CollisionEvent;
  speed = 0; steering = 0; pitch = 0; roll = 0; trip = 0; wheelAngle = 0;
  lateralSpeed = 0; yawRate = 0; tireSlip = 0; handbrake = 0; rearWheelAngle = 0;
  groundedWheelFraction = 1;
  looseWheelFraction = 0;
  paint: number;
  roofOpen = 1;
  ignition: 'off' | 'starting' | 'running' = 'off';
  private ignitionTime = 0;
  braking = false; parked = true; jackknifed = false;
  suspension: Suspension = 3;
  damping = 1;
  powerScale = 1; brakeScale = 1; steeringScale = 1;
  gripScale = 1; handbrakeStrength = 1; countersteerAssist = 0.6;
  driftMinSpeed: number = driftDefaults.driftMinSpeed; driftDelay: number = driftDefaults.driftDelay; stabilityAssist: number = driftDefaults.stabilityAssist;
  rearLock = 0;
  private handbrakeTime = 0;
  private allowDrift = true;
  turningRadius?: number;
  steeringResponse = 1;
  readonly steeringTuning = Object.fromEntries(Object.entries(steeringTuning).map(([key, [value]]) => [key, value])) as SteeringTuning;
  private progressiveSteering = 0;
  speedLimit?: number;
  steeringAssist = true;
  steeringAssistStrength = 1;
  readonly wheels: WheelState[];
  readonly trailers: TrailerState[];
  private vy = 0; private pitchVelocity = 0; private rollVelocity = 0; private accumulator = 0;
  private readonly axleCenter: number;
  private readonly pitchInertia: number;
  private readonly rollInertia: number;
  readonly wheelbase: number;
  readonly rearAxle: number;
  private readonly frontAxle: number;
  private readonly yawInertia: number;
  private longitudinalAcceleration = 0;
  private previousHeading = 0;
  private previousPose = { y: 0, pitch: 0, roll: 0 };
  private previousTrailers: Omit<TrailerState, 'wheels'>[] = [];

  constructor(readonly kind: VehicleKind = 'roadster') {
    this.profile = vehicleProfiles[kind]; this.wheels = this.profile.wheels.map(wheel);
    this.paint = this.profile.paint;
    this.transmission = new Transmission(this.profile);
    this.axleCenter = this.profile.wheels.reduce((sum, p) => sum + p.along, 0) / this.wheels.length;
    this.pitchInertia = this.profile.wheels.reduce((sum, p) => sum + p.along ** 2, 0) / this.wheels.length;
    this.rollInertia = Math.max(0.3, this.profile.wheels.reduce((sum, p) => sum + p.x ** 2, 0) / this.wheels.length);
    const front = this.profile.wheels.filter(p => p.steer), rear = this.profile.wheels.filter(p => !p.steer);
    this.rearAxle = rear.reduce((s, p) => s + p.along, 0) / rear.length;
    this.frontAxle = front.reduce((s, p) => s + p.along, 0) / front.length;
    this.wheelbase = this.frontAxle - this.rearAxle;
    this.yawInertia = (this.profile.chassisLength ** 2 + this.profile.width ** 2) / 7
      + (this.profile.trailers ?? []).reduce((sum, t) => sum + t.wheelbase * 0.35, 0);
    this.trailers = (this.profile.trailers ?? []).map(t => ({ x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, wheels: t.wheels.map(wheel) }));
  }

  get articulations(): number[] { return this.trailers.map((t, i) => angle((i ? this.trailers[i - 1].heading : this.heading) - t.heading)); }
  get articulation(): number { return this.articulations.reduce((a, b) => Math.abs(a) > Math.abs(b) ? a : b, 0); }
  get powertrain(): Powertrain { return this.transmission.powertrain; }
  get reversing(): boolean { return this.reverseSelected && !this.parked && this.ignition === 'running'; }
  setPowertrain(kind: Powertrain): void {
    if (kind === this.powertrain) return;
    this.transmission.selectPowertrain(kind, this.speed);
    this.regenerating = false;
    if (this.ignition === 'starting') this.ignitionTime = kind === 'ev' ? 0.15 : this.profile.mass > 4000 ? 1.25 : 0.75;
  }
  get motionSpeed(): number { return Math.hypot(this.speed, this.lateralSpeed); }
  get driftEnabled(): boolean { return this.allowDrift; }
  set driftEnabled(value: boolean) {
    this.allowDrift = value;
    if (!value) this.lateralSpeed = this.yawRate = this.tireSlip = this.rearLock = this.handbrakeTime = 0;
  }
  get mechanicalLock(): number {
    return this.turningRadius !== undefined && Number.isFinite(this.turningRadius)
      ? Math.min(1.05, Math.atan(this.wheelbase / clamp(this.turningRadius, 3, 100)))
      : Math.min(0.8, this.profile.steer * clamp(this.steeringScale, 0.6, 1.4));
  }
  get slipAngle(): number { return Math.atan2(this.lateralSpeed, Math.max(0.5, Math.abs(this.speed))); }
  get drifting(): boolean { return this.motionSpeed > 3 && Math.abs(this.slipAngle) > 0.08 && this.tireSlip > 0.1; }
  get engineRpm(): number { return this.ignition === 'off' ? 0 : this.ignition === 'starting' ? this.powertrain === 'ev' ? 0 : 240 : this.transmission.rpm; }
  toggleIgnition(): void {
    this.ignition = this.ignition === 'off' ? 'starting' : 'off';
    if (this.ignition === 'off') this.reverseSelected = false;
    this.ignitionTime = this.powertrain === 'ev' ? 0.15 : this.profile.mass > 4000 ? 1.25 : 0.75;
  }
  get maxSpeed(): number { return this.speedLimit ?? this.profile.maxSpeed; }
  configureSteering(values: Partial<SteeringTuning>): void {
    for (const key of Object.keys(steeringTuning) as (keyof SteeringTuning)[]) {
      const value = values[key], [, min, max] = steeringTuning[key];
      if (value !== undefined && Number.isFinite(value)) this.steeringTuning[key] = clamp(value, min, max);
    }
  }
  get steeringLock(): number {
    if (!this.steeringAssist) return this.mechanicalLock;
    const config = this.profile, stability = this.profile.shape === 'motorcycle' ? 8 : Math.min(8, this.gravity * config.width / (2 * config.cg) * 0.7);
    const speed = this.motionSpeed, kmh = speed * 3.6, strength = clamp(this.steeringAssistStrength, 0.25, 2);
    const { assistStart, highSpeedRadius } = this.steeringTuning;
    const low = this.mechanicalLock / (1 + speed * Math.sqrt(strength) / 28);
    const blend = clamp((kmh - assistStart) / (100 - assistStart), 0, 1);
    const radius = highSpeedRadius * (kmh / 100) ** 2 * strength;
    const high = Math.min(low, Math.atan(this.wheelbase * (stability / 8) / Math.max(1, radius)));
    return low + (high - low) * blend * blend * (3 - 2 * blend);
  }
  setSpeedLimit(kmh?: number): void {
    if (kmh !== undefined && !Number.isFinite(kmh)) return;
    this.speedLimit = kmh === undefined ? undefined : clamp(kmh, 20, 400) / 3.6;
    this.transmission.maxSpeed = this.maxSpeed;
  }
  park(): void {
    this.collision = undefined;
    this.reverseSelected = false;
    this.impact = this.scrape = 0;
    this.speed = this.lateralSpeed = this.vy = this.pitchVelocity = this.rollVelocity = this.accumulator = 0;
    this.yawRate = this.handbrake = this.tireSlip = this.longitudinalAcceleration = this.rearLock = this.handbrakeTime = 0;
    this.transmission.reset(); this.trailerBrake = this.regenerating = false;
    this.parked = true; this.braking = false; this.saveMotion();
    this.progressiveSteering = this.steering;
  }
  wheelSteering(point: WheelPoint): number {
    const curvature = Math.tan(this.steering) / this.wheelbase;
    return point.steer ? Math.atan((point.along - this.rearAxle) * curvature / (1 - point.x * curvature)) : 0;
  }
  hitch(index = 0): { x: number; y: number; z: number } {
    const parent = index ? this.trailers[index - 1] : this;
    const along = this.profile.trailers?.[index].hitchAlong ?? 0;
    const offset = vehicleOffset(0, along, parent.pitch, parent.roll);
    return { x: parent.x - Math.sin(parent.heading) * offset.z, y: parent.y + offset.y,
      z: parent.z + Math.cos(parent.heading) * offset.z };
  }

  reset(x: number, z: number, heading: number, surface: SurfaceSampler, preserveTrip = false, trailerHeadings: readonly number[] = [], preservePowertrain = false): void {
    this.collision = undefined;
    this.reverseSelected = false;
    this.impact = this.scrape = 0;
    this.x = x; this.z = z; this.heading = this.previousHeading = heading;
    this.speed = this.lateralSpeed = this.steering = this.pitch = this.roll = this.wheelAngle = this.rearWheelAngle = 0;
    this.progressiveSteering = 0;
    this.yawRate = this.handbrake = this.tireSlip = this.longitudinalAcceleration = this.rearLock = this.handbrakeTime = 0;
    this.vy = this.pitchVelocity = this.rollVelocity = this.accumulator = 0;
    this.parked = true; this.braking = this.jackknifed = this.regenerating = this.trailerBrake = false;
    if (!preservePowertrain) this.transmission.reset();
    if (!preserveTrip) this.trip = 0;
    // Estimate the deck near the center before selecting a layer at distant axles.
    const sin = Math.sin(heading), cos = Math.cos(heading);
    const front = surface(x + sin, z - cos).height, rear = surface(x - sin, z + cos).height;
    this.y = (front + rear) / 2 + this.profile.radius + this.profile.rest;
    this.pitch = Math.atan(clamp((front - rear) / 2, -.4, .4));
    const contacts = this.contacts(surface), grade = this.slope(contacts, 'along'), bank = this.slope(contacts, 'x');
    this.pitch = Math.atan(grade); this.roll = this.profile.shape === 'motorcycle' ? 0 : Math.atan(bank * Math.cos(this.pitch));
    const settled = this.contacts(surface);
    this.y = settled.reduce((sum, contact) => sum + contact.height, 0) / settled.length - this.axleCenter * Math.sin(this.pitch)
      + this.profile.radius + this.profile.rest - this.gravity / suspensionTuning(this.suspension, this.profile).spring;
    this.syncWheels(settled);
    this.trailers.forEach((t, i) => { t.heading = trailerHeadings[i] ?? heading; t.pitch = this.pitch; t.roll = this.roll; });
    this.updateTrailer(0, surface, true);
    this.saveMotion();
  }

  update(dt: number, input: VehicleInput, surface: SurfaceSampler, constrain?: MotionConstraint): boolean {
    if (!Number.isFinite(dt) || dt <= 0) return false;
    let hit = false;
    if (!constrain) this.saveMotion();
    this.accumulator += Math.min(dt, 0.1);
    while (this.accumulator + 1e-10 >= STEP) {
      const x = this.x, z = this.z, trip = this.trip;
      if (constrain) this.saveMotion();
      this.step(input, surface); this.accumulator = Math.max(0, this.accumulator - STEP);
      if (constrain?.(this, x, z, STEP)) {
        hit = true;
        this.trip = trip + Math.min(this.trip - trip, Math.hypot(this.x - x, this.z - z));
      }
    }
    return hit;
  }

  restoreHeading(surface: SurfaceSampler): void {
    const vx = Math.sin(this.heading) * this.speed + Math.cos(this.heading) * this.lateralSpeed;
    const vz = -Math.cos(this.heading) * this.speed + Math.sin(this.heading) * this.lateralSpeed;
    this.heading = this.previousHeading;
    this.yawRate = 0;
    this.speed = vx * Math.sin(this.heading) - vz * Math.cos(this.heading);
    this.lateralSpeed = vx * Math.cos(this.heading) + vz * Math.sin(this.heading);
    if (!this.driftEnabled) this.lateralSpeed = 0;
    this.trailers.forEach((t, i) => { t.heading = this.previousTrailers[i].heading; Object.assign(t, this.hitch(i)); });
    this.syncWheels(this.contacts(surface)); this.updateTrailer(0, surface);
  }

  slideMotion(dx: number, dz: number, nx: number, nz: number, dt: number, surface: SurfaceSampler): void {
    const sin = Math.sin(this.heading), cos = Math.cos(this.heading);
    let vx = sin * this.speed + cos * this.lateralSpeed, vz = -cos * this.speed + sin * this.lateralSpeed;
    const inward = Math.min(0, vx * nx + vz * nz);
    vx -= nx * inward; vz -= nz * inward;
    this.impact = Math.max(this.impact, -inward);
    if (inward < -0.02) this.scrape = Math.max(this.scrape, Math.hypot(vx, vz) * Math.min(1, -inward * 2));
    const length = Math.hypot(vx, vz), friction = Math.max(0, 1 - Math.abs(inward) * 0.04 / Math.max(0.01, length));
    vx *= friction; vz *= friction;
    if (inward < 0 && length > 0.1) {
      const target = Math.atan2(vx * Math.sign(this.speed || 1), -vz * Math.sign(this.speed || 1));
      this.heading += clamp(angle(target - this.heading), -1.5 * dt, 1.5 * dt);
      this.yawRate *= Math.exp(-8 * dt);
    }
    this.x += dx; this.z += dz;
    this.speed = vx * Math.sin(this.heading) - vz * Math.cos(this.heading);
    this.lateralSpeed = vx * Math.cos(this.heading) + vz * Math.sin(this.heading);
    if (!this.driftEnabled) this.lateralSpeed = 0;
    this.syncWheels(this.contacts(surface)); this.updateTrailer(0, surface);
  }

  bodies(x = this.x, z = this.z, previous = false): VehicleBody[] {
    const body = previous ? { ...this.previousPose, heading: this.previousHeading } : this;
    const bodies: VehicleBody[] = [{ x, z, y: body.y, heading: body.heading, pitch: body.pitch, roll: body.roll,
      front: this.profile.chassisLength / 2, rear: -this.profile.chassisLength / 2 }];
    (previous ? this.previousTrailers : this.trailers).forEach((trailer, i) => {
      const config = this.profile.trailers![i]; bodies.push({ ...trailer, front: config.front, rear: config.front - config.length });
    });
    return bodies;
  }

  private saveMotion(): void {
    this.previousHeading = this.heading;
    this.previousPose = { y: this.y, pitch: this.pitch, roll: this.roll };
    this.previousTrailers = this.trailers.map(({ x, y, z, heading, pitch, roll }) => ({ x, y, z, heading, pitch, roll }));
  }

  private contacts(surface: SurfaceSampler): SurfaceContact[] {
    const sin = Math.sin(this.heading), cos = Math.cos(this.heading);
    return this.profile.wheels.map(p => {
      const offset = vehicleOffset(p.x, p.along, this.pitch, this.roll);
      return surface(this.x + cos * offset.x - sin * offset.z, this.z + sin * offset.x + cos * offset.z,
        Infinity, this.y + offset.y - this.profile.radius - this.profile.rest);
    });
  }

  private slope(contacts: SurfaceContact[], axis: 'x' | 'along'): number {
    const points = this.profile.wheels, center = axis === 'along' ? this.axleCenter : 0;
    let rise = 0, spread = 0;
    for (let i = 0; i < points.length; i++) {
      const offset = points[i][axis] - center;
      rise += offset * (contacts[i].height - contacts[0].height);
      spread += offset * offset;
    }
    const slope = rise / Math.max(.001, spread);
    return axis === 'along' ? slope / Math.cos(this.pitch)
      : (slope + this.slope(contacts, 'along') * Math.sin(this.roll) * Math.sin(this.pitch)) / Math.cos(this.roll);
  }

  private syncWheels(contacts: SurfaceContact[]): void {
    const { radius, rest, travel } = this.profile;
    let grounded = 0, loose = 0;
    for (let i = 0; i < this.wheels.length; i++) {
      const p = this.profile.wheels[i], wheel = this.wheels[i];
      const mount = this.y + vehicleOffset(p.x, p.along, this.pitch, this.roll).y, ground = contacts[i].height + radius;
      wheel.height = Math.max(ground, mount - rest);
      wheel.compression = clamp(rest - (mount - ground), 0, travel);
      wheel.grounded = mount - ground < rest + 0.02;
      if (wheel.grounded) {
        grounded++;
        if (contacts[i].loose) loose++;
      }
    }
    this.groundedWheelFraction = grounded / this.wheels.length;
    this.looseWheelFraction = grounded ? loose / grounded : 0;
  }

  private step(input: VehicleInput, surface: SurfaceSampler): void {
    this.impact *= Math.exp(-STEP * 14); this.scrape *= Math.exp(-STEP * 10);
    if (this.ignition === 'starting') {
      this.ignitionTime -= STEP;
      if (this.ignitionTime <= 0) this.ignition = 'running';
    }
    const contacts = this.contacts(surface), { spring, damping } = suspensionTuning(this.suspension, this.profile, this.damping), config = this.profile;
    const throttle = clamp(input.throttle, -1, 1), count = this.wheels.length;
    if (this.ignition !== 'running') this.reverseSelected = false;
    else if (Math.abs(this.speed) < 0.2 && throttle) this.reverseSelected = throttle < 0;
    else if (this.speed > 0.2) this.reverseSelected = false;
    if (throttle && !input.handbrake && this.ignition === 'running') this.parked = false;
    const gripScale = clamp(this.gripScale, 0.25, 1.5);
    const grip = contacts.reduce((sum, c, i) => sum + c.grip * Number(this.wheels[i].grounded), 0) / count * gripScale;
    const trailerContacts = this.trailers.flatMap((_, i) => this.trailerContacts(surface, i));
    const trailerWheels = this.trailers.flatMap(t => t.wheels);
    const trailerGrip = trailerContacts.reduce((sum, c, i) => sum + c.grip * Number(trailerWheels[i].grounded) * gripScale, 0) / Math.max(1, trailerContacts.length);
    const brakingGrip = (grip * count + trailerGrip * trailerContacts.length) / (count + trailerContacts.length);
    const grade = this.slope(contacts, 'along'), oldSpeed = this.speed;
    const tractorShare = this.trailers.length ? Math.min(0.4, 10000 / config.mass) : 1;
    const trailerGrade = this.trailers.reduce((sum, t) => sum + Math.sin(t.pitch), 0) / Math.max(1, this.trailers.length);
    const slopeForce = this.gravity * (grade / Math.hypot(1, grade) * tractorShare + trailerGrade * (1 - tractorShare));
    this.handbrake = approach(this.handbrake, input.handbrake ? clamp(this.handbrakeStrength, 0.4, 1) : 0, STEP * (input.handbrake ? 6 : 3));
    this.handbrakeTime = input.handbrake ? this.handbrakeTime + STEP : 0;
    const startDrift = Math.abs(input.steer) >= 0.15 && this.motionSpeed >= clamp(this.driftMinSpeed, 0, 80 / 3.6);
    const holdDrift = this.rearLock > 0.05 && this.motionSpeed > 2;
    const deliberate = this.driftEnabled && input.handbrake && this.handbrakeTime >= clamp(this.driftDelay, 0, 0.8) && (startDrift || holdDrift);
    this.rearLock = approach(this.rearLock, deliberate ? this.handbrake : 0, STEP * (deliberate ? 5 : 3));
    const rearLoad = clamp(this.frontAxle / this.wheelbase + this.longitudinalAcceleration * Math.sign(this.speed || 1) * config.cg / (this.gravity * this.wheelbase), 0.18, 0.8);
    const parking = this.parked || input.handbrake && this.motionSpeed < 1;
    const rearOnly = this.driftEnabled && (startDrift || holdDrift) && this.handbrake > 0 && !parking && throttle * this.speed >= 0;
    this.regenerating = this.powertrain === 'ev' && this.ignition === 'running' && !parking && Math.abs(throttle) < 0.01
      && this.motionSpeed > 0.1 && this.regeneration > 0 && grip > 0;
    this.braking = this.regenerating || this.trailerBrake || input.handbrake || this.handbrake > 0.01 || throttle * this.speed < 0;
    this.transmission.update(STEP, this.speed, this.parked || this.ignition !== 'running' ? 0 : throttle, grade);
    if (parking || this.braking) {
      const service = throttle * this.speed < 0 ? Math.abs(throttle) : 0;
      const regeneration = this.regenerating ? Math.min(0.65 * clamp(this.regeneration, 0, 3), this.gravity * 0.35 * grip) : 0;
      const trailerService = this.trailerBrake && this.trailers.length ? Math.min(config.brake * 0.45, this.gravity * 0.45) * trailerGrip : 0;
      const rearProjection = Math.abs(this.speed) / Math.max(0.1, Math.hypot(this.speed, this.lateralSpeed + this.yawRate * this.rearAxle));
      const handbrakeGrip = rearOnly ? this.axleGrip(contacts, false) * rearLoad * rearProjection : brakingGrip;
      const deceleration = parking ? Math.min(config.brake * 1.2, this.gravity * 0.94) * brakingGrip
        : Math.max(Math.min(this.gravity * 0.94, config.brake * clamp(this.brakeScale, 0.5, 1.5)) * brakingGrip * service,
          this.gravity * 0.78 * handbrakeGrip * this.handbrake, regeneration, trailerService);
      this.speed = approach(this.speed - slopeForce * STEP, 0, deceleration * STEP);
    } else {
      const engine = Math.min(config.force, config.power / Math.max(2, Math.abs(this.speed))) * clamp(this.powerScale, 0.5, 1.5) / config.mass;
      const drive = (this.ignition === 'running' ? throttle : 0) * Math.min(engine, this.gravity * 0.94) * grip * (throttle < 0 ? 0.55 : this.transmission.driveScale);
      this.speed += (drive - slopeForce) * STEP;
      const engineBrake = this.ignition === 'running' && Math.abs(throttle) < 0.01
        ? Math.min(this.transmission.engineBrake, this.gravity * 0.15) * grip : 0;
      this.speed = approach(this.speed, 0, (engineBrake + 0.14 + config.drag * this.speed ** 2 / config.mass + Math.max(0, 1 - grip) * 0.5) * STEP);
    }
    this.speed = clamp(this.speed, -config.reverseSpeed, this.maxSpeed);
    const steeringLock = this.steeringLock;
    const slide = Math.sign(this.slipAngle) * Math.max(0, Math.abs(this.slipAngle) - 0.08);
    const correction = this.motionSpeed > 3 ? slide * clamp(this.countersteerAssist, 0, 1) * Math.sign(this.speed || 1) : 0;
    const countersteering = input.steer * slide * Math.sign(this.speed || 1) > 0;
    const mechanicalLock = this.mechanicalLock;
    const bike = this.profile.shape === 'motorcycle';
    let targetSteer = clamp(clamp(input.steer, -1, 1) * (countersteering && !bike ? mechanicalLock : steeringLock) + (bike ? 0 : correction), -mechanicalLock, mechanicalLock);
    if (!bike && !countersteering && this.motionSpeed > 3) {
      const lateralBudget = Math.sqrt(Math.max(0, (this.gravity * grip * 0.85) ** 2 - this.longitudinalAcceleration ** 2));
      const stableLock = Math.atan(lateralBudget * this.wheelbase / Math.max(1, this.speed ** 2));
      const assist = clamp(this.stabilityAssist, 0, 1) * (1 - this.rearLock);
      targetSteer += (clamp(targetSteer, -stableLock, stableLock) - targetSteer) * assist;
    }
    const tuning = this.steeringTuning;
    const response = Math.abs(input.steer) < 0.001 ? tuning.returnSpeed
      : targetSteer * this.progressiveSteering < 0 ? tuning.reversalSpeed : 1;
    this.progressiveSteering = approach(this.progressiveSteering, targetSteer,
      config.steerRate * clamp(this.steeringResponse, 0.25, 2) * response
      * (countersteering ? 1 : Math.max(0.08, Math.min(1, (steeringLock + Math.abs(correction)) / config.steer))) * STEP);
    this.steering = this.progressiveSteering * (1 - tuning.directness) + targetSteer * tuning.directness;
    let riding = 0, leanLimit = 0, desiredLean = 0;
    if (bike) {
      const blend = clamp((this.speed - 3) / 5, 0, 1);
      riding = blend * blend * (3 - 2 * blend) * (1 - this.handbrake);
      const lateralBudget = Math.sqrt(Math.max(0, (this.gravity * grip * 0.75) ** 2 - this.longitudinalAcceleration ** 2));
      leanLimit = Math.min(tuning.leanLimit * Math.PI / 180, Math.atan(lateralBudget / this.gravity));
      desiredLean = -clamp(Math.atan(this.speed ** 2 * Math.tan(this.steering) / (this.wheelbase * this.gravity)), -leanLimit, leanLimit);
      // At road speed the rider initiates lean with a short opposite steering input.
      const balanced = Math.atan(-Math.tan(this.roll) * this.gravity * this.wheelbase / Math.max(1, this.speed ** 2));
      const initiation = (desiredLean - this.roll) * 0.045 * tuning.countersteer;
      const balanceYaw = -Math.tan(this.roll) * this.gravity / Math.max(3, this.speed);
      const balanceCorrection = clamp((balanceYaw - this.yawRate) * 0.12, -0.12, 0.12);
      this.steering = clamp(this.steering * (1 - riding) + (balanced + initiation + balanceCorrection) * riding + correction, -mechanicalLock, mechanicalLock);
    }
    this.longitudinalAcceleration = (this.speed - oldSpeed) / STEP + slopeForce;
    const lateralAcceleration = this.updateTires(contacts, rearLoad, brakingGrip, parking, rearOnly);
    this.x += (Math.sin(this.heading) * this.speed + Math.cos(this.heading) * this.lateralSpeed) * STEP;
    this.z += (-Math.cos(this.heading) * this.speed + Math.sin(this.heading) * this.lateralSpeed) * STEP;
    this.trip += Math.hypot(this.speed, this.lateralSpeed) * STEP;
    this.wheelAngle = (this.wheelAngle + this.speed * STEP / config.radius) % (Math.PI * 2);
    this.rearWheelAngle = (this.rearWheelAngle + this.speed * (1 - this.rearLock) * STEP / config.radius) % (Math.PI * 2);
    let lift = -this.gravity, pitchForce = 0, rollForce = 0;
    const next = this.contacts(surface);
    for (let i = 0; i < count; i++) {
      const p = config.wheels[i];
      const extension = this.y + vehicleOffset(p.x, p.along, this.pitch, this.roll).y - contacts[i].height - config.radius;
      const groundSpeed = (next[i].height - contacts[i].height) / STEP;
      const velocity = this.vy + this.pitchVelocity * p.along + this.rollVelocity * p.x - groundSpeed;
      const force = extension < config.rest ? clamp((config.rest - extension) * spring - velocity * damping, 0, 80) / count : 0;
      lift += force; pitchForce += force * p.along; rollForce += force * p.x;
    }
    this.vy += lift * STEP; this.y += this.vy * STEP;
    this.pitchVelocity += (pitchForce / this.pitchInertia + (this.longitudinalAcceleration - slopeForce) * config.cg * 0.22 / Math.max(1, this.pitchInertia) - this.pitchVelocity * 2) * STEP;
    if (bike) {
      const grounded = this.wheels.some(w => w.grounded);
      const gripLean = -clamp(Math.atan(lateralAcceleration / this.gravity), -leanLimit, leanLimit);
      const lean = grounded ? desiredLean * riding + gripLean * (1 - riding) : this.roll;
      this.rollVelocity += ((lean - this.roll) * 45 * tuning.leanResponse ** 2 - this.rollVelocity * 13 * tuning.leanResponse) * STEP;
    } else this.rollVelocity += (rollForce / this.rollInertia + lateralAcceleration * config.cg * 0.3 - this.rollVelocity * 3) * STEP;
    this.pitch = clamp(this.pitch + this.pitchVelocity * STEP, -0.65, 0.65);
    const rollLimit = bike ? tuning.leanLimit * Math.PI / 180 : 0.7;
    this.roll = clamp(this.roll + this.rollVelocity * STEP, -rollLimit, rollLimit);
    let floor = -Infinity, support = 0;
    for (let i = 0; i < count; i++) {
      const p = config.wheels[i];
      const limit = next[i].height + config.radius + config.rest - config.travel - vehicleOffset(p.x, p.along, this.pitch, this.roll).y;
      if (limit > floor) { floor = limit; support = i; }
    }
    if (this.y < floor) {
      this.y = floor;
      const groundSpeed = (next[support].height - contacts[support].height) / STEP;
      this.vy = Math.max(Math.min(0, groundSpeed), this.vy);
    }
    this.syncWheels(next); this.updateTrailer(STEP, surface);
  }

  private axleGrip(contacts: SurfaceContact[], front: boolean): number {
    let grip = 0, count = 0;
    for (let i = 0; i < this.wheels.length; i++) if (this.profile.wheels[i].steer === front) {
      grip += contacts[i].grip * Number(this.wheels[i].grounded); count++;
    }
    return grip / count * clamp(this.gripScale, 0.25, 1.5);
  }

  private updateTires(contacts: SurfaceContact[], rearLoad: number, brakingGrip: number, parking: boolean, rearOnly: boolean): number {
    if (!this.driftEnabled) {
      this.lateralSpeed = this.tireSlip = 0;
      const grounded = this.wheels.some(w => w.grounded);
      const lateralLimit = Math.max(0.1, Math.min(6, this.gravity * brakingGrip * 0.85));
      const desiredYaw = this.speed * Math.tan(this.steering) / this.wheelbase;
      this.yawRate = grounded ? clamp(desiredYaw, -lateralLimit / Math.max(0.5, Math.abs(this.speed)), lateralLimit / Math.max(0.5, Math.abs(this.speed))) : 0;
      this.heading += this.yawRate * STEP;
      return this.speed * this.yawRate;
    }
    let lateral = 0, longitudinal = 0, torque = 0, slip = 0;
    const inertia = this.yawInertia;
    for (const front of [true, false]) {
      const along = front ? this.frontAxle : this.rearAxle, load = front ? 1 - rearLoad : rearLoad;
      let grip = this.axleGrip(contacts, front);
      if (!rearOnly && (this.braking || parking)) grip = Math.min(grip, brakingGrip);
      const steer = front ? this.steering : 0, sin = Math.sin(steer), cos = Math.cos(steer);
      const sideways = (this.lateralSpeed + this.yawRate * along) * cos - this.speed * sin;
      const speed = this.speed * cos + (this.lateralSpeed + this.yawRate * along) * sin;
      const slipAngle = Math.atan2(sideways, Math.max(3, Math.abs(speed)));
      const capacity = grip * this.gravity * load;
      const demand = Math.abs(this.longitudinalAcceleration) * (rearOnly ? Number(!front) : load);
      const limit = Math.sqrt(Math.max(0, capacity ** 2 - demand ** 2));
      const stiffness = this.gravity * load * 12;
      const rollingForce = clamp(-slipAngle * stiffness, -limit, limit);
      const lockedForce = -sideways / Math.max(0.5, Math.hypot(speed, sideways)) * capacity * 0.78;
      const force = !front && rearOnly ? rollingForce * (1 - this.rearLock) + lockedForce * this.rearLock : rollingForce;
      lateral += force * cos; longitudinal -= force * sin; torque += force * cos * along;
      if (grip > 0) slip = Math.max(slip, Math.abs(sideways) / 6, !front ? this.rearLock * Math.abs(speed) / 20 : 0);
    }
    const energy = this.speed ** 2 + this.lateralSpeed ** 2 + inertia * this.yawRate ** 2;
    this.longitudinalAcceleration += longitudinal;
    this.speed += longitudinal * STEP; this.lateralSpeed += lateral * STEP; this.yawRate += torque / inertia * STEP;
    // Tire friction dissipates total planar energy, including body rotation.
    const nextEnergy = this.speed ** 2 + this.lateralSpeed ** 2 + inertia * this.yawRate ** 2;
    const damping = nextEnergy > energy ? Math.sqrt(energy / nextEnergy) : 1;
    this.speed *= damping; this.lateralSpeed *= damping; this.yawRate *= damping;
    const turn = this.yawRate * STEP, speed = this.speed, sideways = this.lateralSpeed;
    this.heading += turn;
    this.speed = speed * Math.cos(turn) + sideways * Math.sin(turn);
    this.lateralSpeed = sideways * Math.cos(turn) - speed * Math.sin(turn);
    this.tireSlip = clamp(slip, 0, 1);
    if (parking && this.motionSpeed < 0.05 && Math.abs(this.yawRate) < 0.05) {
      this.speed = this.lateralSpeed = this.yawRate = this.tireSlip = 0;
    }
    return lateral;
  }

  private updateTrailer(dt: number, surface: SurfaceSampler, reset = false): void {
    this.jackknifed = false;
    for (let index = 0; index < this.trailers.length; index++) {
      const trailer = this.trailers[index], config = this.profile.trailers![index];
      const parent = index ? this.trailers[index - 1] : this;
      const hitch = this.hitch(index), dx = hitch.x - trailer.x, dz = hitch.z - trailer.z;
      if (!reset) trailer.heading += (Math.cos(trailer.heading) * dx + Math.sin(trailer.heading) * dz) / (config.wheelbase * Math.cos(trailer.pitch));
      const articulation = angle(parent.heading - trailer.heading), limit = Math.PI * 0.43;
      if (Math.abs(articulation) > limit) { this.jackknifed = true; trailer.heading = parent.heading - clamp(articulation, -limit, limit); this.speed = this.lateralSpeed = this.yawRate = 0; }
      Object.assign(trailer, hitch);
      const contacts = this.trailerContacts(surface, index);
      const ground = contacts.reduce((sum, c) => sum + c.height, 0) / contacts.length;
      const ride = this.profile.radius + this.profile.rest - this.gravity / suspensionTuning(this.suspension, this.profile).spring;
      const target = clamp(Math.atan2(trailer.y - ground - ride, config.wheelbase * Math.cos(trailer.pitch)), -0.65, 0.65);
      const blend = reset ? 1 : 1 - Math.exp(-Math.sqrt(suspensionTuning(this.suspension, this.profile).spring) * dt);
      const bank = config.wheels.reduce((s, p, i) => s + p.x * contacts[i].height, 0) / config.wheels.reduce((s, p) => s + p.x ** 2, 0);
      const sideSlope = (bank + Math.tan(target) * Math.sin(trailer.roll) * Math.sin(trailer.pitch)) / Math.cos(trailer.roll);
      trailer.roll += (clamp(Math.atan(sideSlope * Math.cos(target)), -0.5, 0.5) - trailer.roll) * blend;
      trailer.pitch += (target - trailer.pitch) * blend;
      const settled = reset ? this.trailerContacts(surface, index) : contacts;
      config.wheels.forEach((p, i) => {
        const mount = trailer.y + vehicleOffset(p.x, p.along, trailer.pitch, trailer.roll).y, wheel = trailer.wheels[i];
        const ground = settled[i].height + this.profile.radius;
        wheel.height = Math.max(ground, mount - this.profile.rest);
        wheel.compression = clamp(this.profile.rest - mount + ground, 0, this.profile.travel);
        wheel.grounded = mount - ground < this.profile.rest + 0.03;
      });
    }
  }

  private trailerContacts(surface: SurfaceSampler, index: number): SurfaceContact[] {
    const trailer = this.trailers[index], config = this.profile.trailers?.[index];
    if (!trailer || !config) return [];
    return config.wheels.map(p => {
      const offset = vehicleOffset(p.x, p.along, trailer.pitch, trailer.roll);
      return surface(trailer.x + Math.cos(trailer.heading) * offset.x - Math.sin(trailer.heading) * offset.z,
        trailer.z + Math.sin(trailer.heading) * offset.x + Math.cos(trailer.heading) * offset.z,
        Infinity, trailer.y + offset.y - this.profile.radius - this.profile.rest);
    });
  }
}
