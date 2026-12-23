import {prepareProgram,scheduleProgram} from './dsp/ProgramNode';
import { quadPresets } from './QuadPresets';
import { prepareQuad, monoNotes, scheduleQuad, type StopVoice, type LiveControls } from './QuadEngine';
import { clamp } from '@shared/defaults';
import type { InstrumentNote, InstrumentPatch, InstrumentSequence } from '@shared/types/instrument';
import { midiToFreq } from './dsp/MusicTheory';

const RATE = 44100;
export const STEPS_PER_BAR = 16;
export const MAX_INSTRUMENT_BARS = 256;

const INIT: InstrumentPatch = {
  oscillators: [
    { wave: 'triangle', level: 0.8, octave: 0, detune: 0 },
    { wave: 'sine', level: 0.26, octave: -1, detune: 0 },
  ],
  attackMs: 12, decayMs: 180, sustain: 0.64, releaseMs: 165,
  filter: 'lowpass', cutoffHz: 3100, resonance: 0.55,
  drive: 0.12, glideSemitones: 0, volume: 0.75,
  sampleAssetId: null, sampleRootMidi: 60, sampleLevel: 0.82, sampleLoop: false,
  unison: 1, unisonDetune: 12, filterEnv: 0.18, subLevel: 0, noiseLevel: 0,
  fmAmount: 0, fmRatio: 2, chorus: 0.15, delay: 0, reverb: 0.18,
};

function patch(settings: Partial<InstrumentPatch>): InstrumentPatch {
  return { ...INIT, ...settings };
}

export interface InstrumentPreset {
  name: string;
  category: string;
  patch: InstrumentPatch;
}

