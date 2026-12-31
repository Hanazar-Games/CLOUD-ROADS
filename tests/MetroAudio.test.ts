import { afterEach, expect, it, vi } from 'vitest';
import { AudioSystem } from '../src/audio/AudioSystem';
import { AudioEngine } from '../src/aviation/audio.js';
import { MetroAudio, passingTrain, railListener, readRailMix, storeRailMix } from '../src/metro/MetroAudio';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { railWorld } from '../src/metro/RailFrame';
import { MetroLine } from '../src/metro/MetroLine';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { MetroPhysics } from '../src/metro/MetroPhysics';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each(['pause', 'blur', 'mute', 'volume', 'dispose'])('cancels a pending rail horn across %s', async action => {
  vi.stubGlobal('document', { hidden: false, hasFocus: () => true });
  const host = new AudioSystem(), train = new MetroPhysics();
  host.enabled = true;
  let resume!: (ok: boolean) => void;
  const pending = new Promise<boolean>(resolve => { resume = resolve; });
  vi.spyOn(AudioEngine.prototype, 'unlock').mockReturnValue(pending);
  const tone = vi.spyOn(AudioEngine.prototype, 'tone').mockImplementation(() => {});
  const audio = new MetroAudio(host);
  audio.horn(train);
  if (action === 'pause') { audio.setPaused(true); audio.setPaused(false); }
  if (action === 'blur') { audio.setBackground(true); audio.setBackground(false); }
  if (action === 'mute') { audio.toggle(); audio.toggle(); }
  if (action === 'volume') { audio.setVolume('railHorn', 0); audio.setVolume('railHorn', 1); }
  if (action === 'dispose') audio.dispose();
  resume(true);
  await pending;
  expect(tone).not.toHaveBeenCalled();
  if (action !== 'dispose') {
    audio.horn(train);
    await pending;
    expect(tone).toHaveBeenCalled();
    audio.dispose();
  }
  host.dispose();
});

it('hears the nearest carriage in free view and pans other traffic independently', () => {
  vi.stubGlobal('document', { hidden: false, hasFocus: () => true });
  vi.spyOn(AudioEngine.prototype, 'unlock').mockResolvedValue(true);
  const update = vi.spyOn(AudioEngine.prototype, 'update');
  const host = new AudioSystem(), audio = new MetroAudio(host);
  const train = new MetroPhysics(new MetroLine(), { carLength: 25, cars: 25, doors: 5 });
  train.resetAt(22000);
  train.speed = 22;
  const rear = train.carTrack(0), other = new MetroPhysics(train.line);
  const sample = (height: number, rightZ = 1) => {
    audio.update(train, true, false, false, [other], { ...rear, y: rear.y + height, z: rear.z - 6, rightX: 0, rightZ, free: true });
    return update.mock.calls.at(-1)![0].rail;
  };
  const close = sample(1.4);
  expect(close.distanceGain).toBeGreaterThan(.9);
  expect(close.pan).toBeGreaterThan(.5);
  expect(sample(1.4, -1).pan).toBeLessThan(-.5);
  expect(sample(90).distanceGain).toBeLessThan(.25);
  expect(sample(750).distanceGain).toBe(0);
  other.resetAt(rear.s); other.speed = 30;
  expect(sample(1.4).passing).toBeGreaterThan(.3);
  audio.setVolume('friction', 0);
  expect(sample(1.4).friction).toBe(0);
  expect(sample(1.4).rolling).toBeGreaterThan(0);
  audio.dispose(); host.dispose();
});

it('keeps the active pass audible on the platform after leaving a train, with rail mix and camera pan', () => {
  const train = new MetroPhysics(), other = new MetroPhysics(train.line);
  const station = train.line.stationAt(8), rail = train.line.track(station.x), elevation = 750;
  const listener = { ...railWorld(rail.x, rail.z - 5), y: elevation + rail.y + 2.64 };
  train.resetAt(station.x);
  other.lane = 1; other.direction = -1;
  other.resetAt(station.x + 5); other.speed = 25;
  const parked = new MetroPhysics(train.line);
  parked.resetAt(station.x);
  const pass = (right: number, mix = 1) => passingTrain(train, [parked, other], train.x,
    railListener(listener, { x: right, z: 0 }, elevation, true), mix);
  const initial = pass(1);
  expect(initial.passing).toBeGreaterThan(.25);
  expect(initial.passPan).toBeGreaterThan(.5);
  expect(pass(-1).passPan).toBeCloseTo(-initial.passPan);
  expect(pass(1, .2).passing).toBeCloseTo(initial.passing * .2);
  expect(pass(1, 0).passing).toBe(0);
  other.resetAt(station.x + 550); other.speed = 25;
  expect(pass(1).passing).toBe(0);
});

