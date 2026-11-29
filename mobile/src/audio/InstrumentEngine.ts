import { clamp } from '@shared/defaults';
import type { InstrumentNote, InstrumentPatch, InstrumentSequence } from '@shared/types/instrument';
import { midiToFreq } from './dsp/MusicTheory';

const RATE = 44100;
export const STEPS_PER_BAR = 16;
export const MAX_INSTRUMENT_BARS = 4;

const INIT: InstrumentPatch = {
  oscillators: [
    { wave: 'triangle', level: 0.8, octave: 0, detune: 0 },
    { wave: 'sine', level: 0.26, octave: -1, detune: 0 },
  ],
  attackMs: 12, decayMs: 180, sustain: 0.64, releaseMs: 125,
  filter: 'lowpass', cutoffHz: 3100, resonance: 0.55,
  drive: 0.12, glideSemitones: 0, volume: 0.75,
  sampleAssetId: null, sampleRootMidi: 60, sampleLevel: 0.82, sampleLoop: false,
};

function patch(settings: Partial<InstrumentPatch>): InstrumentPatch {
  return { ...INIT, ...settings };
}

export const INSTRUMENT_PRESETS = [
  { name: 'Мягкие клавиши', patch: INIT },
  { name: '808 · глубокий', patch: patch({
    oscillators: [{ wave: 'sine', level: 1, octave: 0, detune: 0 }, { wave: 'triangle', level: .2, octave: 1, detune: 0 }],
    attackMs: 3, decayMs: 370, sustain: .26, releaseMs: 145, cutoffHz: 470, drive: 0.29, glideSemitones: 15,
  }) },
  { name: '808 · перегруз', patch: patch({
    oscillators: [{ wave: 'sine', level: .93, octave: 0, detune: 0 }, { wave: 'triangle', level: .48, octave: 1, detune: 0 }],
    attackMs: 4, decayMs: 260, sustain: .45, cutoffHz: 1500, drive: .84, glideSemitones: 9,
  }) },
  { name: 'Чистый саб', patch: patch({
    oscillators: [{ wave: 'sine', level: .95, octave: 0, detune: 0 }, { wave: 'off', level: 0, octave: 0, detune: 0 }],
    cutoffHz: 280, drive: 0, decayMs: 190, sustain: .79, releaseMs: 110,
  }) },
  { name: 'Reese-бас', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: .54, octave: 0, detune: -15 }, { wave: 'sawtooth', level: .54, octave: 0, detune: 15 }],
    attackMs: 20, cutoffHz: 680, resonance: 1.2, sustain: .83, drive: .45,
  }) },
  { name: 'Кислотный бас', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: .72, octave: 0, detune: 0 }, { wave: 'square', level: .24, octave: -1, detune: 0 }],
    attackMs: 2, decayMs: 135, sustain: .23, releaseMs: 78, cutoffHz: 930, resonance: 8, drive: .48,
  }) },
  { name: 'Воздушный пэд', patch: patch({
    oscillators: [{ wave: 'triangle', level: .56, octave: 0, detune: -8 }, { wave: 'sawtooth', level: .37, octave: 1, detune: 12 }],
    attackMs: 190, decayMs: 300, sustain: .8, releaseMs: 550, cutoffHz: 2100, drive: .1,
  }) },
  { name: 'Щипковый синт', patch: patch({
    oscillators: [{ wave: 'triangle', level: .88, octave: 0, detune: 0 }, { wave: 'square', level: .19, octave: 1, detune: 6 }],
    attackMs: 4, decayMs: 170, sustain: .14, releaseMs: 90, cutoffHz: 3100, drive: .22,
  }) },
  { name: 'Яркий лид', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: .58, octave: 0, detune: -7 }, { wave: 'square', level: .28, octave: 0, detune: 9 }],
    attackMs: 10, decayMs: 160, sustain: .6, releaseMs: 140, cutoffHz: 2600, resonance: 1, drive: .21,
  }) },
] as const;

export function initialSequence(): InstrumentSequence {
  return { name: INSTRUMENT_PRESETS[0].name, patch: structuredClone(INIT), notes: [], bars: 1 };
}

function makeDriveCurve(drive: number): Float32Array<ArrayBuffer> {
  const slope = 1 + clamp(drive, 0, 1) * 8;
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(slope * (i / 512 - 1)) / Math.tanh(slope);
  return curve;
}

/** Мгновенное проигрывание одной ноты в реальном времени без создания OfflineAudioContext (для клавиш и QWERTY). */
export function playLiveNote(
  ctx: AudioContext,
  destination: AudioNode,
  midi: number,
  velocity: number,
  instPatch: InstrumentPatch,
  gateSeconds = 0.24,
  sample?: AudioBuffer,
): () => void {
  const mix = ctx.createGain();
  mix.gain.value = clamp(instPatch.volume, 0, 1) * 0.67;
  const saturator = instPatch.drive > 0 ? ctx.createWaveShaper() : null;
  if (saturator) {
    saturator.curve = makeDriveCurve(instPatch.drive);
    saturator.oversample = '2x';
    mix.connect(saturator).connect(destination);
  } else mix.connect(destination);

  const release = clamp(instPatch.releaseMs / 1000, .008, 1.5);
  const start = ctx.currentTime + .005;
  const endVoice = scheduleVoice(ctx, mix, { midi, startStep: 0, lengthSteps: 2, velocity }, instPatch, start, gateSeconds, release, sample);
  const disconnect = () => { mix.disconnect(); saturator?.disconnect(); };
  const cleanup = window.setTimeout(disconnect, Math.ceil((gateSeconds + release + .1) * 1000));
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const remaining = endVoice(ctx.currentTime, Math.min(release, .04));
    window.clearTimeout(cleanup);
    window.setTimeout(disconnect, Math.ceil((remaining + .08) * 1000));
  };
}

