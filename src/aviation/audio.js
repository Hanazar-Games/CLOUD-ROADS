import { composeBeat } from './music.js';

const engineProfiles = {
  jet: { wave: 'sawtooth', base: 42, range: 155, filter: 240, gain: .085, noise: .3, air: 700 },
  fighter: { wave: 'sawtooth', base: 48, range: 205, filter: 380, gain: .095, noise: .4, air: 1050 },
  propeller: { wave: 'triangle', base: 24, range: 72, filter: 180, gain: .11, noise: .12, air: 240 },
  turboprop: { wave: 'sawtooth', base: 31, range: 90, filter: 210, gain: .09, noise: .2, air: 420 },
};
const railProfiles = {
  electric: { wave: 'triangle', base: 48, range: 110, filter: 420, gain: .115, noise: .06, air: 450 },
  diesel: { wave: 'sawtooth', base: 24, range: 55, filter: 205, gain: .15, noise: .19, air: 360 },
};
const graphKeys = ['engine', 'noiseSource', 'engineGain', 'filter', 'exterior', 'exteriorFilter', 'master', 'music', 'sfx', 'limiter'];
const layerKeys = ['engineNoise', 'wind', 'runway', 'gearMotor'];
const bounded = (value, max = 1) => Number.isFinite(value) ? Math.max(0, Math.min(max, value)) : 0;

export class AudioEngine {
  constructor(createContext = () => new AudioContext(), resumeTimeout = 4000, extraSfxLayers = {}) {
    this.createContext = createContext;
    this.resumeTimeout = resumeTimeout;
    this.disposed = false;
    this.enabled = true;
    this.masterVolume = 1;
    this.background = false;
    this.state = 'menu';
    this.volumes = { music: 0.45, sfx: 0.8 };
    this.layers = { engine: 1, wind: .65, runway: .75, mechanical: .8, ...extraSfxLayers };
    this.voices = new Set();
    this.retiringVoices = new Set();
    this.layerBuses = {};
    this.targets = new WeakMap();
    this.beat = 0;
    this.nextBeat = 0;
    this.alerts = new Map();
    this.nextStall = 0;
    this.unlocking = null;
  }