it('follows an opposing cab through a pass, and separates wheel noise from maglev', () => {
  vi.stubGlobal('document', { hidden: false, hasFocus: () => true });
  vi.spyOn(AudioEngine.prototype, 'unlock').mockResolvedValue(true);
  const update = vi.spyOn(AudioEngine.prototype, 'update');
  const host = new AudioSystem(), audio = new MetroAudio(host), train = new MetroPhysics();
  const other = new MetroPhysics(train.line);
  train.resetAt(23500); train.speed = 25;
  other.lane = 1; other.direction = -1;
  const sample = (distance: number) => {
    other.resetAt(train.x + distance); other.speed = 23;
    audio.update(train, true, false, false, [other]);
    return update.mock.calls.at(-1)![0].rail;
  };
  const approach = sample(120), alongside = sample(0), leaving = sample(-120);
  expect(approach.doppler).toBeGreaterThan(1);
  expect(leaving.doppler).toBeLessThan(1);
  expect(alongside.passing).toBeGreaterThan(approach.passing);
  expect(sample(1600).passing).toBe(0);
  const cab = train.carFrame(train.drivingCabIndex).front.s - train.x;
  expect(sample(cab - other.couplerOffset(0)).passGap).toBeGreaterThan(sample(cab - other.carOffset(0)).passGap);
  expect(sample(1600).passGap).toBe(0);
  train.model = 'steel';
  expect(sample(0).rolling).toBeGreaterThan(approach.rolling);
  train.model = 'maglev';
  expect(sample(0).rolling).toBe(0);
  audio.dispose(); host.dispose();
});

it('shortens the first reflection in a narrow bore and widens it at the station', () => {
  vi.stubGlobal('document', { hidden: false, hasFocus: () => true });
  vi.spyOn(AudioEngine.prototype, 'unlock').mockResolvedValue(true);
  const update = vi.spyOn(AudioEngine.prototype, 'update');
  const host = new AudioSystem(), audio = new MetroAudio(host);
  const line = new MetroLine({ firstGap: 1400, secondGap: 1400, track: readRailGeometry({ structure: 'underground' }) });
  const train = new MetroPhysics(line);
  const delayAt = (dx: number) => {
    train.resetAt(line.stationX(8) + dx - train.length / 2);
    audio.update(train, true, false, true);
    return update.mock.calls.at(-1)![0].rail.reflectionDelay;
  };
  expect(delayAt(180)).toBeGreaterThan(.03);
  expect(delayAt(180)).toBeLessThan(delayAt(0));
  const terminal = line.terminal.x - line.stationX(8);
  expect(delayAt(terminal + 460)).toBeLessThan(delayAt(terminal));
  audio.dispose(); host.dispose();
});

it('tracks actual viaduct joints and fades tunnel pressure on both sides of a portal', () => {
  vi.stubGlobal('document', { hidden: false, hasFocus: () => true });
  vi.spyOn(AudioEngine.prototype, 'unlock').mockResolvedValue(true);
  const update = vi.spyOn(AudioEngine.prototype, 'update');
  const tone = vi.spyOn(AudioEngine.prototype, 'tone').mockImplementation(() => {});
  const host = new AudioSystem(), audio = new MetroAudio(host);
  const line = new HeightFunction('CLOUD-ROAD-001').metroLine, train = new MetroPhysics(line);
  const sample = (position: number, speed = 26) => {
    train.resetAt(position);
    train.resetAt(2 * position - train.carFrame(train.drivingCabIndex).front.s);
    train.speed = speed;
    audio.update(train, true, false, line.inTunnel(position));
    return update.mock.calls.at(-1)![0].rail;
  };
  const joint = Math.ceil((line.sharedBridge!.start + 100) / 48) * 48, portal = line.stationX(27) + line.geometry.tunnelLength / 2;
  expect(sample(joint - 2).bridge).toBeGreaterThan(.8);
  sample(joint + 2);
  expect(tone.mock.calls.some(call => call[0] < 100 && call[7] === 'runway')).toBe(true);
  tone.mockClear();
  train.model = 'maglev';
  sample(joint - 2);
  expect(tone).not.toHaveBeenCalled();
  const outside = sample(portal + 90), entering = sample(portal + 5), within = sample(portal - 5);
  expect(entering.bridge).toBe(0);
  expect(entering.pressure).toBeGreaterThan(outside.pressure);
  expect(within.pressure).toBeGreaterThan(0);
  expect(entering.echo).toBeGreaterThan(outside.echo);
  expect(within.echo).toBeGreaterThan(entering.echo);
  expect(sample(portal - 5, 0).pressure).toBe(0);
  audio.dispose(); host.dispose();
});

