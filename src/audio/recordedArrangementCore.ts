import type { BeatGenre, BeatPreset } from './BeatCatalog';
import { RECORDED_BY_ID } from './recordedCatalog';

interface ArrangementStyle {
  genre: BeatGenre;
  root: number;
  progression: readonly [number, number, number, number];
  riff: readonly number[];
  melody: string;
  percussion: string;
  swing: number;
}

const STYLES: ArrangementStyle[] = [
  { genre: 'Хип-хоп', root: 57, progression: [0, 5, 3, 7], riff: [7, 3, 2, 0], melody: 'sax-a3', percussion: 'world-clap-2', swing: 0.13 },
  { genre: 'Трэп', root: 53, progression: [0, 8, 3, 7], riff: [12, 7, 3, 2], melody: 'meta-piano-c4', percussion: 'world-maracas-2', swing: 0.02 },
  { genre: 'Фонк', root: 50, progression: [0, 3, 8, 7], riff: [7, 10, 7, 3], melody: 'swirl-cowbell', percussion: 'world-clap-1', swing: 0 },
  { genre: 'Лоу-фай', root: 57, progression: [0, 5, 8, 3], riff: [0, 2, 3, 7], melody: 'meta-nylon-guitar-c4', percussion: 'world-shaker-1', swing: 0.18 },
  { genre: 'Танцевальные', root: 60, progression: [0, 8, 3, 10], riff: [12, 10, 7, 3], melody: 'meta-steel-guitar-c4', percussion: 'world-tam-2', swing: 0.05 },
  { genre: 'Брейки', root: 52, progression: [0, 10, 5, 8], riff: [7, 3, 10, 12], melody: 'sax-a3', percussion: 'swirl-bongo-high', swing: 0.08 },
  { genre: 'Дрилл', root: 55, progression: [0, 3, 1, 5], riff: [3, 1, 0, 7], melody: 'meta-piano-c4', percussion: 'world-claves-1', swing: 0.05 },
  { genre: 'Афро', root: 57, progression: [0, 3, 8, 7], riff: [7, 10, 12, 10], melody: 'meta-steel-guitar-c4', percussion: 'world-darbuka-1', swing: 0.12 },
  { genre: 'Электро', root: 54, progression: [0, 5, 10, 8], riff: [0, 7, 10, 3], melody: 'meta-nylon-guitar-c4', percussion: 'world-castanets-1', swing: 0 },
];

export interface RecordedArrangement {
  id: string;
  preset: BeatPreset;
  style: ArrangementStyle;
  variant: number;
  name: string;
  key: string;
}

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const makeRecordedArrangements = (presets: readonly BeatPreset[]) => STYLES.flatMap((style): RecordedArrangement[] =>
  presets.filter((preset) => preset.genre === style.genre).slice(0, 2).map((preset, variant) => ({
    id: `live-${preset.id}`, preset, style, variant, name: preset.name,
    key: `${NOTES[style.root % 12]} minor`,
  })),
);

export const ARRANGEMENT_LAYERS = ['Барабаны', 'Бас', 'Клавиши', 'Мелодия', 'Перкуссия'] as const;
export type ArrangementLayer = (typeof ARRANGEMENT_LAYERS)[number];
export type LoopVariation = 'main' | 'alt' | 'fill';

export const JAM_BANK_SLOTS = [
  { layer: 'Барабаны', variation: 'main', label: 'Бит', group: 'Бит', color: '#FF7A3D' },
  { layer: 'Барабаны', variation: 'alt', label: 'Бит · вариант', group: 'Бит', color: '#FF9248' },
  { layer: 'Бас', variation: 'main', label: 'Бас', group: 'Бас', color: '#3DDC97' },
  { layer: 'Бас', variation: 'alt', label: 'Бас · вариант', group: 'Бас', color: '#2AC784' },
  { layer: 'Клавиши', variation: 'main', label: 'Аккорды', group: null, color: '#3D9BFF' },
  { layer: 'Мелодия', variation: 'main', label: 'Мелодия', group: 'Мелодия', color: '#7C5CFF' },
  { layer: 'Мелодия', variation: 'alt', label: 'Мелодия · вариант', group: 'Мелодия', color: '#A675FF' },
  { layer: 'Перкуссия', variation: 'main', label: 'Перкуссия', group: null, color: '#FFC93D' },
] as const satisfies ReadonlyArray<{ layer: ArrangementLayer; variation: LoopVariation; label: string; group: string | null; color: string }>;