  async unlock() {
    if (this.disposed) return false;
    if (this.ready && this.context?.state === 'running') return true;
    if (this.unlocking) return this.unlocking;
    this.unlocking = (async () => {
      let context;
      await Promise.resolve();
      if (this.disposed) return false;
      try {
        if (this.context?.state === 'closed') {
          this.releaseGraph();
          this.ready = false;
          this.nextStall = 0;
          this.nextBeat = 0;
        }
        if (!this.context) {
          this.context = this.createContext();
          context = this.context;
          this.master = this.context.createGain();
          this.master.gain.value = this.enabled && !this.background ? 0.22 * this.masterVolume : 0;
          this.limiter = this.context.createDynamicsCompressor();
          this.limiter.threshold.value = -8; this.limiter.knee.value = 6;
          this.limiter.ratio.value = 12; this.limiter.attack.value = .003; this.limiter.release.value = .18;
          this.master.connect(this.limiter).connect(this.context.destination);
          for (const bus of ['music', 'sfx']) {
            this[bus] = this.context.createGain();
            this[bus].gain.value = this.volumes[bus];
            if (bus === 'sfx' && this.layers.railHorn !== undefined) {
              const filter = this.context.createBiquadFilter(), attenuate = this.context.createGain();
              const pan = this.context.createStereoPanner(), pass = this.context.createStereoPanner();
              filter.type = 'lowpass'; filter.frequency.value = 18000; filter.Q.value = .45;
              this.sfx.connect(filter).connect(pan).connect(attenuate).connect(this.master);
              const passLevel = this.context.createGain();
              passLevel.gain.value = this.volumes.sfx * this.layers.runway;
              pass.connect(passLevel).connect(this.master);
              this.railSpatial = { filter, pan, attenuate, pass, passLevel };
            } else this[bus].connect(this.master);
          }
          this.exterior = this.context.createGain();
          this.exterior.connect(this.sfx);
          this.exteriorFilter = this.context.createBiquadFilter();
          this.exteriorFilter.type = 'lowpass'; this.exteriorFilter.frequency.value = 12000; this.exteriorFilter.Q.value = .5;
          this.exteriorFilter.connect(this.exterior);
          for (const key of Object.keys(this.layers).filter(key => key !== 'engine')) {
            const gain = this.context.createGain(); gain.gain.value = this.layers[key];
            gain.connect(key === 'wind' || key === 'runway' ? this.exteriorFilter : this.sfx);
            this.layerBuses[key] = gain;
          }
          this.engine = this.context.createOscillator();
          this.engine.type = 'sawtooth';
          this.filter = this.context.createBiquadFilter();
          this.filter.type = 'lowpass';
          this.filter.frequency.value = 220;
          this.engineGain = this.context.createGain();
          this.engineGain.gain.value = 0;
          this.filter.Q.value = .5;
          this.engine.connect(this.filter).connect(this.engineGain).connect(this.exteriorFilter);
          this.engine.start();
          this.noiseBuffer = this.context.createBuffer(1, this.context.sampleRate, this.context.sampleRate);
          const noise = this.noiseBuffer.getChannelData(0);
          for (let i = 0; i < noise.length; i++) noise[i] = Math.random() * 2 - 1;
          this.noiseSource = this.context.createBufferSource();
          this.noiseSource.buffer = this.noiseBuffer; this.noiseSource.loop = true;
          for (const [key, frequency, type] of [['engineNoise', 700, 'lowpass'], ['wind', 500, 'bandpass'], ['runway', 160, 'lowpass'], ['gearMotor', 320, 'bandpass']]) {
            const filter = this.context.createBiquadFilter(), gain = this.context.createGain();
            filter.type = type; filter.frequency.value = frequency; filter.Q.value = .5; gain.gain.value = 0;
            this.noiseSource.connect(filter).connect(gain).connect(key === 'gearMotor' ? this.sfx : this.exteriorFilter);
            this[key] = { filter, gain };
          }
          this.noiseSource.start();
          this.ready = true;
        }
        context = this.context;
        if (context.state !== 'running') {
          let timer;
          try {
            const deadline = new Promise(resolve => {
              this.cancelResume = () => resolve(false);
              timer = setTimeout(this.cancelResume, this.resumeTimeout);
            });
            const resumed = await Promise.race([context.resume().then(() => context.state === 'running'), deadline]);
            if (!resumed && this.context === context) {
              context.close().catch(() => {});
              this.releaseGraph(); this.ready = false;
              this.nextBeat = this.nextStall = 0;
            }
          } finally {
            clearTimeout(timer);
            this.cancelResume = null;
          }
        }
        return !this.disposed && this.context === context && context.state === 'running';
      } catch {
        if (context && this.context === context && (!this.ready || context.state === 'closed')) {
          context.close().catch(() => {});
          this.ready = false;
          this.nextStall = 0;
          this.nextBeat = 0;
          this.releaseGraph();
        }
        return false;
      } finally {
        this.unlocking = null;
      }
    })();
    return this.unlocking;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelResume?.();
    this.background = true; this.mix();
    this.context?.close().catch(() => {}); this.releaseGraph(); this.ready = false;
  }

  releaseGraph() {
    this.alerts.clear();
    for (const voice of [...this.voices, ...this.retiringVoices]) this.releaseVoice(voice);
    for (const source of [this.engine, this.noiseSource]) { try { source?.stop(); } catch { /* A failed graph may contain an unstarted source. */ } }
    for (const key of graphKeys) { this[key]?.disconnect(); this[key] = null; }
    for (const key of layerKeys) { this[key]?.filter.disconnect(); this[key]?.gain.disconnect(); this[key] = null; }
    if (this.railSpatial) {
      for (const node of Object.values(this.railSpatial)) node.disconnect();
      this.railSpatial = null;
    }
    if (this.railEcho) {
      for (const node of Object.values(this.railEcho)) node.disconnect();
      this.railEcho = null;
    }
    if (this.railLayers) {
      for (const { source, gain } of Object.values(this.railLayers)) {
        source.stop?.();
        source.disconnect();
        gain.disconnect();
      }
      this.railLayers = null;
    }
    for (const bus of Object.values(this.layerBuses)) bus.disconnect();
    this.layerBuses = {};
    this.context = null; this.noiseBuffer = null; this.targets = new WeakMap();
  }