it('restores a zeroed rail music slider only on explicit unmute and remembers the last audible level', () => {
  vi.stubGlobal('document', { hidden: false, hasFocus: () => true });
  const setItem = vi.fn();
  vi.stubGlobal('localStorage', { getItem: () => '{"music":0}', setItem });
  vi.spyOn(AudioEngine.prototype, 'unlock').mockResolvedValue(true);
  const volume = vi.spyOn(AudioEngine.prototype, 'setVolume');
  const host = new AudioSystem();
  host.musicVolume = .42;
  const audio = new MetroAudio(host);
  expect(audio.music).toBe(false);
  audio.toggleMusic();
  expect(audio.music).toBe(true);
  expect(audio.volume('music')).toBe(.42);
  expect(volume).toHaveBeenLastCalledWith('music', .42);
  audio.setVolume('music', .67);
  audio.setVolume('music', 0);
  expect(audio.music).toBe(false);
  expect(volume).toHaveBeenLastCalledWith('music', 0);
  audio.toggleMusic();
  expect(volume).toHaveBeenLastCalledWith('music', .67);
  expect(JSON.parse(setItem.mock.lastCall![1]).music).toBe(.67);
  audio.dispose(); host.dispose();
});

it('does not start train music when the global music layers are all muted', () => {
  vi.stubGlobal('document', { hidden: false, hasFocus: () => true });
  vi.spyOn(AudioEngine.prototype, 'unlock').mockResolvedValue(true);
  const host = new AudioSystem();
  host.musicVolume = .4;
  host.melodyVolume = host.harmonyVolume = host.rhythmVolume = host.bassVolume = 0;
  const audio = new MetroAudio(host);
  expect(audio.music).toBe(false);
  expect(audio.enabled).toBe(true);
  audio.toggleMusic();
  expect(audio.music).toBe(true);
  audio.dispose(); host.dispose();
});

it('starts with effects but no score and derives squeal from real curvature and speed', () => {
  vi.stubGlobal('document', { hidden: false, hasFocus: () => true });
  vi.spyOn(AudioEngine.prototype, 'unlock').mockResolvedValue(true);
  const update = vi.spyOn(AudioEngine.prototype, 'update');
  const host = new AudioSystem(), audio = new MetroAudio(host), train = new MetroPhysics();
  expect(host.enabled && host.sfxVolume > 0 && audio.enabled).toBe(true);
  expect(host.musicMixed || audio.music).toBe(false);
  audio.toggleMusic();
  expect(audio.music && audio.volume('music') > 0).toBe(true);
  expect(audio.volume('echo')).toBeGreaterThan(0);
  audio.update(train, true, false, true);
  const tunnel = update.mock.calls.at(-1)![0].rail.echo;
  audio.update(train, true, true, true);
  expect(update.mock.calls.at(-1)![0].rail.echo).toBeLessThan(tunnel);
  audio.setVolume('echo', 0);
  audio.update(train, true, false, true);
  expect(update.mock.calls.at(-1)![0].rail.echo).toBe(0);
  const curve = vi.spyOn(train.line, 'curvature').mockReturnValue(0);
  const level = () => {
    audio.update(train, true, false, false);
    return update.mock.calls.at(-1)![0].rail.squeal;
  };
  train.speed = 14;
  expect(level()).toBe(0);
  curve.mockReturnValue(.002);
  const gentle = level();
  expect(gentle).toBeGreaterThan(0);
  curve.mockReturnValue(-.007);
  expect(level()).toBeGreaterThan(gentle);
  train.model = 'maglev';
  expect(level()).toBe(0);
  expect(update.mock.calls.at(-1)![0].onGround).toBe(false);
  train.model = 'steel';
  expect(level()).toBeGreaterThan(0);
  train.speed = 0;
  expect(level()).toBe(0);
  audio.dispose(); host.dispose();
});