export const INSTRUMENT_PRESETS: readonly InstrumentPreset[] = [
  { name: 'Мягкие клавиши', category: 'Клавиши', patch: INIT },
  { name: '808 · глубокий', category: 'Басы и 808', patch: patch({
    oscillators: [{ wave: 'sine', level: 1, octave: 0, detune: 0 }, { wave: 'triangle', level: .2, octave: 1, detune: 0 }],
    attackMs: 3, decayMs: 370, sustain: .26, releaseMs: 145, cutoffHz: 470, drive: 0.29, glideSemitones: 15,
    chorus: 0, reverb: 0, filterEnv: 0.3,
  }) },
  { name: '808 · перегруз', category: 'Басы и 808', patch: patch({
    oscillators: [{ wave: 'sine', level: .93, octave: 0, detune: 0 }, { wave: 'triangle', level: .48, octave: 1, detune: 0 }],
    attackMs: 4, decayMs: 260, sustain: .45, releaseMs: 150, cutoffHz: 1500, drive: .84, glideSemitones: 9,
    chorus: 0, reverb: 0, filterEnv: 0.35,
  }) },
  { name: 'Чистый саб', category: 'Басы и 808', patch: patch({
    oscillators: [{ wave: 'sine', level: .95, octave: 0, detune: 0 }, { wave: 'off', level: 0, octave: 0, detune: 0 }],
    cutoffHz: 280, drive: 0, decayMs: 190, sustain: .79, releaseMs: 110, chorus: 0, reverb: 0, filterEnv: 0,
  }) },
  { name: 'Reese-бас', category: 'Басы и 808', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: .54, octave: 0, detune: -16 }, { wave: 'sawtooth', level: .54, octave: 0, detune: 16 }],
    attackMs: 20, cutoffHz: 680, resonance: 1.4, sustain: .83, drive: .48, unison: 3, unisonDetune: 22,
    subLevel: 0.5, chorus: 0.28, reverb: 0.08,
  }) },
  { name: 'Кислотный бас (303)', category: 'Басы и 808', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: .76, octave: 0, detune: 0 }, { wave: 'square', level: .24, octave: -1, detune: 0 }],
    attackMs: 2, decayMs: 155, sustain: .2, releaseMs: 85, cutoffHz: 520, resonance: 9.5, drive: .52,
    filterEnv: 0.85, chorus: 0, reverb: 0.1, delay: 0.18,
  }) },
  { name: 'Воздушный пэд', category: 'Пэды и Атмосфера', patch: patch({
    oscillators: [{ wave: 'triangle', level: .56, octave: 0, detune: -8 }, { wave: 'sawtooth', level: .37, octave: 1, detune: 12 }],
    attackMs: 210, decayMs: 320, sustain: .8, releaseMs: 650, cutoffHz: 2100, drive: .1,
    unison: 3, unisonDetune: 18, chorus: 0.48, reverb: 0.56,
  }) },
  { name: 'Щипковый синт', category: 'Щипковые', patch: patch({
    oscillators: [{ wave: 'triangle', level: .88, octave: 0, detune: 0 }, { wave: 'square', level: .19, octave: 1, detune: 6 }],
    attackMs: 3, decayMs: 170, sustain: .12, releaseMs: 130, cutoffHz: 2400, drive: .22,
    filterEnv: 0.68, delay: 0.28, reverb: 0.3,
  }) },
  { name: 'Яркий лид', category: 'Лиды и Синты', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: .58, octave: 0, detune: -7 }, { wave: 'square', level: .28, octave: 0, detune: 9 }],
    attackMs: 10, decayMs: 160, sustain: .6, releaseMs: 160, cutoffHz: 2900, resonance: 1.2, drive: .24,
    unison: 3, unisonDetune: 14, delay: 0.24, reverb: 0.26,
  }) },
  { name: 'Родес · E-Piano (FM)', category: 'Клавиши', patch: patch({
    oscillators: [{ wave: 'sine', level: 0.88, octave: 0, detune: 0 }, { wave: 'triangle', level: 0.24, octave: 1, detune: 4 }],
    attackMs: 6, decayMs: 420, sustain: 0.36, releaseMs: 320, cutoffHz: 3600, resonance: 0.5,
    drive: 0.14, fmAmount: 0.34, fmRatio: 2, chorus: 0.38, reverb: 0.34, filterEnv: 0.25,
  }) },
  { name: 'Лоу-фай пианино', category: 'Клавиши', patch: patch({
    oscillators: [{ wave: 'triangle', level: 0.78, octave: 0, detune: -6 }, { wave: 'sine', level: 0.45, octave: 0, detune: 7 }],
    attackMs: 14, decayMs: 380, sustain: 0.28, releaseMs: 280, cutoffHz: 1550, resonance: 0.9,
    drive: 0.26, noiseLevel: 0.08, chorus: 0.45, reverb: 0.42, filterEnv: 0.22,
  }) },
  { name: 'Орган Хаммонд', category: 'Клавиши', patch: patch({
    oscillators: [{ wave: 'sine', level: 0.72, octave: 0, detune: 0 }, { wave: 'triangle', level: 0.52, octave: 1, detune: 3 }],
    attackMs: 8, decayMs: 60, sustain: 0.95, releaseMs: 95, cutoffHz: 4200, resonance: 0.8,
    drive: 0.32, subLevel: 0.45, chorus: 0.52, reverb: 0.28,
  }) },
  { name: 'Хрустальный колокол', category: 'Клавиши', patch: patch({
    oscillators: [{ wave: 'sine', level: 0.84, octave: 0, detune: 0 }, { wave: 'sine', level: 0.28, octave: 1, detune: 5 }],
    attackMs: 2, decayMs: 650, sustain: 0.08, releaseMs: 750, cutoffHz: 9500, resonance: 0.4,
    drive: 0.05, fmAmount: 0.62, fmRatio: 3.5, delay: 0.34, reverb: 0.52,
  }) },
  { name: 'Калимба · тёплая', category: 'Клавиши', patch: patch({
    oscillators: [{ wave: 'sine', level: 0.9, octave: 0, detune: 0 }, { wave: 'triangle', level: 0.25, octave: 2, detune: 2 }],
    attackMs: 2, decayMs: 240, sustain: 0.04, releaseMs: 260, cutoffHz: 4800, resonance: 0.7,
    drive: 0.08, fmAmount: 0.22, fmRatio: 4, reverb: 0.38, delay: 0.22,
  }) },
  { name: '808 · фонк-удар', category: 'Басы и 808', patch: patch({
    oscillators: [{ wave: 'sine', level: 0.95, octave: 0, detune: 0 }, { wave: 'sawtooth', level: 0.36, octave: 0, detune: 0 }],
    attackMs: 2, decayMs: 220, sustain: 0.35, releaseMs: 130, cutoffHz: 1100, resonance: 1.5,
    drive: 0.95, glideSemitones: 18, subLevel: 0.55, chorus: 0, reverb: 0, filterEnv: 0.45,
  }) },
  { name: 'FM Slap / Донк-бас', category: 'Басы и 808', patch: patch({
    oscillators: [{ wave: 'sine', level: 0.92, octave: 0, detune: 0 }, { wave: 'triangle', level: 0.3, octave: 1, detune: 0 }],
    attackMs: 2, decayMs: 160, sustain: 0.18, releaseMs: 95, cutoffHz: 1900, resonance: 1.2,
    drive: 0.42, fmAmount: 0.72, fmRatio: 2, subLevel: 0.45, chorus: 0, reverb: 0.06, filterEnv: 0.55,
  }) },
  { name: 'Synthwave Бас', category: 'Басы и 808', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.68, octave: 0, detune: -8 }, { wave: 'square', level: 0.44, octave: -1, detune: 8 }],
    attackMs: 3, decayMs: 190, sustain: 0.35, releaseMs: 110, cutoffHz: 950, resonance: 2.2,
    drive: 0.34, filterEnv: 0.62, chorus: 0.24, reverb: 0.12,
  }) },
  { name: 'Суперпила (Supersaw)', category: 'Лиды и Синты', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.62, octave: 0, detune: -10 }, { wave: 'sawtooth', level: 0.56, octave: 1, detune: 10 }],
    attackMs: 8, decayMs: 220, sustain: 0.78, releaseMs: 260, cutoffHz: 6200, resonance: 0.8,
    drive: 0.22, unison: 5, unisonDetune: 26, chorus: 0.42, reverb: 0.38, delay: 0.2,
  }) },
  { name: 'Ретро-синт 80-х', category: 'Лиды и Синты', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.64, octave: 0, detune: -6 }, { wave: 'square', level: 0.35, octave: 0, detune: 6 }],
    attackMs: 18, decayMs: 280, sustain: 0.62, releaseMs: 290, cutoffHz: 2400, resonance: 1.6,
    drive: 0.18, unison: 3, unisonDetune: 12, filterEnv: 0.45, chorus: 0.55, reverb: 0.4, delay: 0.28,
  }) },
  { name: 'Фонк-синт (Мемфис)', category: 'Лиды и Синты', patch: patch({
    oscillators: [{ wave: 'square', level: 0.7, octave: 0, detune: -4 }, { wave: 'triangle', level: 0.45, octave: 1, detune: 5 }],
    attackMs: 3, decayMs: 170, sustain: 0.38, releaseMs: 140, cutoffHz: 2200, resonance: 2.8,
    drive: 0.58, fmAmount: 0.28, fmRatio: 1.5, delay: 0.25, reverb: 0.32,
  }) },
  { name: 'Чиптюн 8-бит', category: 'Лиды и Синты', patch: patch({
    oscillators: [{ wave: 'square', level: 0.72, octave: 0, detune: 0 }, { wave: 'square', level: 0.24, octave: 1, detune: 0 }],
    attackMs: 1, decayMs: 90, sustain: 0.65, releaseMs: 45, cutoffHz: 11000, resonance: 0.4,
    drive: 0.15, chorus: 0, reverb: 0.08, delay: 0.16,
  }) },
  { name: 'Флейта / Воздушный лид', category: 'Лиды и Синты', patch: patch({
    oscillators: [{ wave: 'sine', level: 0.82, octave: 0, detune: 0 }, { wave: 'triangle', level: 0.28, octave: 1, detune: 3 }],
    attackMs: 65, decayMs: 140, sustain: 0.76, releaseMs: 240, cutoffHz: 3200, resonance: 1.1,
    drive: 0.06, noiseLevel: 0.14, chorus: 0.25, reverb: 0.46, delay: 0.22,
  }) },
  { name: 'Космический пэд', category: 'Пэды и Атмосфера', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.48, octave: 0, detune: -12 }, { wave: 'sine', level: 0.52, octave: 1, detune: 12 }],
    attackMs: 340, decayMs: 480, sustain: 0.82, releaseMs: 950, cutoffHz: 1650, resonance: 1.8,
    drive: 0.08, unison: 5, unisonDetune: 24, noiseLevel: 0.06, filterEnv: 0.35, chorus: 0.62, delay: 0.36, reverb: 0.72,
  }) },
  { name: 'Тёплые струнные', category: 'Пэды и Атмосфера', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.58, octave: 0, detune: -9 }, { wave: 'sawtooth', level: 0.48, octave: 0, detune: 9 }],
    attackMs: 180, decayMs: 260, sustain: 0.85, releaseMs: 520, cutoffHz: 2600, resonance: 0.7,
    drive: 0.1, unison: 4, unisonDetune: 16, chorus: 0.55, reverb: 0.5,
  }) },
  { name: 'Тёмный дрон', category: 'Пэды и Атмосфера', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.55, octave: -1, detune: -14 }, { wave: 'square', level: 0.32, octave: 0, detune: 14 }],
    attackMs: 420, decayMs: 500, sustain: 0.88, releaseMs: 1100, cutoffHz: 620, resonance: 2.6,
    drive: 0.38, subLevel: 0.6, unison: 3, unisonDetune: 22, reverb: 0.68,
  }) },
  { name: 'Тропический плак', category: 'Щипковые', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.7, octave: 0, detune: -5 }, { wave: 'triangle', level: 0.45, octave: 1, detune: 5 }],
    attackMs: 2, decayMs: 185, sustain: 0.08, releaseMs: 170, cutoffHz: 1800, resonance: 1.4,
    drive: 0.14, unison: 3, unisonDetune: 12, filterEnv: 0.75, chorus: 0.3, delay: 0.34, reverb: 0.36,
  }) },
  { name: 'Электрогитара · плак', category: 'Щипковые', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.64, octave: 0, detune: 0 }, { wave: 'square', level: 0.36, octave: 0, detune: 3 }],
    attackMs: 2, decayMs: 290, sustain: 0.16, releaseMs: 180, cutoffHz: 2100, resonance: 1.8,
    drive: 0.45, filterEnv: 0.58, chorus: 0.35, delay: 0.25, reverb: 0.28,
  }) },
  { name: 'Арфа / Пиццикато', category: 'Щипковые', patch: patch({
    oscillators: [{ wave: 'triangle', level: 0.85, octave: 0, detune: 0 }, { wave: 'sine', level: 0.35, octave: 1, detune: 2 }],
    attackMs: 3, decayMs: 340, sustain: 0.04, releaseMs: 360, cutoffHz: 3900, resonance: 0.6,
    drive: 0.06, filterEnv: 0.42, reverb: 0.48, delay: 0.2,
  }) },
  { name: 'Трэп-колокольчик', category: 'Клавиши', patch: patch({
    oscillators: [{ wave: 'sine', level: 0.9, octave: 0, detune: 0 }, { wave: 'triangle', level: 0.32, octave: 2, detune: 3 }],
    attackMs: 1, decayMs: 480, sustain: 0.06, releaseMs: 520, cutoffHz: 8500, resonance: 0.5,
    drive: 0.08, fmAmount: 0.48, fmRatio: 3, delay: 0.35, reverb: 0.48,
  }) },
  { name: 'Брасс / Духовые 808', category: 'Лиды и Синты', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.72, octave: 0, detune: -9 }, { wave: 'sawtooth', level: 0.62, octave: 0, detune: 9 }],
    attackMs: 38, decayMs: 240, sustain: 0.78, releaseMs: 220, cutoffHz: 1400, resonance: 1.5,
    drive: 0.38, unison: 4, unisonDetune: 18, filterEnv: 0.65, chorus: 0.3, reverb: 0.36,
  }) },
  { name: 'Дабстеп Воббл (LFO)', category: 'Басы и 808', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.76, octave: -1, detune: -10 }, { wave: 'square', level: 0.52, octave: -1, detune: 10 }],
    attackMs: 5, decayMs: 220, sustain: 0.88, releaseMs: 140, cutoffHz: 780, resonance: 5.5,
    drive: 0.78, subLevel: 0.65, unison: 3, unisonDetune: 16, lfoRateHz: 4, lfoDepth: 0.85, lfoTarget: 'filter',
  }) },
  { name: 'Фьюче-бейс аккорд', category: 'Лиды и Синты', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.66, octave: 0, detune: -12 }, { wave: 'sawtooth', level: 0.54, octave: 1, detune: 12 }],
    attackMs: 14, decayMs: 260, sustain: 0.72, releaseMs: 240, cutoffHz: 3400, resonance: 1.2,
    drive: 0.16, unison: 5, unisonDetune: 28, filterEnv: 0.55, lfoRateHz: 6, lfoDepth: 0.35, lfoTarget: 'volume', chorus: 0.45, reverb: 0.42,
  }) },
  { name: 'Челеста / Стекло', category: 'Клавиши', patch: patch({
    oscillators: [{ wave: 'sine', level: 0.88, octave: 1, detune: 0 }, { wave: 'triangle', level: 0.22, octave: 2, detune: 2 }],
    attackMs: 2, decayMs: 520, sustain: 0.05, releaseMs: 620, cutoffHz: 11000, resonance: 0.4,
    drive: 0.04, fmAmount: 0.25, fmRatio: 4, reverb: 0.58, delay: 0.28,
  }) },
  { name: 'Вибрафон (Тремоло)', category: 'Клавиши', patch: patch({
    oscillators: [{ wave: 'sine', level: 0.9, octave: 0, detune: 0 }, { wave: 'sine', level: 0.26, octave: 2, detune: 0 }],
    attackMs: 4, decayMs: 580, sustain: 0.14, releaseMs: 680, cutoffHz: 5400, resonance: 0.4,
    drive: 0.06, lfoRateHz: 5.5, lfoDepth: 0.42, lfoTarget: 'volume', reverb: 0.5,
  }) },
  { name: 'Синт-струнные 80-х', category: 'Пэды и Атмосфера', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.58, octave: 0, detune: -8 }, { wave: 'triangle', level: 0.44, octave: 1, detune: 8 }],
    attackMs: 160, decayMs: 280, sustain: 0.85, releaseMs: 580, cutoffHz: 2800, resonance: 0.9,
    drive: 0.12, unison: 4, unisonDetune: 18, lfoRateHz: 4.5, lfoDepth: 0.16, lfoTarget: 'pitch', chorus: 0.65, reverb: 0.54,
  }) },
  { name: 'Тёмный трэп-пэд', category: 'Пэды и Атмосфера', patch: patch({
    oscillators: [{ wave: 'triangle', level: 0.62, octave: -1, detune: -10 }, { wave: 'sawtooth', level: 0.34, octave: 0, detune: 10 }],
    attackMs: 260, decayMs: 420, sustain: 0.84, releaseMs: 850, cutoffHz: 980, resonance: 1.6,
    drive: 0.22, unison: 3, unisonDetune: 20, noiseLevel: 0.08, reverb: 0.68, delay: 0.24,
  }) },
  { name: 'Гиперпоп лид (Глайд)', category: 'Лиды и Синты', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.68, octave: 0, detune: -11 }, { wave: 'square', level: 0.44, octave: 1, detune: 11 }],
    attackMs: 4, decayMs: 150, sustain: 0.7, releaseMs: 160, cutoffHz: 7200, resonance: 1.8,
    drive: 0.54, unison: 5, unisonDetune: 24, portamentoMs: 75, delay: 0.26, reverb: 0.3,
  }) },
  { name: 'Клубный баунс-бас', category: 'Басы и 808', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.72, octave: 0, detune: 0 }, { wave: 'sine', level: 0.68, octave: -1, detune: 0 }],
    attackMs: 2, decayMs: 145, sustain: 0.12, releaseMs: 90, cutoffHz: 720, resonance: 2.4,
    drive: 0.46, filterEnv: 0.78, portamentoMs: 45, chorus: 0.12,
  }) },
  { name: 'Кино-браам (Cinema)', category: 'Пэды и Атмосфера', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.75, octave: -1, detune: -14 }, { wave: 'sawtooth', level: 0.68, octave: -2, detune: 14 }],
    attackMs: 120, decayMs: 650, sustain: 0.76, releaseMs: 900, cutoffHz: 850, resonance: 2.2,
    drive: 0.72, subLevel: 0.8, unison: 5, unisonDetune: 26, filterEnv: 0.52, reverb: 0.75,
  }) },
  { name: 'Райзер / Подъём FX', category: 'Щипковые', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.58, octave: 0, detune: -12 }, { wave: 'triangle', level: 0.42, octave: 1, detune: 12 }],
    attackMs: 480, decayMs: 320, sustain: 0.85, releaseMs: 450, cutoffHz: 1800, resonance: 4.5,
    drive: 0.35, noiseLevel: 0.35, glideSemitones: -12, unison: 4, unisonDetune: 22, filterEnv: 0.85, reverb: 0.62,
  }) },
  ...quadPresets(INIT),
] as const;

