import { NOTE_NAMES, SCALE_INTERVALS } from '@audio/dsp/MusicTheory';
import type { InstrumentNote } from '@shared/types/instrument';
import type { NoteName, ScaleMode } from '@shared/types/project';
import type { ChordEvent, GenreProfile, MoodEffect, SeededRandom } from './types';

export interface ScaleCandidate {
  root: NoteName;
  mode: ScaleMode;
  confidence: number;
}

export function scalePitchClasses(root: NoteName, mode: ScaleMode): number[] {
  const rootIdx = NOTE_NAMES.indexOf(root);
  const intervals = SCALE_INTERVALS[mode] ?? SCALE_INTERVALS.minor;
  return intervals.map((iv) => (rootIdx + iv) % 12);
}

export function degreeToMidi(root: NoteName, mode: ScaleMode, degree: number, octave = 4): number {
  const rootIdx = NOTE_NAMES.indexOf(root);
  const intervals = SCALE_INTERVALS[mode] ?? SCALE_INTERVALS.minor;
  const len = intervals.length;
  const octShift = Math.floor(degree / len);
  const idx = ((degree % len) + len) % len;
  return (octave + 1 + octShift) * 12 + rootIdx + intervals[idx];
}

export function snapToScale(midi: number, root: NoteName, mode: ScaleMode): number {
  const pcs = new Set(scalePitchClasses(root, mode));
  const base = Math.round(midi);
  for (let d = 0; d <= 6; d++) {
    if (pcs.has(((base + d) % 12 + 12) % 12)) return base + d;
    if (pcs.has(((base - d) % 12 + 12) % 12)) return base - d;
  }
  return base;
}

/**
 * Определяет наиболее вероятные тональности по списку MIDI-нот (для сценария №6 — сопровождение мелодии).
 */
export function detectScaleFromNotes(notes: InstrumentNote[]): ScaleCandidate[] {
  if (!notes.length) return [{ root: 'C', mode: 'minor', confidence: 0.5 }];
  const weights = new Float64Array(12);
  let total = 0;
  for (const n of notes) {
    const pc = ((Math.round(n.midi) % 12) + 12) % 12;
    const w = Math.max(0.25, n.lengthSteps) * (n.velocity || 0.8);
    weights[pc] += w;
    total += w;
  }
  const firstPc = ((Math.round(notes[0].midi) % 12) + 12) % 12;
  const lastPc = ((Math.round(notes[notes.length - 1].midi) % 12) + 12) % 12;

  const modes: ScaleMode[] = ['minor', 'major', 'harmonic_minor', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'pentatonic_minor'];
  const candidates: ScaleCandidate[] = [];

  for (const root of NOTE_NAMES) {
    const rootIdx = NOTE_NAMES.indexOf(root);
    for (const mode of modes) {
      const pcs = new Set(scalePitchClasses(root, mode));
      let inScale = 0;
      for (let pc = 0; pc < 12; pc++) {
        if (pcs.has(pc)) inScale += weights[pc];
      }
      let score = total > 0 ? inScale / total : 0;
      if (rootIdx === firstPc) score += 0.08;
      if (rootIdx === lastPc) score += 0.1;
      if (mode === 'minor' || mode === 'major') score += 0.03;
      candidates.push({ root, mode, confidence: Math.min(0.99, Math.round(score * 100) / 100) });
    }
  }
  return candidates.sort((a, b) => b.confidence - a.confidence).slice(0, 5);
}

/**
 * Применяет Voice Leading: переносит ноты аккорда на ближайшие октавы к предыдущему аккорду,
 * чтобы избежать резких неестественных скачков.
 */
function applyVoiceLeading(prevNotes: number[] | null, rawNotes: number[], minMidi = 48, maxMidi = 74): number[] {
  if (!prevNotes || prevNotes.length === 0) {
    return rawNotes.map((n) => {
      let v = n;
      while (v < minMidi) v += 12;
      while (v > maxMidi) v -= 12;
      return v;
    }).sort((a, b) => a - b);
  }
  const prevCenter = prevNotes.reduce((s, n) => s + n, 0) / prevNotes.length;
  const voiced = rawNotes.map((n) => {
    let best = n;
    let bestDist = Infinity;
    for (let oct = -2; oct <= 2; oct++) {
      const cand = n + oct * 12;
      if (cand < minMidi || cand > maxMidi) continue;
      const dist = Math.abs(cand - prevCenter);
      if (dist < bestDist) {
        bestDist = dist;
        best = cand;
      }
    }
    return best;
  });
  return Array.from(new Set(voiced)).sort((a, b) => a - b);
}

