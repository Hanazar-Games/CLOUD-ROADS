import { AudioEngine } from '../aviation/audio.js';
import type { AudioSystem } from '../audio/AudioSystem';
import { BRIDGE_MIN_LIFT, BRIDGE_SPAN } from './MetroLine';
import { railLocal } from './RailFrame';
import type { MetroPhysics } from './MetroPhysics';

const passengerMusic = { music: { root: 53, bpm: 96, mode: 'major', voice: 'triangle', rhythm: true } };
const electricFreightMusic = { music: { root: 50, bpm: 83, mode: 'minor', voice: 'sine', rhythm: true } };
const dieselFreightMusic = { music: { root: 45, bpm: 75, mode: 'minor', voice: 'triangle', rhythm: true } };
const hornChimes = {
  standard: [355, 482], vintage: [296, 394], express: [407, 544], airport: [372, 493],
  mountain: [312, 418], urban: [395, 519], rapid: [330, 463], coastal: [365, 465], intercity: [318, 421],
  steel: [272, 361], jade: [348, 454], vista: [388, 501], maglev: [438, 583],
  diesel: [165, 219, 275], electric: [238, 316, 407],
};
const storageKey = 'cloud-roads.rail-audio.v1';

export const railAudioChannels = [
  ['engine', '列车动力音量'], ['runway', '轮轨音量'], ['friction', '轮轨摩擦音量'], ['mechanical', '列车制动音量'],
  ['railDoor', '车门提示音量'], ['railHorn', '铁路鸣笛音量'], ['echo', '行车回声'], ['music', '铁路音乐音量'],
] as const;
export type RailAudioChannel = typeof railAudioChannels[number][0];
const clamp = (value: number) => Math.max(0, Math.min(1, value));

type Listener = { x: number; y: number; z: number; rightX: number; rightZ: number; free: boolean };
function direction(listener: Listener, point: { x: number; y: number; z: number }) {
  const x = point.x - listener.x, z = point.z - listener.z;
  const range = Math.hypot(x, point.y + 1.4 - listener.y, z);
  const pan = .88 * (x * listener.rightX + z * listener.rightZ) / Math.max(4, range);
  return { range, pan };
}

export const railMixDefaults = { echo: .64, friction: .8 };
type RailMix = Partial<Record<RailAudioChannel, number>>;
let unsavedMix: RailMix | undefined;

export function readRailMix(): RailMix {
  if (unsavedMix) return { ...unsavedMix };
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (value && typeof value === 'object') {
      const saved = value as Record<string, unknown>;
      const volumes: RailMix = {};
      for (const [channel] of railAudioChannels) {
        const level = saved[channel];
        if (typeof level === 'number' && Number.isFinite(level)) volumes[channel] = clamp(level);
      }
      return volumes;
    }
  } catch { /* Audio can start without persistent storage. */ }
  return {};
}

export function storeRailMix(mix: RailMix): void {
  try { localStorage.setItem(storageKey, JSON.stringify(mix)); unsavedMix = undefined; }
  catch { unsavedMix = { ...mix }; }
}

export function railListener(observer: { x: number; y: number; z: number }, right: { x: number; z: number }, elevation: number, free: boolean): Listener {
  return { ...railLocal(observer.x, observer.z), y: observer.y - elevation, rightX: -right.z, rightZ: right.x, free };
}