export function initialSequence(): InstrumentSequence {
  return { name: INSTRUMENT_PRESETS[0].name, patch: structuredClone(INIT), notes: [], bars: 1 };
}

const driveCurveCache = new Map<number, Float32Array<ArrayBuffer>>();
function makeDriveCurve(drive: number): Float32Array<ArrayBuffer> {
  const key = Math.round(clamp(drive, 0, 1) * 100);
  const cached = driveCurveCache.get(key);
  if (cached) return cached;
  const slope = 1 + (key / 100) * 8;
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(slope * (i / 512 - 1)) / Math.tanh(slope);
  driveCurveCache.set(key, curve);
  return curve;
}

const noiseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = noiseBufferCache.get(ctx);
  if (cached) return cached;
  const len = Math.floor(ctx.sampleRate * 2);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 1234567;
  for (let i = 0; i < len; i++) {
    seed = (seed * 16807) % 2147483647;
    data[i] = (seed / 1073741823.5) - 1;
  }
  noiseBufferCache.set(ctx, buffer);
  return buffer;
}

const reverbImpulseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function getReverbImpulse(ctx: BaseAudioContext): AudioBuffer {
  const cached = reverbImpulseCache.get(ctx);
  if (cached) return cached;
  const duration = 1.65;
  const len = Math.floor(ctx.sampleRate * duration);
  const buffer = ctx.createBuffer(2, len, ctx.sampleRate);
  let seed = 987654321;
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      seed = (seed * 16807) % 2147483647;
      const white = (seed / 1073741823.5) - 1;
      const env = Math.pow(1 - i / len, 2.7);
      data[i] = white * env * 0.65;
    }
  }
  reverbImpulseCache.set(ctx, buffer);
  return buffer;
}

