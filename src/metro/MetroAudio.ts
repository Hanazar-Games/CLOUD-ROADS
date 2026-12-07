import { AudioEngine } from '../aviation/audio.js';
import type { AudioSystem } from '../audio/AudioSystem';
import type { MetroPhysics } from './MetroPhysics';

const passengerMusic = { music: { root: 53, bpm: 96, mode: 'major', voice: 'triangle', rhythm: true } };
const electricFreightMusic = { music: { root: 50, bpm: 83, mode: 'minor', voice: 'sine', rhythm: true } };
const dieselFreightMusic = { music: { root: 45, bpm: 75, mode: 'minor', voice: 'triangle', rhythm: true } };
const storageKey = 'cloud-roads.rail-audio.v1';

export const railAudioChannels = [
  ['engine', '列车动力音量'], ['runway', '轮轨音量'], ['mechanical', '列车制动音量'],
  ['railDoor', '车门提示音量'], ['railHorn', '铁路鸣笛音量'], ['music', '铁路音乐音量'],
] as const;
export type RailAudioChannel = typeof railAudioChannels[number][0];
const clamp = (value: number) => Math.max(0, Math.min(1, value));

function readRailMix(): Partial<Record<RailAudioChannel, number>> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (value && typeof value === 'object') {
      const saved = value as Record<string, unknown>;
      const volumes: Partial<Record<RailAudioChannel, number>> = {};
      for (const [channel] of railAudioChannels) {
        const level = saved[channel];
        if (typeof level === 'number' && Number.isFinite(level)) volumes[channel] = clamp(level);
      }
      return volumes;
    }
  } catch { /* Audio can start without persistent storage. */ }
  return {};
}

export class MetroAudio {
  private readonly sound = new AudioEngine(undefined, undefined, { railDoor: 1, railHorn: 1 });
  private readonly saved = readRailMix();
  private readonly levels: Record<RailAudioChannel, number>;
  private joint?: number;
  private airNotch?: number;
  private doors = false;
  private derailed = false;
  music = true;

  constructor(host: AudioSystem) {
    this.sound.enabled = host.enabled;
    this.sound.masterVolume = host.masterVolume;
    this.levels = {
      engine: clamp(host.engineVolume), runway: clamp(host.tireVolume), mechanical: clamp(host.effectsVolume),
      railDoor: clamp(host.effectsVolume), railHorn: clamp(host.hornVolume / 2), music: clamp(host.musicVolume), ...this.saved,
    };
    this.sound.setVolume('sfx', host.sfxVolume);
    for (const [channel] of railAudioChannels) this.applyVolume(channel);
    this.unlock();
  }

  get enabled(): boolean { return this.sound.enabled; }
  volume(channel: RailAudioChannel): number { return this.levels[channel]; }

  setVolume(channel: RailAudioChannel, level: number): void {
    if (!Number.isFinite(level)) return;
    this.saved[channel] = this.levels[channel] = clamp(level);
    this.applyVolume(channel);
  }

  private applyVolume(channel: RailAudioChannel): void {
    if (channel === 'music') this.sound.setVolume('music', this.music ? this.levels.music : 0);
    else this.sound.setLayerVolume(channel, this.levels[channel]);
  }

  saveVolumes(): void {
    try { localStorage.setItem(storageKey, JSON.stringify(this.saved)); }
    catch { /* Slider values remain active for the current trip. */ }
  }

  private unlock(): void { if (this.enabled) void this.sound.unlock(); }

  toggle(): void { this.sound.toggle(); this.unlock(); }

  toggleMusic(): void {
    this.music = !this.music;
    this.applyVolume('music');
    this.unlock();
  }

  horn(diesel: boolean): void {
    if (!this.enabled || !this.levels.railHorn) return;
    this.sound.setState('running');
    const play = () => {
      if (!this.levels.railHorn) return;
      for (const frequency of diesel ? [220, 278, 330] : [352, 466]) {
        this.sound.tone(frequency, .85, 0, 'triangle', 'sfx', .17, 'alert', 'railHorn');
        this.sound.tone(frequency * 2, .67, 0, 'sine', 'sfx', .045, 'alert', 'railHorn');
      }
    };
    void this.sound.unlock().then(ok => { if (ok) play(); });
  }

  update(train: MetroPhysics, running: boolean, inside: boolean, covered: boolean): void {
    const { speed } = train;
    const demand = Math.max(0, train.notch) / train.maxNotch;
    const traction = Math.min(1, .08 + Math.sqrt(Math.max(0, train.traction)) * .94);
    this.sound.setBackground(document.hidden || !document.hasFocus());
    this.sound.update({
      rail: { diesel: train.diesel, braking: Math.max(0, train.brake - train.regenerative), covered },
      status: running ? 'running' : 'paused', speed, maxSpeed: 56, cockpit: inside, onGround: true,
      mission: train.freight ? train.diesel ? dieselFreightMusic : electricFreightMusic : passengerMusic,
      engineOutput: train.hasSupply && train.powered && !train.derailed
        ? (train.diesel ? .12 : 0) + demand * traction : 0,
    });
    const joint = Math.floor(train.x / 24);
    if (running && !train.derailed && speed > 2 && this.levels.runway > 0 && this.joint !== undefined && Math.abs(this.joint - joint) === 1) {
      const knock = Math.min(1, .38 + speed / 50) * (inside ? .77 : 1);
      const delay = Math.max(.036, Math.min(.18, 1.55 / speed));
      this.sound.tone(train.freight ? 153 : 205, .12, 0, 'sine', 'sfx', .19 * knock, 'mechanical', 'runway');
      this.sound.tone(train.freight ? 234 : 290, .10, delay, 'sine', 'sfx', .12 * knock, 'mechanical', 'runway');
    }
    if (running && !train.derailed && this.levels.mechanical > 0 && this.airNotch !== undefined && train.airNotch < this.airNotch) {
      this.sound.tone(1720, .28 + (this.airNotch - train.airNotch) * .045, 0, 'sine', 'sfx', .14, 'mechanical', 'mechanical');
    }
    if (running && this.doors !== train.doors && this.levels.railDoor > 0) {
      this.sound.tone(train.doors ? 330 : 494, .36, 0, 'sine', 'sfx', .19, 'mechanical', 'railDoor');
      if (!train.doors) for (const offset of [0, .13, .26]) this.sound.tone(720, .10, offset, 'sine', 'sfx', .15, 'tone', 'railDoor');
    }
    if (running && train.derailed && !this.derailed) {
      this.sound.tone(280, .72, 0, 'sine', 'sfx', .28, 'mechanical', 'mechanical');
      this.sound.tone(840, .46, .1, 'triangle', 'sfx', .12);
    }
    this.joint = joint; this.airNotch = train.airNotch; this.doors = train.doors; this.derailed = train.derailed;
  }

  dispose(): void { this.sound.dispose(); }
}
