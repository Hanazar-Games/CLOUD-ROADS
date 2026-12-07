export const radioStations = [
  { name: '山间漫游', style: 'ambient', pace: 0.8, pitch: 1, wave: 'sine' },
  { name: '清晨微光', style: 'ambient', pace: 1.05, pitch: 1.12246, wave: 'sine' },
  { name: '雨中旅途', style: 'night', pace: 0.75, pitch: 1.1892, wave: 'sine' },
  { name: '森林回响', style: 'ambient', pace: 0.9, pitch: 0.8909, wave: 'triangle' },
  { name: '金色海岸', style: 'motion', pace: 0.9, pitch: 1, wave: 'sine' },
  { name: '深夜电台', style: 'night', pace: 0.65, pitch: 0.8909, wave: 'triangle' },
  { name: '逐光公路', style: 'motion', pace: 1.2, pitch: 1.12246, wave: 'triangle' },
  { name: '云上漂流', style: 'ambient', pace: 0.6, pitch: 1.3348, wave: 'sine' },
  { name: '沙漠旅人', style: 'night', pace: 1.1, pitch: 1.3348, wave: 'sine' },
  { name: '回家方向', style: 'motion', pace: 1.4, pitch: 0.8909, wave: 'triangle' },
] as const;

const note = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
// Close-position voicings keep chord changes smooth while the bass plays the roots.
const chords = [
  { voicing: [55, 59, 60, 64].map(note), root: note(36) }, // Cmaj7
  { voicing: [55, 57, 60, 64].map(note), root: note(33) }, // Am7
  { voicing: [53, 57, 60, 64].map(note), root: note(41) }, // Fmaj7
  { voicing: [55, 57, 62, 67].map(note), root: note(43) }, // Gsus2
  { voicing: [53, 57, 60, 62].map(note), root: note(38) }, // Dm7
  { voicing: [55, 59, 62, 64].map(note), root: note(40) }, // Em7
  { voicing: [55, 58, 62, 65].map(note), root: note(43) }, // Gm7
  { voicing: [53, 56, 60, 63].map(note), root: note(41) }, // Fm7
] as const;
const arrangements = [
  { chords: [0, 2, 1, 3, 0, 4, 2, 3], notes: [2, -1, 3, 1, 2, -1, 0, -1], bpm: 76, pulse: .15 },
  { chords: [2, 0, 3, 1, 2, 5, 4, 3], notes: [1, 2, 3, -1, 2, 0, 1, -1], bpm: 82, pulse: .20 },
  { chords: [1, 5, 4, 2, 1, 4, 5, 1], notes: [1, -1, 2, -1, 3, 2, 0, -1], bpm: 72, pulse: .36 },
  { chords: [0, 4, 2, 0, 5, 1, 2, 3], notes: [0, 2, -1, 1, 3, -1, 2, -1], bpm: 72, pulse: .13 },
  { chords: [0, 3, 1, 2, 4, 0, 2, 3], notes: [2, 3, 1, 2, 0, -1, 1, 3], bpm: 108, pulse: .76 },
  { chords: [4, 6, 7, 4, 4, 7, 6, 4], notes: [2, -1, 1, 3, 2, -1, -1, 0], bpm: 70, pulse: .35 },
  { chords: [1, 2, 0, 3, 1, 4, 0, 3], notes: [1, 2, 3, 2, 0, 1, -1, 3], bpm: 114, pulse: .84 },
  { chords: [2, 4, 0, 5, 2, 0, 1, 3], notes: [3, -1, 2, 1, 2, -1, 0, -1], bpm: 69, pulse: .12 },
  { chords: [4, 1, 7, 6, 4, 7, 1, 4], notes: [0, -1, 1, 3, 2, -1, 1, -1], bpm: 86, pulse: .42 },
  { chords: [3, 2, 0, 1, 4, 3, 2, 0], notes: [3, 1, 2, -1, 0, 2, 1, 2], bpm: 100, pulse: .68 },
] as const;

type MusicStyle = typeof radioStations[number]['style'];
export const radioBpm = (station: number): number => arrangements[station - 1].bpm;

export function driveScore(station: number, style: MusicStyle, beats: number) {
  const channel = radioStations[station - 1], arrangement = arrangements[station - 1];
  const bar = Math.floor(beats / 4), beat = beats % 4, phase = beat % 1;
  const chord = chords[arrangement.chords[bar % arrangement.chords.length]];
  const transpose = channel.pitch * (style === 'night' ? .75 : style === 'motion' ? 1.12246 : 1);
  const step = Math.floor(beat * 2), index = arrangement.notes[(step + (bar % 4 === 3 ? 2 : 0)) % 8];
  const melodyAttack = Math.exp(-(beat * 2 % 1) * (style === 'night' ? 3.1 : 4.5));
  const groove = arrangement.pulse * (style === 'motion' ? 1.15 : style === 'night' ? .62 : .4);
  const downbeat = Math.floor(beat) % 2 === 0;
  return {
    pad: chord.voicing, transpose,
    bassFrequency: chord.root * transpose * (beat > 3 && bar % 2 === 1 ? 1.5 : 1),
    bassGain: (style === 'motion' ? .075 : .045) * (.55 + .45 * Math.exp(-phase * 3)),
    melodyFrequency: chord.voicing[Math.max(0, index)] * transpose * 2,
    melodyGain: index < 0 ? 0 : (style === 'night' ? .026 : .048) * melodyAttack * (step % 2 ? .74 : 1),
    rhythmGain: groove * Math.exp(-(beat * 2 % 1) * 22) * (step % 2 ? .010 : .021),
    kickFrequency: 47 + 44 * Math.exp(-phase * 25),
    kickGain: downbeat ? groove * .082 * Math.exp(-phase * 13) : 0,
  };
}