export function passingTrain(train: MetroPhysics, traffic: readonly MetroPhysics[], s: number, listener?: Listener, mix = 1) {
  const observer = listener ?? train.trackAt(s);
  const listenerSpeed = listener?.free ? 0 : train.speed;
  let other: MetroPhysics | undefined, range = 210, passPan = 0, offset = 0;
  for (const candidate of traffic) {
    if (!listenerSpeed && !candidate.speed) continue;
    if (candidate.x - candidate.length / 2 >= candidate.line.openStart &&
      Math.abs(observer.x - candidate.x) > candidate.length / 2 + range + 1) continue;
    const car = candidate.nearestCar(observer.x, observer.y, observer.z);
    const spatial = listener ? direction(listener, car.point) : undefined;
    const distance = spatial?.range ?? Math.hypot(car.point.x - observer.x, car.point.z - observer.z, car.point.y - observer.y);
    if (distance >= range) continue;
    range = distance;
    other = candidate;
    passPan = spatial?.pan ?? 0;
    offset = candidate.carOffset(car.index) + car.offset;
  }
  if (!other) return { passing: 0, doppler: 1, passGap: 0, passPan: 0 };
  const speed = Math.min(110, listenerSpeed + other.speed);
  const closing = listener?.free ? Math.tanh(other.direction * offset / 34) * speed
    : Math.tanh(train.direction * (other.x - s) / 34) * speed;
  let passGap = 0;
  if (range < 30) for (let i = 0; i < other.vehicleLengths.length - 1; i++) {
    const gap = other.couplerOffset(i) - offset;
    if (gap > 3) break;
    if (gap >= -3) passGap = (1 - Math.abs(gap) / 3) ** 2 * (1 - range / 30);
  }
  return { passGap, passPan, passing: clamp(mix) * clamp(1 - range / 210) ** 2 * clamp(speed / 44) * (other.freight ? 1 : .84),
    doppler: 343 / (343 - closing) };
}

export class MetroAudio {
  private readonly sound = new AudioEngine(undefined, undefined, { railDoor: 1, railHorn: 1 });
  private readonly saved = readRailMix();
  private readonly levels: Record<RailAudioChannel, number>;
  private railPosition?: number;
  private sourceCar = -1;
  private free = false;
  private nextHorn = 0;
  private hornRequest = 0;
  private inside = false;
  private airNotch?: number;
  private doors = false;
  private derailed = false;
  private doorPosition = 0;
  private locked = false;
  private lastMusicLevel: number;
  music: boolean;

  constructor(host: AudioSystem) {
    this.sound.enabled = host.enabled;
    this.sound.masterVolume = host.masterVolume;
    this.levels = {
      engine: clamp(host.engineVolume), runway: clamp(host.tireVolume), mechanical: clamp(host.effectsVolume),
      ...railMixDefaults, railDoor: clamp(host.effectsVolume), railHorn: clamp(host.hornVolume / 2), music: clamp(host.musicVolume || .3), ...this.saved,
    };
    this.lastMusicLevel = this.levels.music || clamp(host.musicVolume) || .3;
    this.music = host.musicMixed && this.levels.music > 0;
    this.sound.setVolume('sfx', host.sfxVolume);
    for (const [channel] of railAudioChannels) this.applyVolume(channel);
    this.setPaused(false);
    this.setBackground(document.hidden || !document.hasFocus());
    this.unlock();
  }

  get enabled(): boolean { return this.sound.enabled; }
  volume(channel: RailAudioChannel): number { return this.levels[channel]; }

  setVolume(channel: RailAudioChannel, level: number): void {
    if (!Number.isFinite(level)) return;
    this.saved[channel] = this.levels[channel] = clamp(level);
    if (channel === 'music') {
      if (this.levels.music) this.lastMusicLevel = this.levels.music;
      else this.music = false;
    }
    if (channel === 'railHorn' && !this.levels.railHorn) this.cancelHorn();
    this.applyVolume(channel);
  }

  private applyVolume(channel: RailAudioChannel): void {
    if (channel === 'music') this.sound.setVolume('music', this.music ? this.levels.music : 0);
    else if (channel !== 'echo' && channel !== 'friction') this.sound.setLayerVolume(channel, this.levels[channel]);
  }

  saveVolumes(): void { storeRailMix(this.saved); }

  private unlock(): void { if (this.enabled) void this.sound.unlock(); }

  private cancelHorn(): void { this.hornRequest++; this.nextHorn = 0; }

