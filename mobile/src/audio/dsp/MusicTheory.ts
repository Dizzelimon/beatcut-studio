import type { MusicalScale, NoteName, ScaleMode } from '@shared/types/project';

export const NOTE_NAMES: NoteName[] = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const SCALE_INTERVALS: Record<ScaleMode, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  harmonic_minor: [0, 2, 3, 5, 7, 8, 11],
  melodic_minor: [0, 2, 3, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  pentatonic_minor: [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

export interface EnjoykinMelodyPreset {
  id: string;
  label: string;
  degrees: number[];
}

export const ENJOYKIN_MELODY_PRESETS: EnjoykinMelodyPreset[] = [
  { id: 'pop_hit', label: 'Поп-хит', degrees: [0, 2, 4, 3, 2, 0, 4, 2] },
  { id: 'epic_up', label: 'Эпик вверх', degrees: [0, 1, 2, 3, 4, 5, 6, 7] },
  { id: 'sad_wave', label: 'Грустная волна', degrees: [4, 3, 2, 0, 2, 1, 0, -1] },
  { id: 'meme_bounce', label: 'Ритмичный вокал', degrees: [0, 4, 0, 5, 4, 2, 3, 0] },
  { id: 'robot_flat', label: 'Робот на одной ноте', degrees: [0, 0, 0, 0, 0, 0, 0, 0] },
];

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidi(freq: number): number {
  return 69 + 12 * Math.log2(Math.max(20, freq) / 440);
}

export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12];
  const octave = Math.floor(rounded / 12) - 1;
  return `${name}${octave}`;
}

export function noteNameToMidi(note: string): number | null {
  const m = /^([A-G]#?)(-?\d)$/.exec(note.trim().toUpperCase());
  if (!m) return null;
  const idx = NOTE_NAMES.indexOf(m[1] as NoteName);
  if (idx < 0) return null;
  const octave = Number(m[2]);
  return (octave + 1) * 12 + idx;
}

export function getScalePitchClasses(scale: MusicalScale): Set<number> {
  const rootIdx = NOTE_NAMES.indexOf(scale.root);
  const intervals = SCALE_INTERVALS[scale.mode] ?? SCALE_INTERVALS.minor;
  return new Set(intervals.map((iv) => (rootIdx + iv) % 12));
}

export function snapMidiToScale(midi: number, scale: MusicalScale): number {
  const allowed = getScalePitchClasses(scale);
  const base = Math.round(midi);
  let best = base;
  let bestDist = Infinity;
  for (let delta = -6; delta <= 6; delta++) {
    const candidate = base + delta;
    const pc = ((candidate % 12) + 12) % 12;
    if (!allowed.has(pc)) continue;
    const dist = Math.abs(candidate - midi);
    if (dist < bestDist) {
      bestDist = dist;
      best = candidate;
    }
  }
  return best;
}

export function scaleDegreeToMidi(scale: MusicalScale, degree: number, baseOctave = 3): number {
  const rootIdx = NOTE_NAMES.indexOf(scale.root);
  const intervals = SCALE_INTERVALS[scale.mode] ?? SCALE_INTERVALS.minor;
  const len = intervals.length;
  const octaveShift = Math.floor(degree / len);
  const degInScale = ((degree % len) + len) % len;
  const baseMidi = (baseOctave + 1) * 12 + rootIdx;
  return baseMidi + octaveShift * 12 + intervals[degInScale];
}

export function getScaleNotesInRange(
  scale: MusicalScale,
  minMidi = 45,
  maxMidi = 72,
): Array<{ midi: number; name: string }> {
  const allowed = getScalePitchClasses(scale);
  const out: Array<{ midi: number; name: string }> = [];
  for (let m = minMidi; m <= maxMidi; m++) {
    if (allowed.has(((m % 12) + 12) % 12)) {
      out.push({ midi: m, name: midiToNoteName(m) });
    }
  }
  return out;
}
