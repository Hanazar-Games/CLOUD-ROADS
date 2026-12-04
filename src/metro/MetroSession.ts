import { Vector3, type PerspectiveCamera } from 'three';
import { setAttribute, setStyle, setText as writeText } from '../aviation/hud.js';
import { sourceText } from '../i18n/DomLocalizer';
import { carOffset } from './MetroConfig';
import type { MetroWorld } from './MetroWorld';

const notchLabel = (notch: number) => notch < 0 ? `制动 ${-notch}` : notch ? `牵引 ${notch}` : '滑行';
const keyActions: Readonly<Record<string, string>> = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyX: 'neutral', KeyD: 'doors',
  KeyR: 'reverse', KeyV: 'view', KeyC: 'center', Space: 'emergency', Escape: 'pause', KeyP: 'pause',
};
const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));
const signed = (value: number, digits: number) => `${value >= 0 ? '+' : ''}${value.toFixed(digits)}`;

function setText(node: HTMLElement, value: string | number): void {
  if (sourceText(node) !== String(value)) writeText(node, value);
}

export class MetroSession {
  private readonly root = document.createElement('section');
  private readonly events = new AbortController();
  private readonly values: Record<string, HTMLElement>;
  private readonly buttons: Record<string, HTMLButtonElement>;
  private readonly route: HTMLProgressElement;
  private readonly stops: NodeListOf<HTMLElement>;
  private readonly dial: HTMLElement;
  private readonly tractionMeter: HTMLMeterElement;
  private readonly brakeMeter: HTMLMeterElement;
  private readonly target = new Vector3();
  private view: 'follow' | 'cab' | 'passengers' = 'follow';
  private paused = false;
  private yaw = 0;
  private pitch = 0;
  private pointer?: { id: number; x: number; y: number };
  private message = '';
  private messageTime = 0;
  private hudTime = 0;