export function renderInstrument(
  sequence: InstrumentSequence, bpm: number, beatsPerBar: number, sample?: AudioBuffer,
): Promise<AudioBuffer> {
  const { patch: instPatch, bars } = sequence;
  const stepSeconds = (beatsPerBar / STEPS_PER_BAR) * 60 / clamp(bpm, 60, 200);
  const totalSteps = clamp(bars, 1, MAX_INSTRUMENT_BARS) * STEPS_PER_BAR;
  const release = clamp(instPatch.releaseMs / 1000, 0.008, 2);
  const ctx = new OfflineAudioContext(2, Math.ceil((totalSteps * stepSeconds + release) * RATE), RATE);
  const mix = ctx.createGain();
  mix.gain.value = clamp(instPatch.volume, 0, 1) * 0.67;
  if (instPatch.drive > 0) {
    const saturator = ctx.createWaveShaper();
    saturator.curve = makeDriveCurve(instPatch.drive);
    saturator.oversample = '2x';
    mix.connect(saturator).connect(ctx.destination);
  } else mix.connect(ctx.destination);

  for (const note of sequence.notes.slice(0, 512)) {
    if (!Number.isFinite(note.startStep) || note.startStep < 0 || note.startStep >= totalSteps) continue;
    const length = clamp(note.lengthSteps, 0.25, totalSteps - note.startStep);
    scheduleVoice(ctx, mix, note, instPatch, note.startStep * stepSeconds, length * stepSeconds, release, sample);
  }
  return ctx.startRendering();
}

function scheduleVoice(
  ctx: BaseAudioContext, mix: GainNode, note: InstrumentNote, instPatch: InstrumentPatch,
  start: number, gate: number, release: number, sample?: AudioBuffer,
): (now: number, fade: number) => number {
  const sources: AudioScheduledSourceNode[] = [];
  const env = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = instPatch.filter;
  filter.frequency.value = clamp(instPatch.cutoffHz, 30, 18000);
  filter.Q.value = clamp(instPatch.resonance, 0, 18);
  filter.connect(env).connect(mix);

  const attack = Math.min(gate * 0.7, clamp(instPatch.attackMs / 1000, .001, .6));
  const decay = Math.min(gate - attack, clamp(instPatch.decayMs / 1000, .004, 1));
  const gain = clamp(note.velocity, 0, 1) * .62;
  const stop = start + gate + release;
  env.gain.setValueAtTime(0, start);
  env.gain.linearRampToValueAtTime(gain, start + attack);
  env.gain.linearRampToValueAtTime(gain * clamp(instPatch.sustain, 0, 1), start + attack + decay);
  env.gain.setValueAtTime(gain * clamp(instPatch.sustain, 0, 1), start + gate);
  env.gain.linearRampToValueAtTime(0, stop);

  for (const settings of instPatch.oscillators) {
    if (settings.wave === 'off' || settings.level <= 0) continue;
    const osc = ctx.createOscillator();
    osc.type = settings.wave;
    osc.detune.value = settings.detune;
    const hz = midiToFreq(clamp(note.midi + settings.octave * 12, 12, 120));
    osc.frequency.setValueAtTime(hz * 2 ** (instPatch.glideSemitones / 12), start);
    osc.frequency.exponentialRampToValueAtTime(hz, start + Math.min(gate, .065));
    const level = ctx.createGain();
    level.gain.value = settings.level;
    osc.connect(level).connect(filter);
    osc.start(start);
    osc.stop(stop);
    sources.push(osc);
  }

  if (sample && instPatch.sampleLevel > 0) {
    const source = ctx.createBufferSource();
    const level = ctx.createGain();
    source.buffer = sample;
    source.playbackRate.value = 2 ** (clamp(note.midi - instPatch.sampleRootMidi, -108, 108) / 12);
    source.loop = instPatch.sampleLoop;
    level.gain.value = instPatch.sampleLevel;
    source.connect(level).connect(filter);
    source.start(start);
    source.stop(stop);
    sources.push(source);
  }

  return (now, fade) => {
    if (now >= stop) return 0;
    const startFade = Math.max(now, start);
    const finish = Math.min(stop, startFade + fade);
    const elapsed = startFade - start;
    const sustain = gain * clamp(instPatch.sustain, 0, 1);
    const level = elapsed < attack ? gain * elapsed / attack
      : elapsed < attack + decay ? gain + (sustain - gain) * (elapsed - attack) / decay
      : elapsed < gate ? sustain : sustain * (stop - startFade) / release;
    env.gain.cancelScheduledValues(startFade);
    env.gain.setValueAtTime(level, startFade);
    env.gain.linearRampToValueAtTime(0, finish);
    for (const source of sources) source.stop(finish);
    return finish - now;
  };
}
