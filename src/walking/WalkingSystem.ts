import { railLocal } from '../metro/RailFrame';
import type { StationEffect } from '../metro/StationTransit';
import { Raycaster, Vector2, type PerspectiveCamera } from 'three';
import { element } from '../debug/DebugUI';
import { sourceText } from '../i18n/DomLocalizer';
import type { InputManager } from '../input/InputManager';
import { DrivingSurface } from '../vehicle/DrivingSurface';
import type { World } from '../world/World';
import { surfaceGravity } from '../world/WorldOptions';
import { WalkingPhysics } from './WalkingPhysics';
import { PARK_HALF_LENGTH } from '../service/ServiceParking';
import { padPoint } from '../service/ServiceTerrain';
import type { VehiclePhysics } from '../vehicle/VehiclePhysics';

export class WalkingSystem {
  readonly person = new WalkingPhysics();
  active = false;
  private surface: DrivingSurface | undefined;
  private pitch = 0;
  private stride = 0;
  private jumpRequested = false;
  private hudTime = 0;
  private railWalk = false;
  private readonly canvas = element('world');
  private readonly speedLabel = element('walking-speed');
  private readonly statusLabel = element('walking-status');

  private readonly liftPanel = element('station-lift-panel');
  private readonly lifts = ['station-lift', 'station-lift-alt', 'station-lift-third', 'station-lift-exit'].map(id => element<HTMLButtonElement>(id));
  private readonly hint = element('station-hint');
  private readonly departures = element('station-departures');
  private readonly times = (['departure', 'standing', 'next'] as const).map(key => ({ key, node: element('station-' + key) }));
  private readonly callLift = (event: Event) => {
    this.canvas.focus();
    this.action((event.currentTarget as HTMLButtonElement).dataset.shortcut!);
  };