function buildMasterFxChain(ctx: BaseAudioContext, destination: AudioNode, instPatch: InstrumentPatch): { input: GainNode; cleanup: () => void } {
  const input = ctx.createGain();
  input.gain.value = clamp(instPatch.volume, 0, 1) * 0.68;
  const nodes: AudioNode[] = [input];
  let tail: AudioNode = input;

  if (!instPatch.quad && instPatch.drive > 0) {
    const saturator = ctx.createWaveShaper();
    saturator.curve = makeDriveCurve(instPatch.drive);
    saturator.oversample = '2x';
    tail.connect(saturator);
    tail = saturator;
    nodes.push(saturator);
  }

  const outSum = ctx.createGain();
  outSum.gain.value = 1;
  tail.connect(outSum);
  nodes.push(outSum);

  // Warm stereo chorus
  const chorusAmt = clamp(instPatch.chorus ?? 0, 0, 0.85);
  if (chorusAmt > 0.01) {
    const delayNode = ctx.createDelay(0.05);
    delayNode.delayTime.value = 0.018;
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 1.45;
    lfoGain.gain.value = 0.0045;
    const wet = ctx.createGain();
    wet.gain.value = chorusAmt * 0.5;
    lfo.connect(lfoGain).connect(delayNode.delayTime);
    tail.connect(delayNode).connect(wet).connect(outSum);
    lfo.start();
    nodes.push(delayNode, lfo, lfoGain, wet);
  }

  // Stereo echo delay
  const delayAmt = clamp(instPatch.delay ?? 0, 0, 0.75);
  if (delayAmt > 0.01) {
    const delayNode = ctx.createDelay(1.0);
    delayNode.delayTime.value = 0.28;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.34;
    const toneFilter = ctx.createBiquadFilter();
    toneFilter.type = 'lowpass';
    toneFilter.frequency.value = 3400;
    const wet = ctx.createGain();
    wet.gain.value = delayAmt * 0.45;
    tail.connect(delayNode);
    delayNode.connect(toneFilter).connect(feedback).connect(delayNode);
    toneFilter.connect(wet).connect(outSum);
    nodes.push(delayNode, feedback, toneFilter, wet);
  }

  // Algorithmic studio reverb
  const reverbAmt = clamp(instPatch.reverb ?? 0, 0, 0.85);
  if (reverbAmt > 0.01) {
    const convolver = ctx.createConvolver();
    convolver.buffer = getReverbImpulse(ctx);
    const wet = ctx.createGain();
    wet.gain.value = reverbAmt * 0.55;
    tail.connect(convolver).connect(wet).connect(outSum);
    nodes.push(convolver, wet);
  }

  outSum.connect(destination);
  return {
    input,
    cleanup: () => {
      for (const node of nodes) {
        try {
          if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
            (node as OscillatorNode).stop();
          }
          node.disconnect();
        } catch {
          // ignore already stopped/disconnected nodes
        }
      }
    },
  };
}