  silenceLayers() {
    if (this.railEcho) this.target(this.railEcho.wet.gain, 0, .01);
    if (this.engineGain) this.target(this.engineGain.gain, 0, .01);
    if (this.railLayers) for (const { gain } of Object.values(this.railLayers)) this.target(gain.gain, 0, .01);
    for (const key of layerKeys) if (this[key]) this.target(this[key].gain.gain, 0, .01);
  }

  setLayerVolume(layer, value) {
    if (!Object.hasOwn(this.layers, layer) || !Number.isFinite(value)) return;
    this.layers[layer] = bounded(value);
    if (layer === 'runway' && this.railSpatial) this.target(this.railSpatial.passLevel.gain, this.volumes.sfx * this.layers.runway, .01);
    if (this.layerBuses[layer]) this.target(this.layerBuses[layer].gain, this.layers[layer], .01);
    if (!this.layers[layer]) this.stopVoices('sfx', layer);
  }

  toggle() {
    this.enabled = !this.enabled;
    this.mix();
    return this.enabled;
  }

  setVolume(bus, value) {
    if (!Object.hasOwn(this.volumes, bus) || !Number.isFinite(value)) return;
    this.volumes[bus] = Math.max(0, Math.min(1, value));
    if (bus === 'sfx' && this.railSpatial) this.target(this.railSpatial.passLevel.gain, this.volumes.sfx * this.layers.runway, .01);
    if (!this.volumes[bus]) { this.stopVoices(bus); if (bus === 'sfx') this.silenceLayers(); }
    if (bus === 'music') this.mixMusic();
    else if (this[bus]) this.target(this[bus].gain, this.volumes[bus]);
  }

  target(parameter, value, fade = 0.025) {
    const previous = this.targets.get(parameter);
    if (previous?.value === value && previous.fade === fade) return;
    const now = this.context.currentTime;
    parameter.cancelScheduledValues(now);
    parameter.setTargetAtTime(value, now, fade);
    if (previous) { previous.value = value; previous.fade = fade; }
    else this.targets.set(parameter, { value, fade });
  }

  mix() {
    if (!this.master) return;
    const level = this.enabled && !this.background ? 0.22 * this.masterVolume : 0;
    if (!level) { this.stopVoices(); this.silenceLayers(); }
    this.target(this.master.gain, level, .01);
  }

  mixMusic() {
    if (!this.music) return;
    const now = this.context.currentTime;
    let duck = false;
    for (const [layer, end] of this.alerts) {
      if (end <= now) this.alerts.delete(layer);
      else if (layer !== 'railHorn' || this.targets.get(this.railSpatial?.attenuate.gain)?.value !== 0) duck = true;
    }
    this.target(this.music.gain, this.volumes.music * (duck ? .4 : 1), .05);
  }

  setBackground(background) {
    if (this.background === background) return;
    this.background = background;
    this.mix();
  }

  setState(state) {
    if (state === this.state) return;
    this.state = state;
    this.stopVoices(state === 'running' ? 'music' : undefined);
    if (state !== 'running') this.silenceLayers();
    if (state === 'countdown' || state === 'menu') this.beat = 0;
  }

  stopVoices(bus, layer) {
    if (!this.context) return;
    const now = this.context.currentTime;
    for (const voice of this.voices) {
      if (bus && voice.bus !== bus || layer && voice.layer !== layer) continue;
      const level = voice.start >= now ? 0 : voice.gain.gain.value;
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setValueAtTime(level, now);
      voice.gain.gain.linearRampToValueAtTime(0, now + 0.02);
      voice.oscillator.stop(now + 0.025);
      this.voices.delete(voice);
      this.retiringVoices.add(voice);
    }
    if (!bus || bus === 'music') this.nextBeat = 0;
    if (layer) { this.alerts.delete(layer); this.mixMusic(); }
    else if (!bus || bus === 'sfx') { this.alerts.clear(); this.nextStall = 0; this.mixMusic(); }
  }