const MAIN_REPEATS = 4;
interface SectionPart {
  layer: ArrangementLayer;
  variation: LoopVariation;
}

export const ARRANGEMENT_SECTIONS: ReadonlyArray<{ name: string; repeats: number; parts: SectionPart[] }> = [
  { name: 'Вступление', repeats: 2, parts: [{ layer: 'Клавиши', variation: 'main' }, { layer: 'Перкуссия', variation: 'alt' }] },
  { name: 'Основная часть', repeats: MAIN_REPEATS, parts: ARRANGEMENT_LAYERS.map((layer) => ({ layer, variation: 'main' })) },
  { name: 'Перебивка', repeats: 2, parts: [
    { layer: 'Барабаны', variation: 'fill' }, { layer: 'Бас', variation: 'alt' },
    { layer: 'Клавиши', variation: 'alt' }, { layer: 'Мелодия', variation: 'alt' },
  ] },
];

interface Hit {
  sample: string;
  beat: number;
  gain: number;
  midi?: number;
  length?: number;
}

function makeHits(arr: RecordedArrangement, layer: ArrangementLayer, variation: LoopVariation): Hit[] {
  const { style, preset, variant } = arr;
  const hits: Hit[] = [];
  const alternate = variation === 'alt';
  for (let bar = 0; bar < 2; bar++) {
    const base = bar * 4;
    const chordRoot = style.root + style.progression[bar + variant * 2];
    const third = [3, 8, 10].includes(style.progression[bar + variant * 2]) ? 4 : 3;
    if (layer === 'Барабаны') {
      const electric = style.genre === 'Трэп' || style.genre === 'Дрилл' || style.genre === 'Фонк' || style.genre === 'Электро';
      const samples = electric
        ? [alternate ? 'tr808-bd-5010' : 'tr808-bd-5050', 'tr808-snare', 'tr808-hat', 'tr808-clap']
        : [alternate ? 'swirl-cajon' : 'rust-kick', 'swirl-snare', 'rust-hat', 'world-clap-1'];
      preset.hits.forEach((steps, lane) => {
        for (const step of steps) {
          if (variation === 'fill' && bar === 1 && step >= 10) continue;
          const position = alternate && lane === 2 ? (step + 1) % 16 : step;
          hits.push({ sample: samples[lane], beat: base + (position + (position % 2 ? style.swing : 0)) / 4,
            gain: [0.58, 0.50, 0.28, 0.23][lane] * (position % 4 ? 0.75 : 1) });
        }
      });
      if (variation === 'fill' && bar === 1) {
        ['rust-tom-high', 'rust-tom-mid', 'rust-tom-low', 'rust-tom-floor', 'swirl-snare'].forEach((sample, i) => {
          hits.push({ sample, beat: base + 2.5 + i * 0.25, gain: 0.34 + i * 0.05 });
        });
      }
    } else if (layer === 'Бас') {
      const sample = 'bass-pluck-a2';
      const rhythm = alternate ? [0, 0.75, 2, 3.25] : [0, 1.5, 2.5];
      rhythm.forEach((beat, i) => hits.push({ sample, beat: base + beat, midi: chordRoot - 24 + (i === rhythm.length - 1 ? 7 : 0),
        gain: i === 0 ? 0.62 : 0.48, length: Math.min((rhythm[i + 1] ?? 4) - beat - 0.07, 1.35) }));
    } else if (layer === 'Клавиши') {
      const chord = [0, third, 7, 10];
      for (const beat of alternate ? [0.5, 2.5] : [0, 2.75]) {
        chord.forEach((note, i) => hits.push({ sample: 'meta-piano-c4', beat: base + beat + 0.03 * i,
          midi: chordRoot + note, gain: beat === 0 ? 0.22 : 0.16, length: beat === 0 ? 2.25 : 0.85 }));
      }
    } else if (layer === 'Мелодия') {
      const notes = alternate ? [...style.riff].reverse() : style.riff;
      const rhythm = alternate ? [0.25, 1.5, 2.25, 3.5] : [0, 0.75, 2, 3];
      rhythm.forEach((beat, i) => hits.push({ sample: style.melody, beat: base + beat,
        midi: style.melody === 'swirl-cowbell' ? 60 + notes[i] : chordRoot + notes[i] + 12,
        gain: i % 2 === 0 ? 0.32 : 0.23, length: i === 3 ? 0.42 : 0.65 }));
    } else {
      const rhythm = alternate ? [1.5, 3.5] : [0.75, 1.5, 2.75, 3.5];
      rhythm.forEach((beat, i) => hits.push({ sample: style.percussion, beat: base + beat,
        gain: i % 2 === 0 ? 0.32 : 0.20 }));
    }
  }
  return hits;
}