/** Мгновенное проигрывание одной ноты в реальном времени без создания OfflineAudioContext (для клавиш и QWERTY). */

/**
 * Создаёт ОДНУ общую шину эффектов (Drive/Volume) на всю дорожку синтезатора,
 * вместо создания тяжёлых ConvolverNode/DelayNode на каждую отдельную ноту.
 */
export function createInstrumentFxBus(
  ctx: BaseAudioContext,
  destination: AudioNode,
  instPatch: InstrumentPatch,
): { input: GainNode; cleanup: () => void } {
  if (instPatch.quad||instPatch.program) return buildMasterFxChain(ctx,destination,instPatch);
  const input = ctx.createGain();
  input.gain.value = clamp(instPatch.volume, 0, 1) * 0.65;
  const nodes: AudioNode[] = [input];
  let tail: AudioNode = input;

  if (instPatch.drive > 0.02) {
    const saturator = ctx.createWaveShaper();
    saturator.curve = makeDriveCurve(instPatch.drive);
    saturator.oversample = 'none';
    tail.connect(saturator);
    tail = saturator;
    nodes.push(saturator);
  }

  tail.connect(destination);
  return {
    input,
    cleanup: () => {
      for (const n of nodes) {
        try { n.disconnect(); } catch { /* ignore */ }
      }
    },
  };
}

/**
 * Сверхлёгкое планирование одной MIDI-ноты в точном времени AudioContext/OfflineAudioContext.
 * НЕ создаёт ConvolverNode/DelayNode на ноту (эффекты пространства идут через общие Send-шины микшера)
 * и ограничивает унисон до 2 голосов, чтобы 6-дорожечный трек работал без лагов и мгновенно экспортировался.
 */
const previousNotes = new WeakMap<InstrumentNote[], Map<InstrumentNote, number>>();
export function portamentoFrom(notes: InstrumentNote[], note: InstrumentNote, patch: InstrumentPatch) {
  if ((patch.portamentoMs ?? 0) <= 5 || note.slideTo !== undefined) return undefined;
  let previous = previousNotes.get(notes);
  if (!previous) {
    previous = new Map();
    const sorted = [...notes].sort((a,b) => a.startStep - b.startStep || a.midi - b.midi);
    for(let i=1;i<sorted.length;i++) {
      const current = sorted[i], last = sorted[i-1];
      if(current.startStep > last.startStep && current.startStep <= last.startStep + last.lengthSteps + 2)
        previous.set(current, last.slideTo ?? last.midi);
    }
    previousNotes.set(notes,previous);
  }
  return previous.get(note);
}

export function scheduleMidiNoteAt(
  ctx: BaseAudioContext,
  destination: GainNode,
  note: InstrumentNote,
  instPatch: InstrumentPatch,
  whenSec: number,
  durationSec: number,
  sample?: AudioBuffer,
  previousMidi?: number,
  clipGain=1, bpm=120, stepSeconds=15/bpm, changes?: {step:number;midi:number}[],
): () => void {
  const lightPatch = instPatch;
  const release = clamp(lightPatch.releaseMs / 1000, 0.012, instPatch.quad||instPatch.program ? 2 : 0.75);
  const start = Math.max(ctx.currentTime, whenSec);
  const endVoice = scheduleVoice(ctx, destination, note, lightPatch, start, Math.max(0.03, durationSec), release, sample, previousMidi, clamp((lightPatch.portamentoMs??0)/1000,0,.4),clipGain,bpm,stepSeconds,changes);
  return () => {
    try { endVoice(ctx.currentTime, 0.02); } catch { /* ignore */ }
  };
}

export function playLiveNote(
  ctx: AudioContext,
  destination: AudioNode,
  midi: number,
  velocity: number,
  instPatch: InstrumentPatch,
  gateSeconds = 0.24,
  sample?: AudioBuffer, bpm=120, previous?:number,
): (() => void) & LiveControls {
  const fx = buildMasterFxChain(ctx, destination, instPatch);
  const release = clamp(instPatch.releaseMs / 1000, .012, 2.0);
  const fxTail = ((instPatch.reverb ?? 0) > 0.01 ? 1.5 : 0) + ((instPatch.delay ?? 0) > 0.01 ? 0.8 : 0);
  const start = ctx.currentTime + .005;
  const endVoice = scheduleVoice(ctx, fx.input, { midi, startStep: 0, lengthSteps: 2, velocity }, instPatch, start, gateSeconds, release, sample, previous, 0, 1, bpm);
  let cleanupTimer = window.setTimeout(fx.cleanup, Math.ceil((gateSeconds + release + fxTail + .15) * 1000));
  let released = false;
  const stop = () => {
    if (released) return;
    released = true;
    // Use actual patch release time (clamped reasonably for snappy live play) instead of cutting off at 40ms
    const liveRelease = clamp(release, 0.02, 1.4);
    const remaining = endVoice(ctx.currentTime, liveRelease);
    window.clearTimeout(cleanupTimer);
    cleanupTimer = window.setTimeout(fx.cleanup, Math.ceil((remaining + fxTail + .15) * 1000));
  };
  return Object.assign(stop,{retune:endVoice.retune,adjust:endVoice.adjust});
}

