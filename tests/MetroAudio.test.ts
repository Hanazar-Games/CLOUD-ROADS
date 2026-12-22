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