export async function renderRecordedLoop(
  loadRecordedBuffer: (id: string) => Promise<AudioBuffer>,
  arrangement: RecordedArrangement, layer: ArrangementLayer, variation: LoopVariation,
  bpm: number, beatsPerBar: number,
): Promise<AudioBuffer> {
  const hits = makeHits(arrangement, layer, variation).map((hit) => {
    const base = RECORDED_BY_ID.get(hit.sample);
    if (hit.midi === undefined || base?.rootMidi === undefined) return hit;
    const stem = hit.sample.slice(0, hit.sample.lastIndexOf('-') + 1);
    let nearest = base;
    let distance = Math.abs(hit.midi - base.rootMidi);
    for (const entry of RECORDED_BY_ID.values()) {
      if (entry.rootMidi === undefined || !entry.id.startsWith(stem)) continue;
      const difference = Math.abs(hit.midi - entry.rootMidi);
      if (difference < distance) {
        nearest = entry;
        distance = difference;
      }
    }
    return { ...hit, sample: nearest.id };
  });
  const ids = [...new Set(hits.map(({ sample }) => sample))];
  const buffers = new Map(await Promise.all(ids.map(async (id) => [id, await loadRecordedBuffer(id)] as const)));
  const secondsPerGridBeat = beatsPerBar / 4 * 60 / bpm;
  const sampleRate = 44_100;
  const context = new OfflineAudioContext(2, Math.ceil(8 * secondsPerGridBeat * sampleRate), sampleRate);

  for (const hit of hits) {
    const buffer = buffers.get(hit.sample)!;
    const source = context.createBufferSource();
    const gain = context.createGain();
    const root = RECORDED_BY_ID.get(hit.sample)?.rootMidi ?? 60;
    const rate = hit.midi === undefined ? 1 : 2 ** ((hit.midi - root) / 12);
    const start = hit.beat * secondsPerGridBeat;
    const end = Math.min(8 * secondsPerGridBeat, start + Math.min(buffer.duration / rate, (hit.length ?? 8) * secondsPerGridBeat));
    source.buffer = buffer;
    source.playbackRate.value = rate;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(hit.gain, start + Math.min(0.002, (end - start) / 3));
    gain.gain.setValueAtTime(hit.gain, end - Math.min(0.014, (end - start) / 3));
    gain.gain.linearRampToValueAtTime(0, end);
    source.connect(gain).connect(context.destination);
    source.start(start);
    source.stop(end);
  }
  return context.startRendering();
}
