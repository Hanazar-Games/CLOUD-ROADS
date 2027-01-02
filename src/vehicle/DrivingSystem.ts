import { Raycaster, Vector2, Vector3, type PerspectiveCamera, type Scene } from 'three';
import { setAttribute } from '../aviation/hud.js';
import { DrivingCamera, drivingViews, type DrivingView } from '../camera/DrivingCamera';
import { element, setDisabled, setText } from '../debug/DebugUI';
import type { InputManager } from '../input/InputManager';
import type { World } from '../world/World';
import { DrivingSurface } from './DrivingSurface';
import { surfaceGravity } from '../world/WorldOptions';
import { VehicleMesh } from './VehicleMesh';
import { driftDefaults, VehiclePhysics, steeringTuning, type SteeringTuning } from './VehiclePhysics';
import { vehicleProfiles, suspensionLevels, suspensionNames, suspensionTuning, type Suspension, type VehicleKind } from './VehicleConfig';
import { VehicleSystems, lightNames, wiperNames, signalNames, type LightMode, type WiperMode, type SignalMode } from './VehicleSystems';
import { CabinState } from './CabinState';
import { CabinWalk } from './CabinWalk';
import type { CabinLayout } from './CabinLayout';
import { CraneSystems } from './CraneSystems';
import { radioStations } from '../audio/RadioStations';
import { VehicleOperations, operationKeys, type VehicleOperation } from './VehicleOperations';
import type { ParkedEntry } from '../service/ServiceParking';
import { Autopilot, pilotModes, type AutopilotSettings } from './Autopilot';
import { transmissionTuning, type TransmissionTuning } from './Transmission';
import { buildNavigation } from '../road/NavigationMap';
import type { InstrumentStyle } from './VehicleDisplay';

function updateToggle(id: string, label: string, pressed: boolean, disabled?: boolean, hidden?: boolean): void {
  const button = element<HTMLButtonElement>(id);
  if (disabled !== undefined && button.disabled !== disabled) button.disabled = disabled;
  if (hidden !== undefined && button.hidden !== hidden) button.hidden = hidden;
  setAttribute(button, 'aria-pressed', pressed);
  setText(id, label);
}

function updateIndicator(id: string, side: string, lit: boolean): void {
  const lamp = element(id);
  if (lamp.classList.contains('lit') === lit) return;
  lamp.classList.toggle('lit', lit);
  lamp.setAttribute('aria-label', side + (lit ? '转灯亮' : '转灯灭'));
}

const driftTuning = [
  ['road-grip', 'gripScale', 1, 100, '%'], ['handbrake-strength', 'handbrakeStrength', 1, 100, '%'],
  ['countersteer-assist', 'countersteerAssist', 0.6, 100, '%'], ['stability-assist', 'stabilityAssist', driftDefaults.stabilityAssist, 100, '%'],
  ['drift-min-speed', 'driftMinSpeed', driftDefaults.driftMinSpeed, 3.6, ' km/h'], ['drift-delay', 'driftDelay', driftDefaults.driftDelay, 1000, ' ms'],
] as const;
const steeringUnits: Partial<Record<keyof SteeringTuning, string>> = { leanLimit: '°', highSpeedRadius: ' m', assistStart: ' km/h' };

export class DrivingSystem {
  car = new VehiclePhysics();
  readonly systems = new VehicleSystems();
  readonly autopilot = new Autopilot();
  appliedThrottle = 0;
  cabin = new CabinState(this.car.profile);
  cabinWalk = new CabinWalk(this.car.profile);
  crane = new CraneSystems();
  operations = new VehicleOperations(this.car.profile, this.car.equipment);
  readonly cameraRig;
  active = false;
  parked = false;
  sheltered = false;
  private fleetId: string | undefined;
  private mesh;
  private readonly events = new AbortController();
  private surface: DrivingSurface | undefined;
  private readonly carLift = element('station-car-lift');
  private readonly liftButtons = Array.from(this.carLift.querySelectorAll('button'));
  private boardingSurface: { world: World; surface: DrivingSurface } | undefined;
  private collisionTime = 0;
  private exitBlockedTime = 0;
  private hudTime = 0;
  private systemsDt = 0;
  private navigationTime = 0;
  private instrumentStyle: InstrumentStyle = 'digital';

  get displayStatus(): string { return `${this.car.kind} / ${this.mesh.displayStatus}`; }

