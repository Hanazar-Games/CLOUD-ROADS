import { Vector3, type PerspectiveCamera } from 'three';
import { setAttribute, setStyle, setText as writeText } from '../aviation/hud.js';
import { sourceText } from '../i18n/DomLocalizer';
import { cabPartitionDepth, METRO_MODELS, freightModel, type RailControls, type RailTuning } from './MetroConfig';
import { railLocal, railPose, RAIL_ROTATION } from './RailFrame';
import { railReadout } from './MetroCabDisplay';
import { MetroAutopilot } from './MetroAutopilot';
import { RouteDisplay } from './RouteDisplay';
import { exteriorView, MetroCameraControls } from './MetroCamera';
import { placeRailVehicle } from './TrainPose';
import { MetroAudio, railAudioChannels, railListener, type RailAudioChannel } from './MetroAudio';
import type { AudioSystem } from '../audio/AudioSystem';
import type { MetroWorld } from './MetroWorld';

const notchLabel = (notch: number) => notch < 0 ? `制动 ${-notch}` : notch ? `牵引 ${notch}` : '滑行';
const keyActions: Readonly<Record<string, string>> = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyX: 'neutral', KeyD: 'doors',
  KeyR: 'reverse', KeyV: 'view', KeyC: 'center', Space: 'emergency', Escape: 'pause', KeyP: 'pause',
  KeyQ: 'mode', KeyZ: 'cycle', KeyF: 'free', KeyB: 'air-apply', KeyN: 'air-release', KeyE: 'power',
  KeyA: 'auto', KeyT: 'points', KeyY: 'skip', KeyG: 'depot', Enter: 'enter', NumpadEnter: 'enter',
  KeyH: 'horn', KeyM: 'music', Digit0: 'hud', Numpad0: 'hud',
};
const freeKeys: Readonly<Record<string, string>> = {
  KeyI: 'ahead', KeyK: 'back', KeyJ: 'left', KeyL: 'right', KeyU: 'rise', KeyO: 'lower',
};
const outside = ['follow', 'side', 'front', 'top'] as const;
const upAxis = new Vector3(0, 1, 0);
type View = typeof outside[number] | 'cab' | 'passengers' | 'free';
const viewLabels: Record<View, string> = {
  follow: '追随', side: '侧面', front: '车头', top: '俯瞰', cab: '驾驶室', passengers: '客室', free: '自由',
};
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
  private readonly routeDisplay = new RouteDisplay();
  private readonly stops: NodeListOf<HTMLElement>;
  private readonly look: HTMLElement;
  private readonly autopilot: MetroAutopilot;
  private savedTuning: RailTuning;
  private readonly directButton: HTMLButtonElement;
  private readonly sound: MetroAudio;
  private readonly audioMix: HTMLElement;
  private readonly dial: HTMLElement;
  private readonly tractionMeter: HTMLMeterElement;
  private readonly brakeMeter: HTMLMeterElement;
  private readonly target = new Vector3();
  private readonly freePosition = new Vector3();
  private readonly freeDelta = new Vector3();
  private readonly held = new Map<string, string>();
  private view: View = 'follow';
  private paused = false;
  private readonly viewControls = new MetroCameraControls();
  private pointer?: { id: number; x: number; y: number };
  private message = '';
  private messageTime = 0;
  private hudTime = 0;
  private pitchLoad = 0;
  private rollLoad = 0;
  private transfer = 1;
  private leaving = false;

  constructor(private readonly subway: MetroWorld, private readonly camera: PerspectiveCamera,
    private readonly origin: { x: number; z: number }, private readonly exit: () => void,
    private readonly savePreferences: (controls: RailControls, tuning: RailTuning) => boolean, audio: AudioSystem,
    weather: HTMLFieldSetElement) {
    const { line, train } = this.subway;
    const routeLength = line.firstSectionEnd - train.routeStart;
    this.autopilot = new MetroAutopilot(train);
    this.subway.driver = this.autopilot;
    this.savedTuning = train.tuning;
    this.sound = new MetroAudio(audio);
    if (train.route === 'airport' || train.x < train.line.openStart) this.view = 'cab';
    this.root.id = 'metro-hud';
    this.root.tabIndex = -1;
    this.root.setAttribute('aria-label', '铁路驾驶');
    this.root.innerHTML = `
      <div class="metro-look" aria-hidden="true"></div>
      <header><strong>${train.freight ? '云海货运' : '云海地铁'}</strong>
        <select id="metro-weather" aria-label="天气" title="天气"></select>
        <div class="metro-view-tools"><button data-metro-action="center" hidden>回中 · C</button><button data-metro-action="passengers"${train.freight ? ' hidden' : ''}>客室</button><button data-metro-action="view">驾驶室 · V</button><button data-metro-action="cycle">追随 · Z</button><button data-metro-action="free" aria-pressed="false">自由 · F</button></div>
        <button data-metro-action="hud" aria-keyshortcuts="0" aria-expanded="true" aria-controls="metro-route metro-lower rail-shortcuts">隐藏界面 · 0</button>
        <button data-metro-action="pause">暂停 · P</button></header>
      <div class="metro-route" id="metro-route" aria-label="铁路站序">
        <div class="metro-route-summary"><strong data-metro-value="next"></strong><span data-metro-value="distance"></span>
          <button data-metro-action="trip" aria-expanded="false" aria-controls="metro-direct metro-airport metro-speed-form metro-speed-actions">选站与调速</button>
        </div>
        <div class="metro-route-stops"><span data-metro-station></span><span data-metro-station></span><span data-metro-station></span></div>
        <progress aria-label="线路位置" max="${routeLength}" value="0"></progress>
        <div class="metro-routing">
          <div><strong data-metro-value="route-stop" aria-live="polite"></strong>
            <button data-metro-action="enter" aria-keyshortcuts="Enter" aria-pressed="false">进站 · ↵</button>
            <button data-metro-action="skip" aria-keyshortcuts="Y" aria-pressed="false">过站 · Y</button>
          </div>
          <div class="metro-platforms">${line.platformLanes.map((_, i) => `<button data-metro-action="platform-${i + 1}" aria-keyshortcuts="${i + 1}" aria-pressed="false">${i + 1} 号站台</button>`).join('')}</div>
          <span data-metro-value="route-lock" hidden></span>
        </div>
        <dl class="metro-timetable">
          <div><dt>本次发车</dt><dd data-metro-value="departure" translate="no"></dd></div>
          <div><dt>对向下一班</dt><dd data-metro-value="following" translate="no"></dd></div>
          <div class="metro-standing"><dt>对向发车</dt><dd data-metro-value="standing" translate="no"></dd></div>
        </dl>
        <form class="metro-trip" id="metro-direct">
          <label for="metro-destination">目的站号</label>
          <input id="metro-destination" type="number" min="1" step="1" inputmode="numeric" required>
          <button type="submit">直达</button>
        </form>
        <div class="metro-trip" id="metro-airport"><button type="button" data-metro-action="airport">直达机场</button><button type="button" data-metro-action="terminal">直达航站楼</button></div>
        <p class="metro-trip-target" data-metro-value="destination" aria-live="polite" hidden></p>
        <form class="metro-trip" id="metro-speed-form">
          <label for="metro-trip-speed">本趟限速</label>
          <input id="metro-trip-speed" type="number" min="0" step="any" inputmode="decimal" placeholder="km/h · 0 = ∞">
          <button type="submit">调速</button>
          ${train.tuning.derailment ? '<button type="button" data-metro-action="disable-derailment">关闭弯道超速脱轨</button>' : ''}
        </form>
        <div class="metro-trip" id="metro-speed-actions">
          <button type="button" id="metro-speed-free">无电子限速</button>
          <button type="button" id="metro-speed-restore">恢复原设置</button>
        </div>
        <p class="metro-stock-name">${train.freight ? freightModel(train.freight).name : METRO_MODELS[this.subway.model].name}</p>
        <p class="metro-speed-policy" data-metro-value="speed-policy"></p>
        <p class="metro-speed-policy" data-metro-value="depot" hidden></p>
        <p class="metro-consist">${train.freight
          ? `${train.cargos.length} 节货车 · ${train.locomotives} 台机车 · ${train.length.toFixed(1)} m · 总重 ${train.massTonnes} t`
          : `${train.consist.cars} 节 · ${train.length.toFixed(1)} m · 每节每侧 ${train.consist.doors} 组门`}</p>
        <p class="rail-opposing" data-metro-value="opposing" hidden></p>
      </div>
      <aside class="rail-free-controls" aria-label="移动自由视角" hidden>
        <button data-rail-hold="ahead" aria-label="向前移动">I ↑</button><button data-rail-hold="rise" aria-label="向上移动">U ＋</button>
        <button data-rail-hold="left" aria-label="向左移动">J ←</button><button data-rail-hold="back" aria-label="向后移动">K ↓</button><button data-rail-hold="right" aria-label="向右移动">L →</button><button data-rail-hold="lower" aria-label="向下移动">O −</button>
      </aside>
      <div class="metro-lower" id="metro-lower">
      <section class="metro-telemetry" aria-label="行车仪表">
        <div class="metro-dial"><div class="metro-dial-ring" aria-hidden="true"></div><div class="metro-speed"><strong data-metro-value="speed">0</strong><small>km/h</small></div></div>
        <div class="metro-limits"><div><small data-metro-value="limit-source">线路限速</small><strong data-metro-value="limit">80</strong></div><div><small>允许速度</small><strong data-metro-value="permitted">80</strong></div></div>
        <dl class="metro-metrics"><div><dt>加速度</dt><dd data-metro-value="acceleration"></dd></div><div><dt>坡度</dt><dd data-metro-value="grade"></dd></div><div><dt>全常用制动估算</dt><dd data-metro-value="stopping"></dd></div></dl>
      </section>
      <section class="metro-console" aria-label="列车操纵">
        <div class="metro-console-heading"><strong data-metro-value="notch">滑行</strong><span data-metro-value="direction"></span><button data-metro-action="mode">全真 · Q</button></div>
        <div class="metro-effort"><div><small>牵引</small><meter aria-label="牵引输出" class="metro-traction" min="0" max="2" value="0"></meter></div><div><small data-metro-value="brake-kind">制动</small><meter aria-label="制动输出" class="metro-brake" min="0" max="2.15" value="0"></meter></div></div>
        <div class="rail-air" data-rail-simulation><span data-metro-value="air"></span><button data-metro-action="air-apply">施闸 · B</button><button data-metro-action="air-release">缓解 · N</button><button data-metro-action="power">动力 · E</button></div>
        <div class="metro-actions">
          <button data-metro-action="down">减挡 · S</button><button data-metro-action="neutral">归零 · X</button><button data-metro-action="up">加挡 · W</button>
          <button data-metro-action="doors"${train.freight ? ' hidden' : ''}>开门 · D</button><button data-metro-action="reverse">换向 · R</button><button data-metro-action="emergency" aria-pressed="false">紧急制动</button>
          <button data-metro-action="exit"${train.freight ? ' hidden' : ''}>下车</button><button data-metro-action="return">返回最近站</button><button data-metro-action="auto" aria-pressed="false">自动驾驶 · A</button>
          <button data-metro-action="recover" hidden>列车复位</button>
          <button data-metro-action="points" aria-pressed="false">道岔：正线 · T</button>
          <button data-metro-action="depot" aria-pressed="false">驶入车场 · G</button>
        </div>
        <div class="rail-sound"><button data-metro-action="sound" aria-pressed="true">铁路声音</button><button data-metro-action="music" aria-pressed="false">行车音乐 · M</button><button data-metro-action="horn">鸣笛 · H</button><button data-metro-action="mix" aria-expanded="false" aria-controls="rail-audio-mix">混音</button></div>
        <p data-metro-value="status" role="status"></p>
        <p class="rail-drive-hint" data-metro-value="drive-hint"></p>
      </section></div>
      <section id="rail-audio-mix" aria-labelledby="rail-audio-heading" hidden>
        <div class="rail-audio-heading"><h2 id="rail-audio-heading">铁路混音</h2><button data-metro-action="close-mix">关闭混音</button></div>
        ${railAudioChannels.map(([channel, label]) => {
          const level = Math.round(this.sound.volume(channel) * 100);
          return `<label for="rail-audio-${channel}">${label}<output id="rail-audio-${channel}-value">${level}%</output></label>
            <input id="rail-audio-${channel}" data-rail-audio="${channel}" type="range" min="0" max="100" step="1" value="${level}">`;
        }).join('')}
      </section>
      <footer class="rail-shortcuts" id="rail-shortcuts" aria-label="铁路快捷键">
        <span><kbd>Space</kbd>紧急制动</span>
        <span><kbd>W/S</kbd><span data-metro-value="drive-help"></span></span>
        <span data-rail-simulation><kbd>X</kbd>归零</span>
        ${train.freight ? '' : '<span><kbd>D</kbd>车门</span>'}
        <span data-rail-simulation><kbd>B/N</kbd>施闸 / 缓解</span>
        <span data-rail-simulation><kbd>E</kbd>动力</span>
        <span><kbd>A</kbd>自动驾驶</span><span><kbd>Q</kbd>切换模式</span><span><kbd>R</kbd>换向</span>
        <span><kbd>1–${line.platformLanes.length}</kbd>选站台</span>
        <span><kbd>V</kbd>驾驶室</span><span><kbd>Z</kbd>外部视角</span><span><kbd>F</kbd>自由视角</span>
        <span class="rail-free-help" data-metro-value="look-help" hidden></span>
      </footer>`;
    this.values = Object.fromEntries([...this.root.querySelectorAll<HTMLElement>('[data-metro-value]')].map(node => [node.dataset.metroValue!, node]));
    this.buttons = Object.fromEntries([...this.root.querySelectorAll<HTMLButtonElement>('[data-metro-action]')].map(node => [node.dataset.metroAction!, node]));
    this.route = this.root.querySelector('progress')!;
    this.stops = this.root.querySelectorAll('[data-metro-station]');
    this.look = this.root.querySelector('.metro-look')!;
    this.audioMix = this.root.querySelector('#rail-audio-mix')!;
    this.dial = this.root.querySelector('.metro-dial')!;
    this.tractionMeter = this.root.querySelector('.metro-traction')!;
    this.brakeMeter = this.root.querySelector('.metro-brake')!;
    this.tractionMeter.max = Math.max(2, train.tuning.acceleration);
    this.brakeMeter.max = Math.min(Number.MAX_VALUE, Math.max(2.15, train.serviceDecel * 1.25));
    const options = { signal: this.events.signal };
    const forecast = this.root.querySelector<HTMLSelectElement>('#metro-weather')!;
    if (weather.disabled) forecast.remove();
    else {
      const choices = weather.querySelectorAll<HTMLInputElement>('input[name=weather]');
      for (const input of choices) {
        const label = sourceText(input.closest('label')!.querySelector('strong')!);
        forecast.add(new Option(label, input.value, false, input.checked));
      }
      forecast.addEventListener('change', () => {
        const input = choices[forecast.selectedIndex];
        input.checked = true;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        this.root.focus({ preventScroll: true });
      }, options);
    }
    const direct = this.root.querySelector<HTMLFormElement>('#metro-direct')!;
    const destination = direct.querySelector('input')!;
    this.directButton = direct.querySelector('button')!;
    destination.placeholder = '001';
    direct.addEventListener('submit', event => {
      event.preventDefault();
      if (this.directButton.disabled) return;
      const error = this.autopilot.directTo(destination.valueAsNumber);
      if (error) this.notify(error);
      else {
        this.releaseHeld();
        this.message = '';
        this.root.focus({ preventScroll: true });
      }
      this.sync();
    }, options);
    const speedForm = this.root.querySelector<HTMLFormElement>('#metro-speed-form')!;
    const cap = speedForm.querySelector('input')!;
    const applyTuning = (tuning: RailTuning) => {
      train.tuning = tuning;
      if (tuning.speedMode !== 'custom' || tuning === this.savedTuning) cap.value = '';
      this.root.focus({ preventScroll: true });
      this.sync();
    };
    speedForm.addEventListener('submit', event => {
      event.preventDefault();
      applyTuning(cap.value === '' ? this.savedTuning : { ...this.savedTuning, speedMode: 'custom', maxSpeed: cap.valueAsNumber });
    }, options);
    this.root.querySelector('#metro-speed-free')!.addEventListener('click', () =>
      applyTuning({ ...this.savedTuning, speedMode: 'unrestricted' }), options);
    this.root.querySelector('#metro-speed-restore')!.addEventListener('click', () => applyTuning(this.savedTuning), options);
    this.audioMix.addEventListener('input', event => {
      const input = event.target as HTMLInputElement;
      const channel = input.dataset.railAudio as RailAudioChannel;
      this.sound.setVolume(channel, input.valueAsNumber / 100);
      setText(this.audioMix.querySelector<HTMLOutputElement>(`#rail-audio-${channel}-value`)!, `${input.value}%`);
    }, options);
    this.audioMix.addEventListener('change', () => this.sound.saveVolumes(), options);
    this.root.addEventListener('click', event => {
      const button = (event.target as Element).closest<HTMLButtonElement>('[data-metro-action]');
      if (!button) return;
      if (button === this.buttons.mix || button === this.buttons['close-mix']) {
        this.toggleAudioMix(this.audioMix.hidden && button === this.buttons.mix);
        return;
      }
      if (train.controls === 'simple' && (button === this.buttons.up || button === this.buttons.down) && event.detail) return;
      this.perform(button.dataset.metroAction!);
      if (this.root.isConnected && event.detail) this.root.focus({ preventScroll: true });
    }, options);
    window.addEventListener('keydown', event => {
      if (!this.audioMix.hidden) {
        if (event.code === 'Escape') { event.preventDefault(); this.toggleAudioMix(false); return; }
        if (event.code !== 'KeyP' && event.code !== 'Space') return;
      }
      if (event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement
        && (this.audioMix.hidden || event.target.type !== 'range')) {
        if (event.code === 'Escape') this.root.focus({ preventScroll: true });
        return;
      }
      const move = this.view === 'free' ? freeKeys[event.code] : undefined;
      const number = /^(?:Digit|Numpad)([1-8])$/.exec(event.code)?.[1];
      const action = number ? `platform-${number}` : move ?? keyActions[event.code];
      if (!action || event.altKey || event.ctrlKey || event.metaKey || event.isComposing || action === 'hud' && event.shiftKey
        || (event.code === 'Space' || action === 'enter') && event.target instanceof HTMLButtonElement) return;
      event.preventDefault();
      if (event.repeat) return;
      if (event.code === 'Escape' && document.pointerLockElement === this.look) { this.releaseLook(); return; }
      if (move || train.controls === 'simple' && (action === 'up' || action === 'down')) this.setHeld(event.code, action);
      else this.perform(action);
    }, options);
    window.addEventListener('keyup', event => this.setHeld(event.code), options);
    window.addEventListener('blur', () => { this.sound.setBackground(true); this.releaseHeld(); this.releaseLook(); }, options);
    window.addEventListener('focus', () => this.sound.setBackground(document.hidden), options);
    document.addEventListener('visibilitychange', () => {
      this.sound.setBackground(document.hidden || !document.hasFocus());
      if (document.hidden) { this.setPaused(true); this.sync(); }
    }, options);
    this.root.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      const button = (event.target as Element).closest<HTMLButtonElement>('button');
      if (!button || button.disabled) return;
      const move = button.dataset.railHold;
      const action = button.dataset.metroAction;
      if (move || train.controls === 'simple' && (action === 'up' || action === 'down')) {
        this.setHeld(String(event.pointerId), move ?? action);
        button.setPointerCapture(event.pointerId);
      }
    }, options);
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      this.root.addEventListener(name, event => this.setHeld(String(event.pointerId)), options);
    }
    const look = this.look;
    look.addEventListener('dblclick', () => this.lockLook(), options);
    look.addEventListener('pointerdown', event => {
      if (this.pointer || event.button !== 0 || document.pointerLockElement === look) return;
      this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
      look.setPointerCapture(event.pointerId);
    }, options);
    look.addEventListener('pointermove', event => {
      if (this.pointer?.id !== event.pointerId) return;
      this.moveLook(event.clientX - this.pointer.x, event.clientY - this.pointer.y);
      this.pointer.x = event.clientX;
      this.pointer.y = event.clientY;
    }, options);
    look.addEventListener('lostpointercapture', () => { this.pointer = undefined; }, options);
    look.addEventListener('wheel', event => {
      if (this.view === 'free' || this.view === 'cab' || this.view === 'passengers') return;
      event.preventDefault(); this.viewControls.zoomBy(event.deltaY);
    }, { ...options, passive: false });
    document.addEventListener('mousemove', event => {
      if (document.pointerLockElement === look) this.moveLook(event.movementX, event.movementY);
    }, options);
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === look && (this.paused || this.view !== 'free' && this.view !== 'cab' && this.view !== 'passengers')) this.releaseLook();
      this.sync();
    }, options);
    document.body.append(this.root);
    this.root.focus();
    this.sync();
  }

  get running(): boolean { return !this.paused; }
  get disembarked(): boolean { return this.leaving && this.transfer === 1; }

  private setPaused(paused: boolean): void {
    this.releaseHeld(); this.releaseLook();
    if (paused) this.showHud(true);
    this.paused = paused;
    this.sound.setPaused(paused);
  }

  private showHud(visible: boolean): void {
    if (this.root.classList.contains('metro-clean') === !visible) return;
    this.root.classList.toggle('metro-clean', !visible);
    setAttribute(this.buttons.hud, 'aria-expanded', visible);
    setText(this.buttons.hud, visible ? '隐藏界面 · 0' : '显示界面 · 0');
    this.root.focus({ preventScroll: true });
  }

  private lockLook(): void {
    if (!this.paused && (this.view === 'free' || this.view === 'cab' || this.view === 'passengers')
      && document.pointerLockElement !== this.look && matchMedia('(any-pointer: fine)').matches) {
      try { void this.look.requestPointerLock()?.catch(() => {}); }
      catch { /* Dragging remains available if the browser declines pointer lock. */ }
    }
  }

  private releaseLook(): void {
    if (document.pointerLockElement === this.look) document.exitPointerLock();
  }

  private moveLook(dx: number, dy: number): void {
    this.viewControls.rotate(dx, dy);
  }

  private setHeld(key: string, action?: string): void {
    if (this.leaving) return;
    const driveAction = action ?? this.held.get(key);
    if (action) this.held.set(key, action);
    else if (!this.held.delete(key)) return;
    if ((driveAction !== 'up' && driveAction !== 'down') || this.subway.train.controls !== 'simple' || this.paused) return;
    if (action) this.autopilot.stop();
    const active = [...this.held.values()];
    this.subway.train.holdDrive(active.includes('down') ? -1 : active.includes('up') ? 1 : 0);
    this.sync();
  }

  private releaseHeld(): void {
    this.held.clear();
    if (!this.autopilot.active) this.subway.train.holdDrive(0);
  }

  private selectView(view: View): void {
    if (view !== this.view) this.releaseLook();
    if (this.view === 'free') {
      for (const [key, action] of this.held) if (Object.values(freeKeys).includes(action)) this.held.delete(key);
    }
    this.view = view;
    this.viewControls.reset();
    if (view === 'free') {
      this.freePosition.copy(this.camera.position);
      this.freePosition.x += this.origin.x;
      this.freePosition.z += this.origin.z;
      this.camera.rotation.reorder('YXZ');
      this.viewControls.yaw = this.camera.rotation.y;
      this.viewControls.pitch = this.camera.rotation.x;
    }
  }

  private toggleAudioMix(open: boolean): void {
    this.releaseHeld(); this.releaseLook();
    this.audioMix.hidden = !open;
    this.buttons.hud.disabled = open;
    setAttribute(this.buttons.mix, 'aria-expanded', open);
    if (open) this.audioMix.querySelector('input')?.focus();
    else this.buttons.mix.focus({ preventScroll: true });
  }

  private perform(action: string): void {
    if (this.leaving && action !== 'pause') return;
    const train = this.subway.train;
    if (action === 'hud') { this.showHud(this.root.classList.contains('metro-clean')); return; }
    if (!this.paused && ['up', 'down', 'neutral', 'emergency'].includes(action)) this.autopilot.stop();
    if (action === 'view') this.selectView(this.view === 'cab' ? 'follow' : 'cab');
    else if (action === 'cycle') this.selectView(outside[(outside.findIndex(view => view === this.view) + 1) % outside.length]);
    else if (action === 'free') this.selectView(this.view === 'free' ? 'follow' : 'free');
    else if (action === 'passengers' && this.subway.hasPassengerView) {
      this.selectView(this.view === 'passengers' ? 'follow' : 'passengers');
    }
    else if (action === 'center') {
      if (this.view === 'free') { this.viewControls.yaw = RAIL_ROTATION - train.trackAt(train.x).heading; this.viewControls.pitch = 0; }
      else this.viewControls.reset();
    }
    else if (action === 'mode') {
      this.releaseHeld();
      train.setControls(train.controls === 'simulation' ? 'simple' : 'simulation');
      this.savePreferences(train.controls, this.savedTuning);
    }
    else if (action === 'disable-derailment' && train.tuning.derailment) {
      if (train.derailed) { this.autopilot.stop(); this.releaseHeld(); }
      this.savedTuning = { ...this.savedTuning, derailment: false };
      train.tuning = { ...train.tuning, derailment: false };
      this.buttons[action].remove();
      if (!this.savePreferences(train.controls, this.savedTuning)) this.notify('本次配置已应用，浏览器当前无法保存。');
    }
    else if (action === 'pause') this.setPaused(!this.paused);
    else if (action === 'trip') setAttribute(this.buttons.trip, 'aria-expanded', this.buttons.trip.getAttribute('aria-expanded') !== 'true');
    else if (action === 'return') { this.exit(); return; }
    else if (action === 'sound') this.sound.toggle();
    else if (action === 'music') {
      this.sound.toggleMusic();
      const input = this.audioMix.querySelector<HTMLInputElement>('#rail-audio-music')!;
      input.valueAsNumber = Math.round(this.sound.volume('music') * 100);
      setText(this.audioMix.querySelector<HTMLOutputElement>('#rail-audio-music-value')!, `${input.value}%`);
    }
    else if (action === 'points') {
      if (!train.canSelectSiding) return;
      train.selectSiding(!train.sidingSelected);
      this.notify(train.sidingSelected ? '下次道岔选择侧线，全列通过后切换。' : '下次道岔选择正线，全列通过后切换。');
    }
    else if (action === 'skip' || action === 'enter' || action.startsWith('platform-')) {
      const button = this.buttons[action];
      if (!button || button.hidden || button.disabled) return;
      if (action === 'skip') this.autopilot.toggleSkip();
      else this.autopilot.selectPlatform(action === 'enter' ? undefined : Number(action.slice(9)));
    }
    else if (this.paused) return;
    else if (action === 'airport' || action === 'terminal') {
      const error = action === 'terminal' ? this.autopilot.directToTerminal() : this.autopilot.directToAirport();
      if (error) this.notify(error);
      else { this.releaseHeld(); this.message = ''; }
    }
    else if (action === 'depot' && train.route !== 'depot' && !train.derailed) train.toggleDepot();
    else if (action === 'horn') this.sound.horn(train);
    else if (action === 'recover' && train.derailed) {
      this.autopilot.stop();
      this.releaseHeld();
      train.resetAt(train.x - train.direction * 40);
      this.notify('列车已复位。');
    }
    else if (action === 'auto') {
      if (this.autopilot.active) this.autopilot.stop();
      else {
        this.releaseHeld();
        if (!this.autopilot.start()) this.notify('请先恢复动力并解除紧急制动。');
      }
    }
    else if (action === 'up' || action === 'down') {
      if (train.controls === 'simple') {
        const command = action === 'up' ? 1 : -1;
        train.holdDrive(Math.sign(train.notch) === command ? 0 : command);
      } else {
        const next = train.notch + (action === 'up' ? 1 : -1);
        train.setNotch(train.freight ? Math.max(0, next) : next);
      }
    }
    else if (action === 'neutral') { this.releaseHeld(); train.setNotch(0); }
    else if (action === 'air-apply' || action === 'air-release') {
      const previous = train.airNotch;
      train.setAirBrake(previous + (action === 'air-apply' ? 1 : -1));
      if (train.airNotch !== previous) this.autopilot.stop();
    }
    else if (action === 'power') {
      train.togglePower();
      if (!train.powered) this.autopilot.stop();
    }
    else if (action === 'doors' && !train.freight) {
      if (train.toggleDoors()) this.autopilot.stop();
      else this.notify('停在站台停车标记 ±4 米内才能开门。');
    }
    else if (action === 'reverse') {
      if (train.reverse()) this.autopilot.stop();
      else this.notify('停车、关门并将牵引手柄归零后才能换向。');
    }
    else if (action === 'emergency') { this.showHud(true); this.releaseHeld(); this.message = ''; train.toggleEmergency(); }
    else if (action === 'exit' && !this.paused && (train.station || train.airportPlatform) && train.doors && train.doorPosition === 1) {
      this.autopilot.stop(); this.releaseHeld(); this.releaseLook();
      this.leaving = true;
    }
    this.sync();
    if (action === 'free' && this.view === 'free') this.lockLook();
  }

  private notify(message: string): void {
    this.message = message; this.messageTime = 2.5;
  }

  private sync(): void {
    const { train, line } = this.subway;
    const { next, station, skip, inAirport, atTerminal, onLink, stops, bypass, active } = this.routeDisplay.update(train, this.autopilot);
    const simple = train.controls === 'simple';
    const inYard = train.route === 'yard' && train.x < line.turnout;
    const times = this.subway.departureInfo(atTerminal ? train.airportStop : station ?? next, this.autopilot);
    setText(this.values.departure, times.departure);
    setText(this.values.following, times.next);
    setText(this.values.standing, times.standing);
    const inbound = train.route === 'airport' && train.direction < 0;
    const direction = onLink ? train.direction > 0 ? '沿线方向' : '航站楼方向' : train.direction > 0 ? inAirport || train.x >= line.airport.firstJoin ? '沿线方向' : '机场方向'
      : inYard ? '车辆段方向' : inbound || train.x >= line.airport.join ? '机场方向' : '山路方向';
    const { speed, limit, permitted, source } = railReadout(train);
    setText(this.values['limit-source'], source);
    setText(this.values.speed, speed);
    setText(this.values.limit, Number.isFinite(limit) ? limit : '∞');
    setText(this.values.permitted, Number.isFinite(permitted) ? permitted : '∞');
    const speedModes = { line: '遵守线路限速', model: '按车型速度驾驶', custom: '自定义速度上限', unrestricted: '无电子限速' };
    const configuredSpeed = train.tuning.speedMode === 'line' ? permitted : train.tuning.speedMode === 'unrestricted' ? Infinity
      : (train.tuning.speedMode === 'custom' ? train.tuning.maxSpeed : train.freight ? train.tuning.freightSpeed ?? 130 : train.tuning.metroSpeeds[train.model]) || Infinity;
    setText(this.values['speed-policy'], `${speedModes[train.tuning.speedMode]} · ${Number.isFinite(configuredSpeed) ? configuredSpeed : '∞'} km/h`);
    setText(this.values.acceleration, `${signed(train.acceleration, 2)} m/s²`);
    setText(this.values.grade, `${signed(train.grade * 100, 1)}%`);
    setText(this.values.stopping, `${Math.round(train.stoppingDistance)} m`);
    const gaugeMax = Math.max(160, Math.ceil(Math.max(speed, Number.isFinite(permitted) ? permitted : 0) / 40) * 40);
    setStyle(this.dial, '--metro-speed-angle', `${Math.min(speed, gaugeMax) * 270 / gaugeMax}deg`);
    setStyle(this.dial, '--metro-limit-angle', `${Math.min(Number.isFinite(permitted) ? permitted : gaugeMax, gaugeMax) * 270 / gaugeMax}deg`);
    this.dial.classList.toggle('metro-overspeed', speed > permitted + 1);
    setText(this.values.notch, simple && train.notch ? train.notch > 0 ? '加速' : '制动' : notchLabel(train.notch));
    setText(this.values.direction, direction);
    setText(this.values.next, atTerminal ? '云海国际机场铁路总站' : inYard ? '云海车辆段'
      : station ? `${station.name}站` : next ? `下一站 ${next.name}` : train.stoppingLane ? '线路终点' : '直通线');
    setText(this.values.distance, inYard ? `距接轨 ${Math.round(line.turnout - train.x)} m`
      : atTerminal || station ? `${atTerminal ? train.lane + 1 : train.line.platformNumber(train.mainLane)} 号站台` : !next && !train.stoppingLane ? `双线区间 · ${line.throughLanes.indexOf(line.throughLane(train.mainLane)) + 1} 线`
        : `${Math.round(next ? Math.abs(next.x - train.x) : train.endDistance)} m`);
    const upcoming = train.nextStation;
    const destination = train.destination;
    const routable = upcoming && upcoming.id >= 0 && !destination && !train.derailed;
    const routeLocked = !routable || !train.canRouteTo(upcoming);
    const braking = !!upcoming && Math.abs(upcoming.x - train.x) < train.stoppingDistance + 4;
    const lane = upcoming && train.stationLane(upcoming);
    const passing = !!skip || lane !== undefined && !line.platformLanes.includes(lane);
    setText(this.values['route-stop'], upcoming?.name ?? '线路终点');
    this.values['route-lock'].hidden = !routable || !(routeLocked || braking);
    if (routable && (routeLocked || braking)) setText(this.values['route-lock'], routeLocked ? '进站道岔已锁定' : '制动距离不足，请选择更远的车站。');
    setAttribute(this.buttons.enter, 'aria-pressed', !!routable && !passing);
    setAttribute(this.buttons.skip, 'aria-pressed', !!routable && passing);
    this.buttons.enter.disabled = routeLocked || braking;
    this.buttons.skip.disabled = routeLocked || (passing ? braking : !line.nextStation(upcoming.x, train.direction, train.serviceLane));
    line.platformLanes.forEach((track, i) => {
      const button = this.buttons[`platform-${i + 1}`];
      button.hidden = line.throughLane(train.serviceLane) !== line.throughLane(track)
        || !!upcoming && !line.platformLanesAt(upcoming.id).includes(track);
      button.disabled = routeLocked || braking;
      setAttribute(button, 'aria-pressed', !!routable && !passing && lane === track);
    });
    this.directButton.disabled = this.paused || this.leaving || !train.stoppingLane || train.derailed || !train.hasSupply;
    this.buttons.terminal.disabled = this.directButton.disabled || train.route !== 'main' || train.mainLane !== 0
      || station?.id === line.terminal.id || destination?.id === line.terminal.id;
    this.buttons.airport.disabled = this.directButton.disabled || !train.outerLane || train.airportPlatform || destination?.id === -1
      || train.route !== 'main' && train.route !== 'airport';
    this.values.destination.hidden = !destination;
    if (destination) setText(this.values.destination, `目的站 · ${destination.name}${next && next.id !== destination.id ? ` · ${next.name} 折返` : ''}`);
    setText(this.buttons.auto, destination ? '取消直达 · A' : '自动驾驶 · A');
    const brakeKind = train.regenerative <= .08 ? (train.pipePressure < 497 && !simple ? '空气制动' : '制动')
      : train.brake - train.regenerative > .05 ? '再生＋摩擦' : '再生制动';
    setText(this.values['brake-kind'], train.emergency ? '紧急制动' : train.protectionBrake ? '限速制动' : brakeKind);
    setText(this.values.air, `${Math.round(train.pipePressure)} kPa · ${train.airNotch}/5`);
    setText(this.values['drive-help'], simple ? '按住加速 / 制动' : train.freight ? '牵引挡位' : '牵引与制动');
    if (this.tractionMeter.value !== train.traction) this.tractionMeter.value = train.traction;
    if (this.brakeMeter.value !== train.brake) this.brakeMeter.value = train.brake;
    const status = train.derailed ? '弯道超速脱轨 · 列车可复位' : this.paused ? '列车已暂停' : this.message || (this.autopilot.active ? train.locked ? '自动驾驶 · 站台停靠' : destination ? '自动驾驶 · 直达' : '自动驾驶 · 按站运行' : train.emergency ? '紧急制动已锁定'
      : train.doors ? (train.doorPosition >= 1 ? '车门已打开 · 牵引锁定' : '车门正在打开') : train.locked ? train.doorPosition ? '车门正在关闭' : '车门已关闭 · 联锁确认中'
        : train.protectionBrake ? '速度防护正在制动' : !train.hasSupply ? '线路无供电 · 可选内燃货运机车' : !train.powered ? '动力已切断'
          : station && !train.freight ? '站台停车 · D 开门' : train.stopped ? '已停车' : train.notch === 0 ? '滑行中' : '');
    setText(this.values.status, status);
    setText(this.values['drive-hint'], train.derailed ? '点击列车复位返回轨道。' : this.paused ? '按 P 继续驾驶。'
      : train.emergency ? '停车后按 Space 解除紧急制动。' : !train.hasSupply ? '返回车站，选择有供电线路或内燃机车。'
        : !train.powered ? '停车后按 E 接通动力。' : train.locked ? train.doors ? '按 D 关门，等待车门联锁解除。' : '等待车门关闭，联锁解除后按 W 发车。'
          : train.airNotch > 0 ? '按 N 缓解空气制动，等待风压恢复。' : destination ? '到站停车，按 A 取消直达。' : this.autopilot.active ? '自动按站运行；操作牵引或制动可接管。'
            : train.stopped ? simple ? '按住 W 发车，松开滑行；按住 S 制动。' : '按 W 逐级加挡发车，按 X 滑行。'
              : train.freight ? simple ? '按住 S 制动，停车后按 R 换向。' : '按 X 收牵引，B 逐级施闸，N 缓解。'
                : simple ? '按住 S 制动，停车后按 D 开门。' : '按 S 减挡至制动区，停车后按 D 开门。');
    const movable = this.view === 'cab' || this.view === 'passengers' || this.view === 'free';
    this.root.classList.toggle('metro-cab-mode', movable);
    this.root.classList.toggle('metro-alert', train.emergency || train.protectionBrake);
    this.root.dataset.railMode = train.controls;
    this.root.dataset.railView = this.view;
    this.root.dataset.railRoute = train.route;
    this.root.dataset.railLane = String(train.laneAt(train.x) + 1);
    this.root.dataset.railSpeedMode = train.tuning.speedMode;
    const locked = document.pointerLockElement === this.look;
    this.root.classList.toggle('metro-look-locked', locked);
    setText(this.values['look-help'], locked ? '移动鼠标观察 · IJKL 平移 · U/O 升降 · Esc 释放' : '拖动观察 · IJKL 平移 · U/O 升降 · 双击锁定');
    this.buttons.center.hidden = false;
    for (const node of this.root.querySelectorAll<HTMLElement>('.rail-free-controls')) node.hidden = this.view !== 'free';
    this.values['look-help'].hidden = false;
    if (!movable) setText(this.values['look-help'], '拖动 360° 环绕 · 滚轮缩放 · C 回中');
    else if (this.view !== 'free') setText(this.values['look-help'], locked
      ? '移动鼠标 360° 观察 · Esc 释放 · C 回中' : '拖动 360° 观察 · 双击锁定 · C 回中');
    this.buttons.passengers.disabled = !this.subway.hasPassengerView;
    setAttribute(this.buttons.passengers, 'aria-pressed', this.view === 'passengers');
    setAttribute(this.buttons.free, 'aria-pressed', this.view === 'free');
    setAttribute(this.buttons.mode, 'aria-pressed', simple);
    setAttribute(this.buttons.auto, 'aria-pressed', this.autopilot.active);
    this.buttons.auto.disabled = this.paused || !train.hasSupply || train.derailed;
    this.buttons.recover.hidden = !train.derailed;
    for (const action of ['horn', 'doors', 'reverse', 'emergency', 'recover']) this.buttons[action].disabled = this.paused;
    setAttribute(this.buttons.sound, 'aria-pressed', this.sound.enabled);
    setAttribute(this.buttons.music, 'aria-pressed', this.sound.music);
    setText(this.buttons.mode, simple ? '简易 · Q' : '全真 · Q');
    setText(this.buttons.cycle, `${viewLabels[outside.find(view => view === this.view) ?? 'follow']} · Z`);
    setText(this.buttons.view, this.view === 'cab' ? '跟随视角 · V' : '驾驶室 · V');
    setText(this.buttons.pause, this.paused ? '继续 · P' : '暂停 · P');
    setAttribute(this.buttons.points, 'aria-pressed', train.sidingSelected);
    this.buttons.points.hidden = this.buttons.depot.hidden = line.geometry.mainOnly || train.airportBound;
    this.buttons.points.disabled = !train.canSelectSiding;
    setText(this.buttons.points, train.sidingSelected ? '道岔：侧线 · T' : '道岔：正线 · T');
    const depot = train.depot, committed = train.route === 'depot';
    setAttribute(this.buttons.depot, 'aria-pressed', !!depot);
    this.buttons.depot.disabled = this.paused || train.derailed || committed || !depot && !train.nextDepot;
    setText(this.buttons.depot, committed ? '车场道岔已锁定' : depot ? '取消进场 · G' : '驶入车场 · G');
    this.values.depot.hidden = !depot;
    if (depot) {
      const distance = Math.round(train.depotEntryDistance(depot));
      setText(this.values.depot, distance > 0 ? `距车场道岔 ${distance} m` : '车场进路 · 全列出场后恢复正线');
    }
    setText(this.buttons.doors, train.doors ? '关门 · D' : '开门 · D');
    setAttribute(this.buttons.emergency, 'aria-pressed', train.emergency);
    this.buttons.exit.disabled = this.paused || this.leaving || (!station && !train.airportPlatform) || !train.doors || train.doorPosition < 1;
    setText(this.buttons.up, simple ? '加速 · W' : '加挡 · W');
    setText(this.buttons.down, simple ? '制动 · S' : '减挡 · S');
    this.buttons.up.disabled = this.paused || train.locked || train.emergency || !train.powered || !train.hasSupply || !simple && train.notch >= train.maxNotch;
    this.buttons.down.disabled = this.paused || !simple && train.notch <= (train.freight ? 0 : -3);
    this.buttons.neutral.disabled = this.paused || train.notch === 0;
    this.buttons['air-apply'].disabled = this.paused || train.emergency || train.airNotch >= 5;
    this.buttons['air-release'].disabled = this.paused || train.emergency || train.airNotch <= 0;
    this.buttons.power.disabled = this.paused || !train.stopped;
    setAttribute(this.buttons.power, 'aria-pressed', train.powered);
    const npc = this.subway.opposingTrain;
    const count = this.subway.trafficCount;
    setAttribute(this.root, 'data-rail-npcs', String(count));
    this.values.opposing.hidden = !npc;
    if (npc) setText(this.values.opposing, `对向列车 ×${count} · ${npc.freight ? freightModel(npc.freight).name : METRO_MODELS[npc.model].name} · ${Math.round(Math.abs(npc.x - train.x))} m · ${this.subway.opposingStyle} · ${Math.round(npc.speed * 3.6)} km/h`);
    const first = stops[0].x - (stops[0].id < 0 ? 80 : 126);
    const from = stops[0].id === 0 && train.x < first ? train.routeStart : first, to = stops[2].x + 175;
    if (this.route.max !== to - from) this.route.max = to - from;
    this.route.value = Math.max(0, Math.min(to - from, train.x - from));
    this.stops.forEach((node, i) => {
      const stop = stops[i];
      setText(node, stop.name);
      node.classList.toggle('metro-stop-skipped', bypass[i]);
      setStyle(node, '--stop-position', `${100 * (stop.x - from) / (to - from)}%`);
      if (stop.id === active) setAttribute(node, 'aria-current', 'step');
      else if (node.hasAttribute('aria-current')) node.removeAttribute('aria-current');
    });
  }

  update(dt: number) {
    const { train, line, elevation } = this.subway;
    if (!this.paused) {
      const emergency = train.emergency, derailed = train.derailed;
      this.autopilot.step(dt);
      train.step(dt);
      if (!emergency && train.emergency || !derailed && train.derailed) {
        this.releaseHeld();
        this.releaseLook();
        this.showHud(true);
      }
      this.subway.stepTraffic(dt);
      const response = 1 - Math.exp(-dt * 4.8);
      this.pitchLoad += (Math.max(-3, Math.min(3, train.acceleration)) - this.pitchLoad) * response;
    }
    if (this.leaving ? !this.paused : this.transfer > 0) {
      this.transfer = Math.max(0, Math.min(1, this.transfer + (this.leaving ? 1 : -1) * dt / .64));
      setStyle(this.root, '--metro-transfer', String(this.transfer ** 2 * (3 - 2 * this.transfer)));
    }
    this.hudTime += dt;
    if (this.messageTime > 0 && (this.messageTime -= dt) <= 0) this.message = '';
    if (this.hudTime >= .08) { this.hudTime = 0; this.sync(); }
    const center = train.trackAt(train.x);
    const view = this.view, cab = view === 'cab', inside = cab || view === 'passengers', free = view === 'free';
    const cabFit = this.subway.cabProfile;
    const exterior = inside || free ? undefined : exteriorView(train, view);
    const passengerCar = Math.floor((train.consist.cars - 1) / 2);
    const aisle = Math.min(train.consist.carLength * .27, train.consist.carLength / 2 - cabPartitionDepth(train.model) - .75);
    const eye = cab ? train.carTrack(train.drivingCabIndex, train.direction * (train.drivingCabLength / 2 - cabFit.eyeDepth))
      : inside ? train.carTrack(passengerCar, -train.direction * aisle)
        : exterior?.eye ?? center;
    const { x, z } = railLocal(this.origin.x, this.origin.z);
    const near = inside || free || view === 'top' ? .14 : .5;
    if (this.camera.near !== near) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
    if (free) this.moveFreeCamera(dt);
    else {
      const dip = .19 * this.transfer ** 2;
      if (inside) {
        placeRailVehicle(this.camera, train, eye);
        this.camera.position.x -= x;
        this.camera.position.y += elevation;
        this.camera.position.z -= z;
        this.camera.translateX(cab ? -.22 * train.direction : .43);
        this.camera.translateY((cab ? cabFit.eyeHeight : 2.40) - dip);
        const load = train.speed ** 2 * line.curvature(eye.s, train.routeAt(eye.s), train.laneAt(eye.s)) + 9.81 * Math.sin(eye.bank);
        if (!this.paused) this.rollLoad += (Math.max(-2, Math.min(2, load)) - this.rollLoad) * (1 - Math.exp(-dt * 3.6));
        this.camera.rotateY((train.direction < 0 ? Math.PI : 0) + this.viewControls.yaw);
        this.camera.rotateX(this.viewControls.pitch - (cab ? .17 : .06) - this.pitchLoad * .014);
        this.camera.rotateZ(-train.direction * this.rollLoad * .009);
      } else if (exterior) {
        const link = !train.lane && eye.s < line.openStart;
        const lateral = exterior.lateral;
        const cameraY = eye.y + exterior.height - dip;
        this.camera.position.set(eye.x - x + (link ? Math.cos(eye.heading) * lateral : 0), elevation + cameraY,
          eye.z - z + (link ? Math.sin(eye.heading) * lateral : lateral));
        const { focus } = exterior;
        this.target.set(focus.x - x, elevation + focus.y + 1.55, focus.z - z);
        this.viewControls.orbit(this.camera, this.target);
        const cameraX = this.camera.position.x + x;
        const approach = train.route === 'airport' && cameraX < line.airport.tunnelStart;
        if (link) {
          const p = line.link.track(line.link.mileage(cameraX, this.camera.position.z + z));
          const across = (cameraX - p.x) * Math.cos(p.heading) + (this.camera.position.z + z - p.z) * Math.sin(p.heading);
          const sideLimit = line.linkRadius - .85;
          const correction = Math.max(-sideLimit, Math.min(sideLimit, across)) - across;
          this.camera.position.x += correction * Math.cos(p.heading);
          this.camera.position.z += correction * Math.sin(p.heading);
          const headroom = line.link.headroom(p.s, across + correction, line.linkRadius) ?? 5.7;
          this.camera.position.y = elevation + p.y + Math.max(1.55, Math.min(headroom - .5, this.camera.position.y - elevation - p.y));
        }
        if (!link && !approach && cameraX >= line.underpass.start && cameraX <= line.underpass.end) {
          const { north, south, inner, outer } = line.airportTunnelSection(cameraX);
          const trackZ = line.centerZ(cameraX, train.routeAt(cameraX), train.laneAt(cameraX));
          const split = inner > south && cameraX >= line.airport.tunnelStart;
          const left = split && trackZ >= inner ? inner : north;
          const right = split && trackZ <= south ? south : cameraX < line.airport.tunnelStart ? south : outer;
          if (trackZ >= left && trackZ <= right)
            this.camera.position.z = Math.max(left + 1.15 - z, Math.min(right - 1.15 - z, this.camera.position.z));
        }
        const bore = link || approach ? undefined : line.railBore(cameraX, train.length);
        if (bore) this.camera.position.z = Math.max(bore.north + .95 - z, Math.min(bore.south - .95 - z, this.camera.position.z));
        const ceiling = link || approach ? undefined : line.boreCeiling(cameraX, this.camera.position.z + z, train.length);
        if (!link) this.camera.position.y = Math.max(elevation + line.railY(cameraX, train.routeAt(cameraX), train.laneAt(cameraX)) + .85,
          Math.min(this.camera.position.y, ceiling === undefined ? Infinity : elevation + ceiling - (view === 'top' ? .2 : .7)));
        this.camera.lookAt(this.target);
      }
      this.camera.position.applyAxisAngle(upAxis, RAIL_ROTATION);
      this.camera.rotateOnWorldAxis(upAxis, RAIL_ROTATION);
    }
    const observer = { x: this.camera.position.x + this.origin.x, y: this.camera.position.y, z: this.camera.position.z + this.origin.z };
    const sheltered = this.subway.sheltered(observer.x, observer.y, observer.z);
    const right = this.freeDelta.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.sound.update(train, !this.paused, inside, sheltered, this.subway.opposingTrains,
      railListener(observer, right, elevation, free));
    return { ...railPose({ ...center, y: elevation + center.y, heading: center.heading + (train.direction < 0 ? Math.PI : 0) }),
      viewer: free ? this.freePosition : undefined,
      observer, sheltered, cab, interiorCar: cab ? train.drivingCabIndex : inside ? passengerCar : undefined };
  }

  private moveFreeCamera(dt: number): void {
    const movement = new Set(this.held.values());
    const axis = (positive: string, negative: string) => Number(movement.has(positive)) - Number(movement.has(negative));
    this.freeDelta.set(axis('right', 'left'), axis('rise', 'lower'), axis('back', 'ahead'));
    this.freeDelta.applyAxisAngle(upAxis, this.viewControls.yaw).normalize();
    this.freePosition.addScaledVector(this.freeDelta, Math.max(0, Math.min(.1, dt)) * 32);
    this.camera.position.set(this.freePosition.x - this.origin.x, this.freePosition.y, this.freePosition.z - this.origin.z);
    this.camera.rotation.set(this.viewControls.pitch, this.viewControls.yaw, 0, 'YXZ');
  }

  dispose(): void {
    this.subway.driver = undefined;
    this.autopilot.stop();
    this.subway.train.tuning = this.savedTuning;
    this.sound.dispose();
    this.releaseLook();
    this.events.abort();
    this.root.remove();
    this.camera.near = .5;
    this.camera.updateProjectionMatrix();
  }
}