/**
 * Генерирует гармоническую последовательность с функциональной логикой, обращениями и Voice Leading.
 */
export function generateChordProgression(
  root: NoteName,
  mode: ScaleMode,
  bars: number,
  chordCount: number,
  genre: GenreProfile,
  mood: MoodEffect,
  complexity: number,
  dissonance: number,
  rng: SeededRandom,
): ChordEvent[] {
  const scaleLen = (SCALE_INTERVALS[mode] ?? SCALE_INTERVALS.minor).length;
  const count = Math.max(2, Math.min(8, chordCount));
  const barsPerChord = Math.max(1, Math.round(bars / count));

  // Functional transition matrix by scale degree (0 = tonic, 3 = subdominant, 4 = dominant, 5 = submediant)
  const transitions: Record<number, number[]> = {
    0: [5, 3, 4, 2, 6, 1],
    1: [4, 6, 3, 0],
    2: [5, 3, 4, 1],
    3: [4, 0, 1, 6, 5],
    4: [0, 5, 3, 2],
    5: [3, 1, 4, 2, 0],
    6: [0, 5, 2, 4],
  };

  const degrees: number[] = [0];
  for (let i = 1; i < count; i++) {
    const prev = degrees[i - 1] % Math.min(7, scaleLen);
    const pool = transitions[prev] ?? [0, 3, 4, 5];
    let nextDeg = rng.pick(pool) % scaleLen;
    // Last chord favors tension (dominant / flat-VII / subdominant) to resolve back to tonic
    if (i === count - 1 && rng.chance(0.75)) {
      nextDeg = rng.pick([4, 6, 3, 1]) % scaleLen;
    }
    // Dark / Phrygian genres love flat-II (degree 1) or bVI (degree 5) tension
    if ((mode === 'phrygian' || mood.tensionDelta > 0.25) && i === count - 1 && rng.chance(0.45)) {
      nextDeg = 1 % scaleLen;
    }
    degrees.push(nextDeg);
  }

  const events: ChordEvent[] = [];
  let prevVoicing: number[] | null = null;
  let currentBar = 0;

  while (currentBar < bars) {
    const idx = Math.floor(currentBar / barsPerChord) % degrees.length;
    const deg = degrees[idx];
    const dur = Math.min(barsPerChord, bars - currentBar);
    const rootMidi = degreeToMidi(root, mode, deg, 3);
    const thirdMidi = degreeToMidi(root, mode, deg + 2, 3);
    const fifthMidi = degreeToMidi(root, mode, deg + 4, 3);
    const raw = [rootMidi, thirdMidi, fifthMidi];

    const thirdIv = (thirdMidi - rootMidi + 12) % 12;
    let quality: ChordEvent['quality'] = thirdIv === 4 ? 'maj' : 'min';

    // Extensions: 7th, add9, sus2/sus4 based on genre & harmonic complexity
    const extProb = (genre.chordComplexity * 0.6 + complexity * 0.4);
    if (rng.chance(extProb * 0.85)) {
      raw.push(degreeToMidi(root, mode, deg + 6, 3));
      quality = quality === 'maj' ? 'maj7' : 'min7';
    }
    if (rng.chance(extProb * 0.4)) {
      raw.push(degreeToMidi(root, mode, deg + 8, 3));
      quality = 'add9';
    } else if (rng.chance(0.18 + dissonance * 0.25)) {
      // Sus2 or Sus4 substitution
      raw[1] = degreeToMidi(root, mode, deg + (rng.chance(0.5) ? 1 : 3), 3);
      quality = raw[1] - rootMidi === 2 ? 'sus2' : 'sus4';
    }

    const voiced = applyVoiceLeading(prevVoicing, raw);
    prevVoicing = voiced;
    const bassMidi = degreeToMidi(root, mode, deg, 2);

    events.push({
      bar: currentBar,
      durationBars: dur,
      rootMidi,
      degree: deg,
      quality,
      notes: voiced,
      bassMidi,
    });
    currentBar += dur;
  }

  return events;
}
