import { lift } from '../aviation/terminal-hall.js';
import { setAttribute, setHidden } from '../aviation/hud.js';
import { ACESFilmicToneMapping, PCFShadowMap, PerspectiveCamera, Scene, Vector2, WebGLRenderer } from 'three';
import { CLOUD_BASE } from '../atmosphere/CloudField';
import { CloudSystem } from '../atmosphere/CloudSystem';
import { SkySystem } from '../atmosphere/SkySystem';
import { WeatherSystem, weatherNames, type WeatherKind } from '../atmosphere/WeatherSystem';
import { FreeCamera } from '../camera/FreeCamera';
import { copyText, DebugUI, element, setDisabled, setText } from '../debug/DebugUI';
import { cameraView, worldLocation } from '../debug/WorldLocation';
import { runtimeLog } from '../debug/RuntimeLog';
import { InputManager } from '../input/InputManager';
import { AdaptiveResolution } from './AdaptiveResolution';
import { GameLoop } from './GameLoop';
import { World } from '../world/World';
import { AirportDock } from '../aviation/AirportDock';
import { airportSpawn } from '../aviation/AirportGround';
import { journeyOptions, randomSeed, seedOptions, startingSeed } from '../world/WorldSeed';
import { readWorldLink, worldLink, type WorldView } from '../world/WorldLink';
import { CHUNK_SIZE, VIEW_RADIUS } from '../world/ChunkPlanner';
import { absoluteElevation, DEFAULT_OPTIONS, roadNames, routeNames, terrainNames, WORLD_TRIPS, type WorldOptions } from '../world/WorldOptions';
import { roadLayout } from '../road/RoadProfile';
import { DrivingSystem } from '../vehicle/DrivingSystem';
import { VehicleAccess } from '../vehicle/VehicleAccess';
import { vehicleProfiles } from '../vehicle/VehicleConfig';
import { WalkingSystem } from '../walking/WalkingSystem';
import { graphicsControls, graphicsLabel, graphicsPosition, graphicsPresets, graphicsValue, renderPixelRatio, visualControls, visualPresets, type VisualSettings } from './GraphicsSettings';
import { PlanarReflection } from '../terrain/PlanarReflection';
import { disposeSurfaceDetail, setSurfaceDetail } from '../render/SurfaceDetail';
import { AudioSystem, audioChannels, type MusicStyle } from '../audio/AudioSystem';
import { engineSound } from '../audio/VehicleEngine';
import { SettingsDialog } from '../ui/SettingsDialog';
import { CabinDialogs } from '../ui/CabinDialogs';
import { RoadbookPanel } from '../ui/RoadbookPanel';
import { radioStations } from '../audio/RadioStations';
import { seasonNames, type Season } from '../season/SeasonState';
import { WorldSettings } from '../settings/WorldSettings';
import { PresetPanel } from '../settings/PresetPanel';
import { KeyBindingPanel } from '../settings/KeyBindingPanel';
import { GaragePanel } from '../garage/GaragePanel';
import { trafficScenarios, trafficTuning, type TrafficTuning } from '../traffic/TrafficSystem';
import { InteriorVolume } from '../render/InteriorVolume';
import type { CabinLayout } from '../vehicle/CabinLayout';
import { ShortcutDock } from '../ui/ShortcutDock';
import { TrafficControlPanel } from '../settings/TrafficControlPanel';
import { crossroadsEnabled, junctionInterval } from '../road/JunctionSchedule';
import { sourceText } from '../i18n/DomLocalizer';
import { Multiplayer } from '../multiplayer/Multiplayer';
import { sameRoomWorld, wrapAngle, type PlayerPose } from '../multiplayer/protocol';
import { passingTrain, railListener, railMixDefaults, readRailMix, storeRailMix } from '../metro/MetroAudio';
import { MetroSession } from '../metro/MetroSession';
import type { MetroStation } from '../metro/MetroLine';
import { AIRPORT_FREIGHT_MODELS, AIRPORT_METRO_MODELS, DEFAULT_METRO_LAYOUT, FREIGHT_MODELS, METRO_MODELS, readMetroModel, sameMetroLayout, serviceLayout,
  type FreightModelId, type MetroSettings, type RailDeparture } from '../metro/MetroConfig';
import { MetroEditor, loadMetroSettings, saveMetroSettings } from '../metro/MetroEditor';
import { railPose } from '../metro/RailFrame';

const biomeNames = { valley: '山谷', forest: '森林', rock: '岩石', alpine: '高山', snow: '雪区', desert: '沙漠' };
const cloudNames = { below: '云下', inside: '云中', above: '云上', between: '云间空隙' };

export class Game {
  private readonly sharedMap = readWorldLink(new URL(location.href));
  private readonly initialSeed = this.sharedMap?.seed ?? startingSeed(location.search);
  private readonly canvas = element<HTMLCanvasElement>('world');
  private readonly shortcutDock: ShortcutDock;
  private readonly renderer = new WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' });
  private readonly scene = new Scene();
  private readonly sky = new SkySystem(this.scene);
  private readonly interior = new InteriorVolume();
  private readonly reflections = new PlanarReflection();
  private readonly clouds = new CloudSystem(this.initialSeed, this.sky.sun, this.renderer.extensions.has('EXT_color_buffer_float'), this.interior);
  private readonly weather = new WeatherSystem(new Scene(), this.interior, this.sky.sun, this.clouds.effects.film);
  private readonly camera = new PerspectiveCamera(65, 1, 0.5, 7000);
  private readonly input = new InputManager(this.canvas);
  private readonly settings = new SettingsDialog(() => this.input.clear());
  private readonly worldSettings = new WorldSettings();
  private readonly presets: PresetPanel;
  private readonly flight = new FreeCamera(this.camera, this.input);
  private readonly debug = new DebugUI(() => worldLocation(this.world, this.camera, this.travelMode,
    this.driving.active ? this.driving.car : this.walking.active ? this.walking.person : undefined), () => this.mapLink(cameraView(this.world, this.camera)));
  private readonly releaseNotes = element<HTMLDialogElement>('release-notes');
  private readonly events = new AbortController();
  private readonly loop = new GameLoop(dt => this.update(dt), () => this.aviation || this.metro ? .1 : .05,
    () => this.settings.idle && !this.aviation && !this.metro && !this.multiplayer.world && this.world.roadReady
      && !this.world.searching && !this.world.chunks.streaming && !this.world.modelLoads.pending);
  private world: World;
  private readonly driving: DrivingSystem;
  private readonly walking: WalkingSystem;
  private readonly cabinDialogs: CabinDialogs;
  private readonly roadbook: RoadbookPanel;
  private readonly keyBindingPanel: KeyBindingPanel;
  private readonly garagePanel: GaragePanel;
  private readonly trafficControls: TrafficControlPanel;
  private paused = false;
  private wireframe = false;
  private hudTime = 0;
  private contextLost = false;
  private viewRadius = VIEW_RADIUS;
  private renderScale = 1;
  private drawingLimit = Infinity;
  private readonly adaptive = new AdaptiveResolution();
  private graphicsTimer?: ReturnType<typeof setTimeout>;
  private graphicsPending?: 'visual' | 'performance' | 'resources';
  private readonly audio = new AudioSystem();
  private audioPreviewPending = false;
  private audioTestPending = false;
  private windowFocused = true;
  private aviation?: { update(dt: number): void; dispose(): void };
  private aviationLoading = false;
  private metro?: MetroSession;
  private railRunwayVolume?: number;
  private readonly metroSceneryAnchor = { x: -Infinity, z: -Infinity };
  private readonly metroEditor: MetroEditor;
  private metroPreference = loadMetroSettings();
  private railDeparture: RailDeparture = 'airport';
  private railDepartureStation = 0;
  private railTarget?: { station: MetroStation; prepare: (deadline: number) => boolean };
  private resumeGround?: () => void;
  private readonly airportDock: AirportDock;
  private readonly multiplayer: Multiplayer;

