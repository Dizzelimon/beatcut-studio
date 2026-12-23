import {validDSP, type DSPProgram} from '../dspProgram';
import { validQuad, type Quad } from '../quad';
export interface OscillatorSettings {
  wave: OscillatorType | 'off';
  level: number;
  octave: number;
  detune: number;
}

export type Modulation = { target: 'pitch' | 'filter' | 'volume'; rate: number; depth: number };
export type SampleZone = { assetId: string; root: number; low: number; high: number; minVelocity: number; maxVelocity: number };
export interface InstrumentPatch {
  quad?: Quad;
  program?: DSPProgram;
  wavetable?: number[];
  modulations?: Modulation[];
  zones?: SampleZone[];
  oscillators: [OscillatorSettings, OscillatorSettings];
  attackMs: number;
  decayMs: number;
  sustain: number;
  releaseMs: number;
  filter: 'lowpass' | 'highpass' | 'bandpass';
  cutoffHz: number;
  resonance: number;
  drive: number;
  glideSemitones: number;
  volume: number;
  sampleAssetId: string | null;
  sampleRootMidi: number;
  sampleLevel: number;
  sampleLoop: boolean;
  // Pro DSP parameters (optional for backward compatibility)
  unison?: number;
  unisonDetune?: number;
  filterEnv?: number;
  subLevel?: number;
  noiseLevel?: number;
  fmAmount?: number;
  fmRatio?: number;
  chorus?: number;
  delay?: number;
  reverb?: number;
  lfoRateHz?: number;
  lfoDepth?: number;
  lfoTarget?: 'pitch' | 'filter' | 'volume';
  portamentoMs?: number;
  arpMode?: 'off' | 'up' | 'down' | 'updown';
  arpRate?: number;
}

export interface InstrumentNote {
  midi: number;
  startStep: number;
  lengthSteps: number;
  velocity: number;
  slideTo?: number;
  slideMs?: number;
  sampleVariantId?: string;
}

export interface InstrumentSequence {
  name: string;
  patch: InstrumentPatch;
  notes: InstrumentNote[];
  bars: number;
  stepBeats?: number;
}

export function isInstrumentSequence(value: unknown): value is InstrumentSequence {
  if (!value || typeof value !== 'object') return false;
  const sequence = value as Partial<InstrumentSequence>;
  const patch = sequence.patch;
  const finiteNumber = (input: unknown): boolean => typeof input === 'number' && Number.isFinite(input);
  const optionalNumber = (input: unknown): boolean => input === undefined || finiteNumber(input);
  if (typeof sequence.name !== 'string' || !sequence.bars || !Number.isInteger(sequence.bars) || sequence.bars < 1 || sequence.bars > 256
    || !patch || (patch.program !== undefined && (patch.quad !== undefined || !validDSP(patch.program,'instrument'))) || (patch.quad !== undefined && !validQuad(patch.quad)) || !Array.isArray(patch.oscillators) || patch.oscillators.length !== 2
    || ![patch.attackMs, patch.decayMs, patch.sustain, patch.releaseMs, patch.cutoffHz, patch.resonance,
      patch.drive, patch.glideSemitones, patch.volume, patch.sampleRootMidi, patch.sampleLevel].every(finiteNumber)
    || ![patch.unison, patch.unisonDetune, patch.filterEnv, patch.subLevel, patch.noiseLevel,
      patch.fmAmount, patch.fmRatio, patch.chorus, patch.delay, patch.reverb,
      patch.lfoRateHz, patch.lfoDepth, patch.portamentoMs, patch.arpRate].every(optionalNumber)
    || (patch.wavetable !== undefined && (!Array.isArray(patch.wavetable) || patch.wavetable.length < 16 || patch.wavetable.length > 512
      || !patch.wavetable.every(x => finiteNumber(x) && Math.abs(x) <= 1)))
    || (patch.modulations !== undefined && (!Array.isArray(patch.modulations) || patch.modulations.length > 3
      || patch.modulations.some(m => !m || !['pitch','volume','filter'].includes(m.target)
        || !finiteNumber(m.rate) || !finiteNumber(m.depth) || m.rate < .05 || m.rate > 16 || m.depth < 0 || m.depth > 1)))
    || (patch.zones !== undefined && (!Array.isArray(patch.zones) || patch.zones.length > 16 || patch.zones.some(z => !z
      || typeof z.assetId !== 'string' || !z.assetId || ![z.root,z.low,z.high,z.minVelocity,z.maxVelocity].every(finiteNumber)
      || z.low < 0 || z.high > 127 || z.low > z.high || z.root < 0 || z.root > 127
      || z.minVelocity < 0 || z.maxVelocity > 1 || z.minVelocity > z.maxVelocity)))
    || !['lowpass', 'highpass', 'bandpass'].includes(patch.filter)
    || (patch.sampleAssetId !== null && typeof patch.sampleAssetId !== 'string')
    || typeof patch.sampleLoop !== 'boolean') return false;
  if (sequence.stepBeats !== undefined && (!finiteNumber(sequence.stepBeats) || sequence.stepBeats <= 0 || sequence.stepBeats > 4)) return false;
  return patch.oscillators.every((osc) => osc && ['sine', 'triangle', 'sawtooth', 'square', 'off'].includes(osc.wave)
    && [osc.level, osc.octave, osc.detune].every(finiteNumber))
    && Array.isArray(sequence.notes) && sequence.notes.length <= 8192
    && sequence.notes.every((note) => note && [note.midi, note.startStep, note.lengthSteps, note.velocity].every(finiteNumber)
      && optionalNumber(note.slideTo) && optionalNumber(note.slideMs)
      && (note.sampleVariantId === undefined || typeof note.sampleVariantId === "string")
      && note.startStep >= 0 && note.startStep < sequence.bars! * 16 && note.lengthSteps > 0);
}
