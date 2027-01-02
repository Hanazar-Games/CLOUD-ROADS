import { AIRPORT_METRO_MODELS, AIRPORT_FREIGHT_MODELS, metroAirportLane, DEFAULT_METRO_CONSIST, DEFAULT_METRO_MODEL, DEFAULT_RAIL_TUNING, FREIGHT_LOCOMOTIVE_LENGTH, METRO_COUPLER_GAP, METRO_MODELS, RAIL_BOGIE_FRACTION, RAIL_CARGO_TYPES, freightModel, railSpeed,
  type MetroConsist, type MetroModelId, type RailCargo, type RailControls, type RailFreight, type RailRoute, type RailTuning } from './MetroConfig';
import { MetroLine, type MetroStation, type RailDepot } from './MetroLine';

const MAX_NOTCH = 4;
const MAX_BRAKE = -3;
const STOPPED = .08;
const STEP = 1 / 120;
const OPEN_TIME = 1.72, CLOSE_TIME = 1.64, DOOR_WARNING = .36, DEPARTURE_HOLD = 1;
// Bound jerk, not the requested speed or peak effort, even for extreme custom settings.
const MAX_EFFORT_CHANGE = 120 * STEP;
const SERVICE_BRAKES = [0, .45, .85, 1.35];
const EMERGENCY_BRAKE = 2.15;
const approachDeceleration = .82;
const curvePreviewDistances = [0, 20, 45, 80, 135, 220, 350, 540, 800];

const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, value));
type TrackPoint = ReturnType<MetroLine['track']>;

export class MetroPhysics {
  x: number;
  readonly length: number;
  readonly vehicleLengths: readonly number[];
  readonly maxNotch: number;
  readonly massTonnes: number;
  readonly cargos: readonly RailCargo[];
  readonly locomotives: number;
  readonly diesel: boolean;
  private readonly driveMass: number;
  private readonly offsets: readonly number[];
  private readonly pathOffsets: readonly number[];
  private readonly path = new Map<number, TrackPoint>();
  private readonly carBodies = new Map<number, { body: TrackPoint; front: TrackPoint; rear: TrackPoint }>();
  private pathX = NaN;
  private pathRoute: RailRoute = 'main';
  private pathLane = 0;
  private readonly modelDecel: number;
  private doorTravel = 0;
  private doorWarning = 0;
  private departureHold = 0;
  private readonly tractionForce: number;
  private readonly tractionPower: number;
  private curvatureCell = NaN;
  private lateralCurvature = 0;
  private offRailTime = 0;
  private previewCell = NaN;
  private previewDirection: 1 | -1 = 1;
  private curveLimit = Infinity;
  private accumulator = 0;
  route: RailRoute = 'main';
  sidingSelected = false;
  depot?: RailDepot;
  destination?: MetroStation;
  lane = 0;
  private readonly paths = new Map<number, { station: MetroStation; lane: number; skippedLane?: number }>();
  controls: RailControls = 'simulation';
  pipePressure = 500;
  airNotch = 0;
  powered = true;
  private simpleInput: -1 | 0 | 1 = 0;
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
  derailed = false;
  derailSide = 0;