  constructor() {
    this.scene.background = this.sky.sun.haze;
    this.scene.matrixWorldAutoUpdate = false;
    this.world = new World(this.scene, this.initialSeed, this.sharedMap?.options ?? seedOptions(this.initialSeed),
      this.sharedMap?.metroLayout ? { ...this.metroPreference, layout: this.sharedMap.metroLayout } : this.metroPreference);
    this.syncWorldControls();
    this.trafficControls = new TrafficControlPanel(() => this.world);
    this.driving = new DrivingSystem(this.scene, this.camera, this.input, () => this.world,
      () => this.walking?.active ? this.walking.person : undefined, () => this.settings.show('driving'));
    this.walking = new WalkingSystem(this.camera, this.input, () => this.world, () => this.driving.parked ? this.driving.car : undefined,
      event => this.audio.stationEffect(event));
    this.multiplayer = new Multiplayer(this.scene, {
      getWorld: () => ({ seed: this.world.seed, options: this.world.options, metroLayout: this.world.metro.line.layout }),
      useWorld: room => sameRoomWorld(room, { seed: this.world.seed, options: this.world.options, metroLayout: this.world.metro.line.layout }) ||
        this.loadSeed(room.seed, room.options, { ...this.currentMetroSettings(), layout: room.metroLayout ?? DEFAULT_METRO_LAYOUT }),
      prepareDialog: () => {
        this.input.clear();
        if (document.pointerLockElement) document.exitPointerLock();
      },
      focusGame: () => { if (this.input.enabled) this.canvas.focus(); },
    });
    this.metroEditor = new MetroEditor({
      settings: () => this.currentMetroSettings(),
      layoutLocked: () => !!this.multiplayer.world,
      roadGrade: () => this.world.metro.line.guide ? this.world.options.maxGrade : undefined,
      apply: settings => this.applyMetroSettings(settings),
      close: () => this.settings.close(),
    });
    this.airportDock = new AirportDock(() => this.world, point => {
      if (!this.world.roadReady || this.world.searching || !this.input.enabled) return;
      this.settings.close(); this.stopTravel(); this.walking.start(point); this.setPaused(false); this.canvas.focus();
    }, aircraft => { void this.openAircraft({ aircraft, airport: 'coast', apron: true }); }, () => this.teleportMetro('airport'));
    this.roadbook = new RoadbookPanel(() => {
      const w = this.world, car = this.driving.car, person = this.walking.person;
      const anchor = this.driving.active ? car : this.walking.active ? person
        : { x: this.camera.position.x + w.origin.x, y: this.camera.position.y, z: this.camera.position.z + w.origin.z };
      const current = w.roadReady ? w.road.nearest(anchor.x, anchor.z) : undefined;
      const nearby = current && Math.hypot(anchor.x - current.position.x, anchor.z - current.position.z) < w.options.roadWidth * 2 + 8
        && Math.abs(anchor.y - current.position.y) < 15;
      return { source: { samples: w.road.samples, bridges: w.bridges, tunnels: w.tunnels, services: w.services, passes: w.passes,
        junctions: w.network.junctions.filter(j => j.route === w.network.active.id) }, revision: w.network.version, current,
        heading: this.driving.active ? car.heading + (car.speed < -0.1 ? Math.PI : 0) : this.walking.active ? person.heading : -this.camera.rotation.y,
        context: `${terrainNames[w.height.landscapeAt(anchor.x, anchor.z)]} · ${w.season.extraterrestrial ? '低重力远行' : `${seasonNames[w.season.kind]} · ${weatherNames[this.weather.kind]}`}`,
        location: nearby ? '当前道路' : '附近主线路线（非匝道或车库内部）' };
    });
    this.cabinDialogs = new CabinDialogs(this.driving, () => this.input.clear(), () => this.setPaused(!this.paused), category => {
      this.settings.show();
      if (category) document.querySelector<HTMLButtonElement>(`[data-settings-target="${category}"]`)!.click();
    }, this.input.bindings, () => this.roadbook.update(true));
    this.keyBindingPanel = new KeyBindingPanel(this.input);
    this.shortcutDock = new ShortcutDock(this.input.bindings);
    this.garagePanel = new GaragePanel(() => this.world, point => {
      this.settings.close(); this.stopTravel(); this.walking.start(point); this.setPaused(false); this.canvas.focus();
    });
    this.startingView();
    element('phase-label').textContent = '/ DRIVE';
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.clouds.target.samples = 2;
    this.loop.setFrameLimit(60);
    this.resize();
    window.addEventListener('resize', this.resize, { signal: this.events.signal });
    this.audio.onDiagnostic = (level, message) => runtimeLog.write(level, 'audio', message);
    for (const type of ['click', 'keydown']) window.addEventListener(type, event => {
      if (this.aviation || this.metro || !event.isTrusted || !this.audio.awaitingActivation) return;
      this.refreshAudioFocus(); this.audio.unlock(); this.syncAudioUI();
    }, { signal: this.events.signal });
    element('audio-toggle').addEventListener('click', () => { this.refreshAudioFocus(); this.audio.toggle(); this.syncAudioUI(); }, { signal: this.events.signal });
    element('audio-recover').addEventListener('click', () => {
      this.audioTestPending = false;
      this.refreshAudioFocus(); this.audio.recover();
      for (const [name, field] of audioChannels.slice(0, 3)) {
        const input = element<HTMLInputElement>(`${name}-volume`); input.value = String(Math.round(this.audio[field] * 100));
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      element('audio-test-status').textContent = '已请求重建音频。请查看声音状态，再点击声音测试。'; this.syncAudioUI();
    }, { signal: this.events.signal });
    element('audio-test').addEventListener('click', () => {
      this.refreshAudioFocus();
      this.audioTestPending = this.audio.testSound();
      element('audio-test-status').textContent = this.audioTestPending
        ? '正在发送左 → 中 → 右测试音；如未听到，请检查系统输出设备与浏览器站点静音。'
        : '测试未开始：请解除暂停、回到游戏窗口，调高总音量与测试音量；音频异常时点击强制开启声音。';
      this.syncAudioUI();
    }, { signal: this.events.signal });
    element('diagnostics-open').addEventListener('click', () => { this.settings.close(); this.debug.show(); }, { signal: this.events.signal });
    for (const [id, field, unit] of [
      ['audio-resume-fade', 'resumeFade', 'ms'], ['audio-test-volume', 'testVolume', '%'],
      ['music-recovery', 'musicRecovery', 'ms'], ['audio-limiter-release', 'limiterRelease', 'ms'],
    ] as const) element(id).addEventListener('input', () => {
      const value = Number(element<HTMLInputElement>(id).value); this.audio[field] = value / (unit === '%' ? 100 : 1000);
      element(`${id}-value`).textContent = `${value} ${unit}`;
    }, { signal: this.events.signal });
    this.syncRailMix();
    for (const channel of Object.keys(railMixDefaults)) element('rail-' + channel).addEventListener('input', () => {
      const value = element<HTMLInputElement>('rail-' + channel).valueAsNumber;
      element('rail-' + channel + '-value').textContent = value + '%';
      storeRailMix({ ...readRailMix(), [channel]: value / 100 });
    }, { signal: this.events.signal });
    const audioGroups = [
      ['mix', '整体音量', ['master', 'sfx', 'music']],
      ['horns', '喇叭与附近车辆', ['horn', 'npc-horn', 'nearby-engine']],
      ['powertrain', '动力与传动', ['engine', 'exhaust', 'shift', 'turbo']],
      ['road', '轮胎与制动', ['tire', 'wet-tire', 'gravel', 'skid', 'brake', 'air-brake', 'collision']],
      ['environment', '环境与设备', ['nature', 'weather', 'cabin', 'wiper', 'effects']],
      ['music', '音乐层次', ['music-bass', 'music-melody', 'music-harmony', 'music-rhythm']],
    ] as const;
    for (const [id, title] of audioGroups) {
      const group = document.createElement('fieldset'); group.id = `audio-group-${id}`; group.className = 'audio-group';
      const legend = document.createElement('legend'); legend.textContent = title; group.append(legend); element('audio-channels').append(group);
    }
    for (const [name, field, label] of audioChannels) {
      const id = `${name}-volume`, row = document.createElement('div'), initial = Math.round(this.audio[field] * 100);
      const maximum = ['master', 'sfx', 'music'].includes(name) ? 100 : ['horn', 'npc-horn'].includes(name) ? 300 : 150;
      row.innerHTML = `<label class="speed-label" for="${id}">${label}<output id="${id}-value">${initial}%</output></label><input id="${id}" type="range" min="0" max="${maximum}" step="${maximum === 100 ? 1 : 5}" value="${initial}" />`;
      const group = audioGroups.find(([, , names]) => (names as readonly string[]).includes(name))!;
      element(`audio-group-${group[0]}`).append(row);
      element(id).addEventListener('input', () => {
      const value = Number(element<HTMLInputElement>(id).value);
      this.audio[field] = value / 100; element(`${id}-value`).textContent = `${value}%`;
      }, { signal: this.events.signal });
    }
    for (const [id, field] of [['horn-focus', 'hornFocus'], ['cabin-isolation', 'cabinIsolation']] as const) element(id).addEventListener('input', () => {
      const value = Number(element<HTMLInputElement>(id).value); this.audio[field] = value / 100;
      element(`${id}-value`).textContent = `${value}%`;
    }, { signal: this.events.signal });
    element('audio-mix-reset').addEventListener('click', () => {
      this.audio.cancelPreview(); this.audio.stopTest();
      this.audioPreviewPending = false;
      for (const id of [...audioChannels.map(([name]) => `${name}-volume`), 'horn-focus', 'cabin-isolation', 'music-ducking', 'music-pace',
        'audio-resume-fade', 'audio-test-volume', 'music-recovery', 'audio-limiter-release', 'rail-echo', 'rail-friction']) {
        const input = element<HTMLInputElement>(id); input.value = input.defaultValue; input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      this.syncAudioUI();
      element('audio-preview-status').textContent = '已恢复默认混音，可试听或继续旅程。';
    }, { signal: this.events.signal });
    element('music-style').addEventListener('change', () => { this.audio.setStyle(element<HTMLSelectElement>('music-style').value as MusicStyle); }, { signal: this.events.signal });
    element('music-ducking').addEventListener('input', () => {
      this.audio.musicDucking = Number(element<HTMLInputElement>('music-ducking').value) / 100;
      element('music-ducking-value').textContent = `${Math.round(this.audio.musicDucking * 100)}%`;
    }, { signal: this.events.signal });
    const radio = element<HTMLSelectElement>('radio-station');
    radio.replaceChildren(...radioStations.map((station, i) => new Option(`${i + 1} · ${station.name}`, String(i + 1))));
    radio.addEventListener('change', () => this.tuneRadio(Number(radio.value), !this.presets.applying), { signal: this.events.signal });
    element('music-pace').addEventListener('input', () => {
      const value = Number(element<HTMLInputElement>('music-pace').value); this.audio.musicPace = value / 100;
      element('music-pace-value').textContent = `${value}%`;
    }, { signal: this.events.signal });
    for (const kind of ['engine', 'shift', 'horn'] as const) element(`preview-${kind}`).addEventListener('click', () => {
      this.refreshAudioFocus();
      this.audioPreviewPending = this.audio.preview(kind);
      element('audio-preview-status').textContent = this.audioPreviewPending ? '正在试听 · 使用当前混音参数'
        : this.audio.error || (this.paused ? '游戏已暂停 · 解除暂停后恢复声音'
          : this.audio.awaitingActivation ? '声音设置已保留 · 点击页面或按键后开启声音'
            : `请调高总音量、全部音效及「${kind === 'horn' ? '本车喇叭' : kind === 'shift' ? '发动机与换挡机械声' : '发动机'}」音量。`);
      this.syncAudioUI();
    }, { signal: this.events.signal });
    window.addEventListener('blur', () => { this.windowFocused = false; this.audio.setActive(false); }, { signal: this.events.signal });
    window.addEventListener('focus', () => { this.windowFocused = true; }, { signal: this.events.signal });
    this.input.onAction = (code) => {
      if (this.multiplayer.open || this.metroEditor.open) return;
      if (code === 'Debug') this.debug.toggle();
      if (code === 'Pause' || code === 'PauseToggle') this.setPaused(!this.paused);
      if (code === 'KeyM') this.cabinDialogs.showMenu();
      if (code === 'KeyP') this.cabinDialogs.showSeats();
      if (code === 'Panel') this.cabinDialogs.showVehicle();
      if (code === 'Roadbook') this.cabinDialogs.showRoadbook();
      if (code === 'Settings') this.settings.show();
      if (!this.paused && !this.releaseNotes.open && !this.settings.open && !this.cabinDialogs.open) {
        if (/^Digit\d$/.test(code) && this.driving.active) this.tuneRadio(Number(code.slice(5)) || 10);
        if (code === 'Audio') element<HTMLButtonElement>('audio-toggle').click();
        if (code === 'KeyF') this.interactVehicle();
        else if (code === 'CabinWalk' && this.walking.active) this.enterCargo();
        else if (!this.access || this.access.sequence.closing) { this.driving.action(code); this.walking.action(code); }
      }
    };
    for (const id of ['seat-walk', 'panel-walk']) element(id).addEventListener('click', () => {
      this.cabinDialogs.close(); this.driving.toggleCabinWalk(); this.canvas.focus();
    }, { signal: this.events.signal });
    element('panel-exit').addEventListener('click', () => {
      this.cabinDialogs.close(); this.interactVehicle(); this.canvas.focus();
    }, { signal: this.events.signal });
    element('traffic-density').addEventListener('input', () => {
      const density = Number(element<HTMLInputElement>('traffic-density').value);
      this.world.traffic.density = density; element('traffic-density-value').textContent = `${density}%`;
    }, { signal: this.events.signal });
    element('traffic-limit').addEventListener('input', () => {
      this.world.traffic.limit = Number(element<HTMLInputElement>('traffic-limit').value);
      element('traffic-limit-value').textContent = `${this.world.traffic.limit} 辆`;
    }, { signal: this.events.signal });
    element('traffic-scenario').addEventListener('change', () => {
      this.world.traffic.scenario = element<HTMLSelectElement>('traffic-scenario').value as keyof typeof trafficScenarios;
    }, { signal: this.events.signal });
    for (const key of Object.keys(trafficTuning) as (keyof TrafficTuning)[]) element(`traffic-${key}`).addEventListener('input', () => {
      this.world.traffic.configure({ [key]: Number(element<HTMLInputElement>(`traffic-${key}`).value) });
      for (const name of Object.keys(trafficTuning) as (keyof TrafficTuning)[]) {
        const value = String(this.world.traffic.tuning[name]);
        element<HTMLInputElement>(`traffic-${name}`).value = value; element(`traffic-${name}-value`).textContent = value;
      }
    }, { signal: this.events.signal });
    element('traffic-behavior-reset').addEventListener('click', () => {
      for (const [key, [value]] of Object.entries(trafficTuning)) {
        const input = element<HTMLInputElement>(`traffic-${key}`); input.value = String(value); input.dispatchEvent(new Event('input'));
      }
    }, { signal: this.events.signal });
    for (const id of ['aircraft-toggle', 'aircraft-settings']) element(id).addEventListener('click', () => this.teleportAirport(), { signal: this.events.signal });
    element('metro-toggle').addEventListener('click', () => this.teleportMetro(), { signal: this.events.signal });
    element('rail-taxi').addEventListener('click', () => this.teleportMetro('station', true), { signal: this.events.signal });
    element('rail-entrance').addEventListener('click', () => this.teleportMetro('station'), { signal: this.events.signal });
    const departures = element<HTMLDetailsElement>('metro-dock');
    departures.querySelector('summary')!.addEventListener('click', () => {
      if (departures.open && this.walking.active) this.canvas.focus();
    }, { signal: this.events.signal });
    element('metro-board').addEventListener('click', () => this.boardMetro(), { signal: this.events.signal });
    const metroModel = element<HTMLSelectElement>('metro-model');
    metroModel.replaceChildren(...Object.entries(METRO_MODELS).map(([id, model]) => new Option(model.name, id)));
    metroModel.addEventListener('change', () => {
      const model = readMetroModel(metroModel.value);
      if (!model) return;
      const message = this.applyMetroSettings({ ...this.currentMetroSettings(), model });
      if (message) element('notice').textContent = message;
      this.syncMetroModel();
    }, { signal: this.events.signal });
    const freightModel = element<HTMLSelectElement>('rail-freight-model');
    const freightTypes = Object.keys(FREIGHT_MODELS) as FreightModelId[];
    const metroTypes = AIRPORT_METRO_MODELS;
    freightModel.replaceChildren(...freightTypes.map(id => {
      const type = FREIGHT_MODELS[id];
      return new Option(type.name, id);
    }));
    freightModel.addEventListener('change', () => {
      const settings = this.currentMetroSettings();
      const model = freightModel.value as FreightModelId;
      if (Object.hasOwn(FREIGHT_MODELS, model)) this.applyMetroSettings({ ...settings, freight: { ...settings.freight, model } });
    }, { signal: this.events.signal });
    const platform = element<HTMLSelectElement>('rail-platform');
    platform.replaceChildren(...[...metroTypes.map(id => METRO_MODELS[id].name), ...AIRPORT_FREIGHT_MODELS.map(id => FREIGHT_MODELS[id].name)]
      .map((name, index) => new Option(`${String(index + 1).padStart(2, '0')} · ${name}`, String(index))));
    platform.addEventListener('change', () => {
      const index = Number(platform.value);
      const settings = this.currentMetroSettings();
      const metro = metroTypes[index], freight = AIRPORT_FREIGHT_MODELS[index - metroTypes.length];
      if (metro) this.applyMetroSettings({ ...settings, kind: 'metro', model: metro });
      else if (freight) this.applyMetroSettings({ ...settings, kind: 'freight', freight: { ...settings.freight, model: freight } });
    }, { signal: this.events.signal });
    const railKind = element<HTMLSelectElement>('rail-kind');
    railKind.addEventListener('change', () => {
      const message = this.applyMetroSettings({ ...this.currentMetroSettings(), kind: railKind.value === 'freight' ? 'freight' : 'metro' });
      if (message) element('notice').textContent = message;
      this.syncMetroModel();
    }, { signal: this.events.signal });
    const railDeparture = element<HTMLSelectElement>('rail-departure');
    railDeparture.addEventListener('change', () => {
      if (this.metro || !this.input.enabled || this.world.searching) return;
      const place = railDeparture.value;
      this.stopTravel();
      this.railDeparture = place === 'terminal' || place === 'yard' || place === 'mainline' || place === 'airport' || place === 'airportReturn' ? place : 'station';
      this.placeAtRailDeparture(this.nearestMetroStation());
    }, { signal: this.events.signal });
    element('metro-config').addEventListener('click', () => {
      if (this.metro || !this.input.enabled || this.world.searching) return;
      this.input.clear();
      if (document.pointerLockElement) document.exitPointerLock();
      this.settings.show('rail');
    }, { signal: this.events.signal });
    element('terminal-up').addEventListener('click', () => {
      if (!this.input.enabled || this.railDeparture !== 'terminal' || !this.nearRailDeparture()) return;
      this.stopTravel();
      const hub = this.world.airports.sites[0];
      this.placeAtRailPoint({ x: hub.worldX + lift.x - 7, y: hub.elevation + lift.floor, z: hub.worldZ + lift.z, heading: .61 });
    }, { signal: this.events.signal });
    element('terminal-down').addEventListener('click', () => this.teleportMetro('terminal'), { signal: this.events.signal });
    element('rail-road').addEventListener('click', () => {
      if (this.metro || !this.input.enabled || this.world.searching) return;
      this.stopTravel();
      this.world.network.reset();
      const road = this.world.road, { train } = this.world.metro;
      const station = railPose(train.line.track(train.x));
      const sample = road.nearest(station.x, station.z);
      const point = sample && Math.abs(sample.position.z - station.z) < 1000 ? sample : road.generator.start;
      this.placeAtRailPoint({ ...point.position, heading: point.heading });
    }, { signal: this.events.signal });
    const metroDeparture = element<HTMLSelectElement>('metro-departure');
    const stationTrack = element<HTMLSelectElement>('rail-station-track');
    stationTrack.addEventListener('change', () => {
      const lane = Number(stationTrack.value);
      const { line } = this.world.metro;
      const available = this.railDeparture === 'station' ? line.platformLanesAt(this.railDepartureStation).includes(lane)
        : this.railDeparture === 'mainline' && line.throughLanes.includes(lane);
      if (this.metro || !this.input.enabled || !available) return;
      this.stopTravel();
      this.placeAtRailDeparture(this.nearestMetroStation(), lane);
    }, { signal: this.events.signal });
    metroDeparture.addEventListener('change', () => {
      const id = Number(metroDeparture.value);
      if (!Number.isSafeInteger(id) || id < 0 || this.metro || !this.input.enabled || this.world.searching) return;
      this.stopTravel();
      this.railDeparture = 'station';
      this.placeAtRailDeparture(this.world.metro.line.stationAt(id));
    }, { signal: this.events.signal });
    element<HTMLFormElement>('rail-jump').addEventListener('submit', event => {
      event.preventDefault();
      if (this.metro || !this.input.enabled || this.world.searching) return;
      const target = this.world.metro.line.stationByNumber(element<HTMLInputElement>('rail-station-number').valueAsNumber);
      this.railTarget = !target || this.railTarget ? undefined : { station: target, prepare: this.world.metro.line.prepareJump(target.x + 8000) };
      element<HTMLButtonElement>('metro-board').disabled = !!this.railTarget || !this.railDepartureReady();
    }, { signal: this.events.signal });
    element('drive-toggle').addEventListener('click', () => {
      if (this.driving.active) this.stopDriving();
      else if (this.walking.active && (this.driving.canBoard(this.walking.person, true) || this.driving.nearbyVehicle(this.walking.person))) this.interactVehicle();
      else if (!this.driving.start(false, () => this.stopWalking())) return;
      this.setPaused(false); this.canvas.focus();
    }, { signal: this.events.signal });
    element('walk-toggle').addEventListener('click', () => {
      if (this.walking.active) this.stopWalking();
      else if (this.driving.active) this.interactVehicle();
      else this.walking.start();
      this.setPaused(false); this.canvas.focus();
    }, { signal: this.events.signal });
    for (const id of ['sun-view', 'road-view', 'hairpin-view', 'bridge-view', 'junction-view', 'crossing-view', 'tunnel-view', 'lights-view', 'service-view', 'pass-view', 'landmark-view', 'shared-bridge-view', 'cloud-view']) {
      element(id).addEventListener('click', () => { this.settings.close(); this.stopTravel(); }, { signal: this.events.signal });
    }
    window.addEventListener('keydown', event => {
      if (!(this.metro || this.aviation) || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey
        || event.target instanceof HTMLElement && event.target.closest('input, textarea, select, dialog, [contenteditable]')) return;
      if (this.input.bindings.resolve(event.code, event.shiftKey) !== 'Debug') return;
      event.preventDefault(); event.stopImmediatePropagation(); this.debug.toggle();
    }, { capture: true, signal: this.events.signal });
    element('debug-close').addEventListener('click', () => {
      this.debug.hide();
      if (this.input.enabled) this.canvas.focus();
    }, { signal: this.events.signal });
    element<HTMLInputElement>('speed').addEventListener('input', (event) => {
      this.flight.speed = Number((event.target as HTMLInputElement).value);
      element('speed-value').textContent = `${this.flight.speed} m/s`;
      element('speed').setAttribute('aria-valuetext', `每秒 ${this.flight.speed} 米`);
    }, { signal: this.events.signal });
    element<HTMLInputElement>('daylight').addEventListener('input', (event) => {
      this.setTime(Number((event.target as HTMLInputElement).value));
    }, { signal: this.events.signal });
    element('time-preset').addEventListener('change', (event) => {
      const value = Number((event.target as HTMLSelectElement).value);
      if (Number.isFinite(value)) this.setTime(value);
    }, { signal: this.events.signal });
    element('season-kind').addEventListener('change', () => {
      const kind = element<HTMLSelectElement>('season-kind').value as Season;
      if (Object.hasOwn(seasonNames, kind)) this.world.setSeason(kind);
    }, { signal: this.events.signal });
    element('weather-kind').addEventListener('change', () => {
      const kind = element('weather-kind').querySelector<HTMLInputElement>('input:checked')!.value as WeatherKind;
      const instant = this.metro ? !this.metro.running : this.paused || this.settings.open || this.releaseNotes.open || !this.input.enabled;
      if (Object.hasOwn(weatherNames, kind)) this.weather.setKind(kind, instant);
      this.driving.systems.updateFog(this.weather.fogLightsNeeded);
    }, { signal: this.events.signal });
    element('fog-density').addEventListener('input', (event) => {
      const value = Number((event.target as HTMLInputElement).value);
      this.weather.setFogDensity(value / 100, this.paused || this.settings.open || this.releaseNotes.open || !this.input.enabled);
      this.driving.systems.updateFog(this.weather.fogLightsNeeded);
      element('fog-density-value').textContent = `${value}%`;
    }, { signal: this.events.signal });
    element('fog-visibility').addEventListener('input', (event) => {
      const value = Number((event.target as HTMLInputElement).value);
      this.weather.setVisibility(value, this.paused || this.settings.open || this.releaseNotes.open || !this.input.enabled);
      element('fog-visibility-value').textContent = `${value} m`;
    }, { signal: this.events.signal });
    element('sun-view').addEventListener('click', () => {
      const direction = this.sky.sun.direction;
      this.flight.reset(this.sky.sun.night > 0.5 ? Math.atan2(0.45, 0.7) : Math.atan2(direction.x, -direction.z),
        this.sky.sun.night > 0.5 ? Math.asin(0.55 / Math.hypot(0.45, 0.55, 0.7)) : Math.asin(direction.y));
      this.setPaused(false);
      this.canvas.focus();
    }, { signal: this.events.signal });
    const shadowQuality = element<HTMLInputElement>('shadow-quality');
    let previousShadowQuality = shadowQuality.defaultValue;
    element('shadows').addEventListener('click', () => {
      if (shadowQuality.valueAsNumber > 0) {
        previousShadowQuality = shadowQuality.value;
        shadowQuality.value = '0';
      } else shadowQuality.value = previousShadowQuality;
      this.applyGraphics(); this.customGraphics();
      this.canvas.focus();
    }, { signal: this.events.signal });
    element('seed-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const seed = element<HTMLInputElement>('seed').value.trim();
      if (!seed) { element<HTMLInputElement>('seed').value = this.world.seed; return; }
      const keep = seed === this.world.seed && !WORLD_TRIPS.has(seed);
      this.loadSeed(seed, keep ? this.world.options : seedOptions(seed, this.world.options));
    }, { signal: this.events.signal });
    element('retry-world').addEventListener('click', () => this.loadSeed(this.world.seed), { signal: this.events.signal });
    element('random-world').addEventListener('click', () => {
      let seed = randomSeed();
      for (let i = 0; i < 8 && journeyOptions(seed).terrain === this.world.options.terrain; i++) seed = randomSeed();
      this.loadSeed(seed, journeyOptions(seed, this.world.options));
    }, { signal: this.events.signal });
    element('random-seed').addEventListener('click', () => this.loadSeed(randomSeed()), { signal: this.events.signal });
    element('load-seed-preset').addEventListener('click', () => {
      const id = element<HTMLSelectElement>('world-seed-preset').value, preset = WORLD_TRIPS.get(id);
      const mode = element<HTMLSelectElement>('trip-seed-mode').value;
      const input = element<HTMLInputElement>('seed');
      const seed = mode === 'custom' ? input.value.trim() : mode === 'random' ? randomSeed() : id;
      if (!seed) { input.focus(); element('world-link-status').textContent = '请先输入世界种子。'; return; }
      if (preset) this.loadSeed(seed, { ...DEFAULT_OPTIONS, ...preset });
    }, { signal: this.events.signal });
    element('copy-world-link').addEventListener('click', () => {
      void copyText(this.mapLink(), 'world-link');
    }, { signal: this.events.signal });
    window.addEventListener('hashchange', () => {
      const map = readWorldLink(new URL(location.href));
      if (map?.metroLayout && this.loadSeed(map.seed, map.options, { ...this.currentMetroSettings(), layout: map.metroLayout }) && map.view)
        this.restoreView(map.view);
    }, { signal: this.events.signal });
    element('world-options').addEventListener('submit', (event) => {
      event.preventDefault();
      try { this.loadSeed(this.world.seed, this.worldSettings.read()); }
      catch (error) { element('settings-status').textContent = error instanceof Error ? error.message : String(error); }
    }, { signal: this.events.signal });
    element('eighteen-bends').addEventListener('click', () => {
      element<HTMLSelectElement>('road-type').value = 'mountain';
      element<HTMLSelectElement>('route-style').value = '5';
      element<HTMLInputElement>('max-grade').value = '25'; element('max-grade-value').textContent = '25%';
      element<HTMLSelectElement>('elevation-mode').value = 'cycles';
      const min = element<HTMLInputElement>('climb-min'), max = element<HTMLInputElement>('climb-max');
      this.worldSettings.sync();
      if (!min.validity.valid || !max.validity.valid) { min.value = '300'; max.value = '900'; }
      this.worldSettings.sync();
    }, { signal: this.events.signal });
    element('vegetation-toggle').addEventListener('click', () => {
      const vegetation = this.world.chunks.vegetation;
      vegetation.enabled = !vegetation.enabled;
      element('vegetation-toggle').setAttribute('aria-pressed', String(vegetation.enabled));
      this.canvas.focus();
    }, { signal: this.events.signal });
    element('graphics-preset').addEventListener('change', () => {
      const key = element<HTMLSelectElement>('graphics-preset').value as keyof typeof graphicsPresets;
      const preset = graphicsPresets[key];
      if (!preset) return;
      for (const [id, value] of [['render-scale', preset.scale], ['shadow-quality', preset.shadows], ['antialiasing', preset.samples], ['view-distance', preset.radius], ['map-detail', preset.detail], ['cloud-quality', preset.cloudSteps], ['vegetation-lod', preset.lod], ['distant-trees', preset.trees], ['vegetation-shadows', preset.plantShadows], ['vegetation-budget', preset.budget], ['vehicle-detail-distance', preset.vehicles],
        ['tree-density', preset.foliage], ['ground-density', preset.ground], ['flower-density', preset.flowers], ['rock-density', preset.rocks], ['detail-distance', preset.details],
        ['train-detail', preset.detail ? 1 : 0], ['road-texture', preset.detail ? 1 : 0], ['road-relief', preset.detail], ['road-filtering', preset.detail ? 8 : 2],
        ['model-load-budget', preset.detail === 2 ? 3 : 2], ['model-preload-distance', preset.vehicles ? 180 : 0],
        ['terrain-upload-budget', 2], ['terrain-upload-limit', 2], ['terrain-preload', 1],
        ['parked-detail-limit', preset.detail === 2 ? 20 : preset.detail ? 12 : preset.vehicles ? 6 : 0], ['garage-cache', preset.detail === 2 ? 5 : 4]] as const)
        element<HTMLInputElement>(id).value = String(graphicsPosition(id, value));
      for (const id of visualControls) element<HTMLInputElement>(id).value = String(visualPresets[key][id]);
      this.setClouds(preset.clouds); this.applyGraphics();
    }, { signal: this.events.signal });
    for (const id of graphicsControls) {
      element(id).addEventListener('input', () => {
        this.syncGraphicsLabel(id); this.customGraphics();
        if (['render-scale', 'shadow-quality', 'antialiasing', 'view-distance', 'cloud-quality'].includes(id))
          this.graphicsPending = 'resources';
        else if (Object.hasOwn(visualPresets.balanced, id)) this.graphicsPending ??= 'visual';
        else if (this.graphicsPending !== 'resources') this.graphicsPending = 'performance';
        clearTimeout(this.graphicsTimer); this.graphicsTimer = setTimeout(() => this.flushGraphics(), 150);
      }, { signal: this.events.signal });
      element(id).addEventListener('change', () => this.flushGraphics(), { signal: this.events.signal });
    }
    element('frame-limit').addEventListener('input', () => {
      this.loop.setFrameLimit(this.graphicsSetting('frame-limit')); this.syncGraphicsLabel('frame-limit');
      this.configureResolution();
    }, { signal: this.events.signal });
    element('cloud-toggle').addEventListener('click', () => this.customGraphics(), { signal: this.events.signal });
    document.addEventListener('visibilitychange', () => {
      this.clouds.effects.reset();
      this.adaptive.suspend();
      if (document.hidden) { this.audio.setActive(false); this.loop.stop(); }
      else if (!this.contextLost) this.loop.start();
    }, { signal: this.events.signal });
    element('pause').addEventListener('click', () => {
      this.setPaused(!this.paused);
      this.canvas.focus();
    }, { signal: this.events.signal });
    element('home').addEventListener('click', () => { this.settings.close(); this.resetCamera(); }, { signal: this.events.signal });
    element('airport-interchange-view').addEventListener('click', () => {
      this.settings.close();
      this.resetCamera();
      const { x, y, z } = this.world.road.generator.start.position;
      this.camera.position.set(x - 235, y + 595, z + 340);
      this.camera.lookAt(x, y + 10, z);
      this.flight.reset(-this.camera.rotation.y, this.camera.rotation.x);
    }, { signal: this.events.signal });
    element('crossing-view').addEventListener('click', () => {
      const view = this.world.inspectCrossing(this.camera);
      if (view) { this.flight.reset(view.heading, view.pitch); this.setPaused(false); }
      this.canvas.focus();
    }, { signal: this.events.signal });
    element('road-view').addEventListener('click', () => {
      const heading = this.world.inspectRoad(this.camera);
      if (heading !== undefined) { this.flight.reset(heading, -0.18); this.setPaused(false); }
      this.canvas.focus();
    }, { signal: this.events.signal });
    element('road-debug').addEventListener('click', () => {
      this.world.roadDebug.enabled = !this.world.roadDebug.enabled;
      element('road-debug').setAttribute('aria-pressed', String(this.world.roadDebug.enabled));
      this.canvas.focus();
    }, { signal: this.events.signal });
    element('hairpin-view').addEventListener('click', () => {
      const view = this.world.inspectHairpin(this.camera);
      if (view) { this.flight.reset(view.heading, view.pitch); this.setPaused(false); }
      this.canvas.focus();
    }, { signal: this.events.signal });
    element('bridge-view').addEventListener('click', () => {
      const view = this.world.inspectBridge(this.camera);
      if (view) { this.flight.reset(view.heading, view.pitch); this.setPaused(false); }
      this.canvas.focus();
    }, { signal: this.events.signal });
    for (const [id, inspect] of [['tunnel-view', () => this.world.inspectTunnel(this.camera)], ['lights-view', () => this.world.inspectLights(this.camera)], ['junction-view', () => this.world.inspectJunction(this.camera)]] as const) {
      element(id).addEventListener('click', () => {
        const view = inspect();
        if (view) { this.flight.reset(view.heading, view.pitch); this.setPaused(false); }
        if (id === 'junction-view' && this.world.searching) {
          element<HTMLButtonElement>(id).disabled = true;
          element(id).textContent = '定位中 · 0%';
          this.setPaused(false);
        }
        this.canvas.focus();
      }, { signal: this.events.signal });
    }
    element('lights-toggle').addEventListener('click', () => {
      this.world.furniture.enabled = !this.world.furniture.enabled;
      element('lights-toggle').setAttribute('aria-pressed', String(this.world.furniture.enabled));
      this.canvas.focus();
    }, { signal: this.events.signal });
    element('service-view').addEventListener('click', () => {
      this.world.requestServiceView();
      if (this.world.searching) {
        element<HTMLButtonElement>('service-view').disabled = true;
        element('service-view').textContent = '定位中 · 0%';
      }
      this.setPaused(false);
      this.canvas.focus();
    }, { signal: this.events.signal });
    element('shared-bridge-view').addEventListener('click', () => {
      const view = this.world.inspectSharedBridge(this.camera);
      if (view) { this.flight.reset(view.heading, view.pitch); this.setPaused(false); }
      this.canvas.focus();
    }, { signal: this.events.signal });
    element('landmark-view').addEventListener('click', () => {
      this.world.requestLandmarkView(); this.setPaused(false); this.canvas.focus();
    }, { signal: this.events.signal });
    element('pass-view').addEventListener('click', () => {
      this.world.requestPassView();
      if (this.world.searching) {
        element<HTMLButtonElement>('pass-view').disabled = true;
        element('pass-view').textContent = '定位中 · 0%';
      }
      this.setPaused(false);
      this.canvas.focus();
    }, { signal: this.events.signal });
    element('cloud-view').addEventListener('click', () => {
      const view = this.world.inspectValley(this.camera, CLOUD_BASE - 80);
      if (view) {
        this.setClouds(true);
        this.flight.reset(view.heading, view.pitch);
        this.setPaused(false);
        element('cloud-help').textContent = 'Space 上升穿云，Shift 下降；穿出后拖动视角俯瞰云海。';
      } else {
        element('cloud-help').textContent = this.world.roadReady ? '附近没有安全的云下低谷，请移动后重试。' : '路线生成中，请稍候再试。';
      }
      this.canvas.focus();
    }, { signal: this.events.signal });
    element('cloud-toggle').addEventListener('click', () => {
      this.setClouds(!this.clouds.enabled);
      this.canvas.focus();
    }, { signal: this.events.signal });
    element('wireframe').addEventListener('click', () => {
      this.wireframe = !this.wireframe;
      this.world.chunks.setWireframe(this.wireframe);
      element('wireframe').setAttribute('aria-pressed', String(this.wireframe));
      this.canvas.focus();
    }, { signal: this.events.signal });
    this.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.contextLost = true;
      this.reflections.dispose();
      this.clouds.releaseTargets();
      this.sky.releaseTargets();
      this.aviation?.dispose();
      this.stopMetro(false);
      this.audio.setActive(false);
      element<HTMLButtonElement>('retry-world').disabled = true;
      this.loop.stop();
      this.setError('图形上下文暂时丢失，正在等待浏览器恢复。');
    }, { signal: this.events.signal });
    this.canvas.addEventListener('webglcontextrestored', () => {
      runtimeLog.write('info', 'graphics', 'WebGL context restored.');
      this.contextLost = false;
      this.drawingLimit = Infinity;
      this.applyGraphics();
      element<HTMLButtonElement>('retry-world').disabled = false;
      this.setError(this.world.chunks.error ? `地形生成失败，请重试当前世界。${this.world.chunks.error}` : null);
      if (this.input.enabled && !this.releaseNotes.open) this.canvas.focus();
      this.resize();
      if (!document.hidden) this.loop.start();
    }, { signal: this.events.signal });
    this.presets = new PresetPanel(() => ({ seed: this.world.seed, world: this.worldSettings.read(), factorySpeed: this.driving.car.speedLimit === undefined }), preset => {
      if (!this.loadSeed(preset.seed, preset.world)) throw new Error('世界尚未就绪，请等待恢复后再应用预设。');
      this.driving.car.park(); this.driving.describeEquipment();
      this.settings.show();
    }, preset => {
      if (preset.factorySpeed) this.driving.car.setSpeedLimit();
      this.driving.describeTuning(); this.applyGraphics(); this.customGraphics(); this.syncAudioUI();
    }, clouds => { this.setClouds(clouds); this.applyGraphics(); this.customGraphics(); });
    if (!this.sharedMap && this.presets.restoreStartup(new URLSearchParams(location.search).has('seed') ? this.initialSeed : undefined)) this.settings.close();
    this.applyGraphics();
    if (this.sharedMap?.view) this.restoreView(this.sharedMap.view);
    this.loop.start();
  }

  private mapLink(view?: WorldView): string {
    const { seed, options, metro } = this.world;
    return worldLink(location.href, { seed, options, metroLayout: metro.line.layout }, view);
  }

  errorMetrics() {
    const { seed, options, chunks } = this.world, stats = chunks.stats;
    return {
      Seed: seed, Terrain: options.terrain, 'Road type': options.roadType, 'Active chunks': stats.active,
      'Pending / queued': `${stats.pending} / ${stats.queued}`, 'Generated chunks': stats.completed,
      'World link': this.mapLink(cameraView(this.world, this.camera)),
    };
  }

  private restoreView(view: WorldView): void {
    this.camera.position.set(view.x, view.y, view.z);
    this.camera.fov = view.fov;
    this.camera.updateProjectionMatrix();
    this.flight.reset(view.heading, view.pitch);
    this.flight.update(0, false);
    this.debug.show(false);
  }

  private syncWorldControls(): void {
    const { seed, season, options } = this.world;
    this.worldSettings.write(options);
    this.weather.setSeason(season);
    this.sky.sun.setTerrain(options.terrain);
    element<HTMLInputElement>('seed').value = seed;
    const trips = element<HTMLSelectElement>('world-seed-preset');
    if (WORLD_TRIPS.get(seed)?.terrain === options.terrain && element<HTMLSelectElement>('trip-seed-mode').value === 'preset') {
      trips.value = seed;
      trips.dispatchEvent(new Event('change'));
    }
    for (const id of ['weather-kind', 'season-kind']) element<HTMLSelectElement | HTMLFieldSetElement>(id).disabled = season.extraterrestrial;
    element<HTMLInputElement>('fog-density').disabled = options.terrain === 'moon';
    element<HTMLInputElement>('fog-visibility').disabled = season.extraterrestrial;
  }

  private loadSeed(seed: string, options: Readonly<WorldOptions> = this.world.options, metro = this.currentMetroSettings()): boolean {
    if (this.contextLost) return false;
    const room = this.multiplayer.world;
    if (room && !sameRoomWorld(room, { seed, options, metroLayout: metro.layout })) {
      const message = '联机房间使用固定地图，退出房间后可以更换地图。';
      element<HTMLInputElement>('seed').value = this.world.seed;
      element('settings-status').textContent = message;
      element('notice').textContent = message;
      return false;
    }
    this.aviation?.dispose(); this.resumeGround = undefined;
    this.flushGraphics();
    this.settings.close();
    try {
      const world = new World(this.scene, seed, options, metro);
      world.setSeason(this.world.season.kind);
      this.stopTravel();
      this.reflections.dispose();
      this.world.dispose();
      this.world = world;
      this.syncWorldControls();
      this.world.traffic.density = Number(element<HTMLInputElement>('traffic-density').value);
      this.world.traffic.limit = Number(element<HTMLInputElement>('traffic-limit').value);
      this.world.traffic.scenario = element<HTMLSelectElement>('traffic-scenario').value as keyof typeof trafficScenarios;
      this.world.traffic.configure(Object.fromEntries(Object.keys(trafficTuning).map(key => [key, Number(element<HTMLInputElement>(`traffic-${key}`).value)])));
      this.applyPerformance();
      this.garagePanel.apply();
      this.world.chunks.setViewRadius(this.viewRadius);
      this.clouds.setSeed(seed);
      this.world.chunks.setWireframe(this.wireframe);
      this.world.chunks.vegetation.enabled = element('vegetation-toggle').getAttribute('aria-pressed') === 'true';
      this.world.roadDebug.enabled = element('road-debug').getAttribute('aria-pressed') === 'true';
      this.world.furniture.enabled = element('lights-toggle').getAttribute('aria-pressed') === 'true';
      element('world-link-status').textContent = '';
      element('world-link-text').hidden = true;
      const elevation = absoluteElevation(options) ? ` · ${options.elevationMode === 'fixed' ? '固定往返' : '随机升降'} ${options.altitudeMin}–${options.altitudeMax} 米`
        : options.elevationMode === 'cycles' ? ` · 目标爬升 ${options.climbMin}–${options.climbMax} 米` : '';
      element('settings-status').textContent = `当前：${terrainNames[options.terrain]} · ${routeNames[options.routeStyle]} · 最大坡度 ${Math.round(options.maxGrade * 100)}% · ${roadNames[options.roadType]} · ${roadLayout(options)} · 单幅 ${options.roadWidth} 米${options.roadType === 'highway' ? ` · 最小半径 ${options.highwayRadius} 米` : ''}${elevation} · ${options.roadType === 'highway' ? `立交${options.interchanges ? '开启' : '关闭'}` : `岔路${options.junctions ? '开启' : '关闭'}`}`
        + `${options.mountainHeight === 'range' ? ` · 山脉 ${options.mountainMin}–${options.mountainMax} 米` : ''} · 山脉密集度 ${Math.round(options.mountainDensity * 100)}% · 植被 ${Math.round(options.vegetationDensity * 100)}%`;
      this.setError(null);
      runtimeLog.write('info', 'world', `World loaded: ${seed}; ${options.terrain}; ${options.roadType}.`);
      this.resetCamera();
      return true;
    } catch (error) {
      this.setError(`无法加载世界，请重试。${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  private setPaused(paused: boolean): void {
    this.paused = paused;
    this.hudTime = 0.15;
    this.input.clear();
    if (paused) this.audio.setActive(false);
    element('pause').setAttribute('aria-pressed', String(paused));
    element('pause').textContent = paused ? '继续探索' : '暂停探索';
  }

  private tuneRadio(channel: number, enable = true): void {
    this.audio.tune(channel);
    if (enable && !this.audio.enabled) this.audio.toggle();
    if (enable && !this.audio.musicVolume) {
      const volume = element<HTMLInputElement>('music-volume');
      volume.value = '30';
      volume.dispatchEvent(new Event('input', { bubbles: true }));
    }
    this.driving.systems.radioChannel = this.audio.station;
    element<HTMLSelectElement>('radio-station').value = String(this.audio.station);
    element<HTMLSelectElement>('music-style').value = this.audio.musicStyle;
    element<HTMLInputElement>('music-pace').value = String(Math.round(this.audio.musicPace * 100));
    element('music-pace-value').textContent = `${Math.round(this.audio.musicPace * 100)}%`;
    this.syncAudioUI();
  }

  private setTime(value: number): void {
    this.sky.sun.setTime(value / 100);
    element<HTMLInputElement>('daylight').value = String(value);
    element<HTMLSelectElement>('time-preset').value = [-100, 0, 70, 90, 150].includes(value) ? String(value) : 'custom';
    element('daylight-value').textContent = `${this.sky.sun.label} · ${this.sky.sun.clock}`;
    element('daylight').setAttribute('aria-valuetext', `${this.sky.sun.label}，${this.sky.sun.clock}`);
    element('sun-view').textContent = this.sky.sun.night > 0.5 ? '望向月亮' : '望向太阳';
  }

  private setClouds(enabled: boolean): void {
    const preset = graphicsPresets[element<HTMLSelectElement>('graphics-preset').value as keyof typeof graphicsPresets];
    if (preset && preset.clouds !== enabled) this.customGraphics();
    this.clouds.enabled = enabled;
    element('cloud-toggle').setAttribute('aria-pressed', String(enabled));
    element('cloud-help').textContent = enabled ? '前往穿云起点，按住 Space 上升，Shift 下降。' : '云层已关闭 · 保留远景雾与所选天气。';
  }

  private startingView(): void {
    this.world.resetCamera(this.camera);
    this.flight.reset(-this.camera.rotation.y, this.camera.rotation.x);
  }

  private resetCamera(): void {
    this.stopTravel();
    this.startingView();
    this.camera.fov = 65;
    this.camera.updateProjectionMatrix();
    for (const id of ['drive-toggle', 'walk-toggle', 'road-view', 'hairpin-view', 'bridge-view', 'junction-view', 'crossing-view',
      'tunnel-view', 'lights-view', 'service-view', 'pass-view', 'landmark-view', 'shared-bridge-view']) element<HTMLButtonElement>(id).disabled = true;
    this.setPaused(false);
    this.setClouds(this.clouds.enabled);
    this.canvas.focus();
  }

  private stopDriving(): void {
    this.cancelAccess();
    if (!this.driving.active) { this.driving.stop(); return; }
    this.driving.stop();
    this.flight.reset(-this.camera.rotation.y, this.camera.rotation.x);
  }

  private stopWalking(): void {
    this.cancelAccess();
    if (!this.walking.active) return;
    this.walking.stop();
    this.flight.reset(-this.camera.rotation.y, this.camera.rotation.x);
  }

  private stopTravel(): void {
    this.railTarget = undefined;
    this.resumeGround = undefined;
    this.stopMetro(false); this.cabinDialogs.close(); this.stopDriving(); this.stopWalking();
  }

  private currentMetroSettings(): MetroSettings {
    const { metro } = this.world;
    const layout = { ...metro.line.layout };
    if (!this.multiplayer.world) {
      delete layout.platformReserve;
      delete layout.bayLength;
    }
    return { layout, consist: metro.train.consist, model: metro.model,
      kind: metro.kind, freight: metro.freight, controls: metro.train.controls, npcTraffic: metro.npcTraffic, traffic: metro.trafficSettings, tuning: metro.train.tuning };
  }

  private applyMetroSettings(settings: MetroSettings): string | undefined {
    if (this.metro || this.contextLost || !this.input.enabled || this.world.searching) return '请回到车站后再调整地铁。';
    const subway = this.world.metro;
    const atRail = this.nearRailDeparture();
    const layoutChanged = !sameMetroLayout(serviceLayout(settings), subway.line.layout);
    if (layoutChanged) {
      if (this.multiplayer.world) return '轨道与站间距随联机房间同步。';
      const stationId = this.nearestMetroStation().id, lane = subway.train.mainLane;
      if (!this.loadSeed(this.world.seed, this.world.options, settings)) return '无法应用新的轨道设置。';
      if (atRail) {
        this.world.metro.train.lane = lane;
        this.placeAtRailDeparture(this.world.metro.line.stationAt(stationId));
      }
    } else subway.setService(settings.kind, settings.consist, settings.freight, settings.controls, settings.tuning);
    this.world.metro.configureTraffic(settings.npcTraffic, settings.traffic);
    this.world.metro.setModel(settings.model);
    if (atRail && !layoutChanged && (this.atAirportDeparture || this.railDeparture === 'yard' && !this.fitsRailYard())) {
      this.stopTravel();
      this.placeAtRailDeparture(this.world.metro.line.stationAt(this.railDepartureStation));
    }
    this.metroPreference = { ...settings, freight: this.world.metro.freight, layout: this.multiplayer.world ? this.metroPreference.layout : settings.layout };
    if (!saveMetroSettings(this.metroPreference)) return '本次配置已应用，浏览器当前无法保存。';
  }

  private syncMetroModel(): void {
    const { metro } = this.world, dock = element('metro-dock');
    const state = metro.kind === 'freight' ? 'freight' : metro.hasDetailedModel ? 'glb' : metro.modelLoading ? 'loading' : 'basic';
    const modelSelect = element<HTMLSelectElement>('metro-model');
    const kindSelect = element<HTMLSelectElement>('rail-kind');
    if (kindSelect.value !== metro.kind) kindSelect.value = metro.kind;
    setHidden(element('rail-freight-model-label'), metro.kind !== 'freight');
    setHidden(element('rail-platform-label'), !this.atAirportDeparture);
    const tracks = element<HTMLSelectElement>('rail-station-track'), station = this.railDeparture === 'station';
    const levels = station && !!metro.line.hallDepth;
    setHidden(element('rail-intro'), levels);
    setHidden(element('rail-levels'), !levels);
    const lanes = station ? metro.line.platformLanesAt(this.railDepartureStation) : metro.line.throughLanes;
    setHidden(element('rail-station-track-label'), (!station && this.railDeparture !== 'mainline') || lanes.length < 2);
    setText('rail-track-caption', station ? '车站站台' : '区间正线');
    const laneKey = lanes.join() + '/' + metro.line.platformLanes.join() + '/' + station;
    if (tracks.dataset.lanes !== laneKey) {
      tracks.dataset.lanes = laneKey;
      tracks.replaceChildren(...lanes.map((lane, i) => new Option(`${station ? metro.line.platformNumber(lane) : i + 1} · ${!station ? '直通线' : lane === 0 ? '入口侧站台'
        : lane === metro.line.trackCount - 1 ? '外侧站台' : '中间站台'}`, String(lane))));
    }
    const activeLane = station ? metro.train.mainLane : metro.line.throughLane(metro.train.mainLane);
    if (tracks.value !== String(activeLane) && lanes.includes(activeLane)) tracks.value = String(activeLane);
    const freight = element<HTMLSelectElement>('rail-freight-model'), model = metro.freight.model ?? 'atlas';
    const platform = element<HTMLSelectElement>('rail-platform'), lane = String(metro.train.route === 'airport' ? metro.train.lane : metro.train.airportLane);
    if (freight.value !== model) freight.value = model;
    if (platform.value !== lane) platform.value = lane;
    setDisabled('metro-model', metro.kind === 'freight');
    setHidden(modelSelect.parentElement, modelSelect.disabled);
    setHidden(element('metro-model-credit'), modelSelect.disabled);
    if (modelSelect.value !== metro.model) modelSelect.value = metro.model;
    const profile = METRO_MODELS[metro.model], locomotive = FREIGHT_MODELS[model];
    const description = metro.kind === 'freight' ? `${locomotive.name} · ${locomotive.power} kW · ${locomotive.force} kN · ${locomotive.mass} t`
      : `${profile.description} · ${metro.train.tuning.metroSpeeds[metro.model]} km/h`;
    setText('metro-model-details', description);
    if (dock.dataset.metroType !== metro.model) {
      dock.dataset.metroType = metro.model;
      const credit = element<HTMLAnchorElement>('metro-model-credit'), info = METRO_MODELS[metro.model];
      credit.href = info.source;
      credit.textContent = info.credit;
    }
    if (dock.dataset.metroModel !== state) {
      dock.dataset.metroModel = state;
      element('metro-model-status').textContent = state === 'loading' ? '正在载入车模…' : state === 'basic' ? '简化车模' : '';
    }
  }

  private nearestMetroStation(): MetroStation {
    const { train, line } = this.world.metro;
    return line.nearestStation(train.x);
  }

  private placeAtMetroStation(station: MetroStation, onPlatform = false): void {
    const subway = this.world.metro;
    this.placeAtRailPoint(onPlatform ? subway.platform(station, subway.train.mainLane) : subway.entrance(station));
  }

  private placeAtRailDeparture(station: MetroStation, selectedLane?: number, plaza = false): void {
    const { line, train, elevation } = this.world.metro;
    if (this.world.network.active.id !== 'root') this.world.network.reset();
    if (this.railDeparture === 'yard' && !this.fitsRailYard()) this.railDeparture = 'airport';
    this.railDepartureStation = station.id;
    const lane = selectedLane ?? train.mainLane;
    train.lane = this.atAirportDeparture ? selectedLane ?? train.airportLane
      : this.railDeparture === 'mainline' ? line.throughLane(lane)
      : this.railDeparture === 'station' && line.platformLanesAt(station.id).includes(lane) ? lane : 0;

    const departure = line.departure(this.railDeparture, station, 1, train.lane, train.length);
    this.world.metro.resetTraffic();
    train.resetAt(departure.x, departure.route);
    train.direction = departure.direction;
    if (plaza && this.railDeparture === 'station' && line.hallDepth) this.placeAtRailPoint(this.world.metro.taxiStand(station));
    else if (this.railDeparture === 'station') this.placeAtMetroStation(station);
    else this.placeAtRailPoint(railPose({ ...departure, x: departure.accessX, y: departure.y + elevation }));
  }

  private fitsRailYard(): boolean {
    const { line, train } = this.world.metro;
    return !line.geometry.mainOnly && train.length <= line.turnout - line.yardStart - 12;
  }

  private get atAirportDeparture(): boolean {
    return this.railDeparture === 'airport' || this.railDeparture === 'airportReturn';
  }

  private placeAtRailPoint(spawn: { x: number; y: number; z: number; heading: number }): void {
    this.resumeGround = undefined;
    this.camera.position.set(spawn.x - this.world.origin.x, spawn.y + 1.65, spawn.z - this.world.origin.z);
    this.flight.reset(spawn.heading, 0);
    this.setPaused(false);
    this.world.update(this.camera, false);
    if (!this.walking.start(spawn, true)) this.resumeGround = () => { this.walking.start(spawn, true); };
    this.input.clear();
    this.canvas.focus();
  }

  private teleportMetro(place?: RailDeparture, plaza = !place): void {
    if (this.aviation || this.aviationLoading || this.contextLost || !this.input.enabled || this.world.searching) return;
    this.flushGraphics(); this.settings.close(); this.releaseNotes.close(); this.stopTravel();
    element<HTMLDialogElement>('roadbook-dialog').close();
    element<HTMLDetailsElement>('metro-dock').open = true;
    this.railDeparture = place ?? (this.world.metro.line.hallDepth ? 'station' : this.railDeparture);
    this.placeAtRailDeparture(this.nearestMetroStation(), undefined, plaza);
  }

  private boardMetro(): void {
    if (this.metro || this.aviation || this.contextLost || this.aviationLoading || !this.input.enabled) return;
    if (this.world.metro.transit.riding || this.railTarget || !this.railDepartureReady() || !this.nearRailDeparture()) return;
    this.flushGraphics(); this.settings.close(); this.releaseNotes.close(); this.stopTravel();
    element<HTMLDialogElement>('roadbook-dialog').close();
    this.input.clear(); this.input.enabled = false; this.audio.setActive(false);
    if (document.pointerLockElement) document.exitPointerLock();
    element('app').inert = true;
    document.body.classList.add('metro-driving');
    this.world.metro.load();
    this.metroSceneryAnchor.x = -Infinity;
    this.metro = new MetroSession(this.world.metro, this.camera, this.world.origin, () => this.stopMetro(true), (controls, tuning) => {
      this.metroPreference = { ...this.metroPreference, controls, tuning };
      return saveMetroSettings(this.metroPreference);
    }, this.audio, element<HTMLFieldSetElement>('weather-kind'));
  }

  private nearRailDeparture(): boolean {
    const subway = this.world.metro, { train } = subway, { position } = this.camera, { origin } = this.world;
    const station = subway.train.station;
    if (this.railDeparture === 'station' && !station) return false;
    const point = subway.line.departure(this.railDeparture, subway.line.stationAt(this.railDepartureStation), 1, subway.train.lane, subway.train.length);
    const spawns = this.railDeparture === 'station' && station
      ? [subway.entrance(station), subway.platform(station, train.mainLane)]
      : [railPose({ ...point, x: point.accessX, y: point.y + subway.elevation })];
    return spawns.some(spawn => Math.abs(position.y - spawn.y - 1.65) < 3
      && Math.hypot(position.x + origin.x - spawn.x, position.z + origin.z - spawn.z) < 25);
  }

  private railDepartureReady(): boolean {
    const { position } = this.camera, { origin, chunks, roadReady } = this.world;
    return roadReady || chunks.readyAt(position.x + origin.x, position.z + origin.z).ready;
  }

  private syncRailMix(): void {
    const mix = { ...railMixDefaults, ...readRailMix() };
    this.railRunwayVolume = mix.runway;
    for (const channel of Object.keys(railMixDefaults) as (keyof typeof railMixDefaults)[]) {
      const value = Math.round(mix[channel] * 100);
      element<HTMLInputElement>('rail-' + channel).value = String(value);
      element('rail-' + channel + '-value').textContent = value + '%';
    }
  }

  private stopMetro(returnToStation: boolean): void {
    if (!this.metro) return;
    const onPlatform = returnToStation && this.metro.disembarked && !this.contextLost;
    this.world.metro.carInterior(undefined);
    this.metro.dispose(); this.metro = undefined;
    this.syncRailMix();
    document.body.classList.remove('metro-driving');
    element('app').inert = false;
    this.input.enabled = !this.contextLost;
    const { train, line, elevation } = this.world.metro;
    if (returnToStation && !this.contextLost && train.route === 'main' && train.x < (line.terminal.x + line.stationX(0)) / 2) {
      this.railDeparture = 'terminal';
      if (onPlatform) this.placeAtRailPoint(this.world.metro.platform(line.terminal));
      else this.placeAtRailDeparture(line.stationAt(0));
      return;
    }
    if (returnToStation && !this.contextLost && train.route === 'airport' && train.x - train.length / 2 < line.airportJoin(train.lane)) {
      this.railDeparture = 'airport';
      if (onPlatform) {
        const point = line.departure('airport', undefined, train.direction, train.lane, train.length);
        this.placeAtRailPoint(railPose({ ...point, x: point.accessX, y: elevation + point.y }));
      } else {
        this.placeAtRailDeparture(this.nearestMetroStation(), train.lane);
        this.world.metro.resetTraffic();
      }
      return;
    }
    const station = this.nearestMetroStation();
    this.railDepartureStation = station.id;
    this.railDeparture = 'station';
    if (!onPlatform) {
      const lanes = line.platformLanesAt(station.id);
      train.lane = lanes.includes(train.mainLane) ? train.mainLane : lanes.includes(train.serviceLane) ? train.serviceLane
        : lanes.find(lane => line.throughLane(lane) === line.throughLane(train.serviceLane)) ?? 0;
      train.resetAt(station.x, 'main');
      this.world.metro.resetTraffic();
    }
    if (returnToStation && !this.contextLost) this.placeAtMetroStation(station, onPlatform);
  }

  private updateEnvironment(dt: number, shelter: number, distance = this.viewRadius * CHUNK_SIZE, highAltitude = false, overview = false): void {
    const { furniture, pavementTextures, tunnelMesh, origin, serviceMesh } = this.world;
    const { roadLight, sun } = this.sky;
    const { chunks } = this.world, p = this.camera.position;
    const water = this.world.height.water;
    if (this.adaptive.targetFps) {
      if (!dt || this.aviation || this.aviationLoading || !this.world.roadReady || this.world.searching || !this.windowFocused)
        this.adaptive.suspend();
      else if (this.adaptive.frame(performance.now())) this.resize();
    }
    this.clouds.update(dt, this.camera, origin, this.weather.profile, shelter, distance, water?.level,
      this.metro ? shelter : this.world.tunnelCover, overview);
    chunks.waterfront.lights.value = roadLight;
    if (water) chunks.water.update(dt, sun, this.weather.profile.cover, this.weather.liquidRain, origin.x, origin.z, this.clouds, water.kind);
    if (highAltitude) return;
    chunks.vegetation.updateInsects(dt, p.x + origin.x, p.y, p.z + origin.z, origin.x, origin.z, roadLight, Math.max(shelter, this.weather.profile.rain));
    pavementTextures.updateWeather(this.weather.wetness, sun, this.weather.profile.cover);
    furniture.illuminate(this.camera, roadLight, tunnelMesh.lampPositions, origin.x, origin.z, serviceMesh.lampPositions);
    serviceMesh.windows.material.emissiveIntensity = roadLight * 0.35;
  }

  private renderScene(shelter: number, aerial = false): void {
    this.renderer.info.reset();
    const { chunks, height, origin } = this.world;
    // Both the reflected and main views use the same scene transforms.
    this.scene.updateMatrixWorld();
    this.world.airports.updateDetail(this.camera);
    this.reflections.render(this.renderer, this.scene, this.camera, chunks.water, height.water?.level, origin, aerial || shelter >= .95);
    this.clouds.render(this.renderer, this.scene, this.camera);
    this.weather.render(this.renderer, this.camera, this.clouds.target.depthTexture!);
    if (this.settings.open) this.settings.updatePreview(this.canvas);
  }

  private renderMetro(dt: number, session: MetroSession): void {
    const pose = session.update(dt);
    if (session.disembarked) { this.stopMetro(true); return; }
    const anchor = pose.observer;
    const cached = this.metroSceneryAnchor;
    const refreshScenery = !this.world.roadReady || Math.hypot(anchor.x - cached.x, anchor.z - cached.z) >= 64;
    this.world.update(this.camera, false, pose.viewer ? undefined : pose.heading, anchor, !refreshScenery);
    if (refreshScenery) {
      cached.x = anchor.x;
      cached.z = anchor.z;
    }
    const shelter = pose.sheltered ? 1 : 0;
    const elapsed = session.running ? dt : 0;
    this.world.signals.tick(elapsed);
    this.updateTraffic(elapsed, anchor);
    this.interior.update(this.world.metro.carInterior(pose.interiorCar, pose.cab), this.camera.position);
    this.weather.update(elapsed, this.camera, this.world.underOverpass ? 1 : shelter, this.world.origin);
    this.sky.update(this.camera, this.world.origin, this.weather.profile.sunlight, shelter, this.world.season, true);
    this.updateEnvironment(elapsed, shelter);
    this.world.metro.clock = this.sky.sun.clock;
    this.world.metro.updateWeather(elapsed, this.weather.liquidRain, this.sky.sun.night, this.weather.profile.far);
    this.world.modelLoads.pump();
    this.multiplayer.update(dt, this.world.origin, this.camera.position, null);
    this.renderScene(shelter);
    if (this.debug.visible) this.updateDebug(!session.running);
  }

  private updateTraffic(dt: number, anchor: { x: number; y: number; z: number }): void {
    const { fleet } = this.world.parkedVehicles;
    const obstacles = this.world.traffic.density ? fleet.entries.filter(e => (e.slot < 0 || !e.id.startsWith('garage:'))
      && Math.hypot(e.x - anchor.x, e.z - anchor.z) < 1500).map(e => fleet.vehicle(e)) : [];
    if (this.driving.active || this.driving.parked) obstacles.push(this.driving.car);
    this.world.traffic.wet = this.weather.wetness;
    this.world.traffic.update(dt, this.world.network.routes, anchor, obstacles, this.walking.active ? this.walking.person : undefined);
    this.world.trafficVehicles.update(this.world.origin, Math.max(this.sky.sun.night, this.world.shelter,
      this.weather.profile.far < 500 ? 1 : 0), anchor, this.weather.fogLightsNeeded);
  }

  private teleportAirport(): void {
    if (this.aviation || this.aviationLoading || this.contextLost || !this.input.enabled) return;
    this.flushGraphics(); this.settings.close(); this.stopTravel(); this.releaseNotes.close();
    element<HTMLDialogElement>('roadbook-dialog').close();
    const spawn = airportSpawn(this.world.airports.sites[0]);
    this.camera.position.set(spawn.x - this.world.origin.x, spawn.y + 1.7, spawn.z - this.world.origin.z);
    this.flight.reset(spawn.heading, 0);
    this.setPaused(false); this.world.update(this.camera, false);
    this.resumeGround = () => { this.walking.start(spawn); };
    this.input.clear(); this.canvas.focus();
  }

  private async openAircraft(departure: { aircraft: string; airport: string; apron: boolean }): Promise<void> {
    if (this.aviation || this.aviationLoading || this.contextLost || !this.input.enabled) return;
    this.aviationLoading = true;
    const world = this.world;
    const button = element<HTMLButtonElement>('aircraft-toggle');
    button.disabled = true; button.setAttribute('aria-busy', 'true');
    try {
      const { createAviationSession } = await import('../aviation/AviationSession');
      if (this.events.signal.aborted || this.contextLost || !this.input.enabled ||
          this.world !== world || world.airports.aircraftId !== departure.aircraft) return;
      this.flushGraphics(); this.settings.close(); this.cabinDialogs.close(); element<HTMLDialogElement>('roadbook-dialog').close(); this.releaseNotes.close();
      const position = this.camera.position.clone(); position.x += this.world.origin.x; position.z += this.world.origin.z;
      const rotation = this.camera.quaternion.clone(), paused = this.paused, driving = this.driving.active;
      const groundCloudSteps = this.clouds.material.uniforms.cloudSteps.value;
      const walking = this.walking.active ? { ...this.walking.person } : undefined;
      this.cancelAccess();
      if (driving) this.driving.stop(true);
      this.walking.stop(); this.input.clear(); this.input.enabled = false; this.audio.setActive(false);
      if (document.pointerLockElement) document.exitPointerLock();
      element('app').inert = true; this.loop.setFrameLimit(0);
      this.world.airports.groundAircraftVisible = false;
      const restore = () => {
        this.aviation = undefined; element('app').inert = false; this.input.enabled = !this.contextLost; this.input.clear();
        this.world.airports.groundAircraftVisible = true;
        this.clouds.material.uniforms.cloudSteps.value = groundCloudSteps;
        this.camera.position.copy(position); this.camera.position.x -= this.world.origin.x; this.camera.position.z -= this.world.origin.z;
        this.camera.quaternion.copy(rotation); this.flight.reset(-this.camera.rotation.y, this.camera.rotation.x);
        this.setPaused(paused); this.loop.setFrameLimit(this.graphicsSetting('frame-limit')); this.resize();
        if (!this.contextLost) this.world.update(this.camera, false);
        this.resumeGround = driving ? () => { this.driving.start(true); } : walking ? () => { this.walking.start(walking); } : undefined;
        for (const [name, field] of audioChannels.slice(0, 3)) {
          const input = element<HTMLInputElement>(`${name}-volume`); input.value = String(Math.round(this.audio[field] * 100));
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        this.syncAudioUI(); this.canvas.focus();
      };
      try {
        this.aviation = createAviationSession({ scene: this.scene, camera: this.camera, renderer: this.renderer, world: this.world, audio: this.audio, departure, multiplayer: this.multiplayer,
          film: this.clouds.effects.film,
          resize: (width, height) => this.clouds.resize(width, height),
          render: (dt, running, distance, overview, cloudSteps, highAltitude) => {
            this.clouds.material.uniforms.cloudSteps.value = cloudSteps;
            this.interior.update(undefined, this.camera.position);
            this.weather.update(running ? dt : 0, this.camera, this.world.weatherShelter, this.world.origin);
            this.sky.update(this.camera, this.world.origin, this.weather.profile.sunlight, this.world.shelter, this.world.season);
            this.updateEnvironment(running ? dt : 0, this.world.shelter, distance, highAltitude, overview);
            if (overview) {
              const uniforms = this.clouds.material.uniforms;
              uniforms.cloudsEnabled.value = false; uniforms.immersion.value = uniforms.mistStrength.value = 0;
              uniforms.shoreMist.value.y = 0;
              this.world.chunks.water.uniforms.cloudCover.value = -1;
              uniforms.fogRange.value.set(distance * .5, distance);
            }
            if (!highAltitude) this.world.modelLoads.pump();
            this.renderScene(this.world.shelter, highAltitude || overview);
            if (this.debug.visible) this.updateDebug(!running);
          }, onExit: restore });
      } catch (error) { restore(); throw error; }
    } catch (error) {
      runtimeLog.write('error', 'aviation', error);
      element('notice').textContent = '飞机模式未能加载，请重试；详细原因见诊断日志。';
    } finally { this.aviationLoading = false; button.disabled = !element('error').hidden; button.removeAttribute('aria-busy'); }
  }

  private access?: { car: DrivingSystem['car']; sequence: VehicleAccess; compartment?: CabinLayout };

  private cancelAccess(): void { this.access?.sequence.cancel(); this.access = undefined; }

  private interactVehicle(): void {
    if (this.access && !this.access.sequence.closing) return;
    this.cancelAccess();
    if (this.driving.active) {
      if (!this.driving.exitLocation()) return;
      this.driving.car.equipment.locked = false;
      this.driving.car.park(); this.driving.autopilot.cancel();
      this.access = { car: this.driving.car, sequence: new VehicleAccess(this.driving.operations, false,
        this.driving.cabinWalk.layout?.entry === 'cargo' ? 'cargo' : 'doors') };
    } else if (this.walking.active) {
      const entry = this.driving.nearbyVehicle(this.walking.person);
      if (entry ? this.driving.prepareBoarding(entry) : this.driving.canBoard(this.walking.person))
        this.access = { car: this.driving.car, sequence: new VehicleAccess(this.driving.operations, true) };
    }
    if (this.access) this.input.clear();
  }

  private enterCargo(): void {
    if (this.access || !this.walking.active) return;
    const compartment = this.driving.nearbyCargo(this.walking.person);
    if (!compartment) return;
    this.access = { car: this.driving.car, sequence: new VehicleAccess(this.driving.operations, true, 'cargo'), compartment };
    this.input.clear();
  }

  private setError(message: string | null): void {
    if (message) runtimeLog.write('error', 'world', message);
    const panel = element('error');
    panel.hidden = message === null;
    element('error-message').textContent = message ?? '';
    this.input.enabled = message === null;
    this.input.clear();
    this.canvas.inert = element('explorer').inert = message !== null;
    this.multiplayer.screenAvailable(message === null);
    element<HTMLButtonElement>('metro-toggle').disabled = message !== null;
    element<HTMLButtonElement>('aircraft-toggle').disabled = message !== null || this.aviationLoading;
    if (message) { this.settings.close(); this.cabinDialogs.close(); }
    element<HTMLButtonElement>('controls-toggle').disabled = message !== null;
    element<HTMLButtonElement>('drive-toggle').disabled = message !== null || (!this.driving.active && !this.world.roadReady);
    element<HTMLButtonElement>('walk-toggle').disabled = message !== null || (!this.walking.active && !this.world.roadReady);
    if (message !== null) {
      if (document.pointerLockElement === this.canvas) document.exitPointerLock();
      if (!this.releaseNotes.open) panel.focus();
    }
  }

  private configureResolution(): void {
    const target = this.adaptive.targetFps, floor = this.adaptive.minimum, scale = this.graphicsSetting('render-scale');
    const requested = this.graphicsSetting('adaptive-target');
    const changed = this.adaptive.configure(requested, this.graphicsSetting('adaptive-floor'), this.graphicsSetting('frame-limit'));
    const status = element('adaptive-status');
    const note = requested && this.adaptive.minimum === 1 ? '下限为 100%，渲染比例已锁定。降低下限可自动调节。'
      : requested > this.adaptive.targetFps ? `受帧率上限限制，实际目标为 ${this.adaptive.targetFps} FPS` : '';
    if (sourceText(status) !== note) { status.textContent = note; status.hidden = !note; }
    const resize = changed || this.renderScale !== scale;
    this.renderScale = scale;
    if (resize) this.resize();
    else if (target !== this.adaptive.targetFps || floor !== this.adaptive.minimum) this.updateResolutionStatus();
  }

  private updateResolutionStatus(): void {
    const scale = this.renderScale * this.adaptive.factor;
    const target = this.adaptive.targetFps;
    element('graphics-status').textContent = `3D 画面 ${this.canvas.width} × ${this.canvas.height} · ${Math.round(scale * 100)}%`
      + (target ? ` · 自适应目标帧率 ${target} FPS` : '')
      + (this.renderer.getPixelRatio() + .001 < Math.min(window.devicePixelRatio, 1.5) * scale ? ' · 已按显卡尺寸上限缩减' : '');
    const range = element('adaptive-range');
    range.hidden = !target;
    if (!target) return;
    const size = (id: string, value: number) => {
      const ratio = renderPixelRatio(innerWidth, innerHeight, devicePixelRatio, value, this.drawingLimit);
      element(id).textContent = `${Math.round(value * 10000) / 100}% · ${Math.floor(innerWidth * ratio)} × ${Math.floor(innerHeight * ratio)}`;
      return ratio;
    };
    const max = size('adaptive-max-size', this.renderScale);
    const min = size('adaptive-min-size', this.renderScale * this.adaptive.minimum);
    range.style.setProperty('--floor', `${min / max * 100}%`);
  }

  private readonly resize = (): void => {
    if (this.contextLost || this.aviation) return;
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    const reset = !Number.isFinite(this.drawingLimit);
    if (reset) {
      const gl = this.renderer.getContext(), viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
      this.drawingLimit = Math.min(this.renderer.capabilities.maxTextureSize, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number, ...viewport);
    }
    const ratio = renderPixelRatio(window.innerWidth, window.innerHeight, window.devicePixelRatio, this.renderScale * this.adaptive.factor, this.drawingLimit);
    const size = this.renderer.getSize(new Vector2());
    if (reset || size.x !== innerWidth || size.y !== innerHeight || this.renderer.getPixelRatio() !== ratio) {
      this.renderer.setDrawingBufferSize(innerWidth, innerHeight, ratio);
      this.clouds.resize(this.canvas.width, this.canvas.height);
    }
    this.updateResolutionStatus();
  };

  private customGraphics(): void { element<HTMLSelectElement>('graphics-preset').value = 'custom'; }

  private syncAudioUI(): void {
    if (this.audioTestPending && !this.audio.testing) {
      this.audioTestPending = false;
      element('audio-test-status').textContent = this.audio.error || '声音测试已结束或中断。若未听到三段提示音，请检查系统输出设备与浏览器站点静音，或点击强制开启声音。';
    }
    if (this.audioPreviewPending && !this.audio.previewing) {
      this.audioPreviewPending = false;
      element('audio-preview-status').textContent = this.audio.error || '试听已结束 · 可调整混音参数后再次试听。';
    }
    const button = element('audio-toggle'), label = this.audio.error ? '重试开启声音' : this.audio.enabled ? '静音' : '开启声音';
    if (button.getAttribute('aria-pressed') !== String(this.audio.enabled)) button.setAttribute('aria-pressed', String(this.audio.enabled));
    if (sourceText(button) !== label) button.textContent = label;
    const status = this.audio.error || (this.audio.testing ? '正在测试输出声道' : !this.audio.enabled ? '声音未开启'
      : this.audio.masterVolume <= 0 ? '总音量为零' : this.audio.sfxVolume <= 0 && !this.audio.musicMixed ? '音效与音乐均已静音'
        : this.paused || this.releaseNotes.open || this.cabinDialogs.open ? '游戏已暂停 · 解除暂停后恢复声音' : document.hidden || !this.windowFocused || !document.hasFocus() ? '窗口未激活 · 返回游戏后恢复声音'
          : this.audio.awaitingActivation ? '声音设置已保留 · 点击页面或按键后开启声音'
            : this.audio.state === 'running' ? '声音已开启' : this.audio.state === 'suspended' ? '声音已暂停或等待浏览器授权 · 可点击强制开启声音' : `音频状态：${this.audio.state}`);
    if (sourceText(element('audio-status')) !== status) element('audio-status').textContent = status;
  }

  private refreshAudioFocus(): void {
    this.windowFocused = document.hasFocus();
    this.audio.setActive(!this.paused && !this.releaseNotes.open && !this.cabinDialogs.open && this.input.enabled && !document.hidden && this.windowFocused);
  }

  private graphicsSetting(id: string): number { return graphicsValue(id, Number(element<HTMLInputElement>(id).value)); }

  private syncGraphicsLabel(id: string): void {
    const node = element<HTMLInputElement>(id), label = graphicsLabel(id, Number(node.value));
    const output = element(`${id}-value`);
    if (sourceText(output) !== label) {
      output.textContent = label;
      node.setAttribute('aria-valuetext', label);
    } else if (!node.hasAttribute('aria-valuetext')) node.setAttribute('aria-valuetext', label);
  }

  private flushGraphics(): void {
    clearTimeout(this.graphicsTimer); this.graphicsTimer = undefined;
    const pending = this.graphicsPending;
    this.graphicsPending = undefined;
    if (pending === 'resources') this.applyGraphics();
    else if (pending === 'performance') this.applyPerformance();
    else if (pending === 'visual') this.applyVisuals();
  }

  private applyVisuals(): void {
    this.configureResolution();
    const visual = Object.fromEntries(visualControls.map(id => [id, this.graphicsSetting(id)])) as VisualSettings;
    this.renderer.toneMappingExposure = visual['film-exposure'] / 100;
    this.clouds.effects.configure(visual);
    this.sky.configureLighting(visual['environment-reflections'] / 100, visual['shadow-softness'] / 10);
    this.weather.configureParticles(visual['weather-particles'] / 100, visual['air-particles'] / 100);
    this.reflections.configure(visual['water-reflections'], visual['reflection-interval']);
    setSurfaceDetail(visual['surface-detail'] / 100);
  }

  private applyPerformance(): void {
    this.applyVisuals();
    const value = (id: string) => this.graphicsSetting(id);
    this.world.pavementTextures.configure(value('road-texture'), this.renderer.capabilities.getMaxAnisotropy(), value('road-relief'), value('road-filtering'));
    this.world.modelLoads.budget = value('model-load-budget');
    this.world.trafficVehicles.preloadDistance = this.world.parkedVehicles.preloadDistance = value('model-preload-distance');
    this.world.chunks.uploadBudget = value('terrain-upload-budget');
    this.world.chunks.uploadLimit = value('terrain-upload-limit');
    this.world.chunks.setPreload(value('terrain-preload'));
    this.world.detailLevel = value('map-detail');
    this.world.detailDistance = value('detail-distance') / 100;
    this.world.chunks.vegetation.setDetailLevel(value('map-detail'));
    this.world.chunks.vegetation.configure({ distance: value('vegetation-lod'), density: value('distant-trees'), shadows: value('vegetation-shadows'), budget: value('vegetation-budget'),
      trees: value('tree-density') / 100, ground: value('ground-density') / 100, flowers: value('flower-density') / 100, rocks: value('rock-density') / 100 });
    this.world.trafficVehicles.detailDistance = this.world.parkedVehicles.detailDistance = value('vehicle-detail-distance');
    this.world.parkedVehicles.detailLimit = value('parked-detail-limit');
    this.world.metro.setTrainDetail(value('train-detail') === 1);
    this.world.garageCache = value('garage-cache');
  }

  private applyGraphics(): void {
    clearTimeout(this.graphicsTimer); this.graphicsTimer = undefined; this.graphicsPending = undefined;
    for (const id of [...graphicsControls, 'frame-limit']) this.syncGraphicsLabel(id);
    this.loop.setFrameLimit(this.graphicsSetting('frame-limit'));
    this.applyPerformance();
    const size = Math.min(this.graphicsSetting('shadow-quality'), this.renderer.capabilities.maxTextureSize);
    this.sky.setShadowSize(size);
    this.renderer.shadowMap.enabled = size > 0;
    element('shadows').setAttribute('aria-pressed', String(size > 0));
    const antialias = this.graphicsSetting('antialiasing'), samples = antialias > 1 ? Math.min(antialias, this.renderer.capabilities.maxSamples) : 0;
    this.clouds.material.uniforms.antialias.value = antialias > 0;
    this.clouds.material.uniforms.cloudSteps.value = this.graphicsSetting('cloud-quality');
    if (this.clouds.target.samples !== samples) { this.clouds.target.dispose(); this.clouds.target.samples = samples; }
    this.viewRadius = this.graphicsSetting('view-distance');
    this.world.chunks.setViewRadius(this.viewRadius);
    this.camera.far = Math.max(7000, this.viewRadius * CHUNK_SIZE * 2);
    this.camera.updateProjectionMatrix();
  }

  private update(dt: number): void {
    if (this.aviation || this.metro) {
      if (this.aviation) this.aviation.update(dt);
      else this.renderMetro(dt, this.metro!);
      return;
    }
    if (this.railTarget && this.input.enabled && !this.settings.open && !this.world.searching) {
      if (!this.nearRailDeparture()) this.railTarget = undefined;
      else if (this.railTarget.prepare(performance.now() + 4)) {
        const target = this.railTarget.station;
        this.stopTravel();
        this.railDeparture = 'station';
        this.placeAtRailDeparture(target);
      }
    }
    const hub = this.world.airports.sites[0], eye = this.camera.position;
    setHidden(element('terminal-down'), !this.input.enabled || !this.walking.active ||
      Math.hypot(eye.x + this.world.origin.x - hub.worldX - lift.x, eye.z + this.world.origin.z - hub.worldZ - lift.z, eye.y - hub.elevation - 2) > 9);
    const station = this.world.metro.train.station;
    const dock = element('metro-dock');
    const nearDeparture = this.input.enabled && !this.world.searching && !this.world.metro.transit.riding && this.nearRailDeparture();
    setHidden(dock, !nearDeparture);
    if (nearDeparture) {
      this.syncMetroModel();
      setText('rail-jump-submit', this.railTarget ? '取消定位' : '前往车站');
      setDisabled('metro-board', !!this.railTarget || !this.railDepartureReady());
      const stationSelect = element<HTMLSelectElement>('metro-departure');
      setHidden(element('terminal-up'), this.railDeparture !== 'terminal');
      setHidden(stationSelect.parentElement, this.railDeparture === 'terminal');
      const id = station && station.id >= 0 ? station.id : this.railDepartureStation;
      const start = Math.max(0, id - 2);
      const worldKey = `${this.world.seed}:${start}`;
      if (stationSelect.dataset.range !== worldKey) {
        stationSelect.dataset.range = worldKey;
        stationSelect.replaceChildren(...Array.from({ length: 5 }, (_, offset) => {
          const stop = this.world.metro.line.stationAt(start + offset);
          return new Option(`${stop.name}站`, String(stop.id));
        }));
      }
      if (stationSelect.value !== String(id)) stationSelect.value = String(id);
      setDisabled('metro-departure', this.railDeparture !== 'station');
      const departure = element<HTMLSelectElement>('rail-departure');
      const yard = departure.querySelector<HTMLOptionElement>('option[value=yard]');
      const yardDisabled = !this.fitsRailYard();
      if (yard && yard.disabled !== yardDisabled) yard.disabled = yardDisabled;
      if (departure.value !== this.railDeparture) departure.value = this.railDeparture;
    }
    this.airportDock.update(this.camera.position.x + this.world.origin.x, this.camera.position.y, this.camera.position.z + this.world.origin.z,
      this.world.roadReady && !this.world.searching && this.input.enabled && !this.aviationLoading, this.driving.active);
    if (this.resumeGround && !this.settings.open && !this.world.searching && (this.world.roadReady || nearDeparture && this.railDepartureReady())) {
      const resume = this.resumeGround; this.resumeGround = undefined; resume();
    }
    if (this.world.chunks.error && element('error').hidden) this.setError(`地形生成失败，请重试当前世界。${this.world.chunks.error}`);
    const silent = this.paused || this.releaseNotes.open || this.cabinDialogs.open || this.multiplayer.open || this.metroEditor.open || !this.input.enabled;
    const frozen = silent || this.settings.open;
    this.trafficControls.syncWorld();
    this.world.signals.tick(!frozen && document.hasFocus() && document.activeElement === this.canvas && this.world.roadReady ? dt : 0);
    if (this.access) {
      const { car, sequence } = this.access, walking = sequence.entering !== sequence.closing;
      if (car !== this.driving.car || sequence.operations !== this.driving.operations
        || (walking ? !this.walking.active || !this.driving.parked : !this.driving.active)) this.cancelAccess();
    }
    let railTraffic = false;
    if (this.driving.active) this.driving.update(dt, frozen, this.weather.wetness);
    else if (this.walking.active) railTraffic = this.walking.update(dt, frozen || !!this.access && !this.access.sequence.closing);
    else this.flight.update(dt, frozen);
    if (!frozen && !railTraffic) {
      const { x, y, z } = this.camera.position, { origin } = this.world;
      this.world.metro.stepBridgeTraffic({ x: x + origin.x, y, z: z + origin.z }, dt);
    }
    this.world.update(this.camera, !frozen, this.driving.active ? this.driving.car.heading + (this.driving.car.speed < -0.1 ? Math.PI : 0)
      : this.walking.active ? this.walking.person.heading : undefined, this.driving.active ? this.driving.car : this.walking.active ? this.walking.person : undefined);
    if (this.world.serviceView) {
      this.stopTravel();
      this.flight.reset(this.world.serviceView.heading, this.world.serviceView.pitch);
      this.world.serviceView = undefined;
      this.input.clear();
      this.flight.update(0, false);
    }
    this.weather.update(frozen ? 0 : dt, this.camera, this.world.weatherShelter, this.world.origin);
    this.world.metro.clock = this.sky.sun.clock;
    this.world.metro.updateWeather(frozen ? 0 : dt, this.weather.liquidRain, this.sky.sun.night, this.weather.profile.far, false);
    this.audio.setActive(!silent && !document.hidden && this.windowFocused && document.hasFocus());
    this.driving.systems.radioPlaying = this.audio.musicPlaying;
    this.driving.sync(Math.max(this.sky.sun.night, this.world.shelter * 0.8, this.weather.profile.rain * 0.35,
      Math.max(0, 1 - this.weather.profile.far / 800) * 0.6), this.weather.liquidRain,
      frozen || this.access && (!document.hasFocus() || document.activeElement !== this.canvas || !this.world.roadReady) ? 0 : dt, this.weather.fogLightsNeeded);
    this.walking.sync();
    if (this.access && !frozen && this.world.roadReady && !this.world.searching && document.hasFocus() && document.activeElement === this.canvas) {
      const sequence = this.access.sequence, step = sequence.step();
      if (step === 'complete') this.access = undefined;
      else if (step === 'transfer') {
        if (sequence.entering) {
          const { x, y, z, heading } = this.walking.person;
          this.walking.stop();
          if (this.driving.start(true)) {
            if (this.access.compartment) this.driving.enterCargo(this.access.compartment);
            sequence.close();
          }
          else { this.walking.start({ x, y, z, heading }); this.cancelAccess(); }
        } else {
          const point = this.driving.exitLocation();
          if (point) {
            this.driving.stop(true);
            if (this.walking.start(point)) sequence.close();
            else { this.driving.start(true); this.cancelAccess(); }
          } else this.cancelAccess();
        }
      }
    }
    const focused = document.activeElement === this.canvas && document.hasFocus(), moving = focused && this.world.roadReady && !frozen;
    this.trafficControls.update(moving ? dt : 0, this.driving.car, this.driving.active && this.driving.cabin.driver && !this.driving.operations.accessing);
    const anchor = this.driving.active ? this.driving.car : this.walking.active ? this.walking.person
      : { x: this.camera.position.x + this.world.origin.x, y: this.camera.position.y, z: this.camera.position.z + this.world.origin.z };
    this.updateTraffic(moving ? dt : 0, anchor);
    this.world.modelLoads.pump();
    const cameraRight = this.camera.matrixWorld.elements;
    const right = { x: cameraRight[0], y: cameraRight[1], z: cameraRight[2] };
    const listener = { x: this.camera.position.x + this.world.origin.x, y: this.camera.position.y, z: this.camera.position.z + this.world.origin.z };
    this.world.collisionEffects.update(moving ? dt : 0, [this.driving.car, ...this.world.traffic.entries.map(entry => entry.car)],
      listener, this.world.origin, this.driving.car.gravity);
    const effects = this.audio.enabled && this.audio.sfxVolume > 0 && this.audio.masterVolume > 0;
    const trafficAudio = moving && effects;
    const metro = this.world.metro, railVolume = this.railRunwayVolume ?? this.audio.tireVolume;
    const railPass = railTraffic && this.walking.active && effects && railVolume && metro.trafficCount
      ? passingTrain(metro.train, metro.opposingTrains, metro.train.x, railListener(listener, right, metro.elevation, true), railVolume)
      : undefined;
    const shore = this.world.height.water && this.audio.enabled && this.audio.natureVolume > 0 && this.audio.sfxVolume > 0
      ? this.world.shoreAmbience(listener.x, listener.y, listener.z) : undefined;
    const trafficHorns = trafficAudio && this.audio.npcHornVolume > 0 ? this.world.traffic.horns(listener, right) : [];
    const runningParked = this.world.parkedVehicles.fleet.runningVehicles();
    this.world.parkedVehicles.fogLamps.update(runningParked.filter(({ car }) => Math.hypot(car.x - listener.x, car.z - listener.z) < 1600).map(({ car }) => car), this.world.origin, this.weather.fogLightsNeeded);
    const nearbyEngines = trafficAudio && this.audio.nearbyEngineVolume > 0 ? [...this.world.traffic.entries, ...runningParked,
      ...this.driving.parked && !this.driving.active ? [{ id: 'player:parked', car: this.driving.car }] : []]
      .flatMap(({ id, car }) => { const sound = engineSound(id, car, listener, right); return sound ? [sound] : []; }) : [];
    this.audio.update(dt, { powertrain: this.driving.car.powertrain, regeneration: this.driving.car.regenerating, fuelCut: this.driving.car.transmission.fuelCut,
      atmosphere: this.world.options.terrain === 'moon' ? 0 : this.world.options.terrain === 'mars' ? 0.15 : 1, driving: this.driving.active && moving, speed: this.driving.active && moving ? this.driving.car.speed : 0,
      throttle: moving && this.driving.cabin.driver && this.driving.crane.stowed && this.driving.operations.driveReady ? this.driving.car.transmission.load : 0,
      shifting: this.driving.car.transmission.shifting, impact: this.driving.car.impact, scrape: this.driving.car.scrape,
      nearbyImpact: moving ? this.world.collisionEffects.soundImpact : 0,
      surf: shore?.surf,
      mass: this.driving.car.profile.mass, motorcycle: this.driving.car.profile.shape === 'motorcycle',
      rain: this.weather.liquidRain * (this.world.underOverpass ? .35 : 1), shelter: this.world.shelter, cockpit: this.driving.active && this.driving.cameraRig.view === 'cockpit',
      signal: this.driving.active && (this.driving.systems.leftSignal || this.driving.systems.rightSignal), wiper: this.driving.active ? this.driving.systems.sweep : 0,
      rpm: this.driving.car.engineRpm, shifts: this.driving.car.transmission.shifts, ignition: this.driving.car.ignition,
      nearbyEngines, railPass,
      exposure: this.driving.cabinExposure, wet: this.driving.active && this.driving.sheltered ? 0 : this.weather.wetness, night: this.sky.sun.night,
      nature: !shore?.offshore && !['moon', 'mars', 'desert', 'dunes', 'badlands', 'volcanic'].includes(this.world.options.terrain) && this.world.season.kind !== 'winter',
      horn: this.driving.active && moving && this.input.down('KeyV'), vehicle: this.driving.car.kind, trafficHorns,
      fan: this.driving.systems.hasWindows ? this.driving.systems.fan : 0,
      washer: this.driving.systems.washerSpray, motor: this.driving.systems.equipmentMotor || this.driving.operations.moving,
      supercar: this.driving.car.kind === 'supercar', braking: this.driving.car.braking, operations: this.driving.operations.events,
      tireSlip: this.driving.car.tireSlip, rollingSpeed: this.driving.car.motionSpeed,
      groundedWheelFraction: this.driving.car.groundedWheelFraction, looseWheelFraction: this.driving.car.looseWheelFraction,
      service: this.world.services.reduce((level, site) => Math.max(level, ...site.ground.pads.map(pad => Math.max(0, 1 - Math.hypot(pad.x - this.camera.position.x - this.world.origin.x, pad.y - this.camera.position.y, pad.z - this.camera.position.z - this.world.origin.z) / 160))), 0),
      walkingSpeed: !moving ? 0 : this.driving.active && this.driving.cabin.standing && this.driving.cabinWalk.person.grounded
        ? this.driving.cabinWalk.person.speed : this.walking.active && this.walking.person.grounded ? this.walking.person.speed : 0 });
    this.sky.update(this.camera, this.world.origin, this.weather.profile.sunlight, this.world.shelter, this.world.season, this.driving.active || this.walking.active);
    this.interior.update(this.driving.interior, this.camera.position);
    this.updateEnvironment(frozen ? 0 : dt, this.world.shelter);
    if (this.multiplayer.world) {
      const { origin, roadReady, searching } = this.world;
      const car = this.driving.active ? this.driving.car : undefined;
      const person = this.walking.active ? this.walking.person : undefined;
      const { x, y, z } = this.camera.position;
      const pose: PlayerPose | null = !roadReady || searching ? null : car ? {
        kind: 'car', model: car.kind, x: car.x, y: car.y, z: car.z,
        heading: wrapAngle(car.heading), pitch: wrapAngle(car.pitch), roll: wrapAngle(car.roll),
        trailers: car.trailers.length ? car.trailers.map(t => ({
          heading: wrapAngle(t.heading), pitch: wrapAngle(t.pitch), roll: wrapAngle(t.roll),
        })) : undefined,
      } : {
        kind: 'foot', model: '',
        x: person?.x ?? x + origin.x, y: person?.y ?? y - 1.65, z: person?.z ?? z + origin.z,
        heading: wrapAngle(person?.heading ?? -this.camera.rotation.y), pitch: 0, roll: 0,
      };
      this.multiplayer.update(dt, origin, this.camera.position, pose);
    }
    this.renderScene(this.world.shelter);
    const { origin, chunks } = this.world;
    const x = this.camera.position.x + origin.x, z = this.camera.position.z + origin.z;
    const y = this.camera.position.y;
    this.hudTime += dt;
    if (this.hudTime >= 0.15) {
      const stats = chunks.stats;
      this.hudTime = 0;
      this.syncAudioUI();
      if (!this.driving.active) this.driving.describeEquipment();
      const nearby = this.walking.active ? this.driving.nearbyVehicle(this.walking.person) : undefined;
      const boardable = this.walking.active && (this.driving.canBoard(this.walking.person, true) || !!nearby);
      const cargo = this.walking.active ? this.driving.nearbyCargo(this.walking.person, true) : undefined;
      const locked = (nearby ? this.driving.entryVehicle(nearby) : this.driving.car).equipment.locked;
      const d = this.driving, c = d.car, ops = d.operations;
      this.shortcutDock.update({ mode: d.active ? d.cabin.standing ? 'interior' : d.cabin.selected.role : this.walking.active ? 'walking' : 'flight',
        paused: this.paused, modal: this.releaseNotes.open || this.settings.open || this.cabinDialogs.open || this.multiplayer.open || this.metroEditor.open,
        ready: this.world.roadReady && this.input.enabled && !this.world.searching, accessing: !!this.access || ops.accessing,
        stopped: c.motionSpeed <= 0.1, board: boardable && !locked, cargo: !!cargo && !c.equipment.locked,
        lock: d.active ? d.cabin.driver && !ops.moving && ops.doors < 0.001 && ops.cargo < 0.001 : boardable || !!cargo,
        leaveSeat: d.cabinWalk.layouts.some(l => l.entry === 'cabin'), sit: !!d.cabinWalk.nearestSeat(d.cabin), exit: d.nearInteriorExit,
        glass: d.systems.hasWindows, convertible: d.systems.convertible, ev: c.powertrain === 'ev', trailer: !!c.trailers.length,
        drinking: c.equipment.drinking, water: c.equipment.waterBottles > 0,
        driveReady: ops.driveReady && d.crane.stowed && !c.equipment.drinking, doors: !c.equipment.locked ? ops.label('doors') : '',
        tailgate: !c.equipment.locked ? ops.label('cargo') : '', auxiliary: ops.label('aux'), crane: c.kind === 'crane' });
      setHidden(element('boarding-help'), !boardable && !cargo && !this.access);
      setText('boarding-help', this.access ? this.access.sequence.closing ? '车门关闭中 · 请稍候'
        : `车门打开中 · 准备${this.access.sequence.entering ? '上' : '下'}车`
        : (cargo ? c.equipment.locked : locked) ? `车辆已锁 · ${this.input.bindings.label('VehicleLock')} 解锁`
          : cargo ? `${this.input.bindings.label('CabinWalk')} · 从尾门进入${cargo.label}`
          : `${this.input.bindings.label('KeyF')} · ${nearby ? `开门驾驶${vehicleProfiles[nearby.kind].name}` : '开门回到车辆'}`);
      const speeds = this.world.traffic.entries.map(e => e.car.speed * 3.6);
      setText('traffic-status', `附近 ${this.world.traffic.entries.length} 辆 / 目标 ${this.world.traffic.targetCount} 辆 · ${this.world.traffic.density ? trafficScenarios[this.world.traffic.scenario] : '交通已关闭'}`
        + (speeds.length ? ` · 当前 ${Math.round(Math.min(...speeds))}–${Math.round(Math.max(...speeds))} km/h` : ''));
      this.garagePanel.update();
      this.roadbook.update();
      if (!this.driving.active) setText('drive-toggle', boardable ? '回到车辆' : this.driving.parked ? '重新放置车辆' : '开始驾驶');
      const season = this.world.season, roadHeight = this.world.roadSample?.position.y ?? y;
      const snow = season.snow(roadHeight);
      const precipitation = this.weather.snowfall > 0.015 ? this.weather.liquidRain > 0.015 ? '雨夹雪' : '降雪' : this.weather.liquidRain > 0.015 ? '降雨' : '无降水';
      const vehicle = this.driving.active ? this.driving.car : undefined;
      const covered = vehicle ? this.driving.sheltered : this.world.weatherShelter > .9;
      const condition = this.world.garages.some(g => g.shelter(vehicle?.x ?? x, vehicle?.y ?? y, vehicle?.z ?? z)) ? '地下车库 · 干燥路面'
        : covered ? this.world.tunnelCover > .9 ? '隧道遮蔽' : '雨雪遮挡'
        : snow > 0.15 ? '积雪路面，减速慢行' : this.weather.wetness > 0.2 ? '路面湿滑' : '路面正常';
      setText('season-status', season.extraterrestrial ? `${terrainNames[season.terrain]} · 低重力 · 无雨雪，地球季节设置已保留` : `${seasonNames[season.kind]} · ${season.temperature(y).toFixed(1)} °C · ${precipitation} · ${condition}`);
      setText('drive-condition', season.extraterrestrial ? `${terrainNames[season.terrain]} · ${this.driving.car.gravity.toFixed(2)} m/s² · 制动距离增加` : `${seasonNames[season.kind]} · ${season.temperature(roadHeight).toFixed(0)} °C · ${condition}`);
      setAttribute(element('drive-condition'), 'data-snow', snow > 0.15 && !covered);
      setText('altitude', Math.round(y).toLocaleString());
      setText('position', `${Math.round(x)} / ${Math.round(z)}`);
      const notice = !this.input.enabled ? '探索已中止 · 请重试当前世界' : this.paused ? '已暂停 · 按 {PauseToggle} 继续' : !this.world.roadReady ? '路线生成中 · 请稍候'
        : stats.queued > 0 ? `山地生成中 · ${stats.active} / ${stats.target} 分块`
        : this.input.pointerLockFailed ? '鼠标锁定不可用 · 请拖动观察' : '拖动视角 · 双击锁定鼠标 · Esc 释放';
      setText('notice', this.input.bindings.format(notice));
      setDisabled('road-view', !this.world.roadReady || !this.world.roadSample);
      setDisabled('hairpin-view', !this.world.roadReady || !this.world.road.segments.some((segment) => segment.kind === 'hairpin'));
      setDisabled('bridge-view', !this.world.roadReady || !this.world.bridges.length);
      setDisabled('crossing-view', !this.world.roadReady || !this.world.crossings.length);
      setDisabled('tunnel-view', !this.world.roadReady || !this.world.tunnels.length);
      setDisabled('lights-view', !this.world.roadReady || !this.world.furniture.lampPositions.length);
      const searching = this.world.serviceSearchProgress;
      setDisabled('service-view', this.world.searching || !this.world.roadReady);
      setText('service-view', searching === null ? '下一服务区' : `定位中 · ${Math.round(searching * 100)}%`);
      const landmarkSearch = this.world.landmarkSearchProgress;
      setDisabled('shared-bridge-view', !this.world.metro.line.sharedBridge || this.world.searching || !this.world.roadReady);
      setDisabled('landmark-view', !this.world.options.landmarkBridges || !this.world.roadReady || this.world.searching && landmarkSearch === null);
      setText('landmark-view', landmarkSearch === null ? '下一座超级斜拉桥' : `取消大桥定位 · ${Math.round(landmarkSearch * 100)}%`);
      setText('landmark-status', this.world.viewStatus);
      const passSearch = this.world.passSearchProgress;
      setDisabled('pass-view', this.world.searching || !this.world.roadReady || this.world.options.terrain !== 'alpine' || this.world.network.active.id !== 'root');
      setText('pass-view', passSearch === null ? '下一垭口' : `定位中 · ${Math.round(passSearch * 100)}%`);
      setText('route-stage', this.world.routeStage);
      const junction = this.world.nextJunction;
      const signalRoad = crossroadsEnabled(this.world.options);
      const junctions = signalRoad || (this.world.options.roadType === 'highway' ? this.world.options.interchanges : this.world.options.junctions);
      const junctionSearch = this.world.junctionSearchProgress;
      setDisabled('junction-view', !this.world.roadReady || this.world.searching || !junctions);
      setText('junction-view', junctionSearch === null ? signalRoad ? '下一信号路口' : '下一匝道' : `定位中 · ${Math.round(junctionSearch * 100)}%`);
      const distance = this.world.roadSample?.distance ?? 0;
      const nextExit = junction?.interchange
        ? junction.interchange.ramps.find(r => r.from === 0 && junction.distance + r.entry.v > distance - 30)?.entry.v
        : undefined;
      const target = junction?.interchange ? junction.distance + (nextExit ?? 0)
        : junction?.ramps.find(r => r.sample.distance > distance - 30)?.sample.distance ?? junction?.distance ?? 0;
      const layout = junction?.kind === 'crossroads' ? '信号十字路口 · 四向连接'
        : junction?.interchange ? `${junction.exits.length === 1 ? '三向互通' : '四向互通'} · ${junction.ramps.length} 条匝道`
        : junction?.kind === 'stack' ? '多向立交 · 左转 / 右转' : '平面分流';
      setText('junction-status', junction ? `${layout} · ${Math.max(0, Math.round((target - distance) / 10) * 10)} m`
        : this.world.junctionStatus || (signalRoad ? `信号路口目标间隔 ${this.world.options.crossroadInterval / 1000} km · 不适合处跳过` : junctions ? `每 ${junctionInterval(this.world.options) / 1000} km 寻找互通 · 隧道内顺延` : '出口关闭 · 主线双向延伸'));
      setText('structure-help', !this.world.roadReady ? '路线生成中，结构视角稍后开放。'
        : `${this.world.tunnels.length ? '隧道入口：沿道路按 W 前进穿行。' : '当前路段没有隧道，可继续沿道路探索。'}路灯分段出现，入夜点亮。`);
      setDisabled('cloud-view', !this.world.roadReady);
      setText('cloud-region', this.clouds.enabled ? cloudNames[this.clouds.sample.region] : '云层关闭');
    }
    this.updateDebug(frozen, trafficHorns.length, nearbyEngines.length);
  }

  private get travelMode() {
    return this.aviation ? 'aviation' : this.metro ? 'rail' : this.driving.active ? 'driving' : this.walking.active ? 'walking' : 'flight';
  }

  private updateDebug(frozen: boolean, horns = 0, engines = 0) {
    this.debug.update(() => {
      const { chunks, origin } = this.world, p = this.camera.position;
      const x = p.x + origin.x, y = p.y, z = p.z + origin.z;
      const stats = chunks.stats;
      const ground = this.world.roadReady ? this.world.sampleGround(x, z) : undefined;
      return {
        Coordinates: `${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}`,
        'Local X / Z': `${this.camera.position.x.toFixed(1)} / ${this.camera.position.z.toFixed(1)}`,
        Chunk: `${Math.floor(x / CHUNK_SIZE)}, ${Math.floor(z / CHUNK_SIZE)}`,
        'Active chunks': stats.active, 'LOD 0 / 1 / 2': `${stats.high} / ${stats.medium} / ${stats.low}`,
        'View distance': `${(this.viewRadius * CHUNK_SIZE / 1000).toFixed(2)} km`, 'Target chunks': stats.target,
        'Mountain stage': this.world.routeStage, 'Mountain passes': this.world.passes.length,
        'Pooled meshes': stats.pooled, 'Allocated meshes': stats.allocated,
        'Pending / queued': `${stats.pending} / ${stats.queued}`, 'Generated chunks': stats.completed,
        'Prefetched chunks': stats.prefetched, 'Preloading chunks': stats.preloading,
        'Model loading jobs': this.world.modelLoads.pending,
        'Model loading budget': `${this.world.modelLoads.budget} ms`,
        'Road relief': this.world.pavementTextures.uniforms.pavementDetail.value,
        'Road filtering': this.world.pavementTextures.uniforms.pavementAsphalt.value.anisotropy,
        Triangles: this.renderer.info.render.triangles, 'Draw calls': this.renderer.info.render.calls,
        'GPU textures': this.renderer.info.memory.textures,
        'Render scale': `${Math.round(this.renderScale * 100)}%`, 'Frame limit': this.graphicsSetting('frame-limit'),
        'Adaptive target': this.adaptive.targetFps, 'Drawing buffer': `${this.canvas.width} × ${this.canvas.height}`,
        'Map detail': this.world.detailLevel,
        'Scene samples': this.clouds.target.samples,
        'ACES exposure': this.renderer.toneMappingExposure.toFixed(2),
        'Film grade': this.clouds.effects.uniforms.grade.value.x,
        'Water reflection': chunks.water.uniforms.planarStrength.value ? 'active' : 'sky',
        'AO / bloom': `${this.clouds.effects.uniforms.occlusion.value} / ${this.clouds.effects.uniforms.glow.value}`,
        'FXAA': this.clouds.material.uniforms.antialias.value ? 'on' : 'off', 'Cloud steps': this.clouds.material.uniforms.cloudSteps.value,
        'Valley crossings': this.world.crossings.map(site => site.kind).join(', ') || 'none',
        'Audio state': this.audio.state,
        'Engine RPM': String(Math.round(this.driving.car.engineRpm)),
        'Engine load': this.driving.car.transmission.load.toFixed(2), 'Gear shifting': String(this.driving.car.transmission.shifting),
        'Engine response': this.driving.car.transmission.response.toFixed(2), 'Impact speed': this.driving.car.impact.toFixed(2),
        'Ignition': this.driving.car.ignition,
        'NPC vehicles': this.world.traffic.entries.length,
        'NPC impacts': this.world.traffic.entries.filter(entry => entry.car.impact > 0.5).length,
        'Collision particles': this.world.collisionEffects.mesh.count,
        'NPC density': `${this.world.traffic.density}%`,
        'Traffic scenario': this.world.traffic.scenario,
        'Interchange ramps': this.world.network.junctions.reduce((count, j) => count + (j.interchange?.ramps.length ?? 0), 0),
        'Vegetation pending': this.world.chunks.vegetation.pending,
        'NPC limit': this.world.traffic.limit,
        'NPC target': this.world.traffic.targetCount,
        'Garage floor': this.world.garages.map(g => g.floor(x, y, z)).find(floor => floor !== undefined) ?? 'outside',
        'Garage position': `${this.world.garage.position.x}, ${this.world.garage.position.y.toFixed(2)}, ${this.world.garage.position.z}`,
        'Garage loading': this.world.garage.loading, 'Garage loaded floors': this.world.garageMesh.loadedFloors,
        'Garage light': `${Math.round(this.world.garage.light * 100)}%`,
        'Garage access': this.world.garage.ground.access.length,
        'Garage vehicles': this.world.parkedVehicles.fleet.entries.filter(e => e.id.startsWith('garage:main:')).length,
        'Service garages': this.world.garages.length - 1,
        'NPC motion': this.world.traffic.entries.map(e => `${e.id}:${e.distance.toFixed(1)}`).join(', '),
        'NPC horns nearby': horns,
        'Nearby engine voices': Math.min(6, engines),
        'NPC cruise range': `${this.world.traffic.tuning.minSpeed}–${this.world.traffic.tuning.maxSpeed} km/h`,
        'NPC lane changes': this.world.traffic.entries.filter(e => e.change).length,
        'Signal intersections': this.world.signals.junctions.length,
        'Signal time': this.world.signals.time.toFixed(2),
        'Traffic warnings': this.trafficControls.rules.count,
        'Transmission': `${this.driving.car.transmission.mode} / ${this.driving.car.transmission.gear}`,
        'Window opening': this.driving.systems.windowOpen.toFixed(2),
        'Roof opening': this.driving.systems.roofOpen.toFixed(2),
        'Washer fluid': this.driving.systems.washerFluid.toFixed(2),
        'Cabin exposure': this.driving.systems.cabinExposure.toFixed(2),
        'Cabin sealed': this.interior.uniforms.interiorActive.value ? 'yes' : 'no',
        'Vehicle locked': this.driving.car.equipment.locked ? 'yes' : 'no',
        'Reverse lights': this.driving.car.reversing ? 'on' : 'off',
        'Fridge temperature': this.driving.car.equipment.fridgeTemperature.toFixed(1),
        'Fridge cooling': this.driving.car.equipment.fridgeCooling ? 'on' : 'off',
        'Drinking water': this.driving.car.equipment.drinking ? 'drinking' : 'idle',
        'Water bottles': this.driving.car.equipment.waterBottles,
        'Water consumed': this.driving.car.equipment.waterDrunk,
        'Cabin seat': this.driving.cabin.selected.id,
        'Cabin displays': this.driving.displayStatus,
        'Cabin walking': this.driving.cabin.standing ? this.driving.cabinWalk.layout?.id ?? 'off' : 'off',
        'Interior position': [this.driving.cabinWalk.person.x, this.driving.cabinWalk.person.y, this.driving.cabinWalk.person.z].map(v => v.toFixed(2)).join(' / '),
        'Interior floor': this.driving.cabinWalk.floor,
        'Cabin floor': this.driving.cabin.selected.floor,
        'Vehicle operations': `${this.driving.operations.doors.toFixed(2)} / ${this.driving.operations.cargo.toFixed(2)} / ${this.driving.operations.aux.toFixed(2)}`,
        'Vehicle speed limit': `${(this.driving.car.maxSpeed * 3.6).toFixed(1)} km/h`,
        'Steering assist': this.driving.car.steeringAssist ? `${Math.round(this.driving.car.steeringAssistStrength * 100)}%` : 'off',
        'Drift angle': (this.driving.car.slipAngle * 180 / Math.PI).toFixed(1),
        'Drift enabled': this.driving.car.driftEnabled ? 'on' : 'off',
        'Turning radius': this.driving.car.turningRadius === undefined ? 'factory' : String(this.driving.car.turningRadius),
        'Lateral speed': this.driving.car.lateralSpeed.toFixed(2),
        'Tire slip': this.driving.car.tireSlip.toFixed(2),
        'Handbrake pressure': this.driving.car.handbrake.toFixed(2),
        'Road grip': `${Math.round(this.driving.car.gripScale * 100)}%`,
        'Cabin fan': String(this.driving.systems.fan),
        'Radio channel': String(this.audio.station),
        'Cabin lighting': `${this.driving.systems.ambientLight ? 'ambient' : 'off'} / ${this.driving.systems.cabinLight ? 'reading' : 'off'}`,
        'Seat adjustment': JSON.stringify(this.driving.cabin.adjustment),
        'Crane state': this.driving.crane.stowed ? 'stowed' : this.driving.crane.enabled ? 'active' : 'stowing',
        'Crane boom': `${this.driving.crane.yaw.toFixed(2)} / ${this.driving.crane.angle.toFixed(2)} / ${this.driving.crane.extension.toFixed(2)}`,
        'Light phase': this.sky.sun.label, 'Sun elevation': `${this.sky.sun.elevation.toFixed(1)}°`,
        Weather: weatherNames[this.weather.kind], 'World time': this.sky.sun.clock,
        Season: seasonNames[this.world.season.kind], 'Air temperature': `${this.world.season.temperature(y).toFixed(1)} °C`,
        'Seasonal snow': `${Math.round(this.world.season.snow(this.world.roadSample?.position.y ?? y) * 100)}%`,
        'Snow visible': this.weather.snow.visible ? 'yes' : 'no', 'Liquid rain': this.weather.liquidRain.toFixed(2),
        'Rain visible': this.weather.rain.visible ? 'yes' : 'no',
        'Road wetness': `${Math.round(this.weather.wetness * 100)}%`,
        Tunnels: this.world.tunnels.length, 'Tunnel shelter': `${Math.round(this.world.tunnelCover * 100)}%`, 'Weather shelter': `${Math.round(this.world.weatherShelter * 100)}%`,
        'Service areas': this.world.services.length,
        'Service facilities': this.world.services.map(s => s.facility ?? 'garden').join(', ') || '—',
        'Service merge lanes': this.world.services.filter(s => s.mergeEnd).length,
        'Arch bays': this.world.bridgeMesh.archBridges.bayCount, 'Arch ribs': this.world.bridgeMesh.archBridges.ribs.count,
        'Shared cable spans': this.world.bridgeMesh.cableBridges.sharedCount,
        'Bridge train (m)': this.world.metro.bridgeTrain?.x.toFixed(0) ?? '—',
        'Cable spans': this.world.bridgeMesh.cableBridges.spanCount, 'Bridgeheads': this.world.bridgeMesh.abutments.endCount,
        'Climb range': absoluteElevation(this.world.options) ? `${this.world.options.elevationMode} ${this.world.options.altitudeMin}–${this.world.options.altitudeMax} m`
          : this.world.options.elevationMode === 'cycles' ? `${this.world.options.climbMin}–${this.world.options.climbMax} m` : 'natural',
        'Mountain range': this.world.options.mountainHeight === 'range' ? `${this.world.options.mountainMin}–${this.world.options.mountainMax} m` : 'natural',
        'Mountain density': `${Math.round(this.world.options.mountainDensity * 100)}%`,
        'Vegetation density': `${Math.round(this.world.options.vegetationDensity * 100)}%`,
        'Elevated services': this.world.services.filter(site => site.ground.elevated).length,
        'Service mileage': this.world.services.map(site => `${(site.sample.distance / 1000).toFixed(2)} km`).join(', ') || '—',
        'Street lamps': this.world.furniture.lampPositions.length,
        'Active route': this.world.network.active.id, 'Loaded routes': this.world.network.routes.length,
        Junctions: this.world.network.junctions.length,
        'Local lights': this.world.furniture.localLights.filter(light => light.intensity > 0).length,
        'Terrain shadows': this.sky.light.castShadow ? 'on' : 'off',
        Powertrain: this.driving.car.powertrain, 'Surface gravity': this.driving.car.gravity, 'Trailer count': this.driving.car.trailers.length,
        Landscape: terrainNames[this.world.options.terrain],
        'Road layout': roadLayout(this.world.options),
        'Highway minimum radius': `${this.world.options.highwayRadius} m`,
        'Carriageway width': `${this.world.options.roadWidth} m`,
        'Route style': routeNames[this.world.options.routeStyle], 'Maximum grade': `${Math.round(this.world.options.maxGrade * 100)}%`, 'Route checkpoints': this.world.road.checkpointCount,
        'Water tiles': stats.water, 'Waterfront buildings': chunks.waterfront.count,
        'Roadside grass': chunks.vegetation.meadowCount, 'Wildflowers': chunks.vegetation.flowerCount,
        'Vegetation instances': chunks.vegetation.enabled ? chunks.vegetation.count : 0,
        'Tree canopies': chunks.vegetation.enabled ? chunks.vegetation.canopyCount : 0,
        'Distant canopies': chunks.vegetation.enabled ? chunks.vegetation.distantCount : 0,
        'Ground cover': chunks.vegetation.enabled ? chunks.vegetation.groundCount : 0,
        'Origin rebases': origin.count, 'Flight speed': `${this.flight.speed} m/s`, Seed: this.world.seed,
        'Travel mode': this.travelMode,
        'Walking speed': `${(this.walking.person.speed * 3.6).toFixed(1)} km/h`,
        'Walking grounded': this.walking.person.grounded ? 'yes' : 'no',
        'Walking position': `${this.walking.person.x.toFixed(2)}, ${this.walking.person.y.toFixed(2)}, ${this.walking.person.z.toFixed(2)}`,
        'Vehicle speed': `${(this.driving.car.speed * 3.6).toFixed(1)} km/h`,
        'Vehicle model': this.driving.car.profile.name,
        'Trailer angle': `${(this.driving.car.articulation * 180 / Math.PI).toFixed(1)}°`,
        'Vehicle position': `${this.driving.car.x.toFixed(2)}, ${this.driving.car.y.toFixed(2)}, ${this.driving.car.z.toFixed(2)}`,
        'Vehicle suspension': `${this.driving.car.suspension} · ${this.driving.car.wheels.map(wheel => (wheel.compression * 100).toFixed(1)).join(' / ')} cm`,
        'Suspension damping': `${Math.round(this.driving.car.damping * 100)}%`,
        'Vehicle lights': this.driving.systems.beam,
        'Fog lights': this.driving.systems.fogLights ? 'on' : 'off',
        'Sprinkler pump': this.driving.car.profile.body === 'sprinkler' && this.driving.operations.target.aux && this.driving.car.ignition === 'running' ? 'on' : 'off',
        'Road reflectors': this.world.furniture.reflectors.count,
        'Vehicle signal': this.driving.systems.signal,
        'Light power': `${Math.round(this.driving.systems.lightPower * 100)}%`, 'Light range': `${this.driving.systems.lightRange} m`,
        'Wiper sweep': this.driving.systems.sweep.toFixed(3),
        'Wiper rate': this.driving.systems.wiperRate.toFixed(1),
        'Glass water': `${Math.round(this.driving.glassWater * 100)}%`, 'Wiped water': `${Math.round(this.driving.sweptWater * 100)}%`,
        'Parked vehicle': this.driving.parked ? 'yes' : 'no',
        'Service vehicles': this.world.parkedVehicles.fleet.entries.filter(e => !e.id.startsWith('garage:')).length,
        'Parking batches': this.world.parkedVehicles.drawBatches,
        'Driving camera': this.driving.cameraRig.view,
        'Camera FOV': `${this.camera.fov}°`, 'Camera height': `${Math.round(this.driving.cameraRig.height * 100)} cm`,
        'Cloud region': this.clouds.enabled ? cloudNames[this.clouds.sample.region] : '关闭',
        'Cloud base / top': `${this.clouds.sample.base.toFixed(0)} / ${this.clouds.sample.top.toFixed(0)} m`,
        'Cloud density': `${((this.clouds.enabled ? this.clouds.sample.density : 0) * 100).toFixed(0)}%`,
        'Fog near / far': `${this.clouds.fog.near.toFixed(0)} / ${this.clouds.fog.far.toFixed(0)} m`,
        'Ground biome': ground?.water ? '水面' : ground ? biomeNames[ground.biome.kind] : '—',
        'Ground altitude': ground ? `${ground.height.toFixed(0)} m` : '—',
        'Ground slope': ground ? `${(Math.acos(ground.normalY) * 180 / Math.PI).toFixed(1)}°` : '—',
        'Snow cover': ground?.water ? '0%' : ground ? `${(Math.max(ground.biome.weights.snow, this.world.season.snow(ground.height)) * 100).toFixed(0)}%` : '—',
        'Snow line': ground ? `${ground.biome.snowLine.toFixed(0)} m` : '—',
        Temperature: ground ? `${this.world.season.temperature(ground.height).toFixed(1)} °C` : '—',
        Humidity: ground ? `${(ground.biome.humidity * 100).toFixed(0)}%` : '—',
        'Road segments': this.world.road.segments.length, 'Road ready': this.world.roadReady ? 'yes' : 'generating',
        'Terrain adherence': `${Math.round(this.world.options.terrainFollow * 100)}%`, 'Preferred bridge height': `${this.world.options.bridgeHeight} m`,
        'Hairpins': this.world.road.segments.filter((segment) => segment.kind === 'hairpin').length,
        'Bridges': this.world.bridges.length, 'Bridge piers': this.world.bridgeMesh.pierCount,
        'Tallest bridge': `${Math.max(0, ...this.world.bridges.map(bridge => bridge.depth)).toFixed(0)} m`,
        'Road distance': this.world.roadSample ? `${(this.world.roadSample.distance / 1000).toFixed(2)} km` : '—',
        'Road grade': this.world.roadSample ? `${(this.world.roadSample.grade * 100).toFixed(2)}%` : '—',
        'Road curvature': this.world.roadSample?.curvature.toFixed(5) ?? '—',
      };
    }, frozen);
  }

  dispose(): void {
    this.stopMetro(false);
    this.aviation?.dispose(); this.resumeGround = undefined;
    clearTimeout(this.graphicsTimer);
    this.garagePanel.dispose();
    this.airportDock.dispose();
    this.multiplayer.dispose();
    this.metroEditor.dispose();
    this.trafficControls.dispose();
    this.keyBindingPanel.dispose();
    this.presets.dispose(); this.worldSettings.dispose();
    this.cabinDialogs.dispose();
    this.roadbook.dispose();
    this.settings.dispose();
    this.audio.dispose();
    this.debug.dispose();
    this.loop.stop();
    this.events.abort();
    this.input.dispose();
    this.driving.dispose();
    this.walking.dispose();
    this.reflections.dispose();
    this.world.dispose();
    disposeSurfaceDetail();
    this.clouds.dispose();
    this.weather.dispose();
    this.sky.dispose();
    this.renderer.dispose();
  }
}
