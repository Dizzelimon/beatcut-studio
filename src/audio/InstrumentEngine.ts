import { clamp } from '@shared/defaults';
import type { InstrumentNote, InstrumentPatch, InstrumentSequence } from '@shared/types/instrument';
import { midiToFreq } from './dsp/MusicTheory';
import { detectSampleOnsetSeconds } from './SamplePitch';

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
  { name: 'Электропиано (Rhodes)', patch: patch({
    oscillators: [{ wave: 'sine', level: 0.82, octave: 0, detune: -4 }, { wave: 'triangle', level: 0.34, octave: 1, detune: 5 }],
    attackMs: 8, decayMs: 420, sustain: 0.32, releaseMs: 280, cutoffHz: 2800, resonance: 0.7, drive: 0.14,
  }) },
  { name: '808 · глубокий', patch: patch({
    oscillators: [{ wave: 'sine', level: 1, octave: 0, detune: 0 }, { wave: 'triangle', level: .2, octave: 1, detune: 0 }],
    attackMs: 3, decayMs: 370, sustain: .26, releaseMs: 145, cutoffHz: 470, drive: 0.29, glideSemitones: 15,
  }) },
  { name: '808 · перегруз', patch: patch({
    oscillators: [{ wave: 'sine', level: .93, octave: 0, detune: 0 }, { wave: 'triangle', level: .48, octave: 1, detune: 0 }],
    attackMs: 4, decayMs: 260, sustain: .45, cutoffHz: 1500, drive: .84, glideSemitones: 9,
  }) },
  { name: '808 · скользящий', patch: patch({
    oscillators: [{ wave: 'sine', level: 0.96, octave: 0, detune: 0 }, { wave: 'sawtooth', level: 0.16, octave: 0, detune: 0 }],
    attackMs: 3, decayMs: 480, sustain: 0.38, releaseMs: 190, cutoffHz: 620, resonance: 1.5, drive: 0.42, glideSemitones: -12,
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
  { name: 'Фонк-ковбелл', patch: patch({
    oscillators: [{ wave: 'square', level: 0.68, octave: 0, detune: 0 }, { wave: 'square', level: 0.45, octave: 0, detune: 58 }],
    filter: 'bandpass', cutoffHz: 2200, resonance: 2.8, attackMs: 2, decayMs: 165, sustain: 0.06, releaseMs: 120, drive: 0.36,
  }) },
  { name: 'Воздушный пэд', patch: patch({
    oscillators: [{ wave: 'triangle', level: .56, octave: 0, detune: -8 }, { wave: 'sawtooth', level: .37, octave: 1, detune: 12 }],
    attackMs: 190, decayMs: 300, sustain: .8, releaseMs: 550, cutoffHz: 2100, drive: .1,
  }) },
  { name: 'Тёплый хор-пэд', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.45, octave: 0, detune: -14 }, { wave: 'triangle', level: 0.55, octave: 0, detune: 14 }],
    attackMs: 240, decayMs: 420, sustain: 0.85, releaseMs: 720, cutoffHz: 1450, resonance: 1.4, drive: 0.08,
  }) },
  { name: 'Щипковый синт', patch: patch({
    oscillators: [{ wave: 'triangle', level: .88, octave: 0, detune: 0 }, { wave: 'square', level: .19, octave: 1, detune: 6 }],
    attackMs: 4, decayMs: 170, sustain: .14, releaseMs: 90, cutoffHz: 3100, drive: .22,
  }) },
  { name: 'Суперпила (EDM)', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: 0.58, octave: 0, detune: -20 }, { wave: 'sawtooth', level: 0.58, octave: 0, detune: 20 }],
    attackMs: 12, decayMs: 240, sustain: 0.78, releaseMs: 260, cutoffHz: 6800, resonance: 1.1, drive: 0.28,
  }) },
  { name: 'Яркий лид', patch: patch({
    oscillators: [{ wave: 'sawtooth', level: .58, octave: 0, detune: -7 }, { wave: 'square', level: .28, octave: 0, detune: 9 }],
    attackMs: 10, decayMs: 160, sustain: .6, releaseMs: 140, cutoffHz: 2600, resonance: 1, drive: .21,
  }) },
  { name: 'Лоу-фай колокольчик', patch: patch({
    oscillators: [{ wave: 'sine', level: 0.82, octave: 0, detune: -4 }, { wave: 'triangle', level: 0.24, octave: 2, detune: 7 }],
    attackMs: 3, decayMs: 340, sustain: 0.08, releaseMs: 380, cutoffHz: 2400, resonance: 0.8, drive: 0.16,
  }) },
  { name: '8-бит ретро', patch: patch({
    oscillators: [{ wave: 'square', level: 0.65, octave: 0, detune: 0 }, { wave: 'square', level: 0.35, octave: 1, detune: 4 }],
    attackMs: 1, decayMs: 120, sustain: 0.5, releaseMs: 45, cutoffHz: 9500, resonance: 0.5, drive: 0.12,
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
): (quickFadeSeconds?: number) => void {
  const mix = ctx.createGain();
  mix.gain.value = clamp(instPatch.volume, 0, 1) * 0.67;
  const saturator = instPatch.drive > 0 ? ctx.createWaveShaper() : null;
  if (saturator) {
    saturator.curve = makeDriveCurve(instPatch.drive);
    saturator.oversample = '2x';
    mix.connect(saturator).connect(destination);
  } else mix.connect(destination);

  const release = clamp(instPatch.releaseMs / 1000, .008, 2);
  const start = ctx.currentTime + .005;
  const endVoice = scheduleVoice(ctx, mix, { midi, startStep: 0, lengthSteps: 2, velocity }, instPatch, start, gateSeconds, release, sample);
  const disconnect = () => { mix.disconnect(); saturator?.disconnect(); };
  const cleanup = window.setTimeout(disconnect, Math.ceil((gateSeconds + release + .12) * 1000));
  let released = false;
  return (quickFadeSeconds?: number) => {
    if (released) return;
    released = true;
    const fade = quickFadeSeconds !== undefined ? Math.min(release, Math.max(0.008, quickFadeSeconds)) : release;
    const remaining = endVoice(ctx.currentTime, fade);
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
  filter.frequency.value = clamp(instPatch.cutoffHz, 30, Math.min(18000, ctx.sampleRate * 0.44));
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
    const rate = 2 ** (clamp(note.midi - instPatch.sampleRootMidi, -108, 108) / 12);
    source.playbackRate.setValueAtTime(rate * 2 ** (instPatch.glideSemitones / 12), start);
    if (Math.abs(instPatch.glideSemitones) > 0.01) {
      source.playbackRate.exponentialRampToValueAtTime(rate, start + Math.min(gate, .065));
    }
    const onset = detectSampleOnsetSeconds(sample);
    const startOffset = sample.duration - onset > 0.02 ? onset : 0;
    source.loop = instPatch.sampleLoop;
    if (instPatch.sampleLoop) {
      source.loopStart = startOffset;
      source.loopEnd = sample.duration;
    }
    level.gain.value = instPatch.sampleLevel;
    source.connect(level).connect(filter);
    source.start(start, startOffset);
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
    const param = env.gain as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };
    if (typeof param.cancelAndHoldAtTime === 'function') {
      param.cancelAndHoldAtTime(startFade);
    } else {
      param.cancelScheduledValues(startFade);
      param.setValueAtTime(level, startFade);
    }
    param.linearRampToValueAtTime(0, finish);
    for (const source of sources) {
      try {
        source.stop(finish);
      } catch {
        /* source already stopped */
      }
    }
    return finish - now;
  };
}