  releaseVoice(voice) {
    voice.oscillator.onended = null;
    voice.oscillator.stop(); voice.oscillator.disconnect(); voice.filter?.disconnect(); voice.gain.disconnect();
    this.voices.delete(voice); this.retiringVoices.delete(voice);
  }

  tone(frequency, duration = 0.15, offset = 0, type = 'sine', bus = 'sfx', volume = 0.3, kind = 'tone', layer) {
    if (!this.context || this.context.state !== 'running' || !this.enabled || !this.masterVolume || this.background || this.state === 'paused' || !this.volumes[bus]
      || layer && this.layers[layer] === 0) return;
    const alert = kind === 'alert' || kind === 'horn';
    const limit = bus === 'music' ? 36 : alert ? 48 : 44;
    if (this.voices.size + this.retiringVoices.size >= limit && this.retiringVoices.size) this.releaseVoice(this.retiringVoices.values().next().value);
    if (this.voices.size + this.retiringVoices.size >= limit) return;
    const start = this.context.currentTime + offset;
    const noise = kind === 'hat' || kind === 'snare' || kind === 'mechanical' || kind === 'air';
    const oscillator = noise ? this.context.createBufferSource() : this.context.createOscillator();
    const gain = this.context.createGain();
    let filter;
    if (noise) {
      oscillator.buffer = this.noiseBuffer;
      oscillator.loop = true;
      filter = this.context.createBiquadFilter();
      filter.type = kind === 'hat' ? 'highpass' : kind === 'air' ? 'lowpass' : 'bandpass';
      filter.Q.value = .5;
      filter.frequency.value = frequency;
      oscillator.connect(filter).connect(gain);
    } else {
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, start);
      if (kind === 'kick') oscillator.frequency.exponentialRampToValueAtTime(42, start + duration);
      oscillator.connect(gain);
    }
    gain.gain.setValueAtTime(0, start);
    const attack = kind === 'horn' ? .065 : kind === 'pad' ? .18 : kind === 'hat' || kind === 'kick' ? .004 : .01;
    gain.gain.linearRampToValueAtTime(volume, start + Math.min(attack, duration * .5));
    if (kind === 'horn') gain.gain.linearRampToValueAtTime(volume * .78, start + duration * .76);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    gain.connect(this.layerBuses[layer] ?? this[bus]);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
    const voice = { oscillator, gain, filter, bus, layer, start };
    this.voices.add(voice);
    if (alert) {
      this.alerts.set(layer, Math.max(this.alerts.get(layer) ?? 0, start + duration + .12));
      this.mixMusic();
    }
    oscillator.onended = () => { oscillator.disconnect(); filter?.disconnect(); gain.disconnect(); this.voices.delete(voice); this.retiringVoices.delete(voice); };
  }

  event(type, kind) {
    const mechanical = this.layers.mechanical;
    if (mechanical) {
      if (type === 'cockpit-switch') this.tone(920, .045, 0, 'triangle', 'sfx', .08, 'tone', 'mechanical');
      if (type === 'gear-locked') this.tone(240, .11, 0, 'triangle', 'sfx', .1, 'tone', 'mechanical');
      if (type === 'gear-retracted') this.tone(180, .08, 0, 'triangle', 'sfx', .08, 'tone', 'mechanical');
      if (type === 'flaps' || type === 'speed-brake') this.tone(type === 'flaps' ? 460 : 850, .5, 0, 'sine', 'sfx', .12, 'mechanical', 'mechanical');
    }
    if (type === 'takeoff' && this.layers.wind) this.tone(650, .6, 0, 'sine', 'sfx', .08, 'air', 'wind');
    if (type === 'touchdown' && this.layers.runway) {
      const strength = bounded((Number.isFinite(kind) ? kind : 11) / 18);
      this.tone(80 - strength * 25, .08 + strength * .08, 0, 'triangle', 'sfx', .08 + strength * .2, 'tone', 'runway');
      this.tone(900, .12 + strength * .16, .02, 'sine', 'sfx', .05 + strength * .1, 'mechanical', 'runway');
    }
    if (type === 'ap-disconnect') { this.tone(880, .12, 0, 'triangle', 'sfx', .16, 'alert');this.tone(660, .16, .15, 'triangle', 'sfx', .16, 'alert'); }
    if (type === 'ap-engage' && mechanical) {
      this.tone(523, .09, 0, 'sine', 'sfx', .1, 'tone', 'mechanical');
      this.tone(784, .12, .08, 'sine', 'sfx', .09, 'tone', 'mechanical');
    }
    const alertTone = (frequency, duration, offset = 0, wave = 'triangle') => this.tone(frequency, duration, offset, wave, 'sfx', .3, 'alert');
    if (type === 'recovery') { alertTone(392, .15); alertTone(294, .18, .16); }
    if (type === 'powerup') {
      const notes = { shield: [392, 523, 784], magnet: [523, 659, 988], repair: [440, 554, 659], battery: [660, 1320], overdrive: [220, 440, 660, 880] }[kind];
      if (notes) notes.forEach((note, i) => this.tone(note, .18, i * .07, kind === 'magnet' ? 'sine' : 'triangle'));
    }
    if (type === 'shield-block') { this.tone(260, .25, 0, 'triangle'); this.tone(520, .2, .06); }
    if (type === 'challenge') (kind === 'precision' ? [659, 880, 1100, 1320] : [880, 1100, 1320]).forEach((note, i) => this.tone(note, .2, i * .06));
    if (type === 'pickup') { this.tone(780); this.tone(1170, 0.22, 0.08); }
    if (type === 'gate') [440, 660, 880].forEach((note, i) => this.tone(note, 0.25, i * 0.09));
    if (type === 'impact' && kind === 'traffic') { alertTone(110, .16); alertTone(220, .12, .025, 'square'); }
    else if (type === 'impact' || type === 'miss') { alertTone(75, .3); alertTone(48, .3, .06, 'sawtooth'); }
    if (type === 'launch') { this.tone(440); this.tone(880, 0.4, 0.12); }
    if (type === 'jump') { this.tone(180, 0.16, 0, 'triangle'); this.tone(540, 0.25, 0.08); }
    if (type === 'land') {
      const strength = Math.max(0, Math.min(1, (Number.isFinite(kind) ? kind : 11) / 18));
      this.tone(80 - strength * 25, .08 + strength * .08, 0, 'triangle', 'sfx', .08 + strength * .2);
    }
    if (type === 'pad') { this.tone(330, 0.15); this.tone(660, 0.2, 0.08); this.tone(990, 0.25, 0.16); }
    if (type === 'dodge') { this.tone(1040, 0.2); this.tone(1560, 0.3, 0.07); }
    if (type === 'meteor-warning') { alertTone(520, .11); alertTone(520, .11, .2); }
    if (type === 'stall') { alertTone(620, .12); alertTone(480, .16, .18); }
    if (type === 'meteor-strike') { alertTone(42, .45, 0, 'sawtooth'); alertTone(68, .25, .04); }
    if (type === 'low-gravity') { this.tone(220, 0.3); this.tone(330, 0.4, 0.1); }
    if (type === 'glide' || type === 'meteor-dodge') [660, 990, 1320].forEach((note, i) => this.tone(note, 0.25, i * 0.07));
    if (type === 'cruise-on') { this.tone(392, 0.11, 0, 'triangle', 'sfx', 0.18); this.tone(784, 0.16, 0.07, 'sine', 'sfx', 0.16); }
    if (type === 'cruise-off') { this.tone(784, 0.1, 0, 'sine', 'sfx', 0.14); this.tone(392, 0.15, 0.06, 'triangle', 'sfx', 0.16); }
    if (type === 'won') [440, 554, 660, 880].forEach((note, i) => this.tone(note, 0.5, i * 0.13));
    if (type === 'lost') { this.tone(220, 0.3); this.tone(146, 0.5, 0.2); }
  }

  createRailLayers() {
    const voice = (layer, resonance = 0) => {
      const gain = this.context.createGain();
      gain.gain.value = 0;
      const source = resonance ? this.context.createBiquadFilter() : this.context.createOscillator();
      if (resonance) {
        source.type = 'bandpass';
        source.Q.value = resonance;
        this.noiseSource.connect(source);
      } else {
        source.type = 'sine';
        source.start();
      }
      const bus = layer === 'passing' ? this.railSpatial?.pass ?? this.layerBuses.runway
        : layer === 'engine' ? this.engineGain : this.layerBuses[layer] ?? this.sfx;
      source.connect(gain).connect(bus);
      return { source, gain };
    };
    return {
      flange: voice('runway'), overtone: voice('runway'), scrape: voice('runway', 4.8), texture: voice('runway', 1.15),
      motor: voice('railDoor'), slide: voice('railDoor', 1.3), valve: voice('mechanical', .9),
      regen: voice('mechanical'), drive: voice('engine'),
      body: voice('runway', 2.4), deck: voice('runway', 4.2), portal: voice('runway', 1.35), slipstream: voice('runway', 1.2),
      pass: voice('passing', 2.8), passMotor: voice('passing'), friction: voice('mechanical', 9),
    };
  }

  createRailEcho() {
    const delay = this.context.createDelay(.25), filter = this.context.createBiquadFilter();
    const feedback = this.context.createGain(), wet = this.context.createGain();
    delay.delayTime.value = .087;
    filter.type = 'lowpass'; filter.frequency.value = 2400; filter.Q.value = .45;
    feedback.gain.value = .25; wet.gain.value = 0;
    for (const bus of [this.exterior, this.gearMotor.gain, this.layerBuses.mechanical, this.layerBuses.railHorn, this.layerBuses.railDoor])
      bus?.connect(delay);
    delay.connect(filter).connect(feedback).connect(delay);
    filter.connect(wet).connect(this.sfx);
    return { delay, filter, feedback, wet };
  }

  updateRailLayers(rail, speed, audible, now, enginePitch) {
    if (this.railSpatial) {
      const { filter, attenuate, pan, pass } = this.railSpatial;
      const gain = bounded(rail.distanceGain ?? 1);
      this.target(attenuate.gain, gain, .06);
      this.target(filter.frequency, 950 + 17050 * gain ** 1.35, .08);
      this.target(pan.pan, rail.pan ?? 0, .055);
      this.target(pass.pan, rail.passPan ?? 0, .055);
    }
    if (rail.echo || this.railEcho) {
      const echo = this.railEcho ??= this.createRailEcho();
      const level = audible ? bounded(rail.echo) : 0;
      this.target(echo.delay.delayTime, bounded(rail.reflectionDelay, .15) || .087, .22);
      this.target(echo.wet.gain, level * .53, level ? .17 : .012);
      this.target(echo.feedback.gain, level ? (rail.covered ? .49 : .21) : 0, .12);
      this.target(echo.filter.frequency, rail.covered ? 2240 : 3250, .18);
    }
    const layers = this.railLayers ??= this.createRailLayers();
    const set = ({ source, gain }, frequency, level) => {
      const shift = gain === layers.pass.gain || gain === layers.passMotor.gain ? 1 : rail.pitchShift ?? 1;
      this.target(source.frequency, frequency * shift, .032);
      this.target(gain.gain, audible ? level : 0, audible && level ? .045 : .018);
    };
    const velocity = bounded(speed, 75);
    if (rail.diesel) {
      set(layers.drive, enginePitch * 2.034, .47 + .08 * Math.sin(now * 24));
    } else {
      const carrier = rail.maglev ? 245 + velocity * 10 : rail.old ? 122 + velocity * 13 : velocity < 7 ? 408 + velocity * 50 : velocity < 17 ? 349 + velocity * 28 : 336 + velocity * 18;
      set(layers.drive, carrier, .35 / (1 + velocity * .027));
    }
    const movement = bounded(velocity / 24), rolling = bounded(rail.rolling) * movement;
    const phase = (rail.position ?? now * velocity) * 2 * Math.PI / (rail.old ? 2.61 : 2.74);
    const pulse = .81 + .105 * Math.sin(phase) + .065 * Math.sin(phase * 2.03) + .02 * Math.sin(now * 7);
    const rub = bounded(rail.friction ?? 1);
    set(layers.texture, 380 + velocity * 22, rub * rolling * (.105 + .046 * Math.sin(phase * .49)));
    set(layers.body, (rail.diesel ? 61 : 78) + velocity * 1.36, rolling * pulse * .38);
    const bridge = bounded(rail.bridge), pressure = bounded(rail.pressure);
    set(layers.deck, 76 - 27 * bridge + velocity * .58, rolling * (rail.covered ? .17 : .055 + .48 * bridge) * pulse);
    set(layers.portal, 115 + velocity * 2.8 + pressure * 82, pressure * .78);

    set(layers.slipstream, 195 + velocity * 6, bounded(velocity / 58) ** 1.6 * (rail.covered ? .33 : .16 + .1 * bridge));
    const pass = bounded(rail.passing);
    const shift = bounded(rail.doppler, 1.6) || 1;
    const gap = bounded(rail.passGap);
    set(layers.pass, (615 + gap * 185) * shift, pass * (.43 + gap * .22));
    set(layers.passMotor, 147 * shift, pass * .065 * pulse);
    const friction = rail.maglev ? 0 : bounded(rail.braking) * bounded(velocity / 2.5) * bounded(1 - velocity / 16);
    set(layers.friction, 1880 + velocity * 31 + Math.sin(now * 22) * 19, friction * .19);
    const curve = rail.maglev ? 0 : bounded(rail.squeal);
    const flutter = Math.sin(now * 17 + .7 * Math.sin(phase)) + .46 * Math.sin(phase * .35);
    const contact = rub * curve * (.71 + .18 * flutter + .066 * Math.sin(now * 43));
    const pitch = (rail.diesel ? 815 : rail.old ? 918 : 1040) + 7 * bounded(speed, 55)
      + 135 * curve + 28 * flutter + 17 * Math.sin(now * 6.7);
    set(layers.flange, pitch, contact * .075);
    set(layers.overtone, pitch * (1.87 + .076 * curve) + 13 * Math.sin(now * 13), contact * .036);
    set(layers.scrape, pitch * (1.68 + .52 * pulse), contact * .63);
    const travel = bounded(rail.doorMotion);
    set(layers.motor, (rail.opening ? 192 : 164) + 222 * travel, travel * .048);
    set(layers.slide, (rail.opening ? 540 : 680) + 910 * travel, travel * (rail.opening ? .19 : .23));
    set(layers.valve, rail.charging ? 1090 : 2230, bounded(rail.valve) * .21);
    set(layers.regen, 256 + bounded(speed, 70) * 17, bounded(rail.regen) * .061);
  }

  update(game) {
    this.setState(game.status);
    if (!this.masterVolume) return;
    const theme = game.mission?.music ?? { root: 45, bpm: 124 };
    const mode = theme.mode ?? 'minor', voice = theme.voice ?? 'sine';
    const rhythm = theme.rhythm !== false;
    if (this.theme?.root !== theme.root || this.theme.bpm !== theme.bpm || this.theme.mode !== mode || this.theme.voice !== voice || this.theme.rhythm !== rhythm) {
      this.stopVoices('music');
      this.theme = { root: theme.root, bpm: theme.bpm, mode, voice, rhythm };
      this.beat = 0;
    }
    if (!this.engine || this.context.state !== 'running' || this.background) return;
    const now = this.context.currentTime;
    const speed = bounded(game.speed, 1200);
    const rail = game.rail;
    const intensity = bounded(speed / (game.aircraft || rail ? game.maxSpeed : 420));
    const profile = rail ? railProfiles[rail.diesel ? 'diesel' : 'electric'] : game.aircraft && engineProfiles[game.aircraft.engineType];
    const output = profile ? bounded(game.engineOutput, 3) : 0;
    const power = Math.sqrt(Math.min(1.6, output));
    const wave = profile?.wave ?? 'sawtooth';
    if (this.engine.type !== wave) this.engine.type = wave;
    const enginePitch = profile ? profile.base + power * profile.range + (rail && !rail.diesel ? speed * 3.3 : 0) : 35 + intensity * 190;
    this.target(this.engine.frequency, enginePitch * (rail?.pitchShift ?? 1), .08);
    this.target(this.filter.frequency, profile ? profile.filter + power * 900 : 180 + intensity * 700, .1);
    const audible = game.status === 'running' && this.enabled && this.volumes.sfx > 0;
    if (rail) this.updateRailLayers(rail, speed, audible, now, enginePitch);
    this.mixMusic();
    const level = profile ? power * profile.gain * this.layers.engine : .035 + intensity * .08;
    const fade = audible ? .1 : .01;
    this.target(this.engineGain.gain, audible ? level : 0, fade);
    this.target(this.exteriorFilter.frequency, rail?.covered ? 1350 : game.cockpit ? 1100 : 12000, .12);
    this.target(this.exterior.gain, game.cockpit ? .5 : 1, .12);
    const airspeed = bounded(speed / 240, 1.5);
    const drag = 1 + bounded(game.gearPosition) * .25 + bounded(game.flaps, 2) * .1 + (game.speedBrake ? .3 : 0);
    this.target(this.engineNoise.filter.frequency, profile ? profile.air + power * 1600 : 700, .15);
    this.target(this.engineNoise.gain.gain, audible && profile ? power * profile.noise * this.layers.engine * (game.reverse ? 1.3 : 1) : 0, fade);
    const buffet = game.aircraft ? bounded(airspeed) * (drag - 1) * (.86 + .14 * Math.sin(now * 16)) : 0;
    this.target(this.wind.filter.frequency, 300 + airspeed * 1100 - buffet * 190, .15);
    this.target(this.wind.gain.gain, audible && profile ? (.22 * airspeed ** 1.3 * drag + .07 * buffet) * this.layers.wind : 0, fade);
    this.target(this.runway.filter.frequency, 100 + bounded(speed, 120) * (rail ? 7 : 3), .15);
    this.target(this.runway.gain.gain, audible && profile && game.onGround ? (rail ? .32 * bounded(speed / 40) : .28 * bounded(speed / 80)) * this.layers.runway : 0, fade);
    const gearMoving = Number.isFinite(game.gearPosition) && Math.abs(game.gearPosition - Number(Boolean(game.gearDown))) > .002;
    if (rail) this.target(this.gearMotor.filter.frequency, 470 + bounded(speed, 50) * 20, .12);
    this.target(this.gearMotor.gain.gain, audible && profile
      ? (rail ? bounded(rail.braking) * bounded(speed / 5) * .14 : gearMoving ? .065 : 0) * this.layers.mechanical : 0, .03);
    if (!game.aircraft || game.status !== 'running' || !this.enabled || !this.volumes.sfx) this.nextStall = 0;
    else if (game.stalling) {
      if (now >= this.nextStall) { this.event('stall'); this.nextStall = now + 2.5; }
    }
    if (!this.enabled || !this.volumes.music || !['menu', 'running'].includes(game.status)) return;
    if (this.nextBeat < now) this.nextBeat = now + 0.03;
    while (this.nextBeat < now + 0.2) {
      const offset = this.nextBeat - now;
      for (const note of composeBeat(this.beat, theme, intensity, game.status === 'menu')) {
        this.tone(note.frequency, note.duration, offset, note.type, 'music', note.volume, note.kind);
      }
      this.beat++;
      this.nextBeat += 60 / (theme.bpm * (game.status === 'menu' ? 1.25 : 2));
    }
  }
}
