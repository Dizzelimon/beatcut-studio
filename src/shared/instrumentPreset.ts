import { isInstrumentSequence, type InstrumentPatch } from './types/instrument';

export const INSTRUMENT_PRESET_SCHEMA = 'BeatCut.instrument.v1';
export interface PortableInstrumentPreset {
  schema: typeof INSTRUMENT_PRESET_SCHEMA;
  name: string;
  patch: InstrumentPatch;
}

/** Preset files contain only self-contained synth settings (including embedded wavetable). */
export function portablePreset(name: string, patch: unknown): PortableInstrumentPreset {
  if (typeof name !== 'string' || name.trim().length === 0 || name.length > 100)
    throw Error('Invalid preset name');
  const sequence = { name, bars: 1, notes: [], patch };
  if (!isInstrumentSequence(sequence)) throw Error('Invalid synth patch');
  if (sequence.patch.sampleAssetId || sequence.patch.zones?.length)
    throw Error('A portable synth preset cannot reference project audio assets');
  // Copy the known model fields. An arbitrary JSON property must never become part of the patch.
  const source = sequence.patch as unknown as Record<string, unknown>;
  const keys = ['program','quad','oscillators', 'attackMs', 'decayMs', 'sustain', 'releaseMs', 'filter', 'cutoffHz', 'resonance',
    'drive', 'glideSemitones', 'volume', 'sampleAssetId', 'sampleRootMidi', 'sampleLevel', 'sampleLoop', 'wavetable',
    'modulations', 'zones', 'unison', 'unisonDetune', 'filterEnv', 'subLevel', 'noiseLevel', 'fmAmount', 'fmRatio',
    'chorus', 'delay', 'reverb', 'lfoRateHz', 'lfoDepth', 'lfoTarget', 'portamentoMs', 'arpMode', 'arpRate'];
  const result = Object.fromEntries(keys.filter(key => Object.hasOwn(source, key)).map(key => [key, source[key]])) as unknown as InstrumentPatch;
  result.oscillators = sequence.patch.oscillators.map(({ wave, level, octave, detune }) => ({
    wave, level, octave, detune,
  })) as InstrumentPatch['oscillators'];
  if (result.modulations) result.modulations = result.modulations.map(({ target, rate, depth }) => ({ target, rate, depth }));
  const ranges: Array<[keyof InstrumentPatch, number, number]> = [
    ['attackMs', 0, 10000], ['decayMs', 0, 10000], ['sustain', 0, 1], ['releaseMs', 0, 10000],
    ['cutoffHz', 20, 20000], ['resonance', 0.1, 24], ['drive', 0, 1], ['glideSemitones', -36, 36],
    ['volume', 0, 1.5], ['sampleRootMidi', 0, 127], ['sampleLevel', 0, 1], ['unison', 1, 16],
    ['unisonDetune', 0, 100], ['filterEnv', -1, 1], ['subLevel', 0, 1], ['noiseLevel', 0, 1],
    ['fmAmount', 0, 1], ['fmRatio', 0.05, 24], ['chorus', 0, 1], ['delay', 0, 1], ['reverb', 0, 1],
    ['lfoRateHz', 0.05, 20], ['lfoDepth', 0, 1], ['portamentoMs', 0, 1000], ['arpRate', 0.25, 16],
  ];
  for (const [key, min, max] of ranges) {
    const value = result[key];
    if (value !== undefined && (typeof value !== 'number' || value < min || value > max))
      throw Error('Invalid synth preset parameter: ' + key);
  }
  for (const osc of result.oscillators)
    if (osc.level < 0 || osc.level > 1 || osc.octave < -3 || osc.octave > 3 || !Number.isInteger(osc.octave) || Math.abs(osc.detune) > 100)
      throw Error('Invalid oscillator parameters');
  if (result.lfoTarget !== undefined && !['pitch','filter','volume'].includes(result.lfoTarget)) throw Error('Invalid LFO target');
  if (result.arpMode !== undefined && !['off','up','down','updown'].includes(result.arpMode)) throw Error('Invalid arpeggio mode');
  if (result.unison !== undefined && !Number.isInteger(result.unison)) throw Error('Invalid unison');
  return { schema: INSTRUMENT_PRESET_SCHEMA, name: name.trim(), patch: structuredClone(result) };
}
export function parseInstrumentPreset(value: unknown): PortableInstrumentPreset {
  if (!value || typeof value !== 'object') throw Error('Invalid preset');
  const { schema, name, patch } = value as Partial<PortableInstrumentPreset>;
  if (schema !== INSTRUMENT_PRESET_SCHEMA || typeof name !== 'string') throw Error('Unsupported preset format');
  return portablePreset(name, patch);
}