  toggle(): void { this.cancelHorn(); this.sound.toggle(); this.unlock(); }

  setPaused(paused: boolean): void {
    if (paused) this.cancelHorn();
    this.sound.setState(paused ? 'paused' : 'running');
  }

  setBackground(background: boolean): void {
    if (background && !this.sound.background) this.cancelHorn();
    this.sound.setBackground(background);
  }

  toggleMusic(): void {
    this.music = !this.music;
    if (this.music && !this.levels.music) {
      this.setVolume('music', this.lastMusicLevel);
      this.saveVolumes();
    } else this.applyVolume('music');
    this.unlock();
  }

  horn(train: MetroPhysics): void {
    const now = performance.now();
    if (!this.enabled || this.sound.background || this.sound.state !== 'running' || !this.levels.railHorn
      || !this.sound.volumes.sfx || !this.sound.masterVolume || now < this.nextHorn) return;
    const chimes = hornChimes[train.freight ? train.diesel ? 'diesel' : 'electric' : train.model];
    const duration = train.freight ? 1.18 : train.model === 'vintage' || train.model === 'steel' ? .98 : .76;
    this.nextHorn = now + duration * 1000;
    const request = ++this.hornRequest;
    void this.sound.unlock().then(ok => {
      if (!ok || request !== this.hornRequest || performance.now() >= this.nextHorn) return;
      const level = this.inside ? .68 : 1;
      for (const [index, frequency] of chimes.entries()) {
        const delay = index * .018;
        this.sound.tone(frequency, duration, delay, 'triangle', 'sfx', .23 * level, 'horn', 'railHorn');
        this.sound.tone(frequency * 2, duration * .89, delay + .012, 'sine', 'sfx', .063 * level ** 2, 'horn', 'railHorn');
      }
      this.sound.tone(1270, .18, 0, 'sine', 'sfx', .12 * level, 'mechanical', 'railHorn');
      this.sound.tone(690, .21, duration - .19, 'sine', 'sfx', .077 * level, 'mechanical', 'railHorn');
    });
  }