const arpCache = new WeakMap<InstrumentSequence, InstrumentNote[]>();
export function performanceNotes(sequence: InstrumentSequence) {
  const { patch, notes } = sequence;
  if ((!patch.arpMode || patch.arpMode === 'off') && !patch.quad) return notes;
  const existing = arpCache.get(sequence);
  if (existing) return existing;
  const expanded = expandArpeggio(notes, patch.arpMode ?? 'off', clamp(patch.arpRate ?? 1, .5, 4), sequence.bars * 16);
  const result=monoNotes(expanded,String(patch.quad?.mode??'poly'));
  arpCache.set(sequence, result);
  return result;
}

export function sampleVoice(patch: InstrumentPatch, note: Pick<InstrumentNote, 'midi' | 'velocity' | 'sampleVariantId'>,
  sample?: AudioBuffer, get?: (id: string) => AudioBuffer | undefined) {
  if (note.sampleVariantId && get) {
    const variant = get(note.sampleVariantId);
    if (variant) return { patch, sample: variant };
  }
  const zone = patch.zones?.find(z => note.midi >= z.low && note.midi <= z.high
    && note.velocity >= z.minVelocity && note.velocity <= z.maxVelocity);
  if (zone && get) {
    const selected = get(zone.assetId);
    if (selected) return { patch: { ...patch, sampleRootMidi: zone.root }, sample: selected };
  }
  return { patch, sample };
}

const waves = new WeakMap<BaseAudioContext, WeakMap<number[], PeriodicWave>>();
export function harmonics(samples: number[]) {
  const n = samples.length, terms = Math.min(128, Math.floor(n / 2));
  const real = new Float32Array(terms), imag = new Float32Array(terms);
  for (let k = 1; k < terms; k++) {
    for (let j = 0; j < n; j++) {
      const phase = 2 * Math.PI * k * j / n;
      real[k] += 2 * samples[j] * Math.cos(phase) / n;
      imag[k] += 2 * samples[j] * Math.sin(phase) / n;
    }
  }
  return { real, imag };
}

function periodic(ctx: BaseAudioContext, samples: number[]) {
  let cache = waves.get(ctx);
  if (!cache) { cache = new WeakMap(); waves.set(ctx, cache); }
  let wave = cache.get(samples);
  if (!wave) {
    const { real, imag } = harmonics(samples);
    wave = ctx.createPeriodicWave(real, imag);
    cache.set(samples, wave);
  }
  return wave;
}

export async function renderInstrument(
  sequence: InstrumentSequence, bpm: number, beatsPerBar: number, sample?: AudioBuffer, get?: (id: string) => AudioBuffer | undefined,
): Promise<AudioBuffer> {
  const { patch: instPatch, bars } = sequence;
  const stepSeconds = (instPatch.quad||instPatch.program ? sequence.stepBeats ?? .25 : beatsPerBar / STEPS_PER_BAR) * 60 / clamp(bpm, 60, 200);
  const totalSteps = clamp(bars, 1, MAX_INSTRUMENT_BARS) * STEPS_PER_BAR;
  const release = clamp(instPatch.releaseMs / 1000, instPatch.quad||instPatch.program ? .012 : .008, 2);
  const fxTail = ((instPatch.reverb ?? 0) > 0.01 ? 1.2 : 0) + ((instPatch.delay ?? 0) > 0.01 ? 0.6 : 0);
  const ctx = new OfflineAudioContext(2, Math.ceil((totalSteps * stepSeconds + release + fxTail) * RATE), RATE);
  if(instPatch.program) await prepareProgram(ctx);
  if(instPatch.quad) await prepareQuad(ctx);
  const fx = buildMasterFxChain(ctx, ctx.destination, instPatch);

  const rawNotes = sequence.notes.slice(0, 8192).filter(
    (note) => Number.isFinite(note.startStep) && note.startStep >= 0 && note.startStep < totalSteps,
  );
  const playbackNotes = instPatch.quad ? performanceNotes(sequence) : expandArpeggio(rawNotes, instPatch.arpMode ?? 'off', clamp(instPatch.arpRate ?? 1, 0.5, 4), totalSteps);
  const sorted = [...playbackNotes].sort((a, b) => a.startStep - b.startStep || a.midi - b.midi);
  const portaSec = clamp((instPatch.portamentoMs ?? 0) / 1000, 0, 0.4);
  let prevMidi: number | undefined;
  let prevEndStep = -1;

  for (const note of sorted) {
    const length = clamp(note.lengthSteps, 0.25, totalSteps - note.startStep);
    const glideFrom = portaSec > 0.005 && prevMidi !== undefined && note.startStep <= prevEndStep + 2 ? prevMidi : undefined;
    const voice = sampleVoice(instPatch, note, sample, get);
    scheduleVoice(ctx, fx.input, note, voice.patch, note.startStep * stepSeconds, length * stepSeconds, release, voice.sample, glideFrom, portaSec,1,bpm,stepSeconds);
    prevMidi = note.slideTo ?? note.midi;
    prevEndStep = note.startStep + length;
  }
  return ctx.startRendering();
}