  constructor(readonly line = new MetroLine(), readonly consist: MetroConsist = DEFAULT_METRO_CONSIST, readonly freight?: RailFreight,
    private settings: RailTuning = DEFAULT_RAIL_TUNING, public model: MetroModelId = DEFAULT_METRO_MODEL, private readonly westboundFreight = false) {
    this.x = line.stations[0].x;
    const locomotive = freight && freightModel(freight);
    this.locomotives = freight ? freight.locomotives ?? 1 : 0;
    this.cargos = !freight ? [] : freight.mix
      ? RAIL_CARGO_TYPES.flatMap(type => Array<RailCargo>(freight.mix![type]).fill(type))
      : Array<RailCargo>(freight.wagons).fill(freight.cargo);
    this.diesel = locomotive ? locomotive.supply === 'diesel' : false;
    if (freight) {
      const heads = Array<number>(this.locomotives).fill(FREIGHT_LOCOMOTIVE_LENGTH);
      const wagons = this.cargos.map(() => freight.wagonLength);
      this.vehicleLengths = westboundFreight ? [...heads, ...wagons] : [...wagons, ...heads];
    } else this.vehicleLengths = Array<number>(consist.cars).fill(consist.carLength);
    this.length = this.vehicleLengths.reduce((sum, length) => sum + length, 0) + (this.vehicleLengths.length - 1) * METRO_COUPLER_GAP;
    let left = -this.length / 2;
    this.offsets = this.vehicleLengths.map(length => {
      const center = left + length / 2;
      left += length + METRO_COUPLER_GAP;
      return center;
    });
    this.pathOffsets = [...new Set([0, ...this.offsets])].sort((a, b) => a - b);
    this.massTonnes = freight && locomotive ? locomotive.mass * this.locomotives + this.cargos.length * (24 + freight.load)
      : 42 * consist.cars * consist.carLength / DEFAULT_METRO_CONSIST.carLength;
    this.driveMass = freight ? this.massTonnes : DEFAULT_METRO_CONSIST.carLength / consist.carLength;
    this.tractionForce = locomotive ? locomotive.force * this.locomotives : 0;
    this.tractionPower = locomotive ? locomotive.power * this.locomotives : 0;
    this.modelDecel = freight ? .96 - .20 * freight.load / 75 : SERVICE_BRAKES[3];
    this.maxNotch = freight ? 8 : MAX_NOTCH;
  }

  get tuning(): RailTuning { return this.settings; }
  set tuning(value: RailTuning) {
    this.settings = value;
    if (!value.derailment) {
      this.offRailTime = 0;
      this.curvatureCell = NaN;
      if (this.derailed) this.resetAt(this.x);
    }
  }

  get minX(): number {
    const start = (this.route === 'main' || this.route === 'siding') && this.lane === 0 ? this.line.railStart : this.routeStart;
    return start + this.length / 2 + 3;
  }
  get routeStart(): number {
    return this.route === 'yard' ? this.line.yardStart : this.route === 'airport' ? this.line.airport.start
      : this.lane > 0 ? this.line.parallelStart : this.line.start;
  }
  get maglev(): boolean { return !this.freight && this.model === 'maglev'; }
  get hasSupply(): boolean { return this.diesel || this.line.geometry.supply !== 'none'; }
  get airportLane(): number {
    if (!this.freight) return metroAirportLane(this.model);
    const id = this.freight.model ?? 'atlas';
    return AIRPORT_METRO_MODELS.length + AIRPORT_FREIGHT_MODELS.indexOf(id === 'tundra' ? 'summit' : id === 'canyon' ? 'ridge' : id);
  }

  get airportStop(): MetroStation {
    const x = this.line.airport.stop - this.length / 2;
    return { id: -1, name: '机场总站', x, roadEnd: this.line.centerZ(x, 'airport', this.lane) - 4.45 };
  }

  get airportPlatform(): boolean {
    return this.route === 'airport' && this.stopped && Math.abs(this.x - this.airportStop.x) < 5;
  }

  carOffset(index: number): number { return this.offsets[index]; }
  private cargoIndex(index: number): number { return this.westboundFreight ? this.vehicleLengths.length - 1 - index : index; }
  cargoAt(index: number) { return this.cargos[this.cargoIndex(index)]; }
  reinforcedWagon(index: number): boolean {
    return this.freight?.wagonStyle === 'reinforced' || this.freight?.wagonStyle === 'alternating' && this.cargoIndex(index) % 2 === 1;
  }

  get serviceLane() { return this.route === 'airport' ? this.line.airportMainLane(this.lane) : this.lane; }

  stationLane(station: MetroStation) {
    return this.paths.get(station.id)?.lane ?? this.serviceLane;
  }

  skippedLane(station: MetroStation) { return this.paths.get(station.id)?.skippedLane; }

  canRouteTo(station: MetroStation) {
    const lead = this.line.stationLead;
    return !this.derailed && station.id >= 0 && !this.destination
      && (station.x - this.x) * this.direction > lead + this.length / 2 + 5
      && station.x - lead - 3 > this.mainEntryX - this.length / 2;
  }

