import { SCALE_INTERVALS } from '@audio/dsp/MusicTheory';
import { degreeToMidi, snapToScale, generateChordProgression as cycle } from '@shared/sound/composer/theory';
import type { NoteName, ScaleMode } from '@shared/types/project';
import type { InstrumentNote } from '@shared/types/instrument';
import type {
  ChordEvent,
  GenreProfile,
  CompositionConfig,
  CompositionSection,
  MoodEffect,
  SeededRandom,
} from './types';
export * from '@shared/sound/composer/theory';
export function register(midi: number, low: number, high: number, aim = (low + high) / 2): number {
  const center = midi + 12 * Math.round((aim - midi) / 12);
  return center < low
    ? center + 12 * Math.ceil((low - center) / 12)
    : center > high
      ? center - 12 * Math.ceil((center - high) / 12)
      : center;
}
export const pc = (n: number) => ((n % 12) + 12) % 12;
export const chordTone = (midi: number, ch: ChordEvent) => ch.notes.some((n) => pc(n) === pc(midi));
export const chordAt = (list: ChordEvent[], bar: number) =>
  list.find((ch) => bar >= ch.bar && bar < ch.bar + ch.durationBars) ?? list[0];
function quality(notes: number[], root: number): ChordEvent['quality'] {
  const has = (n: number) => notes.some((v) => pc(v - root) === n);
  if (has(3) && has(6)) return 'dim';
  if (has(4) && has(8)) return 'aug';
  if (!has(3) && !has(4)) return has(2) ? 'sus2' : 'sus4';
  if (has(10) && has(4)) return 'dom7';
  if (has(11) && has(4)) return 'maj7';
  if (has(10) && has(3)) return 'min7';
  return has(2) ? 'add9' : has(4) ? 'maj' : 'min';
}
function voicing(raw: number[], previous: number[]): number[] {
  let best: number[] = [],
    cost = Infinity;
  for (let inv = 0; inv < raw.length; inv++) {
    const arr = [...raw.slice(inv), ...raw.slice(0, inv).map((n) => n + 12)];
    for (let i = 1; i < arr.length; i++) while (arr[i] <= arr[i - 1]) arr[i] += 12;
    const shift = 12 * Math.round((55 - arr[0]) / 12);
    for (const delta of [shift - 12, shift, shift + 12]) {
      const notes = arr.map((n) => n + delta);
      if (notes[0] < 46 || notes.at(-1)! > 78) continue;
      const move = notes.reduce((s, n, i) => s + Math.abs(n - (previous[i] ?? 52 + 4 * i)), 0);
      const penalty = notes.reduce((s, n, i) => s + (i > 0 && n - notes[i - 1] < 3 && n < 59 ? 6 : 0), 0);
      if (move + penalty < cost) {
        best = notes;
        cost = move + penalty;
      }
    }
  }
  return best.length ? best : raw.map((n) => register(n, 48, 74)).sort((a, b) => a - b);
}
export function phraseHarmony(
  sections: CompositionSection[],
  root: NoteName,
  mode: ScaleMode,
  genre: GenreProfile,
  mood: MoodEffect,
  c: CompositionConfig,
  rng: SeededRandom,
  guide: InstrumentNote[] = [],
): ChordEvent[] {
  const count = Math.max(2, Math.min(8, Math.round(c.chordCount))),
    len = SCALE_INTERVALS[mode].length;
  const warm = ['lofi_hiphop', 'chillout', 'deep_house'].includes(genre.id);
  const sparse = ['phonk', 'drill', 'trap', 'halftime', 'psy', 'ambient'].includes(genre.rhythmFeel);
  const hold =
    c.chordBars ||
    (guide.length
      ? 1
      : genre.rhythmFeel === 'ambient'
        ? 4
        : sparse
          ? rng.pick([2, 2, 4])
          : warm
            ? 1
            : rng.pick([1, 2]));
  const base = cycle(
    root,
    mode,
    count,
    count,
    genre,
    mood,
    c.harmonicComplexity,
    c.dissonance,
    rng.fork('changes'),
  ).map((x) => x.degree);
  if (count === 4 && warm)
    base.splice(
      0,
      4,
      ...rng.pick([
        [3, 6, 2, 0],
        [0, 3, 5, 4],
        [0, 5, 3, 6],
        [1, 4, 0, 5],
      ]),
    );
  const result: ChordEvent[] = [];
  let prev: number[] = [];
  for (const s of sections) {
    const end = s.startBar + s.bars,
      length = s.type === 'build_up' && !c.chordBars ? Math.min(2, hold) : hold;
    for (let bar = s.startBar; bar < end; bar += length) {
      const size = Math.min(length, end - bar);
      const degree = (d: number) => degreeToMidi(root, mode, d, 3);
      const triad = (d: number) =>
        len === 7
          ? [degree(d), degree(d + 2), degree(d + 4)]
          : [degree(d), snapToScale(degree(d) + 3, root, mode), snapToScale(degree(d) + 7, root, mode)];
      const ix = Math.floor((bar - s.startBar) / length) % base.length;
      let d = base[ix];
      if (s.type === 'bridge' || s.type === 'breakdown') d = base[(ix + 1) % base.length];
      if (s.type === 'outro' && bar + size === end) d = 0;
      if (sparse && s.type === 'drop' && ix % 2 === 0) d = 0;
      if (s.isSecondClimax && ix === count - 1) d = rng.pick([3, 4, 1]) % len;
      const relevant = guide.filter((n) => n.startStep < (bar + size) * 16 && n.startStep + n.lengthSteps > bar * 16);
      if (relevant.length) {
        let best = -Infinity,
          selected = d;
        for (let i = 0; i < Math.min(7, len); i++) {
          const tones = triad(i);
          let score = (i === d ? 1.5 : 0) + (i === 0 ? 0.45 : 0);
          for (const n of relevant) {
            const duration = Math.min((bar + size) * 16, n.startStep + n.lengthSteps) - Math.max(bar * 16, n.startStep);
            const interval = pc(n.midi - degree(i)),
              weight = n.velocity * duration * (n.startStep % 4 === 0 ? 1.5 : 1);
            score +=
              weight *
              (interval === 0
                ? 1.38
                : tones.some((t) => pc(t) === pc(n.midi))
                  ? 1
                  : [1, 6, 11].includes(interval)
                    ? -0.48
                    : 0.08);
          }
          if (score > best) {
            best = score;
            selected = i;
          }
        }
        d = selected;
      }
      const raw = triad(d);
      if (len === 7 && (warm || rng.chance(c.harmonicComplexity * genre.chordComplexity))) raw.push(degree(d + 6));
      if (len === 7 && warm && rng.chance(c.harmonicComplexity * 0.8)) raw.push(degree(d + 8));
      if (!guide.length && len === 7 && !warm && rng.chance(c.dissonance * 0.26)) raw[1] = degree(d + 1);
      const notes = voicing(raw, prev);
      prev = notes;
      result.push({
        bar,
        durationBars: size,
        rootMidi: degree(d),
        degree: d,
        quality: quality(raw, degree(d)),
        notes,
        bassMidi: register(degree(d), 32, 47, 39),
      });
    }
  }
  return result;
}