  private readonly pressLift = (event: MouseEvent) => {
    if (!this.active || !this.input.enabled || this.lifts[0].disabled || event.button !== 0) return;
    const { metro } = this.getWorld();
    if (!metro.transit.choices.length) return;
    const rect = this.canvas.getBoundingClientRect(), pointer = new Vector2();
    if (document.pointerLockElement !== this.canvas)
      pointer.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height);
    const ray = new Raycaster();
    ray.setFromCamera(pointer, this.camera);
    metro.pressLiftButton(ray);
  };

  constructor(private readonly camera: PerspectiveCamera, private readonly input: InputManager, private readonly getWorld: () => World,
    private readonly getParkedVehicle: () => VehiclePhysics | undefined, private readonly sound: (event: StationEffect) => void) {
    this.canvas.addEventListener('click', this.pressLift);
    for (const lift of this.lifts) lift.addEventListener('click', this.callLift);
  }

  start(position?: { x: number; y: number; z: number; heading: number }, railWalk = false): boolean {
    const world = this.getWorld();
    if ((!world.roadReady && !(railWalk && position && world.chunks.readyAt(position.x, position.z).ready))
      || world.searching || !this.input.enabled) return false;
    world.metro.transit.reset();
    this.railWalk = railWalk;
    this.person.gravity = 18 * surfaceGravity(world.options.terrain) / 9.81;
    this.surface = new DrivingSurface(world);
    this.surface.walking = true;
    this.surface.parkedVehicle = this.getParkedVehicle();
    const x = this.camera.position.x + world.origin.x, z = this.camera.position.z + world.origin.z;
    const pad = world.services.flatMap(site => site.ground.pads).find(p => Math.abs((x - p.x) * Math.cos(p.heading) + (z - p.z) * Math.sin(p.heading)) <= p.halfWidth + 2
      && Math.abs((x - p.x) * Math.sin(p.heading) - (z - p.z) * Math.cos(p.heading)) <= p.halfLength + 2);
    const entrance = pad ? { ...padPoint(pad, -pad.side * (pad.halfWidth - 6), -Math.min(pad.halfLength, PARK_HALF_LENGTH) + 18), heading: pad.heading } : undefined;
    const currentGarage = world.garages.find(g => g.floor(x, this.camera.position.y, z) !== undefined);
    const floor = currentGarage?.floor(x, this.camera.position.y, z);
    const garage = floor === undefined ? undefined : currentGarage!.spawn(floor);
    const airport = world.airports.surface(x, z);
    const apron = airport === undefined ? undefined : { x, y: airport, z, heading: -this.camera.rotation.y };
    if (!position && !garage && apron && this.surface.constrainWalker({ ...apron }, x, z)) return false;
    const spawn = position ?? garage ?? apron ?? entrance ?? this.surface.spawn(x, z);
    if (!spawn) return false;
    this.person.reset(spawn.x, position?.y ?? garage?.y ?? this.surface.sample(spawn.x, spawn.z).height, spawn.z, spawn.heading);
    this.hudTime = 1;
    this.pitch = this.stride = 0; this.jumpRequested = false; this.input.clear(); this.active = true;
    this.setUI();
    element<HTMLDialogElement>('explorer').close();
    element('world').focus(); this.update(0, false);
    return true;
  }

  stop(): void {
    if (!this.active) return;
    this.getWorld().metro.transit.reset();
    this.active = false; this.surface = undefined; this.jumpRequested = false; this.input.clear(); this.person.releaseInput();
    this.camera.fov = 65; this.camera.near = 0.5; this.camera.updateProjectionMatrix();
    this.setUI();
  }

  action(code: string): void {
    if (!this.active || !this.surface) return;
    const world = this.getWorld(), transit = world.metro.transit;
    if (/^Digit[1234]$/.test(code)) {
      if (transit.activate(Number(code[5]) - 1)) this.hudTime = 1;
      return;
    }
    if (transit.riding) return;
    if (!world.roadReady && !this.railWalk) return;
    if (code === 'Space') this.jumpRequested = true;
    if (code !== 'KeyR' || !world.roadReady) return;
    const spawn = this.surface.spawn(this.person.x, this.person.z);
    if (spawn) {
      transit.reset();
      this.person.reset(spawn.x, this.surface.sample(spawn.x, spawn.z).height, spawn.z, spawn.heading);
      this.pitch = this.stride = 0; this.jumpRequested = false; this.input.clear();
    }
  }

  update(dt: number, frozen: boolean): boolean {
    if (!this.active || !this.surface) return false;
    let railTraffic = false;
    const world = this.getWorld(), person = this.person, look = this.input.consumeLook();
    this.surface.parkedVehicle = this.getParkedVehicle();
    const focused = document.activeElement === this.canvas && document.hasFocus();
    const ready = world.roadReady || this.railWalk && world.chunks.readyAt(person.x, person.z).ready;
    const { metro } = world, { transit } = metro;
    const held = frozen || !ready || !focused;
    if (held) { this.jumpRequested = false; person.releaseInput(); }
    else {
      person.heading += look[0] * 0.002;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - look[1] * 0.002));
      if (!transit.riding) person.update(dt, {
        forward: Number(this.input.down('KeyW')) - Number(this.input.down('KeyS')),
        lateral: Number(this.input.down('KeyD')) - Number(this.input.down('KeyA')),
        run: this.input.down('ShiftLeft') || this.input.down('ShiftRight'),
        sprint: this.input.down('KeyE'), jump: this.jumpRequested || this.input.down('Space'),
      }, this.surface);
      const choosing = transit.choosing;
      transit.update(person, dt, this.sound);
      if (transit.choosing && !choosing) this.pitch = 0;
      if (this.railWalk && metro.npcTraffic && metro.train.station) {
        const { x, z } = railLocal(person.x, person.z);
        railTraffic = Math.abs(x - metro.train.x) < 450 && Math.abs(z - metro.line.centerZ(x)) < 110;
        if (railTraffic) metro.stepTraffic(dt);
      }
      this.jumpRequested = false;
      if (person.grounded) this.stride = (this.stride + person.speed * dt * 8) % (Math.PI * 2);
    }
    const bob = person.grounded && !held ? Math.sin(this.stride) * Math.min(person.speed / 2.2, 1) * 0.025 : 0;
    this.camera.position.set(person.x - world.origin.x, person.y + 1.65 + bob, person.z - world.origin.z);
    this.camera.rotation.set(this.pitch, -person.heading, 0, 'YXZ');
    if (this.camera.near !== 0.08 || this.camera.fov !== 70) {
      this.camera.near = 0.08; this.camera.fov = 70; this.camera.updateProjectionMatrix();
    }
    this.hudTime += dt;
    if (this.hudTime >= 0.1) {
      this.hudTime = 0;
      const { choices, choosing, destination } = transit;
      this.liftPanel.hidden = !choices.length;
      for (const [i, lift] of this.lifts.entries()) {
        const exit = i === 3, to = exit && choosing ? '原层离开' : choices[i];
        lift.hidden = !to;
        lift.disabled = frozen || !ready;
        if (!lift.hidden) {
          const shortcut = 'Digit' + (exit ? Math.max(3, choices.length + 1) : i + 1);
          if (lift.dataset.shortcut !== shortcut) lift.dataset.shortcut = shortcut;
          const label = this.input.bindings.label(shortcut) + '  ' + (choosing && !exit ? '乘电梯到' : '') + to;
          if (sourceText(lift) !== label) lift.textContent = label;
        }
      }
      const hint = choosing ? '轿厢内 · 请选择楼层' : destination ? '电梯运行中 · 前往' + destination
        : transit.riding ? '已呼叫电梯 · 正在进厢' : transit.hint;
      this.hint.hidden = !hint;
      if (sourceText(this.hint) !== hint) this.hint.textContent = hint;
      const schedule = transit.station && !transit.riding && hint ? metro.departureInfo(transit.station) : undefined;
      this.departures.hidden = !schedule || !this.times.some(({ key }) => schedule[key]);
      if (schedule) for (const { key, node } of this.times) {
        if (node.textContent !== schedule[key]) node.textContent = schedule[key];
      }
      const speed = `${(person.speed * 3.6).toFixed(1)} km/h`;
      const status = frozen ? '已暂停' : !ready ? '等待地形生成' : !focused ? '点击画面继续步行'
        : !person.grounded ? '腾空' : person.speed > 5 ? '疾跑' : person.speed > 2.5 ? '跑步' : person.speed > 0.1 ? '行走' : '站立';
      if (this.speedLabel.textContent !== speed) this.speedLabel.textContent = speed;
      if (this.statusLabel.textContent !== status) this.statusLabel.textContent = status;
    }
    return railTraffic;
  }

  sync(): void {
    element<HTMLButtonElement>('walk-toggle').disabled = !this.input.enabled || (!this.active && (!this.getWorld().roadReady || this.getWorld().searching));
  }

  private setUI(): void {
    document.body.classList.toggle('walking', this.active);
    element('walk-toggle').textContent = this.active ? '退出步行' : '开始步行';
    element('walk-toggle').setAttribute('aria-pressed', String(this.active));
    element('walk-hud').hidden = !this.active;
    element('walking-controls').hidden = !this.active;
    element('flight-controls').hidden = this.active;
    element('world').setAttribute('aria-label', this.active ? '步行探索；WASD 移动，Shift 跑步，E 疾跑，Space 跳跃，F 靠近驾驶室上车，R 回到道路' : '无限山地 3D 视图；拖动鼠标观察，WASD 飞行');
  }

  dispose(): void { this.canvas.removeEventListener('click', this.pressLift); for (const lift of this.lifts) lift.removeEventListener('click', this.callLift); this.stop(); }
}