  constructor(private readonly subway: MetroWorld, private readonly camera: PerspectiveCamera,
    private readonly origin: { x: number; z: number }, private readonly exit: (onPlatform: boolean) => void) {
    const { line, train } = this.subway;
    this.root.id = 'metro-hud';
    this.root.tabIndex = -1;
    this.root.setAttribute('aria-label', '地铁驾驶');
    this.root.innerHTML = `
      <div class="metro-look" aria-hidden="true"></div>
      <header><strong><span>1</span> 云海地铁</strong><button data-metro-action="center" hidden>回中 · C</button><button data-metro-action="passengers">客室</button><button data-metro-action="view">驾驶室 · V</button><button data-metro-action="pause">暂停 · P</button></header>
      <div class="metro-route" aria-label="地铁站序">
        <div class="metro-route-summary"><strong data-metro-value="next"></strong><span data-metro-value="distance"></span></div>
        <div class="metro-route-stops">${line.stations.map(station => `
          <span data-metro-station="${station.id}" style="left: ${100 * (station.x - line.start) / (line.end - line.start)}%">${station.name}</span>`).join('')}</div>
        <progress aria-label="线路位置" max="${line.end - line.start}" value="0"></progress>
        <p class="metro-consist">${train.consist.cars} 节 · ${train.length.toFixed(1)} m · 每节每侧 ${train.consist.doors} 组门</p>
      </div>
      <section class="metro-telemetry" aria-label="行车仪表">
        <div class="metro-dial"><div class="metro-dial-ring" aria-hidden="true"></div><div class="metro-speed"><strong data-metro-value="speed">0</strong><small>km/h</small></div></div>
        <div class="metro-limits"><div><small>线路限速</small><strong data-metro-value="limit">80</strong></div><div><small>允许速度</small><strong data-metro-value="permitted">80</strong></div></div>
        <dl class="metro-metrics"><div><dt>加速度</dt><dd data-metro-value="acceleration"></dd></div><div><dt>坡度</dt><dd data-metro-value="grade"></dd></div><div><dt>全常用制动估算</dt><dd data-metro-value="stopping"></dd></div></dl>
      </section>
      <section class="metro-console" aria-label="列车操纵">
        <div class="metro-console-heading"><strong data-metro-value="notch">滑行</strong><span data-metro-value="direction"></span></div>
        <div class="metro-effort"><div><small>牵引</small><meter aria-label="牵引输出" class="metro-traction" min="0" max="2" value="0"></meter></div><div><small data-metro-value="brake-kind">制动</small><meter aria-label="制动输出" class="metro-brake" min="0" max="2.15" value="0"></meter></div></div>
        <div class="metro-actions">
          <button data-metro-action="down">减挡 · S</button><button data-metro-action="neutral">归零 · X</button><button data-metro-action="up">加挡 · W</button>
          <button data-metro-action="doors">开门 · D</button><button data-metro-action="reverse">换向 · R</button><button data-metro-action="emergency" aria-pressed="false">紧急制动</button>
          <button data-metro-action="exit">下车</button><button data-metro-action="return">返回最近站</button>
        </div>
        <p data-metro-value="status" role="status"></p>
      </section>`;
    this.values = Object.fromEntries([...this.root.querySelectorAll<HTMLElement>('[data-metro-value]')].map(node => [node.dataset.metroValue!, node]));
    this.buttons = Object.fromEntries([...this.root.querySelectorAll<HTMLButtonElement>('[data-metro-action]')].map(node => [node.dataset.metroAction!, node]));
    this.route = this.root.querySelector('progress')!;
    this.stops = this.root.querySelectorAll('[data-metro-station]');
    this.dial = this.root.querySelector('.metro-dial')!;
    this.tractionMeter = this.root.querySelector('.metro-traction')!;
    this.brakeMeter = this.root.querySelector('.metro-brake')!;
    const options = { signal: this.events.signal };
    this.root.addEventListener('click', event => {
      const button = (event.target as Element).closest<HTMLButtonElement>('[data-metro-action]');
      if (!button) return;
      this.perform(button.dataset.metroAction!);
      if (this.root.isConnected && event.detail) this.root.focus({ preventScroll: true });
    }, options);
    window.addEventListener('keydown', event => {
      const action = keyActions[event.code];
      if (!action || event.altKey || event.ctrlKey || event.metaKey || event.isComposing
        || event.code === 'Space' && event.target instanceof HTMLButtonElement) return;
      event.preventDefault();
      if (!event.repeat) this.perform(action);
    }, options);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.paused = true; this.sync(); }
    }, options);
    const look = this.root.querySelector<HTMLElement>('.metro-look')!;
    look.addEventListener('pointerdown', event => {
      if (this.view === 'follow' || this.pointer || event.button !== 0) return;
      this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
      look.setPointerCapture(event.pointerId);
    }, options);
    look.addEventListener('pointermove', event => {
      if (this.pointer?.id !== event.pointerId) return;
      this.yaw = clamp(this.yaw - (event.clientX - this.pointer.x) * .004, this.view === 'cab' ? .98 : Math.PI);
      this.pitch = clamp(this.pitch - (event.clientY - this.pointer.y) * .004, .65);
      this.pointer.x = event.clientX;
      this.pointer.y = event.clientY;
    }, options);
    look.addEventListener('lostpointercapture', () => { this.pointer = undefined; }, options);
    document.body.append(this.root);
    this.root.focus();
    this.sync();
  }

  get running(): boolean { return !this.paused; }

  private perform(action: string): void {
    const train = this.subway.train;
    if (action === 'view') { this.view = this.view === 'cab' ? 'follow' : 'cab'; this.yaw = this.pitch = 0; }
    else if (action === 'passengers' && this.subway.hasDetailedModel) {
      this.view = this.view === 'passengers' ? 'follow' : 'passengers'; this.yaw = this.pitch = 0;
    }
    else if (action === 'center') this.yaw = this.pitch = 0;
    else if (action === 'pause') this.paused = !this.paused;
    else if (action === 'return') { this.exit(false); return; }
    else if (this.paused) return;
    else if (action === 'up') train.setNotch(train.notch + 1);
    else if (action === 'down') train.setNotch(train.notch - 1);
    else if (action === 'neutral') train.setNotch(0);
    else if (action === 'doors' && !train.toggleDoors()) this.notify('停在站台停车标记 ±4 米内才能开门。');
    else if (action === 'reverse' && !train.reverse()) this.notify('停车、关门并将牵引手柄归零后才能换向。');
    else if (action === 'emergency') { this.message = ''; train.toggleEmergency(); }
    else if (action === 'exit' && train.station && train.doorPosition > .97) { this.exit(true); return; }
    this.sync();
  }

  private notify(message: string): void {
    this.message = message; this.messageTime = 2.5;
  }

  private sync(): void {
    const { train, line } = this.subway, next = train.nextStation, station = train.station;
    const direction = train.direction > 0 ? '机场方向' : '山路方向';
    const speed = Math.round(train.speed * 3.6), limit = Math.round(train.speedLimit * 3.6), permitted = Math.round(train.permittedSpeed * 3.6);
    setText(this.values.speed, speed);
    setText(this.values.limit, limit);
    setText(this.values.permitted, permitted);
    setText(this.values.acceleration, `${signed(train.acceleration, 2)} m/s²`);
    setText(this.values.grade, `${signed(train.grade * 100, 1)}%`);
    setText(this.values.stopping, `${Math.round(train.stoppingDistance)} m`);
    setStyle(this.dial, '--metro-speed-angle', `${Math.min(speed, 100) * 2.7}deg`);
    setStyle(this.dial, '--metro-limit-angle', `${Math.min(permitted, 100) * 2.7}deg`);
    this.dial.classList.toggle('metro-overspeed', speed > permitted + 1);
    setText(this.values.notch, notchLabel(train.notch));
    setText(this.values.direction, direction);
    setText(this.values.next, station ? `${station.name}站` : next ? `下一站 ${next.name}` : '线路终点');
    setText(this.values.distance, station ? '已停靠' : `${Math.round(next ? Math.abs(next.x - train.x) : train.endDistance)} m`);
    const brakeKind = train.regenerative <= .08 ? '制动' : train.brake - train.regenerative > .05 ? '再生＋摩擦' : '再生制动';
    setText(this.values['brake-kind'], train.emergency ? '紧急制动' : train.protectionBrake ? '限速制动' : brakeKind);
    if (this.tractionMeter.value !== train.traction) this.tractionMeter.value = train.traction;
    if (this.brakeMeter.value !== train.brake) this.brakeMeter.value = train.brake;
    const status = this.paused ? '列车已暂停' : this.message || (train.emergency ? '紧急制动已锁定'
      : train.doors ? (train.doorPosition >= 1 ? '车门已打开 · 牵引锁定' : '车门正在打开') : train.locked ? '车门正在关闭'
        : train.protectionBrake ? '速度防护正在制动' : station ? '站台停车 · D 开门' : train.notch === 0 ? '滑行中' : '');
    setText(this.values.status, status);
    this.root.classList.toggle('metro-cab-mode', this.view !== 'follow');
    this.root.classList.toggle('metro-alert', train.emergency || train.protectionBrake);
    this.buttons.center.hidden = this.view === 'follow';
    this.buttons.passengers.disabled = !this.subway.hasDetailedModel;
    setAttribute(this.buttons.passengers, 'aria-pressed', this.view === 'passengers');
    setText(this.buttons.view, this.view === 'cab' ? '跟随视角 · V' : '驾驶室 · V');
    setText(this.buttons.pause, this.paused ? '继续 · P' : '暂停 · P');
    setText(this.buttons.doors, train.doors ? '关门 · D' : '开门 · D');
    setAttribute(this.buttons.emergency, 'aria-pressed', train.emergency);
    this.buttons.exit.disabled = this.paused || !station || !train.doors || train.doorPosition <= .97;
    this.buttons.up.disabled = this.paused || train.locked || train.emergency || train.notch >= 4;
    this.buttons.down.disabled = this.paused || train.notch <= -3;
    this.buttons.neutral.disabled = this.paused || train.notch === 0;
    this.route.value = train.x - line.start;
    this.stops.forEach((node, i) => {
      if (line.stations[i] === (station ?? next)) setAttribute(node, 'aria-current', 'step');
      else if (node.hasAttribute('aria-current')) node.removeAttribute('aria-current');
    });
  }

  update(dt: number) {
    const { train, line, elevation } = this.subway;
    if (!this.paused) train.step(dt);
    this.hudTime += dt;
    if (this.messageTime > 0 && (this.messageTime -= dt) <= 0) this.message = '';
    if (this.hudTime >= .08) { this.hudTime = 0; this.sync(); }
    const center = line.track(train.x), halfLength = train.length / 2;
    const cab = this.view === 'cab', inside = this.view !== 'follow';
    const interiorOffset = carOffset(train.consist, Math.floor((train.consist.cars - 1) / 2)) - train.direction * train.consist.carLength * .27;
    const offset = cab ? train.direction * (halfLength - 1.78) : inside ? interiorOffset : -train.direction * (halfLength + 13);
    const eye = line.track(train.x + offset);
    const { x, z } = this.origin;
    const near = inside ? .14 : .5;
    if (this.camera.near !== near) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
    this.camera.position.set(eye.x - x, eye.y + elevation + (cab ? 2.55 : inside ? 2.40 : 6.1), eye.z - z + (cab ? -.22 * train.direction : inside ? .43 : 6.4));
    if (inside) this.camera.rotation.set(eye.pitch * train.direction - (cab ? .17 : .06) + this.pitch - train.acceleration * .009,
      -eye.heading + (train.direction < 0 ? Math.PI : 0) + this.yaw, 0, 'YXZ');
    else this.camera.lookAt(this.target.set(center.x - x + train.direction * 11, elevation + center.y + 1.55, center.z - z));
    return { x: center.x, y: elevation + center.y, z: center.z, heading: center.heading + (train.direction < 0 ? Math.PI : 0),
      sheltered: this.subway.sheltered(eye.x, this.camera.position.y, this.camera.position.z + z) };
  }

  dispose(): void {
    this.events.abort();
    this.root.remove();
    this.camera.near = .5;
    this.camera.updateProjectionMatrix();
  }
}
