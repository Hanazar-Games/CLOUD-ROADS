import { afterEach, expect, it, vi } from 'vitest';
import { AudioSystem } from '../src/audio/AudioSystem';
import { AudioEngine } from '../src/aviation/audio.js';
import { MetroAudio } from '../src/metro/MetroAudio';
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

it('starts with effects but no score and derives squeal from real curvature and speed', () => {
  vi.stubGlobal('document', { hidden: false, hasFocus: () => true });
  vi.spyOn(AudioEngine.prototype, 'unlock').mockResolvedValue(true);
  const update = vi.spyOn(AudioEngine.prototype, 'update');
  const host = new AudioSystem(), audio = new MetroAudio(host), train = new MetroPhysics();
  expect(host.enabled && host.sfxVolume > 0 && audio.enabled).toBe(true);
  expect(host.musicMixed || audio.music).toBe(false);
  audio.toggleMusic();
  expect(audio.music && audio.volume('music') > 0).toBe(true);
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

it('does not replay the opening melody when boarding an already open train', () => {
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
  audio.update(train, true, true, false);
  expect(tone).toHaveBeenCalled();
  audio.dispose();
});