  constructor(private readonly scene: Scene, private readonly camera: PerspectiveCamera, private readonly input: InputManager, private readonly getWorld: () => World,
    private readonly getWalker: () => { x: number; y: number; z: number } | undefined,
    private readonly showVehicleSettings: () => void) {
    this.mesh = new VehicleMesh(scene);
    this.cameraRig = new DrivingCamera(camera);
    const options = { signal: this.events.signal };
    const canvas = element<HTMLCanvasElement>('world'), ray = new Raycaster(), pointer = new Vector2();
    this.liftButtons.forEach((button, index) => button.addEventListener('click', () => {
      if (!this.active || !this.input.enabled || !this.cabin.driver || !this.operations.driveReady
        || !this.surface?.useStationLift(this.car, index)) return;
      this.autopilot.cancel();
      this.input.clear();
      this.cameraRig.reset();
      canvas.focus();
    }, options));
    let press: { x: number; y: number; time: number } | undefined;
    canvas.addEventListener('pointerdown', event => {
      press = event.button === 0 ? { x: event.clientX, y: event.clientY, time: performance.now() } : undefined;
    }, options);
    canvas.addEventListener('pointercancel', () => { press = undefined; }, options);
    canvas.addEventListener('pointerup', event => {
      const down = press; press = undefined;
      if (!down || document.pointerLockElement || performance.now() - down.time > 400
        || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 4 || !this.active || !this.cabin.driver
        || this.cameraRig.view !== 'cockpit' || !this.input.enabled) return;
      const bounds = canvas.getBoundingClientRect();
      pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1, 1 - (event.clientY - bounds.top) / bounds.height * 2);
      ray.setFromCamera(pointer, this.camera);
      const action = this.mesh.buttons?.pick(ray); if (action) this.input.onAction(action);
    }, options);
    try { const data = localStorage.getItem('cloud-roads.autopilot.v1'); if (data) this.autopilot.configure(JSON.parse(data)); }
    catch { element('autopilot-settings-status').textContent = '无法读取本机辅助设置，使用默认参数。'; }
    this.syncPilotOptions();
    for (const id of ['autopilot-toggle', 'hud-autopilot']) element(id).addEventListener('click', () => {
      this.toggleAutopilot(); if (id === 'hud-autopilot') element('world').focus();
    }, options);
    element('autopilot-options').addEventListener('submit', event => {
      event.preventDefault();
      try {
        this.autopilot.configure({ mode: element<HTMLSelectElement>('autopilot-mode').value as AutopilotSettings['mode'],
          comfort: Number(element<HTMLSelectElement>('autopilot-comfort').value), minKmh: Number(element<HTMLInputElement>('autopilot-min').value), maxKmh: Number(element<HTMLInputElement>('autopilot-max').value) });
        element('autopilot-settings-status').textContent = '参数已应用并保存；关闭设置后继续。';
        try { localStorage.setItem('cloud-roads.autopilot.v1', JSON.stringify(this.autopilot.settings)); }
        catch { element('autopilot-settings-status').textContent = '参数已应用，但浏览器不允许本机保存。'; }
      } catch (error) { element('autopilot-settings-status').textContent = (error as Error).message; }
    }, options);
    for (const id of ['vehicle-ignition', 'panel-ignition']) element(id).addEventListener('click', () => this.ignite(), options);
    for (const id of ['vehicle-lock', 'panel-lock']) element(id).addEventListener('click', () => this.toggleLock(), options);
    for (const id of ['vehicle-fridge', 'panel-fridge']) element(id).addEventListener('click', () => this.toggleFridge(), options);
    for (const id of ['vehicle-water', 'panel-water']) element(id).addEventListener('click', () => this.drinkWater(), options);
    for (const id of ['water-refill', 'panel-water-refill']) element(id).addEventListener('click', () => this.refillWater(), options);
    element('fridge-temperature').addEventListener('input', () => {
      this.car.equipment.setFridgeTarget(Number(element<HTMLInputElement>('fridge-temperature').value)); this.describeEquipment();
    }, options);
    const selector = element<HTMLSelectElement>('vehicle-kind');
    selector.replaceChildren(...Object.entries(vehicleProfiles).map(([kind, profile]) => new Option(profile.name, kind)));
    selector.value = this.car.kind;
    element<HTMLSelectElement>('suspension').replaceChildren(...suspensionLevels.map(level => new Option(suspensionNames[level], String(level), level === 3, level === 3)));
    selector.addEventListener('change', () => {
      if (Object.hasOwn(vehicleProfiles, selector.value)) this.selectVehicle(selector.value as VehicleKind);
    }, options);
    this.describeVehicle();
    element('hud-style').addEventListener('change', () => {
      const style = element<HTMLSelectElement>('hud-style').value;
      if (['digital', 'dial', 'minimal'].includes(style)) element('drive-hud').dataset.style = style;
      this.instrumentStyle = style === 'dial' ? 'dial' : 'digital';
    }, options);
    this.systems.configure(this.car.profile.shape);
    element('vehicle-energy').addEventListener('change', () => {
      this.car.setPowertrain(element<HTMLSelectElement>('vehicle-energy').value === 'ev' ? 'ev' : 'combustion');
      this.autopilot.cancel('动力类型改变，请重新开启'); this.describeEquipment();
    }, options);
    element('ev-regeneration').addEventListener('change', () => {
      this.car.regeneration = Number(element<HTMLSelectElement>('ev-regeneration').value); this.describeEquipment();
    }, options);
    for (const [id, action] of [['panel-powertrain', 'Powertrain'], ['panel-regen', 'Regeneration'], ['vehicle-trailer-brake', 'TrailerBrake'], ['panel-trailer-brake', 'TrailerBrake']])
      element(id).addEventListener('click', () => this.action(action), options);
    element('transmission-mode').addEventListener('change', () => {
      this.autopilot.cancel('变速箱模式改变，请重新开启');
      this.car.transmission.mode = element<HTMLSelectElement>('transmission-mode').value === 'manual' ? 'manual' : 'auto';
      this.describeEquipment();
    }, options);
    element('engine-response').addEventListener('input', () => {
      this.car.transmission.response = Number(element<HTMLInputElement>('engine-response').value) / 100; this.describeTuning();
    }, options);
    for (const key of Object.keys(transmissionTuning) as (keyof TransmissionTuning)[]) element(`engine-${key}`).addEventListener('input', () => {
      this.car.transmission.configure({ [key]: Number(element<HTMLInputElement>(`engine-${key}`).value) / 100 }); this.describeTuning();
    }, options);
    element('engine-tuning-reset').addEventListener('click', () => {
      this.car.transmission.response = 1;
      this.car.transmission.configure(Object.fromEntries(Object.entries(transmissionTuning).map(([key, [value]]) => [key, value])));
      this.describeTuning();
    }, options);
    element('vehicle-windows').addEventListener('input', () => { this.systems.windowTarget = Number(element<HTMLInputElement>('vehicle-windows').value) / 100; this.describeEquipment(); }, options);
    element('vehicle-roof').addEventListener('click', () => { this.systems.toggleRoof(this.car.motionSpeed); this.describeEquipment(); }, options);
    element('washer').addEventListener('click', () => { this.systems.wash(); this.describeEquipment(); }, options);
    element('washer-refill').addEventListener('click', () => { this.systems.refill(this.car.motionSpeed); this.describeEquipment(); }, options);
    element('cabin-light').addEventListener('click', () => { this.systems.cabinLight = !this.systems.cabinLight; this.describeEquipment(); }, options);
    element('ambient-light').addEventListener('click', () => { this.systems.ambientLight = !this.systems.ambientLight; this.describeEquipment(); }, options);
    element('crane-power').addEventListener('click', () => this.crane.toggle(this.active && this.cabin.selected.role === 'operator', this.car.motionSpeed), options);
    for (const action of ['doors', 'cargo', 'aux'] as const) for (const prefix of ['vehicle', 'panel'])
      element(`${prefix}-${action}`).addEventListener('click', () => this.operate(action), options);
    element('seat-reset').addEventListener('click', () => { this.cabin.resetAdjustment(); this.cameraRig.reset(); }, options);
    element('cabin-fan').addEventListener('change', () => { this.systems.fan = Number(element<HTMLSelectElement>('cabin-fan').value); }, options);
    element('vehicle-max-speed').addEventListener('restore-factory', () => {
      this.car.setSpeedLimit(); this.describeTuning();
    }, options);
    element('vehicle-max-speed').addEventListener('input', () => {
      this.car.setSpeedLimit(Number(element<HTMLInputElement>('vehicle-max-speed').value)); this.describeTuning();
    }, options);
    element('steering-assist').addEventListener('change', () => {
      this.car.steeringAssist = element<HTMLInputElement>('steering-assist').checked; this.describeTuning();
    }, options);
    element('steering-assist-strength').addEventListener('input', () => {
      this.car.steeringAssistStrength = Number(element<HTMLInputElement>('steering-assist-strength').value) / 100; this.describeTuning();
    }, options);
    element('drift-enabled').addEventListener('change', () => {
      this.car.driftEnabled = element<HTMLInputElement>('drift-enabled').checked; this.describeTuning();
    }, options);
    const radius = () => {
      this.car.turningRadius = element<HTMLInputElement>('custom-turning-radius').checked ? Number(element<HTMLInputElement>('turning-radius').value) : undefined;
      this.describeTuning();
    };
    element('custom-turning-radius').addEventListener('change', radius, options);
    element('turning-radius').addEventListener('input', radius, options);
    element('steering-response').addEventListener('input', () => {
      this.car.steeringResponse = Number(element<HTMLInputElement>('steering-response').value) / 100; this.describeTuning();
    }, options);
    for (const key of Object.keys(steeringTuning) as (keyof SteeringTuning)[]) element(`steering-${key}`).addEventListener('input', () => {
      this.car.configureSteering({ [key]: Number(element<HTMLInputElement>(`steering-${key}`).value) / (steeringUnits[key] ? 1 : 100) });
      this.describeTuning();
    }, options);
    const resetSteering = () => {
      this.car.steeringScale = this.car.steeringResponse = this.car.steeringAssistStrength = 1;
      this.car.steeringAssist = true; this.car.turningRadius = undefined;
      this.car.configureSteering(Object.fromEntries(Object.entries(steeringTuning).map(([key, [value]]) => [key, value])));
      element<HTMLInputElement>('turning-radius').value = '12';
      element<HTMLInputElement>('vehicle-steering').value = '100'; element('vehicle-steering-value').textContent = '100%';
      this.describeTuning();
    };
    element('steering-reset').addEventListener('click', resetSteering, options);
    const tuning = [['vehicle-power', 'powerScale'], ['vehicle-brake', 'brakeScale'], ['vehicle-steering', 'steeringScale']] as const;
    for (const [id, field] of tuning) element(id).addEventListener('input', () => {
      this.car[field] = Number(element<HTMLInputElement>(id).value) / 100;
      element(`${id}-value`).textContent = `${Math.round(this.car[field] * 100)}%`;
      this.describeVehicle();
    }, options);
    element('vehicle-tuning-reset').addEventListener('click', () => {
      this.car.transmission.response = 1;
      this.car.setSpeedLimit(); resetSteering();
      for (const [id, field] of tuning) {
        this.car[field] = 1; element<HTMLInputElement>(id).value = '100'; element(`${id}-value`).textContent = '100%';
      }
      this.describeVehicle();
    }, options);
    element('vehicle-paint').addEventListener('change', () => this.applyPaint(), options);
    for (const [id, field, , scale] of driftTuning) element(id).addEventListener('input', () => {
      this.car[field] = Number(element<HTMLInputElement>(id).value) / scale; this.describeTuning();
    }, options);
    element('drift-reset').addEventListener('click', () => {
      this.car.driftEnabled = true;
      for (const [, field, value] of driftTuning) this.car[field] = value;
      this.describeTuning();
    }, options);
    element('driving-view').addEventListener('change', () => {
      const view = element<HTMLSelectElement>('driving-view').value as DrivingView;
      if (this.cabin.standing) element<HTMLSelectElement>('driving-view').value = 'cockpit';
      else if (drivingViews.includes(view)) { this.cameraRig.view = view; this.cameraRig.reset(); }
    }, options);
    element('driving-fov').addEventListener('input', () => {
      this.cameraRig.fov = Number(element<HTMLInputElement>('driving-fov').value);
      element('driving-fov-value').textContent = `${this.cameraRig.fov}°`;
    }, options);
    element('camera-distance').addEventListener('input', () => {
      this.cameraRig.distance = Number(element<HTMLInputElement>('camera-distance').value);
      this.describeVehicle();
    }, options);
    element('camera-height').addEventListener('input', () => {
      this.cameraRig.height = Number(element<HTMLInputElement>('camera-height').value);
      element('camera-height-value').textContent = `${this.cameraRig.height > 0 ? '+' : ''}${Math.round(this.cameraRig.height * 100)} cm`;
    }, options);
    element('suspension').addEventListener('change', () => {
      const value = Number(element<HTMLSelectElement>('suspension').value) as Suspension;
      if (suspensionLevels.includes(value)) { this.car.suspension = value; this.describeSuspension(); }
    }, options);
    element('suspension-damping').addEventListener('input', () => {
      this.car.damping = Number(element<HTMLInputElement>('suspension-damping').value) / 100;
      this.describeSuspension();
    }, options);
    const lights = element<HTMLSelectElement>('vehicle-lights'), wipers = element<HTMLSelectElement>('vehicle-wipers');
    lights.replaceChildren(...Object.entries(lightNames).map(([value, name]) => new Option(name, value)));
    wipers.replaceChildren(...Object.entries(wiperNames).map(([value, name]) => new Option(name, value)));
    lights.addEventListener('change', () => { if (Object.hasOwn(lightNames, lights.value)) this.systems.lights = lights.value as LightMode; }, options);
    element('vehicle-fog-lights').addEventListener('change', () => { this.systems.fogLights = element<HTMLInputElement>('vehicle-fog-lights').checked; }, options);
    wipers.addEventListener('change', () => { if (Object.hasOwn(wiperNames, wipers.value)) this.systems.wipers = wipers.value as WiperMode; }, options);
    const signals = element<HTMLSelectElement>('vehicle-signals');
    signals.replaceChildren(...Object.entries(signalNames).map(([value, name]) => new Option(name, value)));
    signals.addEventListener('change', () => { if (Object.hasOwn(signalNames, signals.value)) this.systems.signal = signals.value as SignalMode; }, options);
    for (const [id, field, unit, scale] of [['light-power', 'lightPower', '%', 0.01], ['light-range', 'lightRange', ' m', 1]] as const)
      element(id).addEventListener('input', () => {
        const value = Number(element<HTMLInputElement>(id).value); this.systems[field] = value * scale;
        element(`${id}-value`).textContent = `${value}${unit}`;
      }, options);
    element('vehicle-reset').addEventListener('click', () => { this.reset(); element('world').focus(); }, options);
    element('view-reset').addEventListener('click', () => { this.cameraRig.reset(); element('world').focus(); }, options);
  }

  start(resume = false, beforeEntry?: () => void): boolean {
    const world = this.getWorld();
    if (!world.roadReady || world.searching || !this.input.enabled) return false;
    if (resume && (!this.parked || this.car.equipment.locked)) return false;
    this.cabinWalk.stop(); this.cabin.standing = false; this.walkStatus('');
    this.car.gravity = surfaceGravity(world.options.terrain);
    this.surface = new DrivingSurface(world);
    if (!resume) {
      const spawn = this.surface.spawn(this.camera.position.x + world.origin.x, this.camera.position.z + world.origin.z, this.car.profile);
      if (!spawn) { this.explainSpace(); return false; }
      this.car.reset(spawn.x, spawn.z, spawn.heading, this.surface.sample, false, spawn.trailerHeadings);
      this.cabin = new CabinState(this.car.profile); this.crane = new CraneSystems();
      this.operations = new VehicleOperations(this.car.profile, this.car.equipment);
      this.fleetId = undefined;
    }
    beforeEntry?.();
    this.surface.level = this.car.y - this.car.profile.radius - this.car.profile.rest;
    this.parked = false; this.exitBlockedTime = 0; this.hudTime = 0.1;
    this.cameraRig.reset(); this.input.clear(); this.active = true;
    this.updateSeatCamera();
    this.setUI();
    element<HTMLDialogElement>('explorer').close();
    element('world').focus();
    this.cameraRig.update(0, this.car, this.surface, world.origin, [0, 0]);
    return true;
  }

  stop(park = false): void {
    this.car.equipment.cancelDrink();
    this.autopilot.cancel(); this.appliedThrottle = 0;
    this.boardingSurface = undefined;
    if (!this.active && !this.parked) return;
    this.parked = park;
    if (park) this.car.park();
    element('vehicle-trip').textContent = (this.car.trip / 1000).toFixed(2);
    this.active = false; this.input.clear();
    this.cabinWalk.stop(); this.cabin.standing = false; this.walkStatus('');
    document.body.classList.remove('cabin-walking');
    if (!park) this.surface = undefined;
    this.camera.fov = 65; this.camera.near = 0.5; this.camera.updateProjectionMatrix();
    this.mesh.root.visible = park; this.setUI();
  }

  exitLocation() {
    if (!this.active || !this.getWorld().roadReady || this.getWorld().searching) return undefined;
    if (this.car.motionSpeed > 0.1) { this.exitBlockedTime = 3; return undefined; }
    const walk = this.cabinWalk, room = walk.layout;
    if (this.cabin.standing && room) {
      if (!this.nearInteriorExit) { this.walkStatus('请先走到车门附近，再下到车外。'); return; }
      if (room.entry === 'cargo') return this.cargoExit(room);
    }
    const point = this.surface?.exit(this.car);
    if (!point) this.exitBlockedTime = 3;
    return point;
  }

  get nearInteriorExit(): boolean {
    const walk = this.cabinWalk, room = walk.layout;
    return !this.cabin.standing || !room || (room.entry === 'cargo' ? walk.person.z > room.bounds.max.z - 1.3
      : walk.floor === 1 && walk.person.z < room.bounds.min.z + 1.5);
  }

  cargoExit(layout: CabinLayout) {
    const matrix = this.mesh.walkVolume(layout).matrixWorld, origin = this.getWorld().origin;
    const point = new Vector3(0, layout.bounds.min.y, layout.bounds.max.z + 0.7).applyMatrix4(matrix);
    point.x += origin.x; point.z += origin.z;
    return this.surface?.cargoExit(point, layout.part ? this.car.trailers[layout.part - 1].heading : this.car.heading, this.car);
  }

  nearbyCargo(person: { x: number; y: number; z: number }, includeLocked = false): CabinLayout | undefined {
    const world = this.getWorld();
    if (!this.parked || !world.roadReady || world.searching || this.car.motionSpeed > 0.1 || this.car.equipment.locked && !includeLocked) return;
    return this.cabinWalk.layouts.find(l => {
      if (l.entry !== 'cargo') return false;
      const point = this.cargoExit(l);
      return point && Math.hypot(person.x - point.x, person.z - point.z) < 1.6 && Math.abs(person.y - point.y) < 0.65;
    });
  }

  enterCargo(layout: CabinLayout): void {
    this.cabinWalk.enter(layout, this.cabin); this.prepareWalk();
  }

  toggleCabinWalk(): boolean {
    if (!this.active || this.operations.accessing || this.car.motionSpeed > 0.1) { this.walkStatus('请先停稳，并等待车门动作完成。'); return false; }
    if (this.cabin.standing) {
      const seat = this.cabinWalk.nearestSeat(this.cabin);
      if (seat) return this.selectSeat(seat);
      this.walkStatus('附近没有座位；货厢请走到尾门按 F 下车。'); return false;
    }
    if (!this.cabinWalk.leaveSeat(this.cabin, this.car.motionSpeed)) {
      this.walkStatus(this.cabinWalk.layouts.length ? '驾驶室与货厢不贯通，请先按 F 下车，到尾门按 {CabinWalk} 进入货厢。' : '此车型没有可站立通道，可按 P 换座或 F 下到车外。'); return false;
    }
    this.car.equipment.cancelDrink(); this.prepareWalk(); return true;
  }

  private prepareWalk(): void {
    this.car.park(); this.autopilot.cancel('车内离座'); this.appliedThrottle = 0; this.input.clear();
    this.cameraRig.view = 'cockpit'; element<HTMLSelectElement>('driving-view').value = 'cockpit';
    this.walkStatus(this.cabinWalk.layout?.entry === 'cargo' ? 'WASD 货厢走动 · 到尾门后 F 下到车外；驾驶室需从外部进入'
      : 'WASD 车内走动 · {CabinWalk} 就近坐下 · P 座位图 · 到车门后 F 下车');
  }

  private walkStatus(text: string): void { element('cabin-walk-status').textContent = this.input.bindings.format(text); }

  canBoard(person: { x: number; y: number; z: number }, includeLocked = false): boolean {
    return this.parked && (includeLocked || !this.car.equipment.locked) && this.getWorld().roadReady && !this.getWorld().searching
      && Math.hypot(person.x - this.car.x, person.z - this.car.z) < this.car.profile.chassisLength / 2 + 4
      && !!this.surface?.canBoard(this.car, person);
  }

  nearbyVehicle(person: { x: number; y: number; z: number }): ParkedEntry | undefined {
    const world = this.getWorld();
    if (!world.roadReady || world.searching) return;
    if (this.boardingSurface?.world !== world) this.boardingSurface = { world, surface: new DrivingSurface(world) };
    const surface = this.boardingSurface.surface, fleet = world.parkedVehicles.fleet;
    let best: ParkedEntry | undefined, distance = this.parked ? Math.min(2.2, surface.boardingDistance(this.car, person)) : 2.2;
    const traffic = world.traffic.entries.filter(e => e.car.motionSpeed <= 0.1).map(e => ({ id: e.id, kind: e.car.kind, paint: e.car.paint,
      x: e.car.x, y: e.car.y, z: e.car.z, heading: e.car.heading, slot: -1, grade: 0, padHeading: e.car.heading }));
    for (const entry of [...fleet.entries, ...traffic]) {
      const gap = Math.hypot(entry.x - person.x, entry.z - person.z);
      if (gap > vehicleProfiles[entry.kind].chassisLength / 2 + 4 || Math.abs(entry.y - person.y) > 5) continue;
      const car = world.traffic.entries.find(e => e.id === entry.id)?.car ?? fleet.vehicle(entry);
      const doorDistance = surface.boardingDistance(car, person);
      if (doorDistance < distance) { best = entry; distance = doorDistance; }
    }
    return best;
  }

  prepareBoarding(entry: ParkedEntry): boolean {
    const world = this.getWorld();
    if (this.active || !world.roadReady || world.searching || !this.input.enabled) return false;
    if (this.entryVehicle(entry).equipment.locked) return false;
    const car = world.traffic.take(entry.id) ?? world.parkedVehicles.fleet.take(entry.id); if (!car) return false;
    car.transmission.response = this.car.transmission.response;
    car.transmission.configure(this.car.transmission.tuning);
    car.driftEnabled = this.car.driftEnabled; car.turningRadius = this.car.turningRadius; car.steeringResponse = this.car.steeringResponse;
    car.steeringAssist = this.car.steeringAssist; car.steeringAssistStrength = this.car.steeringAssistStrength;
    car.configureSteering(this.car.steeringTuning);
    for (const [, field] of driftTuning) car[field] = this.car[field];
    if (this.parked) world.parkedVehicles.fleet.park(this.car, this.fleetId);
    this.mesh.dispose(); this.car = car; this.fleetId = entry.id; this.mesh = new VehicleMesh(this.scene, car.profile);
    car.gravity = surfaceGravity(world.options.terrain);
    this.surface = new DrivingSurface(world); this.cabin = new CabinState(car.profile); this.cabinWalk = new CabinWalk(car.profile); this.crane = new CraneSystems();
    this.operations = new VehicleOperations(car.profile, car.equipment); this.systems.configure(car.profile.shape);
    if (car.profile.shape === 'roadster') this.systems.roofOpen = this.systems.roofTarget = car.roofOpen;
    this.parked = true; element<HTMLSelectElement>('vehicle-kind').value = car.kind;
    element<HTMLSelectElement>('suspension').value = String(car.suspension);
    element<HTMLSelectElement>('transmission-mode').value = car.transmission.mode;
    for (const [id, value] of [['suspension-damping', car.damping], ['vehicle-power', car.powerScale], ['vehicle-brake', car.brakeScale], ['vehicle-steering', car.steeringScale]] as const) {
      element<HTMLInputElement>(id).value = String(Math.round(value * 100)); element(`${id}-value`).textContent = `${Math.round(value * 100)}%`;
    }
    const paint = element<HTMLSelectElement>('vehicle-paint');
    paint.value = car.paint === car.profile.paint ? 'default' : car.paint.toString(16).padStart(6, '0');
    this.mesh.setPaint(car.paint);
    this.describeVehicle(); this.updateSeatCamera();
    return true;
  }

  get glassWater(): number { return this.mesh.glassWater; }
  get sweptWater(): number { return this.mesh.sweptWater; }
  get cabinExposure(): number {
    if (this.cabin.standing && this.cabinWalk.layout?.entry === 'cargo') return this.operations.cargo;
    return Math.max(this.systems.cabinExposure, this.car.profile.body === 'camper' ? this.operations.cargo : 0);
  }
  get interior() {
    if (this.active && this.cabin.standing && this.cabinWalk.layout) {
      const layout = this.cabinWalk.layout;
      if (this.cabinExposure > 0.001) return;
      return this.mesh.walkVolume(layout);
    }
    if (!this.active || this.cabinExposure > 0.001) return;
    return this.mesh.cabinVolume(this.cabin.selected.role === 'operator');
  }

  entryVehicle(entry: ParkedEntry): VehiclePhysics {
    const world = this.getWorld();
    return world.traffic.entries.find(e => e.id === entry.id)?.car ?? world.parkedVehicles.fleet.vehicle(entry);
  }

  private lockTarget(): VehiclePhysics | undefined {
    if (this.active) return this.cabin.driver ? this.car : undefined;
    const person = this.getWalker(); if (!person) return;
    const entry = this.nearbyVehicle(person);
    return entry ? this.entryVehicle(entry) : this.canBoard(person, true) || this.nearbyCargo(person, true) ? this.car : undefined;
  }

  toggleLock(): void {
    const car = this.lockTarget(), ops = car === this.car ? this.operations : undefined;
    if (!car) return;
    const changed = car.equipment.toggleLock(Math.max(ops?.doors ?? 0, ops?.target.doors ?? 0),
      Math.max(ops?.cargo ?? 0, ops?.target.cargo ?? 0), ops?.accessing);
    element('lock-status').textContent = changed ? `${car.profile.name} · ${car.equipment.locked ? '已锁车' : '已解锁'}` : '请先关好车门与货舱，并等待上下车完成。';
    this.describeEquipment();
  }

  private toggleFridge(): void {
    this.car.equipment.fridgeOn = !this.car.equipment.fridgeOn; this.describeEquipment();
  }

  private drinkWater(): void {
    if (this.operations.accessing || !this.crane.stowed || !this.car.equipment.takeWater(this.car.motionSpeed, this.active && !this.cabin.standing)) return;
    this.autopilot.cancel(); this.car.park(); this.input.clear(); this.describeEquipment();
  }

  private refillWater(): void {
    if (!this.active || this.cabin.standing || this.operations.accessing) return;
    this.car.equipment.refillWater(this.car.motionSpeed); this.describeEquipment();
  }

  reset(): void {
    this.autopilot.cancel();
    if (!this.active || !this.surface || !this.getWorld().roadReady || !this.cabin.driver || !this.crane.stowed) return;
    const spawn = this.surface.spawn(this.car.x, this.car.z, this.car.profile);
    if (!spawn) { this.explainSpace(); return; }
    this.car.reset(spawn.x, spawn.z, spawn.heading, this.surface.sample, true, spawn.trailerHeadings);
    this.cameraRig.reset(); this.input.clear(); this.collisionTime = 0;
  }

  operate(action: VehicleOperation): void {
    const label = this.operations.label(action);
    if (!label) return;
    const ok = this.operations.toggle(action, this.car.motionSpeed, this.active && this.cabin.driver);
    element('operation-status').textContent = ok ? `${label}已${this.operations.target[action] ? '开启' : '关闭'}，关闭弹窗后继续动画。`
      : '请先进入驾驶位；车门、舱门与驻车支架需要停车后操作。';
    this.describeEquipment();
  }

  ignite(): void {
    if (!this.active || !this.cabin.driver) return;
    this.autopilot.cancel(); this.car.toggleIgnition(); this.describeEquipment();
  }

  private syncPilotOptions(): void {
    const settings = this.autopilot.settings;
    for (const [id, value] of [['mode', settings.mode], ['comfort', settings.comfort], ['min', settings.minKmh], ['max', settings.maxKmh]] as const)
      element<HTMLInputElement>(`autopilot-${id}`).value = String(value);
  }

  private toggleAutopilot(): void {
    if (this.autopilot.active) this.autopilot.cancel();
    else if (!this.active || !this.cabin.driver || !this.crane.stowed || !this.operations.driveReady || this.car.equipment.drinking || !this.getWorld().roadReady)
      this.autopilot.cancel('请在驾驶位收妥设备，并等待道路就绪');
    else if (this.autopilot.engage(this.car, this.getWorld().network.routes, this.getWorld().options) && this.autopilot.settings.mode !== 'steering') {
      this.car.transmission.mode = 'auto'; element<HTMLSelectElement>('transmission-mode').value = 'auto';
    }
    element('autopilot-settings-status').textContent = this.autopilot.status;
    this.describePilot();
  }

  private describePilot(): void {
    const pilot = this.autopilot, label = `${pilot.active ? '退出' : '开启'}自动驾驶 · ${this.input.bindings.label('Autopilot')}`;
    const target = pilot.active ? `${Math.round(pilot.targetKmh)} km/h · ` : '';
    updateToggle('autopilot-toggle', label, pilot.active);
    updateToggle('hud-autopilot', `${label} · ${pilotModes[pilot.settings.mode]} · ${target}${pilot.status}`, pilot.active);
  }

  action(code: string): void {
    if (code === 'VehicleLock') this.toggleLock();
    if (!this.active) return;
    if (code === 'CabinWalk') this.toggleCabinWalk();
    if (code === 'Fridge') this.toggleFridge();
    if (code === 'DrinkWater') this.drinkWater();
    if (code === 'RefillWater') this.refillWater();
    if (this.autopilot.active && (['KeyS', 'Space', 'BracketLeft', 'BracketRight', 'Transmission'].includes(code)
      || code === 'KeyW' && this.autopilot.settings.mode !== 'steering'
      || ['KeyA', 'KeyD'].includes(code) && this.autopilot.settings.mode !== 'speed')) this.autopilot.cancel('驾驶员已接管');
    if (code === 'Autopilot') this.toggleAutopilot();
    if (code === 'AutoMode') {
      const modes = Object.keys(pilotModes) as AutopilotSettings['mode'][];
      this.autopilot.configure({ ...this.autopilot.settings, mode: modes[(modes.indexOf(this.autopilot.settings.mode) + 1) % modes.length] }); this.syncPilotOptions();
    }
    if (code === 'AutoSlower' || code === 'AutoFaster') {
      const s = this.autopilot.settings, maxKmh = Math.max(10, Math.min(160, s.maxKmh + (code === 'AutoFaster' ? 5 : -5)));
      this.autopilot.configure({ ...s, maxKmh, minKmh: Math.min(s.minKmh, maxKmh) }); this.syncPilotOptions();
    }
    if (code === 'Refill') this.systems.refill(this.car.motionSpeed);
    if (code === 'ViewReset') this.cameraRig.reset();
    if (code === 'Transmission' && this.cabin.driver && this.car.powertrain !== 'ev') {
      this.car.transmission.mode = this.car.transmission.mode === 'auto' ? 'manual' : 'auto';
      element<HTMLSelectElement>('transmission-mode').value = this.car.transmission.mode;
    }
    for (const [action, id, step] of [['LightPower', 'light-power', 25], ['LightRange', 'light-range', 80]] as const) if (code === action) {
      const input = element<HTMLInputElement>(id), next = Number(input.value) + step;
      input.value = String(next > Number(input.max) ? Number(input.min) : next); input.dispatchEvent(new Event('input'));
    }
    if (code === 'Powertrain' && this.cabin.driver) {
      this.car.setPowertrain(this.car.powertrain === 'ev' ? 'combustion' : 'ev'); this.autopilot.cancel('动力类型改变，请重新开启'); this.describeEquipment();
    }
    if (code === 'Regeneration' && this.cabin.driver && this.car.powertrain === 'ev') { this.car.regeneration = (this.car.regeneration + 1) % 4; this.describeEquipment(); }
    if (code === 'TrailerBrake' && this.cabin.driver && this.car.trailers.length) {
      this.car.trailerBrake = !this.car.trailerBrake; this.autopilot.cancel('挂车制动已接管'); this.describeEquipment();
    }
    if (code === 'Ignition') this.ignite();
    for (const action of ['doors', 'cargo', 'aux'] as const) if (code === operationKeys[action]) this.operate(action);
    if (code === 'KeyN') this.systems.cycleFan();
    if (code === 'KeyK' && this.systems.hasWindows) this.systems.ambientLight = !this.systems.ambientLight;
    if (code === 'KeyU' && this.systems.hasWindows) this.systems.cabinLight = !this.systems.cabinLight;
    if (code === 'KeyO' && this.car.kind === 'crane') this.crane.toggle(this.cabin.selected.role === 'operator', this.car.motionSpeed);
    if (code === 'Backspace' && !this.cabin.standing) { this.cabin.resetAdjustment(); this.cameraRig.reset(); }
    if (this.cabin.driver && this.car.powertrain !== 'ev' && (code === 'BracketLeft' || code === 'BracketRight')) {
      this.car.transmission.mode = 'manual'; element<HTMLSelectElement>('transmission-mode').value = 'manual';
      this.car.transmission.shift(code === 'BracketRight' ? 1 : -1, this.car.speed);
    }
    if (code === 'KeyG') this.systems.wash();
    if (code === 'FogLights') {
      this.systems.fogLights = !this.systems.fogLights;
      element<HTMLInputElement>('vehicle-fog-lights').checked = this.systems.fogLights;
    }
    if (code === 'KeyT') this.systems.toggleRoof(this.car.motionSpeed);
    if (code === 'KeyR') this.reset();
    const signal: SignalMode | undefined = !this.cabin.driver ? undefined : code === 'KeyQ' ? 'left' : code === 'KeyE' ? 'right' : code === 'KeyH' ? 'hazard' : undefined;
    if (signal) this.systems.signal = this.systems.signal === signal ? 'off' : signal;
    if (code === 'KeyL') {
      const modes = Object.keys(lightNames) as LightMode[];
      this.systems.lights = modes[(modes.indexOf(this.systems.lights) + 1) % modes.length];
      element<HTMLSelectElement>('vehicle-lights').value = this.systems.lights;
    }
    if (code === 'KeyB' && this.systems.hasWindshield) {
      const modes = Object.keys(wiperNames) as WiperMode[];
      this.systems.wipers = modes[(modes.indexOf(this.systems.wipers) + 1) % modes.length];
      element<HTMLSelectElement>('vehicle-wipers').value = this.systems.wipers;
    }
    if (code === 'KeyC' && !this.cabin.standing) {
      this.cameraRig.view = drivingViews[(drivingViews.indexOf(this.cameraRig.view) + 1) % drivingViews.length];
      element<HTMLSelectElement>('driving-view').value = this.cameraRig.view; this.cameraRig.reset();
    }
  }

  update(dt: number, frozen: boolean, wet: number): void {
    if (!this.active || !this.surface) return;
    const look = this.input.consumeLook(), world = this.getWorld();
    const focused = document.activeElement === element('world') && document.hasFocus();
    const waiting = !world.roadReady;
    const held = frozen || waiting || !focused;
    this.systemsDt = held ? 0 : dt;
    const axis = (positive: string, negative: string) => Number(this.input.down(positive)) - Number(this.input.down(negative));
    const operator = this.cabin.selected.role === 'operator';
    if (!held) {
      this.systems.moveWindow(axis('Period', 'Comma'), dt);
      if (!this.cabin.standing) this.cabin.adjust(axis('ArrowRight', 'ArrowLeft') * dt * 0.1, axis('ArrowUp', 'ArrowDown') * dt * 0.12,
        axis('PageUp', 'PageDown') * dt * 0.08, axis('End', 'Home') * dt * 0.2);
      if (this.car.kind === 'crane') this.crane.update(dt, { slew: axis('KeyD', 'KeyA'), lift: axis('KeyW', 'KeyS'),
        extend: axis('KeyE', 'KeyQ'), hoist: axis('KeyX', 'KeyZ') }, operator, this.car.motionSpeed);
      this.operations.update(dt);
      if (!this.cabin.driver || !this.crane.stowed || !this.operations.driveReady || this.car.equipment.drinking) this.car.park();
    }
    this.surface.wet = wet;
    this.surface.level = this.car.y - this.car.profile.radius - this.car.profile.rest;
    if (!held) {
      const canDrive = this.cabin.driver && this.crane.stowed && this.operations.driveReady && !this.car.equipment.drinking;
      if (!canDrive) this.autopilot.cancel('设备或座位状态改变');
      const manual = { throttle: canDrive ? axis('KeyW', 'KeyS') : 0, steer: canDrive ? axis('KeyD', 'KeyA') : 0, handbrake: !canDrive || this.input.down('Space') };
      const obstacles = this.autopilot.active ? [...world.traffic.entries.map(e => e.car), ...world.parkedVehicles.fleet.entries
        .filter(e => Math.hypot(e.x - this.car.x, e.z - this.car.z) < 300).map(e => world.parkedVehicles.fleet.vehicle(e))] : [];
      const controls = this.autopilot.update(dt, this.car, world.network.routes, obstacles, manual, this.surface.sample(this.car.x, this.car.z).grip * this.car.gripScale, world.signals);
      this.appliedThrottle = controls.throttle;
      const hit = this.car.update(dt, controls, this.surface.sample, this.surface.constrain);
      this.collisionTime = Math.max(0, this.collisionTime - dt);
      this.exitBlockedTime = Math.max(0, this.exitBlockedTime - dt);
      if (hit) { this.collisionTime = 1.2; if (this.autopilot.active) this.autopilot.cancel('发生接触，请接管并制动'); }
    }
    this.cameraRig.enclosed = this.car.kind === 'roadster' && this.systems.roofOpen < 0.95;
    this.updateSeatCamera();
    if (this.cabin.standing) {
      this.cabinWalk.update(held || this.operations.accessing ? 0 : dt,
        { forward: axis('KeyW', 'KeyS'), lateral: axis('KeyD', 'KeyA'), run: false, sprint: false, jump: this.input.down('Space') }, look);
    } else this.cameraRig.update(held ? 0 : dt, this.car, this.surface, world.origin, held ? [0, 0] : look);
    document.body.classList.toggle('cabin-walking', this.cabin.standing);
    document.body.classList.toggle('in-cabin', this.cameraRig.view === 'cockpit');
    this.hudTime += dt;
    if (this.hudTime >= 0.1) {
      this.hudTime = 0;
      setText('vehicle-speed', String(Math.round(this.car.motionSpeed * 3.6)));
      setText('vehicle-gear', this.car.parked ? 'P' : this.car.reversing ? 'R' : this.car.speed > 0.1 ? 'D' : 'N');
      setText('vehicle-trip', (this.car.trip / 1000).toFixed(2));
      setText('transmission-status', this.car.powertrain === 'ev' ? `EV · 单速 · 回收 ${this.car.regeneration}` : `${this.car.transmission.mode === 'auto' ? 'AT' : 'MT'} · ${this.car.transmission.gear} 挡`);
      setText('engine-rpm', String(Math.round(this.car.engineRpm / 10) * 10));
      const box = this.car.transmission, meter = element<HTMLMeterElement>('rpm-meter');
      const max = this.car.powertrain === 'ev' ? 14000 : box.redline;
      if (meter.max !== max) meter.max = max;
      if (meter.high !== max * .85) meter.high = max * .85;
      if (meter.optimum !== max * .5) meter.optimum = max * .5;
      const rpm = Math.min(max, this.car.engineRpm);
      if (meter.value !== rpm) meter.value = rpm;
      setText('engine-load-status', this.car.ignition !== 'running' ? '动力关闭' : box.shifting ? '换挡中 · 扭矩衔接'
        : this.car.regenerating ? '动能回收' : box.load > 0.03 ? `油门负载 ${Math.round(box.load * 100)}%`
          : box.fuelCut ? '收油断油 · 带挡滑行' : !this.car.parked && box.engineBrake > 0.05 ? '松油门 · 带挡滑行' : '怠速 / 自由滑行');
      this.describeEquipment();
      const status = frozen ? '已暂停' : waiting ? '等待道路生成' : !focused ? '点击画面继续旅程'
        : this.car.equipment.drinking ? '正在喝水 · 驻车中'
        : this.cabin.standing ? `${this.cabinWalk.layout?.label} · ${this.cabinWalk.floor}F · ${this.cabinWalk.eyeHeight < 1.4 ? '低顶弯腰' : '离座步行'} · 不能驾驶`
        : !this.cabin.driver ? `${this.cabin.selected.label} · P 换座${operator ? ' · O 操作吊车' : ' · 不能驾驶'}`
        : !this.crane.stowed ? '吊车未收妥 · 请回操作席按 O 收车'
        : !this.operations.driveReady ? '车门 / 舱门 / 支架未收妥 · J / Y / I 关闭'
        : this.exitBlockedTime > 0 ? '请停稳车辆，并在车旁有空位时下车'
        : this.car.ignition === 'off' ? '动力已关闭 · {Ignition} 启动'
        : this.car.ignition === 'starting' ? '点火中 · 请稍候'
        : this.car.jackknifed ? '铰接角过大 · 向前回正' : this.collisionTime > 0 ? '注意整车转弯空间 · R 回正'
        : this.car.drifting ? `漂移 ${Math.round(Math.abs(this.car.slipAngle) * 180 / Math.PI)}° · 松开 Space，反打方向回正`
        : this.car.handbrake > 0.05 ? this.car.motionSpeed > 0.5 ? '手刹 · 转向可甩尾' : '手刹驻车'
        : this.car.trailerBrake ? '挂车独立制动 · 松开后再起步' : this.car.regenerating ? '电动能量回收' : this.car.braking ? '制动' : this.car.parked ? 'W 起步 · S 倒车'
          : this.cameraRig.view === 'chase' ? '跟车视角' : this.cameraRig.view === 'cockpit' ? '驾驶舱' : '引擎盖视角';
      setText('vehicle-status', this.input.bindings.format(status));
      const lift = !frozen && !waiting && this.cabin.driver && this.operations.driveReady && this.surface.stationLift(this.car);
      this.carLift.hidden = !lift;
      if (lift) this.liftButtons.forEach((button, i) => {
        button.hidden = lift.carStops[i] === undefined;
        button.disabled = i === lift.current;
        if (i >= 2 && button.textContent !== lift.parking[i - 2].code) button.textContent = lift.parking[i - 2].code;
      });
      this.describePilot();
      const speedRatio = Math.min(1, this.car.motionSpeed / this.car.maxSpeed);
      element('speed-line').style.transform = `scaleX(${speedRatio})`;
      element('dial-progress').style.strokeDasharray = `${speedRatio * 100} 100`;
      setAttribute(element('dial-needle'), 'transform', `rotate(${speedRatio * 240} 100 83)`);
      setText('hud-mode', this.cabin.standing ? 'WALK' : operator ? 'CRANE' : this.cabin.driver ? 'DRIVE' : 'PASSENGER');
      element('drive-hud').classList.toggle('braking', this.car.braking);
      setText('suspension-compression', `轮端压缩 ${this.car.wheels.map(w => Math.round(w.compression * 100)).join(' / ')} cm`
        + this.car.trailers.map((t, i) => ` · 挂车 ${i + 1} ${t.wheels.map(w => Math.round(w.compression * 100)).join(' / ')} cm`).join(''));
    }
  }

  private updateSystems(dt: number, night: number, rain: number): void {
    const { x, z, steering, motionSpeed } = this.car;
    const enclosed = !!this.surface?.inTunnel(x, z);
    this.sheltered = enclosed || !!this.surface?.underOverpass(x, z);
    this.systems.update(dt, enclosed ? 1 : night, rain, Number(this.sheltered), steering, motionSpeed);
  }

  sync(night: number, rain: number, dt = 0, fog = false): void {
    const seat = this.cabin.selected, adjustment = this.cabin.adjustment;
    const drinkSeat = this.mesh.drinkSeat ??= { ...seat };
    drinkSeat.x = seat.x + adjustment.x;
    drinkSeat.y = seat.y + adjustment.height;
    drinkSeat.along = seat.along + adjustment.along - adjustment.recline * 0.2;
    if (this.operations.accessing || this.cabin.standing) this.car.equipment.cancelDrink();
    this.mesh.instrumentStyle = this.instrumentStyle;
    this.navigationTime += dt;
    if (this.active && this.cameraRig.view === 'cockpit' && this.navigationTime >= 0.2) {
      this.navigationTime = 0;
      const world = this.getWorld(), car = this.car;
      const current = world.roadReady && !world.searching ? world.road.nearest(car.x, car.z) : undefined;
      this.mesh.navigation?.update(buildNavigation({ samples: world.road.samples, bridges: world.bridges, tunnels: world.tunnels,
        services: world.services, passes: world.passes, junctions: world.network.junctions.filter(j => j.route === world.network.active.id) },
      current, car, world.options.roadWidth));
    }
    this.systems.updateFog(fog);
    element<HTMLInputElement>('vehicle-fog-lights').checked = this.systems.fogLights;
    this.car.roofOpen = this.systems.roofOpen;
    this.car.equipment.update(this.active ? this.systemsDt : this.parked ? dt : 0, this.car.ignition === 'running');
    setDisabled('drive-toggle', !this.input.enabled || (!this.active && (!this.getWorld().roadReady || this.getWorld().searching)));
    if (this.parked) {
      if (this.car.ignition === 'running') this.car.transmission.update(dt, 0, 0);
      this.mesh.illuminateInterior(undefined, this.car, false);
      const world = this.getWorld();
      this.mesh.root.visible = Math.hypot(this.car.x - world.origin.x - this.camera.position.x, this.car.z - world.origin.z - this.camera.position.z) < 250;
      if (this.mesh.root.visible) {
        this.updateSystems(dt, night, rain);
        this.operations.update(dt);
        this.systems.doorOpen = this.operations.doors;
        if (this.car.kind === 'crane') this.crane.update(dt, { slew: 0, lift: 0, extend: 0, hoist: 0 }, false, 0);
        this.mesh.sync(this.car, world.origin, this.systems, dt, this.crane, this.operations);
      }
    }
    if (this.active) {
      this.systems.doorOpen = this.operations.doors;
      this.updateSystems(this.systemsDt, night, rain);
      const signals = element<HTMLSelectElement>('vehicle-signals');
      if (signals.value !== this.systems.signal) signals.value = this.systems.signal;
      updateIndicator('turn-left', '左', this.systems.leftSignal);
      updateIndicator('turn-right', '右', this.systems.rightSignal);
      this.mesh.root.visible = true; this.mesh.sync(this.car, this.getWorld().origin, this.systems, this.systemsDt, this.crane, this.operations);
      const layout = this.cabin.standing ? this.cabinWalk.layout : this.cabinWalk.layouts.find(l => l.entry === 'cabin');
      this.mesh.illuminateInterior(layout, this.cabin.standing ? this.cabinWalk.person
        : { x: this.cabin.selected.x, y: this.cabin.selected.y - 1.1, z: -this.cabin.selected.along }, this.systems.cabinLight);
      if (this.cabin.standing && layout) this.cabinWalk.camera(this.camera, this.mesh.walkVolume(layout).matrixWorld);
      setText('vehicle-lights-status', `${this.systems.lights === 'auto' ? '自动 · ' : ''}${lightNames[this.systems.beam]}灯${this.systems.fogLights ? ' · 雾灯' : ''}`);
      element('vehicle-lights-status').classList.toggle('high-beam', this.systems.beam === 'high');
      setText('vehicle-wipers-status', this.systems.hasWindshield ? `雨刮 · ${wiperNames[this.systems.wipers]}` : '无雨刮');
    }
  }

  private selectVehicle(kind: VehicleKind): void {
    if (kind === this.car.kind) return;
    const next = new VehiclePhysics(kind);
    next.gravity = surfaceGravity(this.getWorld().options.terrain);
    next.setPowertrain(this.car.powertrain); next.regeneration = this.car.regeneration;
    next.suspension = this.car.suspension; next.damping = this.car.damping; next.trip = this.car.trip;
    next.powerScale = this.car.powerScale; next.brakeScale = this.car.brakeScale; next.steeringScale = this.car.steeringScale;
    next.driftEnabled = this.car.driftEnabled; next.turningRadius = this.car.turningRadius; next.steeringResponse = this.car.steeringResponse;
    for (const [, field] of driftTuning) next[field] = this.car[field];
    next.setSpeedLimit(this.car.speedLimit === undefined ? undefined : this.car.maxSpeed * 3.6);
    next.steeringAssist = this.car.steeringAssist; next.steeringAssistStrength = this.car.steeringAssistStrength;
    next.configureSteering(this.car.steeringTuning);
    next.transmission.mode = this.car.transmission.mode;
    next.transmission.response = this.car.transmission.response;
    next.transmission.configure(this.car.transmission.tuning);
    if (this.active && this.surface) {
      const spawn = this.getWorld().roadReady ? this.surface.spawn(this.car.x, this.car.z, next.profile) : undefined;
      if (!spawn) {
        element<HTMLSelectElement>('vehicle-kind').value = this.car.kind;
        element('vehicle-summary').textContent = '当前路段尚未就绪或容不下这辆车，请选择更宽的道路后重试。'; return;
      }
      next.reset(spawn.x, spawn.z, spawn.heading, this.surface.sample, true, spawn.trailerHeadings);
    }
    this.autopilot.cancel(); this.parked = false;
    this.fleetId = undefined;
    this.mesh.dispose(); this.car = next; this.mesh = new VehicleMesh(this.scene, next.profile);
    this.cabin = new CabinState(next.profile); this.cabinWalk = new CabinWalk(next.profile); this.crane = new CraneSystems(); this.updateSeatCamera();
    this.operations = new VehicleOperations(next.profile, next.equipment);
    this.systems.configure(next.profile.shape);
    this.applyPaint();
    this.cameraRig.reset(); this.input.clear(); this.collisionTime = 0; this.walkStatus(''); this.describeVehicle();
  }

  private describeVehicle(): void {
    const p = this.car.profile;
    element('hud-vehicle-name').textContent = p.name;
    this.describeTuning();
    this.systems.hasWindshield = p.shape !== 'motorcycle';
    this.describeEquipment();
    element<HTMLSelectElement>('vehicle-wipers').disabled = !this.systems.hasWindshield;
    element('vehicle-wipers-help').textContent = this.systems.hasWindshield ? '自动按雨量调速；间歇每次刮动后停顿。关闭后完成当前刮动并归位。' : '此摩托车没有挡风玻璃，不提供雨刮。';
    this.describeSuspension();
    const power = p.power * this.car.powerScale;
    element('vehicle-summary').textContent = `${p.length} m · ${(p.mass / 1000).toLocaleString('zh-CN')} 吨 · ${p.wheels.length + (p.trailers ?? []).reduce((sum, t) => sum + t.wheels.length, 0)} 轮 · ${Math.round(power / 1000)} kW / ${Math.round(power / 735.5)} 马力。`
      + (p.shape === 'crane' ? '五轴底盘、双前轴转向；停车按 P 进入后部操作席，O 展开或收车，收妥才能驾驶。'
        : p.shape === 'flatbed' ? '四轴底盘、双前轴转向，开放货台与折叠坡板，窄弯留足车尾空间。'
          : (p.trailers?.length ?? 0) > 1 ? '三节 10 m 车厢独立铰接；Y 联动尾门，可单独施加挂车制动。总长含牵引车与连接杆，窄弯需慢行。' : p.trailers?.length ? '半挂有内轮差和倒车折叠，窄弯请放慢并留足外侧空间。' : p.shape === 'motorcycle' ? '两轮独立悬挂，转弯自动侧倾，低速自动平衡。' : p.mass > 4000 ? '重车加速较慢，陡坡与湿路请提前减速。' : '五档弹簧与阻尼按车型匹配。');
    element('camera-distance-value').textContent = `${Number(this.cameraRig.distanceFor(this.car).toFixed(1))} m`;
  }

  private applyPaint(): void {
    const value = element<HTMLSelectElement>('vehicle-paint').value;
    this.car.paint = value === 'default' ? this.car.profile.paint : parseInt(value, 16);
    this.mesh.setPaint(this.car.paint);
  }

  describeTuning(): void {
    for (const key of Object.keys(transmissionTuning) as (keyof TransmissionTuning)[]) {
      const value = Math.round(this.car.transmission.tuning[key] * 100);
      element<HTMLInputElement>(`engine-${key}`).value = String(value); element(`engine-${key}-value`).textContent = `${value}%`;
    }
    const response = String(Math.round(this.car.transmission.response * 100));
    element<HTMLInputElement>('engine-response').value = response; element('engine-response-value').textContent = `${response}%`;
    const kmh = Math.round(this.car.maxSpeed * 3.6);
    element('dial-max').textContent = String(kmh);
    const limit = element<HTMLInputElement>('vehicle-max-speed');
    limit.value = String(kmh);
    limit.dataset.factory = String(this.car.speedLimit === undefined);
    element('vehicle-max-speed-value').textContent = `${kmh} km/h${this.car.speedLimit === undefined ? ' · 车型默认' : ''}`;
    element<HTMLInputElement>('steering-assist').checked = this.car.steeringAssist;
    element<HTMLInputElement>('drift-enabled').checked = this.car.driftEnabled;
    element<HTMLInputElement>('countersteer-assist').disabled = !this.car.driftEnabled;
    element<HTMLInputElement>('custom-turning-radius').checked = this.car.turningRadius !== undefined;
    const radius = element<HTMLInputElement>('turning-radius');
    radius.disabled = this.car.turningRadius === undefined;
    if (this.car.turningRadius !== undefined) radius.value = String(this.car.turningRadius);
    element('turning-radius-value').textContent = `${(this.car.wheelbase / Math.tan(this.car.mechanicalLock)).toFixed(1)} m${radius.disabled ? ' · 车型默认' : ''}`;
    element<HTMLInputElement>('vehicle-steering').disabled = !radius.disabled;
    element<HTMLInputElement>('steering-response').value = String(Math.round(this.car.steeringResponse * 100));
    element('steering-response-value').textContent = `${Math.round(this.car.steeringResponse * 100)}%`;
    for (const key of Object.keys(steeringTuning) as (keyof SteeringTuning)[]) {
      const input = element<HTMLInputElement>(`steering-${key}`), unit = steeringUnits[key];
      input.value = String(Math.round(this.car.steeringTuning[key] * (unit ? 1 : 100)));
      element(`steering-${key}-value`).textContent = `${input.value}${unit ?? '%'}`;
      input.disabled = key === 'highSpeedRadius' || key === 'assistStart' ? !this.car.steeringAssist
        : ['leanResponse', 'leanLimit', 'countersteer'].includes(key) ? this.car.profile.shape !== 'motorcycle'
        : key !== 'directness' && this.car.steeringTuning.directness === 1;
    }
    element<HTMLInputElement>('steering-response').disabled = this.car.steeringTuning.directness === 1;
    const strength = element<HTMLInputElement>('steering-assist-strength');
    strength.value = String(Math.round(this.car.steeringAssistStrength * 100)); strength.disabled = !this.car.steeringAssist;
    element('steering-assist-strength-value').textContent = `${strength.value}%${this.car.steeringAssist ? '' : ' · 已关闭'}`;
    for (const [id, field, , scale, unit] of driftTuning) {
      const value = String(Math.round(this.car[field] * scale));
      const input = element<HTMLInputElement>(id); input.value = value;
      input.disabled = !this.car.driftEnabled && ['drift-min-speed', 'drift-delay', 'countersteer-assist'].includes(id);
      element(`${id}-value`).textContent = `${value}${unit}`;
    }
  }

  describeEquipment(): void {
    const ignition = this.car.ignition, ev = this.car.powertrain === 'ev', driver = this.active && this.cabin.driver;
    element<HTMLSelectElement>('vehicle-energy').value = this.car.powertrain;
    element<HTMLSelectElement>('ev-regeneration').value = String(this.car.regeneration);
    setDisabled('ev-regeneration', !ev);
    setDisabled('transmission-mode', ev);
    setDisabled('engine-response', ev);
    for (const key of Object.keys(transmissionTuning)) setDisabled(`engine-${key}`, ev
      || this.car.transmission.mode === 'manual' && (key === 'shiftPoint' || key === 'coastRpm'));
    setText('powertrain-status', `${ev ? 'EV 单速驱动 · 松电门回收受轮胎抓地力限制' : '燃油动力 · 自动或手动换挡'}。${this.input.bindings.label('Powertrain')} 切换动力，${this.input.bindings.label('Regeneration')} 调回收；切换保留车速，无续航限制。`);
    setText('panel-powertrain', `${ev ? 'EV → 燃油' : '燃油 → EV'} · ${this.input.bindings.label('Powertrain')}`);
    setDisabled('panel-powertrain', !driver);
    setText('panel-regen', `能量回收 ${this.car.regeneration} · ${this.input.bindings.label('Regeneration')}`);
    setDisabled('panel-regen', !driver || !ev);
    for (const id of ['vehicle-trailer-brake', 'panel-trailer-brake'])
      updateToggle(id, `挂车制动 · ${this.car.trailerBrake ? '松开' : '施加'} · ${this.input.bindings.label('TrailerBrake')}`, this.car.trailerBrake, !driver, !this.car.trailers.length);
    const ignitionLabel = this.input.bindings.format(`${ignition === 'off' ? ev ? '上电' : '点火' : ignition === 'starting' ? '取消启动' : ev ? '断电' : '熄火'} · {Ignition}`);
    for (const id of ['vehicle-ignition', 'panel-ignition']) updateToggle(id, ignitionLabel, ignition !== 'off', !driver);
    setText('ignition-status', ignition === 'running' ? ev ? 'EV 已就绪' : '发动机运转' : ignition === 'starting' ? ev ? '高压系统自检' : '正在点火' : ev ? 'EV 已断电' : '发动机关闭');
    const s = this.systems, glass = this.car.profile.shape !== 'motorcycle', roof = this.car.kind === 'roadster';
    for (const action of ['doors', 'cargo', 'aux'] as const) {
      const label = this.operations.label(action), pressed = !!this.operations.target[action];
      const disabled = !driver || this.operations.accessing || action !== 'aux' && this.car.equipment.locked
        || (action !== 'aux' || this.car.profile.shape === 'motorcycle') && this.car.motionSpeed > 0.1;
      const text = `${label} · ${pressed ? '收起 / 关闭' : '展开 / 开启'} · ${this.input.bindings.label(operationKeys[action])}`;
      for (const prefix of ['vehicle', 'panel']) updateToggle(`${prefix}-${action}`, text, pressed, disabled, !label);
    }
    setDisabled('vehicle-reset', !this.active || !this.cabin.driver || !this.crane.stowed);
    const lockCar = this.lockTarget(), equipment = this.car.equipment;
    for (const prefix of ['vehicle', 'panel']) {
      const locked = !!lockCar?.equipment.locked;
      updateToggle(`${prefix}-lock`, `${locked ? '解锁车辆' : '锁车'} · ${this.input.bindings.label('VehicleLock')}`, locked, !lockCar || this.operations.accessing);
      updateToggle(`${prefix}-fridge`, `冷藏箱 · ${equipment.fridgeOn ? '开启' : '关闭'} · ${this.input.bindings.label('Fridge')}`, equipment.fridgeOn);
    }
    element<HTMLInputElement>('fridge-temperature').value = String(equipment.fridgeTarget);
    setText('fridge-temperature-value', `${equipment.fridgeTarget} °C`);
    setText('fridge-status', `箱内 ${equipment.fridgeTemperature.toFixed(1)} °C · ${!equipment.fridgeOn ? '关闭 · 保温中' : this.car.ignition !== 'running' ? '等待点火供电' : equipment.fridgeCooling ? '制冷中' : '恒温待机'}${glass ? '' : ' · 尾箱式安装'}`);
    const canWater = this.active && !this.cabin.standing && !this.operations.accessing && this.car.motionSpeed <= 0.1 && !equipment.drinking;
    for (const id of ['vehicle-water', 'panel-water']) setDisabled(id, !canWater || !equipment.waterBottles || !this.crane.stowed);
    for (const id of ['water-refill', 'panel-water-refill']) setDisabled(id, !canWater);
    const waterStatus = equipment.drinking ? `正在喝水 · ${equipment.drinkTemperature.toFixed(1)} °C`
      : `瓶装水 ${equipment.waterBottles} / 6 · ${equipment.waterTemperature.toFixed(1)} °C · 已饮用 ${equipment.waterDrunk} ml`;
    for (const id of ['water-status', 'panel-water-status']) setText(id, waterStatus);
    setDisabled('vehicle-windows', !glass);
    setDisabled('washer', !glass || s.washerFluid <= 0);
    setDisabled('washer-refill', !glass || this.car.motionSpeed > 0.1);
    setDisabled('cabin-fan', !glass);
    element<HTMLSelectElement>('cabin-fan').value = String(s.fan);
    element<HTMLInputElement>('vehicle-windows').value = String(Math.round(s.windowTarget * 100));
    updateToggle('ambient-light', this.input.bindings.format(`氛围描边灯 · ${s.ambientLight ? '开启' : '关闭'} · K`), s.ambientLight, !glass);
    setText('vehicle-windows-value', !glass ? '无车窗' : s.windowTarget === 0 ? '关闭' : `开启 ${Math.round(s.windowTarget * 100)}%`);
    updateToggle('vehicle-roof', this.input.bindings.format(roof ? s.roofTarget > 0.5 ? '关闭敞篷 · T' : '打开敞篷 · T' : '当前车型无敞篷'),
      roof && s.roofTarget === 0, !roof || this.car.motionSpeed > 1.4);
    updateToggle('cabin-light', this.input.bindings.format(`阅读灯 · ${s.cabinLight ? '开启' : '关闭'} · U`), s.cabinLight, !glass);
    setText('washer-status', glass ? `玻璃水 ${s.washerFluid.toFixed(2)} L / 3 L${s.washerFluid < 0.2 ? ' · 请停车补液' : ''}` : '无挡风玻璃，无需玻璃水');
    const status = !glass ? '摩托车 · 开放座舱' : `${roof ? s.roofOpen > 0.99 ? '敞篷开启' : s.roofOpen < 0.01 ? '车顶关闭' : '车顶收合中' : '封闭车身'} · 车窗开启 ${Math.round(s.windowOpen * 100)}%${s.doorOpen > 0.001 ? ` · 车门开启 ${Math.round(s.doorOpen * 100)}%` : ''}`;
    const pump = this.car.profile.body === 'sprinkler' ? ` · 洒水泵${this.operations.target.aux ? this.car.ignition === 'running' ? '开启' : '等待点火' : '关闭'}` : '';
    setText('equipment-status', `${status}${pump}${s.equipmentMoving ? ' · 关闭设置后继续动画' : ''}`);
    setText('cabin-status', `${status}${glass ? ` · 玻璃水 ${s.washerFluid.toFixed(1)} L` : ''}`);
    setText('seat-reading', `${this.cabin.selected.label} · ${this.cabin.driver ? '驾驶权限' : '乘坐模式'} · 风速 ${glass ? s.fan : 0} / 6`);
    setText('radio-reading', `CH ${s.radioChannel} · ${radioStations[s.radioChannel - 1].name}${s.radioPlaying ? '' : ' · 静音'}`);
    const a = this.cabin.adjustment;
    setText('seat-adjustment', `横移 ${Math.round(a.x * 100)} cm · 前后 ${Math.round(a.along * 100)} cm · 高度 ${Math.round(a.height * 100)} cm · 靠背 ${Math.round(a.recline * 180 / Math.PI)}°`);
    const crane = element('crane-controls');
    if (crane.hidden !== (this.car.kind !== 'crane')) crane.hidden = this.car.kind !== 'crane';
    setDisabled('crane-power', !this.active || this.cabin.selected.role !== 'operator' || this.car.motionSpeed > 0.1);
    setText('crane-power', this.input.bindings.format(this.crane.enabled ? '收回吊臂与支腿 · O' : '展开支腿并启动 · O'));
    setText('crane-status', this.crane.stowed ? '收妥 · 可以驾驶' : `${this.crane.enabled ? '操作中' : '自动收车中'} · 支腿 ${Math.round(this.crane.deployment * 100)}% · 仰角 ${Math.round(this.crane.angle * 180 / Math.PI)}° · 伸出 ${this.crane.extension.toFixed(1)} m`);
  }

  selectSeat(id: string): boolean {
    if (this.cabinWalk.layout?.entry === 'cargo') { this.walkStatus('货厢与驾驶室不贯通，请从尾门下车后进入驾驶室。'); return false; }
    if (!this.active || this.operations.accessing || !this.cabin.select(id, this.car.motionSpeed)) return false;
    this.car.equipment.cancelDrink();
    this.cabinWalk.stop(); document.body.classList.remove('cabin-walking'); this.walkStatus('');
    this.autopilot.cancel(); this.car.park(); this.cameraRig.view = 'cockpit'; this.cameraRig.reset(); this.input.clear();
    element<HTMLSelectElement>('driving-view').value = 'cockpit'; this.updateSeatCamera(); return true;
  }

  private updateSeatCamera(): void {
    this.cameraRig.seat = this.cabin.selected; this.cameraRig.adjustment = this.cabin.adjustment;
    this.cameraRig.seatYaw = this.cabin.selected.role === 'operator' ? this.crane.yaw : 0;
  }

  private describeSuspension(): void {
    const p = this.car.profile, tuning = suspensionTuning(this.car.suspension, p, this.car.damping);
    element('suspension-damping-value').textContent = `${Math.round(this.car.damping * 100)}%`;
    element('suspension-summary').textContent = `${(Math.sqrt(tuning.spring) / (Math.PI * 2)).toFixed(2)} Hz · 行程 ${Math.round(p.travel * 100)} cm。阻尼越高，回弹越慢；100% 为车型推荐值。`;
  }

  private explainSpace(): void {
    this.showVehicleSettings();
    element('vehicle-summary').textContent = '附近道路容不下这辆车，请选择较小载具或更宽的道路。';
    element('vehicle-kind').closest<HTMLDetailsElement>('details')!.open = true;
    this.input.clear(); element('vehicle-kind').focus();
  }

  private setUI(): void {
    document.body.classList.toggle('driving', this.active);
    document.body.classList.toggle('in-cabin', this.active && this.cameraRig.view === 'cockpit');
    element('drive-toggle').textContent = this.active ? '退出驾驶' : '开始驾驶';
    element('drive-toggle').setAttribute('aria-pressed', String(this.active));
    element('drive-hud').hidden = !this.active;
    element('flight-controls').hidden = this.active;
    element('driving-controls').hidden = !this.active;
    element<HTMLButtonElement>('vehicle-reset').disabled = !this.active || !this.cabin.driver || !this.crane.stowed;
    element('world').setAttribute('aria-label', this.active ? '山路驾驶；W 加速，S 刹车倒车，A D 转向，Space 手刹，C 切换视角，F 下车，L 车灯，B 雨刮，R 回到道路' : '无限山地 3D 视图；拖动鼠标观察，WASD 飞行');
  }

  dispose(): void { this.events.abort(); this.mesh.dispose(); document.body.classList.remove('driving', 'in-cabin', 'cabin-walking'); }
}