  update(train: MetroPhysics, running: boolean, inside: boolean, covered: boolean,
    traffic: readonly MetroPhysics[] = [], listener?: Listener): void {
    const { speed } = train;
    const source = listener && train.nearestCar(listener.x, listener.y, listener.z);
    const index = source?.index ?? train.drivingCabIndex;
    const free = !!listener?.free;
    if (free && source && listener && !train.freight && Math.abs(source.lateral) < 1.4 &&
      Math.abs(source.along) < source.half && listener.y > source.point.y + 1 && listener.y < source.point.y + 3.4) inside = true;
    const { range, pan } = listener && source ? direction(listener, source.point) : { range: 0, pan: 0 };
    const distanceGain = inside ? 1 : clamp((480 - range) / 240) / Math.hypot(1, Math.max(0, range - 6) / 14);
    const radial = free && source && !inside ? speed * train.direction *
      Math.tanh((source.along - source.offset * Math.cos(source.point.pitch)) / 22) : 0;
    const pitchShift = 343 / (343 - Math.max(-65, Math.min(65, radial)));
    this.inside = inside;
    const demand = Math.max(0, train.notch) / train.maxNotch;
    const traction = Math.min(1, .08 + Math.sqrt(Math.max(0, train.traction)) * .94);
    this.setBackground(document.hidden || !document.hasFocus());
    const frame = train.carFrame(index);
    const railPosition = train.direction > 0 ? frame.front.s : frame.rear.s;
    const wheels = !train.maglev && !train.derailed;
    const curve = wheels && speed > .5 ? (Math.abs(train.line.curvature(frame.front.s, train.routeAt(frame.front.s), train.laneAt(frame.front.s)))
      + Math.abs(train.line.curvature(frame.rear.s, train.routeAt(frame.rear.s), train.laneAt(frame.rear.s)))) / 2 : 0;
    const squeal = clamp((curve - .00014) * 190) ** .65 * clamp(speed / 10) * (.6 + .4 * clamp(speed / 32));
    const pressureError = (train.emergency ? 180 : 500 - train.airNotch * 44) - train.pipePressure;
    const doorMotion = train.doorMoving ? Math.sin(Math.PI * train.doorPosition) ** .42 : 0;
    const link = railPosition < train.line.openStart;
    const station = link ? train.line.terminal : train.line.nearestStation(railPosition);
    const clearance = covered || link ? 0 : train.line.bridgeClearance(railPosition, train.routeAt(railPosition), train.laneAt(railPosition));
    const bridge = Math.sqrt(clamp((clearance - BRIDGE_MIN_LIFT) / 42));
    const distance = train.line.portalDistance(railPosition);
    const portal = clamp(1 - distance / 48);
    const pressure = portal ** 2 * clamp(speed / 42) ** 1.5 * (inside ? .62 : 1);
    const old = !train.freight && (train.model === 'steel' || train.model === 'vintage');
    const rolling = train.maglev || train.derailed ? 0 : train.freight ? 1 : old ? .91 : .61;
    const platform = train.route === 'airport' ? railPosition >= train.line.airport.platformStart && railPosition <= train.line.airport.stop
      : Math.abs(station.x - railPosition) < train.line.platformLength(station, train.length) / 2;
    const reflection = covered ? .91 - .42 * portal : platform ? .44 : .07 + .42 * portal;
    const bore = covered && !link ? train.line.railBore(railPosition, train.length) : undefined;
    const reflectionDelay = bore ? Math.min(.13, (bore.south - bore.north + 2 * bore.margin) / 343)
      : covered && link && !train.line.link.atPlatform(railPosition) ? 4 * train.line.linkRadius / 343 : .087;
    const echo = this.levels.echo * reflection * (inside ? .55 : 1);
    this.sound.update({
      rail: { ...passingTrain(train, traffic, railPosition, listener), rolling, bridge, pressure, maglev: train.maglev, old,
        distanceGain, pitchShift, pan: inside ? 0 : pan, friction: this.levels.friction, position: railPosition,
        opening: train.doors,
        diesel: train.diesel, braking: Math.max(0, train.brake - train.regenerative), covered, echo, reflectionDelay,
        squeal, doorMotion, regen: train.regenerative, valve: clamp(Math.abs(pressureError) / 68), charging: pressureError > 0 },
      status: running ? 'running' : 'paused', speed, maxSpeed: 56, cockpit: inside, onGround: wheels,
      mission: train.freight ? train.diesel ? dieselFreightMusic : electricFreightMusic : passengerMusic,
      engineOutput: train.hasSupply && train.powered && !train.derailed
        ? (train.diesel ? .12 : 0) + demand * traction : 0,
    });
    const last = this.sourceCar === index && free === this.free ? this.railPosition : undefined;
    this.sourceCar = index;
    this.free = free;
    if (running && !train.maglev && !train.derailed && !this.derailed && speed > 2 && this.levels.runway > 0 && last !== undefined && Math.abs(last - railPosition) < 40) {
      const lo = Math.min(last, railPosition), hi = Math.max(last, railPosition);
      const crossed = (x: number) => x > lo && x <= hi;
      const depot = train.line.depotAt(lo) ?? train.line.depotAt(hi);
      const turnout = depot && (crossed(depot.start) || crossed(depot.end))
        || [...train.line.branchesIn(lo - 2, hi + 2)].some(branch => train.line.branchTrackExtent(branch).some(crossed));
      const joint = old ? 18 : 24;
      const seam = Math.floor(hi / BRIDGE_SPAN) * BRIDGE_SPAN;
      const expansion = bridge > 0 && crossed(seam) && train.line.bridgeClearance(seam, train.routeAt(seam), train.laneAt(seam)) >= 4.2;
      const trackJoint = Math.floor(lo / joint) !== Math.floor(hi / joint);
      const delay = Math.max(.036, Math.min(.18, 1.55 / speed));
      if (expansion) {
        const impact = rolling * clamp(speed / 26) * (inside ? .68 : 1);
        this.sound.tone(88 - 24 * bridge, .32, 0, 'sine', 'sfx', .14 * impact, 'tone', 'runway');
        this.sound.tone(340, .15, delay, 'triangle', 'sfx', .28 * impact, 'mechanical', 'runway');
      }
      if (turnout || trackJoint || expansion) {
        const knock = Math.min(1, .38 + speed / 50) * (turnout ? 1 : .35 + .24 * rolling) * (inside ? .76 : 1);
        this.sound.tone(train.freight ? 109 : 169, .12, 0, 'triangle', 'sfx', .21 * knock, 'tone', 'runway');
        this.sound.tone(turnout ? 1280 : 730, .08, .007, 'sine', 'sfx', .18 * knock, 'mechanical', 'runway');
        this.sound.tone(train.freight ? 175 : 240, .10, delay, 'triangle', 'sfx', .15 * knock, 'tone', 'runway');
      }
    }
    if (running && !train.derailed && this.levels.mechanical && this.airNotch !== undefined && train.airNotch !== this.airNotch) {
      const releasing = train.airNotch < this.airNotch;
      const duration = .22 + Math.abs(this.airNotch - train.airNotch) * .07;
      this.sound.tone(releasing ? 1720 : 2280, duration, 0, 'sine', 'sfx', .23, 'mechanical', 'mechanical');
      this.sound.tone(releasing ? 810 : 1310, duration * 1.6, .025, 'sine', 'sfx', .22, 'air', 'mechanical');
    }
    if (running && this.levels.railDoor && !train.freight && (this.railPosition !== undefined || train.doorMoving)) {
      if (this.doors !== train.doors) {
        this.sound.stopVoices('sfx', 'railDoor');
        const notes = train.doors ? [523, 659, 784] : [932, 784, 622, 622];
        for (const [i, note] of notes.entries()) {
          const delay = i * (train.doors ? .135 : .108);
          this.sound.tone(note, train.doors ? .46 : .25, delay, 'sine', 'sfx', .17, 'tone', 'railDoor');
          this.sound.tone(note * 2.01, .17, delay, 'sine', 'sfx', .038, 'tone', 'railDoor');
        }
        this.sound.tone(1660, .42, 0, 'sine', 'sfx', .19, 'mechanical', 'railDoor');
      }
      if (this.doorPosition !== train.doorPosition && (train.doorPosition === 0 || train.doorPosition === 1)) {
        this.sound.tone(train.doors ? 340 : 170, .14, 0, 'triangle', 'sfx', .18, 'tone', 'railDoor');
        this.sound.tone(860, .17, .032, 'sine', 'sfx', .25, 'mechanical', 'railDoor');
      }
    }
    if (running && !train.freight && this.locked && !train.locked) {
      if (this.levels.railDoor) this.sound.tone(1190, .11, 0, 'sine', 'sfx', .12, 'mechanical', 'railDoor');
      if (this.levels.mechanical) this.sound.tone(680, .47, .04, 'sine', 'sfx', .23, 'air', 'mechanical');
    }
    this.doorPosition = train.doorPosition;
    this.locked = train.locked;
    if (running && train.derailed && !this.derailed) {
      this.sound.tone(280, .72, 0, 'sine', 'sfx', .28, 'mechanical', 'mechanical');
      this.sound.tone(840, .46, .1, 'triangle', 'sfx', .12, 'tone', 'mechanical');
    }
    this.railPosition = railPosition; this.airNotch = train.airNotch; this.doors = train.doors; this.derailed = train.derailed;
  }

  dispose(): void { this.cancelHorn(); this.sound.dispose(); }
}