function expandArpeggio(notes: InstrumentNote[], mode: NonNullable<InstrumentPatch['arpMode']>, rateSteps: number, totalSteps: number): InstrumentNote[] {
  if (mode === 'off' || notes.length === 0) return notes;
  const out: InstrumentNote[] = [];
  const step = Math.max(0.5, rateSteps);
  for (let s = 0; s < totalSteps; s += step) {
    const active = notes.filter((n) => s >= n.startStep && s < n.startStep + n.lengthSteps).sort((a, b) => a.midi - b.midi);
    if (active.length === 0) continue;
    const tick = Math.round(s / step);
    let pick: InstrumentNote;
    if (mode === 'up') {
      pick = active[tick % active.length];
    } else if (mode === 'down') {
      pick = active[active.length - 1 - (tick % active.length)];
    } else {
      const cycle = active.length > 1 ? active.length * 2 - 2 : 1;
      const pos = tick % cycle;
      pick = active[pos < active.length ? pos : cycle - pos];
    }
    out.push({ ...pick, startStep: s, lengthSteps: Math.min(step * 0.9, totalSteps - s), velocity: pick.velocity });
  }
  return out;
}

function scheduleVoice(
  ctx: BaseAudioContext, mix: GainNode, note: InstrumentNote, instPatch: InstrumentPatch,
  start: number, gate: number, release: number, sample?: AudioBuffer,
  glideFromMidi?: number, portamentoSec = 0, clipGain=1, bpm=120, stepSeconds=15/bpm, changes?:{step:number;midi:number}[],
): StopVoice {
  if(instPatch.program)return scheduleProgram(ctx,mix,note,instPatch,start,gate,release,clipGain,bpm);
  if(instPatch.quad){
    const end=scheduleQuad(ctx,mix,note,instPatch,start,gate,release,glideFromMidi,clipGain,bpm,stepSeconds,changes);
    if(!sample || !instPatch.sampleLevel) return end;
    const layer:InstrumentPatch={...instPatch,quad:undefined,subLevel:0,noiseLevel:0,
      oscillators:[{...instPatch.oscillators[0],wave:'off'},{...instPatch.oscillators[1],wave:'off'}]};
    const endSample=scheduleVoice(ctx,mix,note,layer,start,gate,release,sample,glideFromMidi,portamentoSec,clipGain);
    return (at,fade)=>Math.max(end(at,fade),endSample(at,fade));
  }
  const sources: AudioScheduledSourceNode[] = [];
  const env = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = instPatch.filter;
  const baseCutoff = clamp(instPatch.cutoffHz, 30, 18000);
  filter.frequency.setValueAtTime(baseCutoff, start);
  filter.Q.value = clamp(instPatch.resonance, 0, 18);
  filter.connect(env).connect(mix);

  const attack = Math.max(0.001, Math.min(gate * 0.7, clamp(instPatch.attackMs / 1000, .001, .6)));
  const decay = Math.max(0.004, Math.min(Math.max(0.004, gate - attack), clamp(instPatch.decayMs / 1000, .004, 1)));
  const safeRelease = Math.max(0.008, release);
  const gain = clamp(note.velocity, 0, 1) * .62 * clamp(clipGain,0,4);
  const sustainLevel = gain * clamp(instPatch.sustain, 0, 1);
  const stop = start + gate + safeRelease;
  function slide(param: AudioParam, base: number) {
    if (note.slideTo === undefined || !Number.isFinite(note.slideTo)) return;
    const finish = start + gate;
    const duration = Math.min(gate * .72, clamp((note.slideMs ?? 110)/1000,.01,.7));
    const begin = finish - duration;
    param.cancelScheduledValues(begin);
    param.setValueAtTime(base,begin);
    param.exponentialRampToValueAtTime(base * 2 ** (clamp(note.slideTo - note.midi,-48,48)/12),finish);
  }

  // Amplitude envelope
  env.gain.setValueAtTime(0, start);
  env.gain.linearRampToValueAtTime(gain, start + attack);
  env.gain.linearRampToValueAtTime(sustainLevel, start + attack + decay);
  env.gain.setValueAtTime(sustainLevel, start + gate);
  env.gain.linearRampToValueAtTime(0, stop);

  // Filter envelope (gives punch to plucks, acid bass, 808s, retro synths)
  const filterEnv = clamp(instPatch.filterEnv ?? 0, -1, 1);
  if (Math.abs(filterEnv) > 0.01) {
    const peakCutoff = clamp(
      filterEnv > 0
        ? baseCutoff + (18000 - baseCutoff) * filterEnv * 0.72
        : baseCutoff * (1 + filterEnv * 0.8),
      35,
      18000,
    );
    const susCutoff = clamp(baseCutoff + (peakCutoff - baseCutoff) * clamp(instPatch.sustain, 0, 1) * 0.4, 35, 18000);
    filter.frequency.setValueAtTime(baseCutoff, start);
    filter.frequency.exponentialRampToValueAtTime(peakCutoff, start + attack);
    filter.frequency.exponentialRampToValueAtTime(susCutoff, start + attack + decay);
    filter.frequency.setValueAtTime(susCutoff, start + gate);
    filter.frequency.exponentialRampToValueAtTime(baseCutoff, stop);
  }

  const unisonCount = Math.round(clamp(instPatch.unison ?? 1, 1, 16));
  const unisonDetune = clamp(instPatch.unisonDetune ?? 12, 0, 50);
  const fmAmount = clamp(instPatch.fmAmount ?? 0, 0, 1);
  const fmRatio = clamp(instPatch.fmRatio ?? 2, 0.5, 8);
  const unisonGainNorm = 1 / Math.sqrt(unisonCount);

  for (let oscIndex = 0; oscIndex < instPatch.oscillators.length; oscIndex++) {
    const settings = instPatch.oscillators[oscIndex];
    if (settings.wave === 'off' || settings.level <= 0) continue;
    const hz = midiToFreq(clamp(note.midi + settings.octave * 12, 12, 120));
    const portaHz = glideFromMidi !== undefined ? midiToFreq(clamp(glideFromMidi + settings.octave * 12, 12, 120)) : null;
    const startHz = portaHz ?? (hz * 2 ** (instPatch.glideSemitones / 12));

    for (let u = 0; u < unisonCount; u++) {
      const spread = unisonCount === 1 ? 0 : (u / (unisonCount - 1) - 0.5) * 2;
      const osc = ctx.createOscillator();
      if (oscIndex === 0 && instPatch.wavetable?.length) osc.setPeriodicWave(periodic(ctx, instPatch.wavetable));
      else osc.type = settings.wave;
      osc.detune.value = settings.detune + spread * unisonDetune;
      osc.frequency.setValueAtTime(startHz, start);
      if (portaHz !== null && portamentoSec > 0.005) {
        osc.frequency.exponentialRampToValueAtTime(hz, start + Math.min(gate, portamentoSec));
      } else if (instPatch.glideSemitones !== 0) {
        osc.frequency.exponentialRampToValueAtTime(hz, start + Math.min(gate, .065));
      }

      slide(osc.frequency,hz);
      // FM modulation on primary oscillator
      if (oscIndex === 0 && fmAmount > 0.01) {
        const mod = ctx.createOscillator();
        const modGain = ctx.createGain();
        mod.type = 'sine';
        mod.frequency.setValueAtTime(hz * fmRatio, start);
        slide(mod.frequency, hz * fmRatio);
        const modPeak = hz * fmAmount * 3.8;
        modGain.gain.setValueAtTime(modPeak, start);
        modGain.gain.exponentialRampToValueAtTime(Math.max(0.1, modPeak * 0.18), start + attack + decay);
        mod.connect(modGain).connect(osc.frequency);
        mod.start(start);
        mod.stop(stop);
        sources.push(mod);
      }

      const level = ctx.createGain();
      level.gain.value = settings.level * unisonGainNorm;

      if (unisonCount > 1 && typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.value = spread * 0.65;
        osc.connect(level).connect(panner).connect(filter);
      } else {
        osc.connect(level).connect(filter);
      }
      osc.start(start);
      osc.stop(stop);
      sources.push(osc);
    }
  }

  // Dedicated Sub-Oscillator (-1 octave pure sine)
  const subLevel = clamp(instPatch.subLevel ?? 0, 0, 1);
  if (subLevel > 0.01) {
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    const subHz = midiToFreq(clamp(note.midi - 12, 12, 96));
    sub.type = 'sine';
    sub.frequency.setValueAtTime(subHz * 2 ** (instPatch.glideSemitones / 12), start);
    if (instPatch.glideSemitones !== 0) {
      sub.frequency.exponentialRampToValueAtTime(subHz, start + Math.min(gate, .065));
    }
    slide(sub.frequency, subHz);
    subGain.gain.value = subLevel * 0.72;
    sub.connect(subGain).connect(filter);
    sub.start(start);
    sub.stop(stop);
    sources.push(sub);
  }

  // Breath / Texture Noise Layer
  const noiseLevel = clamp(instPatch.noiseLevel ?? 0, 0, 0.6);
  if (noiseLevel > 0.005) {
    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);
    noise.loop = true;
    const nGain = ctx.createGain();
    nGain.gain.value = noiseLevel * 0.35;
    noise.connect(nGain).connect(filter);
    noise.start(start);
    noise.stop(stop);
    sources.push(noise);
  }

  // Sample Layer
  if (sample && instPatch.sampleLevel > 0) {
    const source = ctx.createBufferSource();
    const level = ctx.createGain();
    source.buffer = sample;
    source.playbackRate.value = 2 ** (clamp(note.midi - instPatch.sampleRootMidi, -108, 108) / 12);
    const speed = source.playbackRate.value;
    if(glideFromMidi !== undefined && portamentoSec > .005) {
      source.playbackRate.setValueAtTime(speed * 2 ** (clamp(glideFromMidi - note.midi,-48,48)/12), start);
      source.playbackRate.exponentialRampToValueAtTime(speed,start+Math.min(gate,portamentoSec));
    }
    slide(source.playbackRate, speed);
    source.loop = instPatch.sampleLoop;
    level.gain.value = instPatch.sampleLevel;
    source.connect(level).connect(filter);
    source.start(start);
    source.stop(stop);
    sources.push(source);
  }

  // The amplitude envelope stays independent from tremolo, so released notes remain silent.
  const pitched = sources.slice();
  const routes = [{ target: instPatch.lfoTarget ?? 'filter', rate: instPatch.lfoRateHz ?? 0,
    depth: instPatch.lfoDepth ?? 0 }, ...(instPatch.modulations ?? [])];
  let tremolo: GainNode | undefined;
  for (const { target, rate, depth } of routes) {
    if (rate < .05 || depth <= .001) continue;
    const lfo = ctx.createOscillator(), amount = ctx.createGain();
    lfo.frequency.setValueAtTime(clamp(rate, .05, 16), start);
    lfo.connect(amount);
    if (target === 'filter') {
      amount.gain.value = Math.min(baseCutoff * .85, 3200) * depth;
      amount.connect(filter.frequency);
    } else if (target === 'volume') {
      if (!tremolo) {
        tremolo = ctx.createGain();
        filter.disconnect(env);
        filter.connect(tremolo).connect(env);
      }
      amount.gain.value = .65 * depth / routes.filter(r => r.target === 'volume' && r.depth > 0).length;
      amount.connect(tremolo.gain);
    } else {
      amount.gain.value = 65 * depth;
      for (const src of pitched) if ('detune' in src) amount.connect((src as OscillatorNode).detune);
    }
    lfo.start(start);
    lfo.stop(stop);
    sources.push(lfo);
  }

  return (now, fade) => {
    if (now >= stop) return 0;
    const startFade = Math.max(now, start);
    const finish = Math.min(stop, startFade + Math.max(0.01, fade));
    const elapsed = Math.max(0, startFade - start);
    const level = elapsed < attack ? gain * (elapsed / attack)
      : elapsed < attack + decay ? gain + (sustainLevel - gain) * ((elapsed - attack) / decay)
      : elapsed < gate ? sustainLevel
      : sustainLevel * Math.max(0, (stop - startFade) / safeRelease);
    env.gain.cancelScheduledValues(startFade);
    env.gain.setValueAtTime(Number.isFinite(level) ? level : 0, startFade);
    env.gain.linearRampToValueAtTime(0, finish);
    for (const source of sources) {
      try {
        source.stop(finish);
      } catch {
        // Ignore InvalidStateError if already stopped
      }
    }
    return Math.max(0, finish - now);
  };
}
