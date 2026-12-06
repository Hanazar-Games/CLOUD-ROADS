import { AudioEngine } from '../aviation/audio.js';
import type { AudioSystem } from '../audio/AudioSystem';
import type { MetroPhysics } from './MetroPhysics';

const journey = { music: { root: 53, bpm: 96, mode: 'major', voice: 'triangle', rhythm: true } };

export class MetroAudio {
  private readonly sound = new AudioEngine();
  private readonly musicLevel: number;
  private joint = -1;
  private doors = false;
  private derailed = false;
  music = true;

  constructor(host: AudioSystem) {
    this.sound.enabled = host.enabled;
    this.sound.masterVolume = host.masterVolume;
    this.musicLevel = host.musicVolume;
    this.sound.setVolume('music', this.musicLevel);
    this.sound.setVolume('sfx', host.sfxVolume);
    this.sound.setLayerVolume('engine', host.engineVolume);
    this.sound.setLayerVolume('runway', host.tireVolume);
    this.sound.setLayerVolume('mechanical', host.effectsVolume);
    this.unlock();
  }

  get enabled(): boolean { return this.sound.enabled; }

  private unlock(): void { if (this.enabled) void this.sound.unlock(); }

  toggle(): void { this.sound.toggle(); this.unlock(); }

  toggleMusic(): void {
    this.music = !this.music;
    this.sound.setVolume('music', this.music ? this.musicLevel : 0);
    this.unlock();
  }

  horn(diesel: boolean): void {
    this.sound.setState('running');
    const play = () => {
      for (const frequency of diesel ? [220, 278, 330] : [352, 466]) {
        this.sound.tone(frequency, .85, 0, 'triangle', 'sfx', .17, 'alert');
        this.sound.tone(frequency * 2, .67, 0, 'sine', 'sfx', .045, 'alert');
      }
    };
    if (this.enabled) void this.sound.unlock().then(ok => { if (ok) play(); });
  }

  update(train: MetroPhysics, running: boolean, inside: boolean, covered: boolean): void {
    const { speed } = train;
    this.sound.setBackground(document.hidden || !document.hasFocus());
    this.sound.update({
      rail: { diesel: train.diesel, braking: train.brake, covered },
      status: running ? 'running' : 'paused', speed, maxSpeed: 56, mission: journey, onGround: true, cockpit: inside,
      engineOutput: train.hasSupply && train.powered && !train.derailed
        ? (train.diesel ? .12 : 0) + Math.max(0, train.notch) / train.maxNotch * (train.traction > 0 ? 1 : .08) : 0,
    });
    const joint = Math.floor(train.x / 24);
    if (running && speed > 2 && this.joint !== joint) {
      this.sound.tone(205, .12, 0, 'sine', 'sfx', .19, 'mechanical', 'mechanical');
      this.sound.tone(290, .10, .065, 'sine', 'sfx', .12, 'mechanical', 'mechanical');
    }
    if (running && this.doors !== train.doors) {
      this.sound.tone(train.doors ? 330 : 494, .36, 0, 'sine', 'sfx', .19, 'mechanical', 'mechanical');
      if (!train.doors) for (const offset of [0, .13, .26]) this.sound.tone(720, .10, offset, 'sine', 'sfx', .15);
    }
    if (running && train.derailed && !this.derailed) {
      this.sound.tone(280, .72, 0, 'sine', 'sfx', .28, 'mechanical', 'mechanical');
      this.sound.tone(840, .46, .1, 'triangle', 'sfx', .12);
    }
    this.joint = joint; this.doors = train.doors; this.derailed = train.derailed;
  }

  dispose(): void { this.sound.dispose(); }
}