  routeTo(station: MetroStation, platformLane: number, bypass = false) {
    const through = this.line.throughLane(platformLane);
    if (!this.canRouteTo(station) || through !== this.line.throughLane(this.serviceLane)
      || !this.line.platformLanesAt(station.id).includes(platformLane)) return false;
    if (!bypass && platformLane === this.serviceLane) this.paths.delete(station.id);
    else this.paths.set(station.id, bypass ? { station, lane: through, skippedLane: platformLane } : { station, lane: platformLane });
    this.pathX = this.curvatureCell = this.previewCell = NaN;
    return true;
  }

  // The head and tail may occupy different station throats at the same time.
  laneAt(s: number) {
    if (this.paths.size) for (const { station, lane } of this.paths.values())
      if (Math.abs(s - station.x) <= this.line.stationLead + 3) return lane;
    return this.route === 'airport' && s >= this.line.airportJoin(this.lane) ? this.serviceLane : this.lane;
  }

  routeAt(s: number) {
    return this.route === 'airport' && s >= this.line.airportJoin(this.lane) ? 'main' : this.route;
  }

  readonly trackAt = (s: number) => this.line.track(s, this.routeAt(s), this.laneAt(s));

  private advance(x: number, distance: number) {
    return this.line.advance(x, distance, this.route, this.lane, this.paths.size ? this.trackAt : undefined);
  }

  trackAtOffset(offset: number): ReturnType<MetroLine['track']> {
    if (this.pathX !== this.x || this.pathRoute !== this.route || this.pathLane !== this.lane) {
      this.pathX = this.x; this.pathRoute = this.route; this.pathLane = this.lane;
      this.path.clear(); this.path.set(0, this.trackAt(this.x));
      this.carBodies.clear();
      const center = this.pathOffsets.indexOf(0);
      for (const side of [-1, 1]) {
        let x = this.x, previous = 0;
        for (let index = center + side; index >= 0 && index < this.pathOffsets.length; index += side) {
          const current = this.pathOffsets[index];
          x = this.advance(x, current - previous);
          this.path.set(current, this.trackAt(x)); previous = current;
        }
      }
    }
    const cached = this.path.get(offset);
    if (cached) return cached;
    let nearest = 0;
    for (const candidate of this.pathOffsets) if (Math.abs(candidate - offset) < Math.abs(nearest - offset)) nearest = candidate;
    const x = this.advance(this.path.get(nearest)!.s, offset - nearest);
    const point = this.trackAt(x); this.path.set(offset, point);
    return point;
  }

  couplerOffset(index: number): number { return this.offsets[index] + this.vehicleLengths[index] / 2 + METRO_COUPLER_GAP / 2; }