it('plays distinct door cues, latch and brake air sounds on SFX buses with music off', () => {
  vi.stubGlobal('document', { hidden: false, hasFocus: () => true });
  vi.spyOn(AudioEngine.prototype, 'unlock').mockResolvedValue(true);
  const tone = vi.spyOn(AudioEngine.prototype, 'tone').mockImplementation(() => {});
  const audio = new MetroAudio(new AudioSystem()), train = new MetroPhysics();
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) { train.step(.05); audio.update(train, true, true, false); }
  };
  const notes = () => tone.mock.calls.filter(call => call[7] === 'railDoor' && call[6] === 'tone').map(call => call[0]);
  step(); train.toggleDoors(); step();
  expect(notes().length).toBeGreaterThanOrEqual(2);
  const opening = notes();
  step(45); tone.mockClear();
  train.toggleDoors(); step();
  expect(notes()).not.toEqual(opening);
  expect(notes().length).toBeGreaterThanOrEqual(2);
  tone.mockClear(); step(65);
  expect(tone.mock.calls.some(call => call[7] === 'railDoor' && call[6] === 'mechanical')).toBe(true);
  for (const notch of [3, 0]) {
    tone.mockClear(); train.setAirBrake(notch); step(8);
    expect(tone.mock.calls.some(call => call[7] === 'mechanical' && call[6] === 'air')).toBe(true);
  }
  audio.dispose();
});

it.each(['railDoor', 'mechanical'] as const)('keeps the other interlock cue when %s is muted', muted => {
  vi.stubGlobal('document', { hidden: false, hasFocus: () => true });
  vi.spyOn(AudioEngine.prototype, 'unlock').mockResolvedValue(true);
  const tone = vi.spyOn(AudioEngine.prototype, 'tone').mockImplementation(() => {});
  const audio = new MetroAudio(new AudioSystem()), train = new MetroPhysics();
  audio.setVolume(muted, 0);
  train.toggleDoors();
  audio.update(train, true, true, false);
  train.toggleDoors();
  tone.mockClear();
  for (let i = 0; i < 80; i++) { train.step(.05); audio.update(train, true, true, false); }
  expect(tone.mock.calls.filter(call => call[0] === 680 || call[0] === 1190).map(call => call[7]))
    .toEqual([muted === 'railDoor' ? 'mechanical' : 'railDoor']);
  audio.dispose();
});

it('retains the selected mix when boarding and leaving a train with storage full', () => {
  vi.stubGlobal('document', { hidden: false, hasFocus: () => true });
  vi.spyOn(AudioEngine.prototype, 'unlock').mockResolvedValue(true);
  let full = true;
  vi.stubGlobal('localStorage', { getItem: () => '{"echo":0.2}', setItem() { if (full) throw new Error('quota'); } });
  storeRailMix({ echo: .9, friction: .3 });
  const audio = new MetroAudio(new AudioSystem());
  expect(audio.volume('echo')).toBe(.9);
  audio.setVolume('friction', .6);
  audio.saveVolumes();
  audio.dispose();
  expect(readRailMix()).toEqual({ echo: .9, friction: .6 });
  full = false;
  storeRailMix({ echo: .2 });
  expect(readRailMix()).toEqual({ echo: .2 });
});

it('skips an already open door but warns exactly once when closing during a camera change', () => {
  vi.stubGlobal('document', { hidden: false, hasFocus: () => true });
  vi.spyOn(AudioEngine.prototype, 'unlock').mockResolvedValue(true);
  const tone = vi.spyOn(AudioEngine.prototype, 'tone').mockImplementation(() => {});
  const train = new MetroPhysics();
  train.toggleDoors();
  for (let i = 0; i < 40; i++) train.step(.05);
  const audio = new MetroAudio(new AudioSystem());
  audio.update(train, true, true, false);
  expect(tone).not.toHaveBeenCalled();
  train.toggleDoors();
  const listener = { ...train.carTrack(0), rightX: 1, rightZ: 0, free: true };
  expect(train.doorMoving).toBe(false);
  audio.update(train, true, false, false, [], listener);
  const warnings = () => tone.mock.calls.filter(call => call[7] === 'railDoor' && call[0] === 1660);
  expect(warnings()).toHaveLength(1);
  for (let i = 0; i < 10; i++) { train.step(.05); audio.update(train, true, true, false); }
  expect(warnings()).toHaveLength(1);
  audio.dispose();
});