  carFrame(index: number) {
    const center = this.trackAtOffset(this.offsets[index]);
    let frame = this.carBodies.get(index);
    if (!frame) {
      const half = this.vehicleLengths[index] * RAIL_BOGIE_FRACTION;
      const point = (distance: number) => this.trackAt(this.advance(center.s, distance));
      const a = point(-half), b = point(half), dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const body = { s: center.s, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2,
        heading: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), bank: (a.bank + b.bank) / 2 };
      frame = { body, front: b, rear: a };
      this.carBodies.set(index, frame);
    }
    return frame;
  }

  nearestCar(x: number, y: number, z: number) {
    let index = 0, nearest = Infinity;
    for (let i = 0; i < this.offsets.length; i++) {
      const p = this.trackAtOffset(this.offsets[i]);
      const d = (x - p.x) ** 2 + (y - p.y) ** 2 + (z - p.z) ** 2;
      if (d < nearest) { index = i; nearest = d; }
    }
    const { body } = this.carFrame(index);
    const sin = Math.sin(body.heading), cos = Math.cos(body.heading);
    const along = (x - body.x) * sin - (z - body.z) * cos;
    const lateral = (x - body.x) * cos + (z - body.z) * sin;
    const length = this.vehicleLengths[index] / 2;
    const offset = clamp(along / Math.cos(body.pitch), -length, length);
    return { index, offset, lateral, along, half: length * Math.cos(body.pitch), sin, cos, point: this.carTrack(index, offset) };
  }

  carTrack(index: number, distance = 0): TrackPoint {
    const { body } = this.carFrame(index);
    if (distance === 0) return body;
    const along = distance * Math.cos(body.pitch);
    return { ...body, s: body.s + distance * this.line.mileageFactor(body),
      x: body.x + along * Math.sin(body.heading), y: body.y + distance * Math.sin(body.pitch), z: body.z - along * Math.cos(body.heading) };
  }

  get drivingCabIndex(): number { return (this.freight ? !this.westboundFreight : this.direction > 0) ? this.offsets.length - 1 : 0; }
  get drivingCabOffset(): number { return this.offsets[this.drivingCabIndex]; }

  get drivingCabLength(): number {
    return this.freight ? FREIGHT_LOCOMOTIVE_LENGTH : this.consist.carLength;
  }

  get stopped(): boolean { return this.speed <= STOPPED; }
  get locked(): boolean { return this.doors || this.doorPosition > 0 || this.departureHold > 0; }
  get doorMoving(): boolean { return this.doorWarning === 0 && this.doorTravel !== Number(this.doors); }
  doorSeconds(fullCycle = false): number {
    if (this.freight) return 0;
    if (!fullCycle && !this.doors) return this.doorWarning + this.doorTravel * CLOSE_TIME + this.departureHold;
    return (fullCycle ? 1 : 1 - this.doorTravel) * OPEN_TIME + DOOR_WARNING + CLOSE_TIME + DEPARTURE_HOLD;
  }
  get serviceDecel(): number { return this.tuning.deceleration || this.modelDecel; }
  private get brakeRate(): number { return this.serviceDecel * 1.12; }
  get mainLane(): number { return this.route === 'airport' ? this.serviceLane : this.laneAt(this.x); }
  get outerLane(): boolean { return this.line.trackCount === 1 || this.mainLane === 0 || this.mainLane === this.line.trackCount - 1; }
  get stoppingLane(): boolean { return this.line.trackCount === 1 || this.line.platformLanes.includes(this.serviceLane)
    || this.line.platformLanes.includes(this.mainLane); }
  get station() {
    if (!this.stopped || !this.stoppingLane || this.route === 'depot' || this.route === 'airport' && this.x - this.length / 2 < this.line.airportJoin(this.lane)
      || this.route === 'yard' && this.x < this.line.turnout) return;
    if (!this.lane && Math.abs(this.x - this.line.terminal.x) <= 4) return this.line.terminal;
    const id = this.line.nearestStationId(this.x);
    if (Math.abs(this.x - this.line.stationX(id)) <= 4 && (this.line.trackCount === 1 || this.line.platformLanesAt(id).includes(this.mainLane)))
      return this.line.stationAt(id);
  }
  get mainEntryX(): number {
    if (this.route === 'airport') return this.line.airportJoin(this.lane) + this.length / 2;
    if (this.route === 'yard') return this.line.turnout + this.length / 2;
    return -Infinity;
  }
  get nextStation() {
    if (this.route === 'airport' && this.direction < 0) {
      const stop = this.airportStop;
      return this.x > stop.x + 4 ? stop : undefined;
    }
    const entry = this.mainEntryX;
    const next = this.line.nextStation(this.direction > 0 ? Math.max(this.x, entry) : this.x, this.direction, this.serviceLane);
    if (next && next.x >= entry) return next;
  }

  get grade(): number {
    let grade = 0;
    const length = this.offsets.length, points = Math.min(length, 9);
    for (let index = 0; index < points; index++) {
      const s = this.x + this.offsets[Math.floor(index * length / points)];
      grade += this.line.grade(s, this.routeAt(s), this.laneAt(s));
    }
    return grade * this.direction / points;
  }

  get speedSource(): 'speed' | 'tunnelSpeed' | 'yardSpeed' | 'airportSpeed' | 'turnoutSpeed' {
    const half = this.length / 2;
    const geometry = this.line.geometry;
    if (this.route === 'yard' && this.x - half < this.line.turnout) return 'yardSpeed';
    if (this.route === 'airport' && this.x - half < this.line.airportJoin(this.lane)) return 'airportSpeed';
    const source = railSpeed(geometry.tunnelSpeed) < railSpeed(geometry.speed) && this.line.tunnelOverlaps(this.x - half, this.x + half)
      ? 'tunnelSpeed' : 'speed';
    const limit = railSpeed(geometry[source]);
    if (this.route === 'depot' && this.depot && this.x + half >= this.depot.start && this.x - half <= this.depot.end
      && railSpeed(geometry.yardSpeed) < limit) return 'yardSpeed';
    if (this.route === 'siding' && railSpeed(geometry.turnoutSpeed) < limit
      && !this.line.branchesIn(this.x - half, this.x + half).next().done) return 'turnoutSpeed';
    return source;
  }

  get speedLimit(): number { return railSpeed(this.line.geometry[this.speedSource]); }

  get endDistance(): number { return this.direction > 0 ? Infinity : this.x - this.minX; }

  get signalSpeed(): number {
    const approach = this.line.tunnelApproach(this.x, this.direction) - this.length / 2;
    const { tunnelSpeed, yardSpeed, airportSpeed, turnoutSpeed } = this.line.geometry;
    const targetAt = (speed: number, distance: number) => Math.sqrt(railSpeed(speed) ** 2 + 2 * approachDeceleration * distance);
    const tunnelTarget = approach > 0 ? targetAt(tunnelSpeed, approach) : Infinity;
    const yardAhead = this.route === 'yard' && this.direction < 0
      ? Math.max(0, this.x - this.length / 2 - this.line.turnout) : Infinity;
    const depotAhead = this.depot ? Math.max(0, this.depotEntryDistance(this.depot)) : Infinity;
    const yardTarget = targetAt(yardSpeed, Math.min(yardAhead, depotAhead));
    const platformAhead = this.route === 'airport' && this.direction < 0
      ? Math.max(0, this.x - this.length / 2 - this.line.airportJoin(this.lane)) : Infinity;
    const platformTarget = targetAt(airportSpeed, platformAhead);
    let turnoutTarget = Infinity;
    if (this.route === 'siding' && turnoutSpeed) {
      const front = this.x + this.direction * this.length / 2, far = front + this.direction * 800;
      for (const branch of this.line.branchesIn(Math.min(front, far), Math.max(front, far))) {
        const distance = ((this.direction > 0 ? branch.start : branch.end) - front) * this.direction;
        turnoutTarget = Math.min(turnoutTarget, targetAt(turnoutSpeed, Math.max(0, distance)));
      }
    }
    return Math.min(this.speedLimit, tunnelTarget, yardTarget, platformTarget, turnoutTarget, this.bufferSpeed, this.curveSpeed);
  }

  private get curveSpeed(): number {
    const cell = Math.floor(this.x / 4);
    if (cell === this.previewCell && this.direction === this.previewDirection) return this.curveLimit;
    this.previewCell = cell;
    this.previewDirection = this.direction;
    const front = this.x + this.direction * this.length / 2;
    let squared = Infinity;
    for (const distance of curvePreviewDistances) {
      const s = front + this.direction * distance;
      const curvature = Math.abs(this.line.curvature(s, this.routeAt(s), this.laneAt(s)));
      if (curvature > 1e-5) squared = Math.min(squared, (this.freight ? 1.67 : 1.91) / curvature + 2 * approachDeceleration * distance);
    }
    this.curveLimit = Math.sqrt(squared);
    return this.curveLimit;
  }

  private get bufferSpeed(): number {
    return Math.sqrt(2 * approachDeceleration * Math.max(0, this.endDistance - .25));
  }

  get permittedSpeed(): number {
    if (this.tuning.speedMode === 'line') return Math.min(this.signalSpeed, this.modelSpeed);
    const cap = this.tuning.speedMode === 'model' ? this.modelSpeed
      : this.tuning.speedMode === 'custom' ? railSpeed(this.tuning.maxSpeed) : Infinity;
    return Math.min(this.bufferSpeed, cap);
  }

  get modelSpeed(): number { return railSpeed(this.freight ? this.tuning.freightSpeed ?? 130 : this.tuning.metroSpeeds[this.model]); }

  get stoppingDistance(): number {
    const netBraking = Math.max(.001, this.serviceDecel + this.grade * 9.81);
    const buildup = this.freight && this.controls === 'simulation'
      ? Math.max(0, this.pipePressure - 280) / this.pipeRate : Math.max(0, this.serviceDecel - this.brake) / this.brakeRate;
    return this.speed ** 2 / (2 * netBraking) + this.speed * buildup * .5;
  }

  resetAt(x: number, route: RailRoute = this.route): void {
    this.paths.clear();
    this.pathX = NaN;
    this.destination = undefined;
    this.sidingSelected = route === 'siding';
    this.depot = route === 'depot' ? this.line.depotAt(x) : undefined;
    this.route = route === 'depot' && !this.depot ? 'main' : route;
    this.derailed = false;
    this.derailSide = this.offRailTime = 0;
    this.curvatureCell = NaN;
    this.previewCell = NaN;
    this.pipePressure = 500;
    this.airNotch = 0;
    this.simpleInput = 0;
    this.powered = true;
    this.x = Number.isFinite(x) ? Math.max(x, this.minX) : this.minX;
    this.accumulator = this.speed = this.notch = this.traction = this.doorPosition = this.brake = this.regenerative = this.acceleration = 0;
    this.doorTravel = this.doorWarning = this.departureHold = 0;
    this.doors = this.emergency = this.protectionBrake = false;
  }

  setNotch(value: number): void {
    if (!Number.isFinite(value)) return;
    const requested = Math.round(value);
    this.notch = clamp(requested, MAX_BRAKE, this.locked || this.emergency || !this.powered || !this.hasSupply || this.derailed ? 0 : this.maxNotch);
  }

  setControls(controls: RailControls): void {
    this.controls = controls;
    this.notch = 0;
    this.simpleInput = 0;
    this.airNotch = 0;
    if (controls === 'simple') this.powered = true;
  }

  holdDrive(input: -1 | 0 | 1): void {
    this.simpleInput = input;
    if (this.controls === 'simple') this.setNotch(input > 0 ? this.maxNotch : input < 0 ? MAX_BRAKE : 0);
  }

  setAirBrake(value: number): void {
    if (this.controls !== 'simulation' || this.emergency || !Number.isFinite(value)) return;
    this.airNotch = clamp(Math.round(value), 0, 5);
  }

  togglePower(): void {
    if (this.controls !== 'simulation' || !this.stopped) return;
    this.powered = !this.powered;
    this.notch = 0;
  }

  private get pipeRate(): number { return this.freight ? 44 + 140 * Math.exp(-this.length / 110) : 430; }

  reverse(): boolean {
    if (!this.stopped || this.locked || this.notch !== 0 || this.emergency) return false;
    this.speed = 0;
    this.direction = this.direction > 0 ? -1 : 1;
    for (const [id, { station }] of this.paths) {
      if (Math.abs(this.x - station.x) > this.line.stationLead + this.length / 2 + 5) this.paths.delete(id);
    }
    if (this.route !== 'depot') this.depot = undefined;
    return true;
  }

  toggleDoors(): boolean {
    if (this.freight || this.derailed || !this.station && !this.airportPlatform) return false;
    this.doors = !this.doors;
    this.doorWarning = this.doors ? 0 : DOOR_WARNING;
    this.departureHold = this.doors ? 0 : DEPARTURE_HOLD;
    this.speed = 0;
    this.notch = 0;
    this.traction = 0;
    return true;
  }

  toggleEmergency(): void {
    if (this.emergency && !this.stopped) return;
    this.emergency = !this.emergency;
    this.notch = 0;
    this.traction = 0;
  }

  get airportBound(): boolean { return this.destination?.id === -1 || this.route === 'airport' && this.direction < 0; }

  enterAirport(lane: number): void {
    this.sidingSelected = false;
    this.depot = undefined;
    this.lane = lane;
    this.changeRoute('airport');
  }

  get canSelectSiding(): boolean {
    return !this.line.geometry.mainOnly && !this.airportBound && this.route !== 'depot' && this.outerLane && this.line.geometry.sidingInterval > 0;
  }

  selectSiding(selected: boolean): void {
    if (!this.canSelectSiding) return;
    this.sidingSelected = selected;
    if (selected) this.depot = undefined;
  }

  get nextDepot(): RailDepot | undefined {
    if (this.airportBound || this.line.geometry.mainOnly) return;
    const half = this.length / 2 + 3;
    let front = this.x + this.direction * half;
    if (this.route === 'siding') {
      for (const branch of this.line.branchesIn(this.x - half, this.x + half)) {
        const clear = (this.direction > 0 ? branch.end : branch.start) + this.direction * (this.length + 50);
        if ((clear - front) * this.direction > 0) front = clear;
      }
    }
    return this.line.nextDepot(front, this.direction);
  }

  toggleDepot(): RailDepot | undefined {
    if (this.route === 'depot') return this.depot;
    this.depot = this.depot ? undefined : this.nextDepot;
    if (this.depot) this.sidingSelected = false;
    return this.depot;
  }

  depotEntryDistance(depot: RailDepot): number {
    return (this.direction > 0 ? depot.start - this.x : this.x - depot.end) - this.length / 2;
  }

  private changeRoute(route: RailRoute): void {
    this.route = route;
    this.curvatureCell = this.previewCell = NaN;
  }

  private updatePoints(): void {
    if (this.paths.size) for (const [id, { station }] of this.paths) {
      if ((this.x - station.x) * this.direction > this.line.stationLead + this.length / 2 + 5) this.paths.delete(id);
    }
    if (this.route === 'depot' && this.depot) {
      const half = this.length / 2;
      if (this.direction > 0 ? this.x - half > this.depot.end + 3 : this.x + half < this.depot.start - 3) {
        this.depot = undefined;
        this.changeRoute('main');
      }
      return;
    }
    if (this.route === 'airport' && this.direction < 0 && (!this.destination || this.destination.id === -1)) return;
    if (this.route === 'yard' && !this.sidingSelected && !this.depot && !this.destination) return;
    if (this.route === 'yard') {
      if (this.x - this.length / 2 <= this.line.turnout) return;
      this.changeRoute('main');
    }
    if (this.route === 'airport' && this.x - this.length / 2 <= this.line.airportJoin(this.lane)) return;
    if (this.route === 'airport') { this.lane = this.line.airportMainLane(this.lane); this.changeRoute('main'); }
    if (this.depot) {
      const distance = this.depotEntryDistance(this.depot);
      if (distance < -1) this.depot = undefined;
      else if (distance <= 40 && this.route === 'main') { this.changeRoute('depot'); return; }
    }
    const desired = this.sidingSelected && this.x >= this.line.stationX(0) ? 'siding' : 'main';
    if (desired === this.route || this.lane !== 0 && this.lane !== this.line.trackCount - 1) return;
    if ([...this.line.branchesIn(this.x - this.length / 2 - 3, this.x + this.length / 2 + 3)].length) return;
    this.changeRoute(desired);
  }

  step(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.updatePoints();
    this.accumulator += Math.min(.15, dt);
    while (this.accumulator + 1e-10 >= STEP) {
      this.accumulator = Math.max(0, this.accumulator - STEP);
      this.integrate();
    }
  }

  private integrate(): void {
    if (this.derailed) return;
    if (this.doorWarning > 0) this.doorWarning = Math.max(0, this.doorWarning - STEP);
    else if (this.doorMoving) {
      this.doorTravel = clamp(this.doorTravel + (this.doors ? STEP / OPEN_TIME : -STEP / CLOSE_TIME), 0, 1);
      this.doorPosition = this.doorTravel ** 2 * (3 - 2 * this.doorTravel);
    } else if (this.departureHold > 0) this.departureHold = Math.max(0, this.departureHold - STEP);
    const speed = this.speed, grade = this.grade * 9.81;
    const profile = METRO_MODELS[this.model];
    const resistance = (this.maglev ? .009 + speed * .0008 : .032 + speed * .0021) + speed ** 2 * (this.freight ? .00030 : profile.drag);
    const speedError = this.permittedSpeed - speed;
    const nearEnd = this.endDistance < .85;
    const protection = nearEnd ? SERVICE_BRAKES[3] : clamp(.10 - speedError * 1.65 - grade - resistance, 0, SERVICE_BRAKES[3])
      * clamp(1 - speedError, 0, 1);
    const pipeTarget = this.emergency ? 180 : 500 - this.airNotch * 44;
    const pipeRate = this.pipeRate;
    this.pipePressure += clamp(pipeTarget - this.pipePressure, -STEP * pipeRate, STEP * pipeRate * .65);
    const airDemand = clamp((500 - this.pipePressure) / 220, 0, 1) * this.serviceDecel;
    const leverDemand = SERVICE_BRAKES[Math.max(0, -this.notch)] / SERVICE_BRAKES[3] * this.serviceDecel;
    const service = Math.max(leverDemand, airDemand);
    this.protectionBrake = protection > Math.max(.14, service) && !this.emergency && !this.locked;
    const demand = this.emergency ? Math.max(EMERGENCY_BRAKE, this.serviceDecel * 1.25, SERVICE_BRAKES[3] - grade)
      : this.locked ? SERVICE_BRAKES[3] : Math.max(service, protection);
    const brakeRate = this.emergency ? demand * 3 : this.locked || protection > service ? Math.max(2.15, this.brakeRate) : this.brakeRate;
    this.brake += clamp(demand - this.brake, -Math.max(2, this.brake * 3) * STEP, Math.min(MAX_EFFORT_CHANGE, brakeRate * STEP));
    this.regenerative = this.emergency || this.locked || this.freight ? 0
      : Math.min(this.brake, Math.max(leverDemand, protection), .91) * clamp((speed - .8) / 4, 0, 1);

    if (this.controls === 'simple' && this.simpleInput !== 0) this.holdDrive(this.simpleInput);
    const available = this.tuning.acceleration || (this.freight ? Math.min(this.tractionForce, this.tractionPower / Math.max(1, speed)) / this.driveMass
      : Math.min(profile.acceleration, profile.power / Math.max(1, speed)) * this.driveMass);
    const taper = clamp((speedError + .09) / Math.max(1.25, available * .65), 0, 1);
    const boost = clamp(this.tuning.minSpeed / 3.6 - speed, 0, 1);
    const request = demand > .02 || this.notch <= 0 || !this.powered ? 0 : available * Math.max(boost, this.notch / this.maxNotch) * taper;
    const ramp = this.tuning.acceleration ? available * .75 : this.freight ? Math.min(.72, available * .65) : .94;
    this.traction += clamp(request - this.traction, -Math.max(1.85, this.traction * 4) * STEP, Math.min(MAX_EFFORT_CHANGE, ramp * STEP));
    const net = this.traction - this.brake;
    const next = this.locked || (speed <= STOPPED && (request <= 0 || net <= grade + resistance)) ? 0 : Math.max(0, speed + (net - grade - resistance) * STEP);
    const rail = this.trackAt(this.x);
    const axisFactor = this.line.mileageFactor(rail);
    this.x = Math.max(this.minX, this.x + this.direction * (next + speed) * .5 * STEP * axisFactor);
    this.speed = this.endDistance <= 0 ? 0 : next;
    this.acceleration = speed <= STOPPED && this.speed === 0 ? 0 : (this.speed - speed) / STEP;
    this.checkDerailment();
  }

  private checkDerailment(): void {
    if (!this.tuning.derailment || this.speed < 12) { this.offRailTime = 0; return; }
    const cell = Math.floor(this.x / 2.5);
    if (cell !== this.curvatureCell) {
      this.curvatureCell = cell;
      let greatest = 0;
      for (const offset of [-this.length * .46, -this.length * .23, 0, this.length * .23, this.length * .46]) {
        const s = this.x + offset;
        const curvature = this.line.curvature(s, this.routeAt(s), this.laneAt(s));
        if (Math.abs(curvature) > Math.abs(greatest)) greatest = curvature;
      }
      this.lateralCurvature = greatest;
    }
    const load = Math.max(0, this.speed ** 2 * Math.abs(this.lateralCurvature) - .46);
    this.offRailTime = load > (this.freight ? 2.15 : 2.45) ? this.offRailTime + STEP : Math.max(0, this.offRailTime - STEP * 2);
    if (this.offRailTime < .18) return;
    this.derailed = true;
    this.derailSide = -Math.sign(this.lateralCurvature);
    this.emergency = true;
    this.speed = this.notch = this.traction = 0;
  }
}
