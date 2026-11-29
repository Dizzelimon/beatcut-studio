import type { Project } from '@shared/types/project';
import { triggerSynthDrum, type SynthDrumKind } from './BeatMakerEngine';
import { midiToFreq, scaleDegreeToMidi } from './dsp/MusicTheory';

const SAMPLE_RATE = 44100;

export const STARTER_SAMPLES = {
  bass808: { name: '808 · классический', bars: 0 },
  bass808Long: { name: '808 · глубокий хвост', bars: 0 },
  bass808Drive: { name: '808 · насыщенный', bars: 0 },
  bassSub: { name: 'Саб-бас', bars: 0 },
  bassReese: { name: 'Reese-бас', bars: 0 },
  bassAcid: { name: 'Кислотный бас', bars: 0 },
  bassPluck: { name: 'Щипковый бас', bars: 0 },
  kick: { name: 'Сочная бочка', bars: 0 },
  snare: { name: 'Чёткий снейр', bars: 0 },
  hihat: { name: 'Трэп хай-хэт', bars: 0 },
  clap: { name: 'Клэп', bars: 0 },
  cowbell: { name: 'Фонк-ковбелл', bars: 0 },
  impact: { name: 'Бас-дроп', bars: 0 },
  shaker: { name: 'Шейкер', bars: 0 },
  rim: { name: 'Щелчок обода', bars: 0 },
  tom: { name: 'Низкий том', bars: 0 },
  openHat: { name: 'Открытый хай-хэт', bars: 0 },
  chords: { name: 'Синт-аккорды', bars: 2 },
  beat: { name: 'Трэп-бит', bars: 1 },
  bassLoop: { name: 'Бас-луп 808', bars: 1 },
  pluckLoop: { name: 'Мелодия на щипке', bars: 2 },
  cowbellLoop: { name: 'Фонк-ковбелл · луп', bars: 1 },
} as const;

export type StarterSample = keyof typeof STARTER_SAMPLES;
export type PackSettings = Pick<Project, 'bpm' | 'timeSignature' | 'musicalScale'>;

export function starterSampleKey(sample: StarterSample, settings: PackSettings): string {
  const { bpm, musicalScale, timeSignature } = settings;
  const timing = STARTER_SAMPLES[sample].bars ? `:${bpm}:${timeSignature.join('/')}` : '';
  const root = (sample.startsWith('bass') && sample !== 'bassLoop') || sample === 'cowbell' ? `:${musicalScale.root}` : '';
  const scale = ['bassLoop', 'chords', 'pluckLoop', 'cowbellLoop'].includes(sample) ? `:${musicalScale.root}:${musicalScale.mode}` : '';
  return `starter:${sample === 'cowbell' || sample === 'cowbellLoop' ? 2 : 1}:${sample}${timing}${root}${scale}`;
}

interface Voice {
  start: number;
  duration: number;
  frequency: number;
  endFrequency?: number;
  glide?: number;
  type?: OscillatorType;
  level: number;
  attack?: number;
  sustain?: number;
}

function tone(ctx: OfflineAudioContext, destination: AudioNode, voice: Voice): void {
  const { start, duration, frequency, type = 'sine', level, attack = 0.003, sustain } = voice;
  const end = start + duration;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, start);
  if (voice.endFrequency) {
    osc.frequency.exponentialRampToValueAtTime(voice.endFrequency, start + (voice.glide ?? duration * 0.4));
  }
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(level, start + attack);
  if (sustain) gain.gain.exponentialRampToValueAtTime(level * sustain, end - Math.min(0.045, duration * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(gain);
  gain.connect(destination);
  osc.start(start);
  osc.stop(end);
}

function bass(ctx: OfflineAudioContext, start: number, duration: number, hz: number, level: number): void {
  const saturator = ctx.createWaveShaper();
  saturator.curve = Float32Array.from({ length: 1025 }, (_, index) => Math.tanh((index / 512 - 1) * 1.7) / 1.7);
  saturator.oversample = '2x';
  saturator.connect(ctx.destination);
  tone(ctx, saturator, {
    start, duration, frequency: hz, level, endFrequency: hz, sustain: 0.22,
  });
  tone(ctx, saturator, { start, duration: duration * 0.7, frequency: hz * 2, level: level * 0.14 });
}

function drum(ctx: OfflineAudioContext, kind: SynthDrumKind, start: number, level: number): void {
  triggerSynthDrum(ctx, ctx.destination, kind, start, level);
  if (kind === 'kick') {
    tone(ctx, ctx.destination, {
      start, duration: 0.025, frequency: 1250, endFrequency: 240, level: level * 0.16, attack: 0.001,
    });
  }
  if (kind === 'clap') {
    triggerSynthDrum(ctx, ctx.destination, kind, start + 0.012, level * 0.44);
    triggerSynthDrum(ctx, ctx.destination, kind, start + 0.023, level * 0.28);
  }
}

let recordedCowbell: Promise<AudioBuffer> | undefined;
function loadCowbell(ctx: BaseAudioContext): Promise<AudioBuffer> {
  recordedCowbell ??= (async () => {
    const data = await window.bcut.readRecordedSound('tr808-cowbell.wav');
    if (!data?.byteLength) throw new Error('Запись ковбелла Roland TR-808 не найдена.');
    return ctx.decodeAudioData(Uint8Array.from(data).buffer);
  })().catch((error: unknown) => { recordedCowbell = undefined; throw error; });
  return recordedCowbell;
}

function recordedHit(ctx: OfflineAudioContext, buffer: AudioBuffer, start: number, midi: number, length: number) {
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  const rate = 2 ** ((midi - 73) / 12);
  const end = start + Math.min(length, buffer.duration / rate);
  source.buffer = buffer;
  source.playbackRate.value = rate;
  gain.gain.setValueAtTime(.87, start);
  gain.gain.setValueAtTime(.87, Math.max(start, end - .016));
  gain.gain.linearRampToValueAtTime(0, end);
  source.connect(gain).connect(ctx.destination);
  source.start(start);
  source.stop(end);
}

export async function renderStarterSample(sample: StarterSample, settings: PackSettings): Promise<AudioBuffer> {
  const { bpm, musicalScale, timeSignature } = settings;
  const beatsPerBar = timeSignature[0];
  const barSeconds = beatsPerBar * 60 / bpm;
  const bars = STARTER_SAMPLES[sample].bars;
  const oneShotLength = { bass808: 1.1, bass808Long: 2.65, bass808Drive: 1.55, bassSub: 1.8, bassReese: 1.8, bassAcid: 0.63, bassPluck: 0.47, kick: 0.28, snare: 0.21, hihat: 0.085, clap: 0.25, cowbell: 1, impact: 1.35, shaker: 0.13, rim: 0.09, tom: 0.45, openHat: 0.42 };
  const seconds = bars ? bars * barSeconds : oneShotLength[sample as keyof typeof oneShotLength];
  const stereo = sample === 'chords' || sample === 'pluckLoop';
  const ctx = new OfflineAudioContext(stereo ? 2 : 1, Math.round(seconds * SAMPLE_RATE), SAMPLE_RATE);
  const rootFrequency = midiToFreq(scaleDegreeToMidi(musicalScale, 0, 1));

  switch (sample) {
    case 'bass808':
      bass(ctx, 0, seconds, rootFrequency, 0.91);
      break;
    case 'bass808Long':
      bass(ctx, 0, seconds, rootFrequency, 0.95);
      break;
    case 'bass808Drive': {
      const clipper = ctx.createWaveShaper();
      clipper.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(4.8 * (i / 512 - 1)) * .83);
      clipper.oversample = '2x';
      clipper.connect(ctx.destination);
      tone(ctx, clipper, { start: 0, duration: seconds, frequency: rootFrequency * 2.6,
        endFrequency: rootFrequency, glide: .086, level: .58, sustain: .15 });
      tone(ctx, clipper, { start: 0, duration: .9, frequency: rootFrequency * 2, type: 'triangle', level: .12 });
      break;
    }
    case 'bassSub':
      tone(ctx, ctx.destination, { start: 0, duration: seconds, frequency: rootFrequency, attack: .024, level: .81, sustain: .67 });
      break;
    case 'bassReese':
    case 'bassAcid':
    case 'bassPluck': {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(sample === 'bassAcid' ? 2300 : 1200, 0);
      filter.frequency.exponentialRampToValueAtTime(sample === 'bassReese' ? 560 : 110, seconds * .89);
      filter.Q.value = sample === 'bassAcid' ? 8 : .6;
      filter.connect(ctx.destination);
      const reese = sample === 'bassReese';
      tone(ctx, filter, { start: 0, duration: seconds, frequency: rootFrequency * (reese ? .99 : 2),
        type: sample === 'bassPluck' ? 'triangle' : 'sawtooth', level: .35, attack: reese ? .018 : .004, sustain: reese ? .7 : .2 });
      tone(ctx, filter, { start: 0, duration: seconds, frequency: rootFrequency * (reese ? 1.011 : 1),
        type: reese ? 'sawtooth' : 'sine', level: .32, sustain: reese ? .68 : .2 });
      break;
    }
    case 'kick':
    case 'snare':
    case 'hihat':
    case 'clap':
      drum(ctx, sample, 0, sample === 'hihat' ? 1.35 : 0.85);
      break;
    case 'cowbell': {
      const recording = await loadCowbell(ctx);
      recordedHit(ctx, recording, 0, scaleDegreeToMidi(musicalScale, 0, 5), seconds);
      break;
    }
    case 'impact':
      tone(ctx, ctx.destination, {
        start: 0, duration: seconds, frequency: 155, endFrequency: 34, glide: 0.32, level: 0.83, sustain: 0.005,
      });
      tone(ctx, ctx.destination, {
        start: 0, duration: 0.35, frequency: 240, endFrequency: 47, glide: 0.16, level: 0.15, type: 'triangle',
      });
      break;
    case 'shaker':
    case 'openHat': {
      const noise = ctx.createBuffer(1, ctx.length, SAMPLE_RATE);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      const source = ctx.createBufferSource();
      source.buffer = noise;
      const filter = ctx.createBiquadFilter();
      filter.type = sample === 'openHat' ? 'highpass' : 'bandpass';
      filter.frequency.value = sample === 'openHat' ? 6500 : 4200;
      filter.Q.value = 0.7;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, 0);
      env.gain.linearRampToValueAtTime(sample === 'openHat' ? 0.52 : 0.72, 0.012);
      env.gain.exponentialRampToValueAtTime(0.001, seconds);
      source.connect(filter).connect(env).connect(ctx.destination);
      source.start();
      break;
    }
    case 'rim':
      tone(ctx, ctx.destination, { start: 0, duration: 0.08, frequency: 970, endFrequency: 490, level: 0.48, type: 'triangle', attack: 0.001 });
      tone(ctx, ctx.destination, { start: 0, duration: 0.018, frequency: 2700, level: 0.25, type: 'square', attack: 0.001 });
      break;
    case 'tom':
      tone(ctx, ctx.destination, { start: 0, duration: 0.43, frequency: 176, endFrequency: 79, glide: 0.09, level: 0.78 });
      tone(ctx, ctx.destination, { start: 0, duration: 0.14, frequency: 272, endFrequency: 128, level: 0.25, type: 'triangle' });
      break;
    case 'cowbellLoop': {
      const recording = await loadCowbell(ctx);
      const step = barSeconds / 16;
      const degrees = [0, -2, 0, 3, 2, -1];
      for (const [i, hit] of [0, 3, 6, 8, 10, 13].entries()) {
        recordedHit(ctx, recording, hit * step, scaleDegreeToMidi(musicalScale, degrees[i], 5), step * 1.85);
      }
      break;
    }
    case 'pluckLoop': {
      const step = barSeconds / 16;
      const hits = [0, 3, 6, 9, 14, 16, 20, 23, 26, 29];
      const degrees = [0, 2, 4, 5, 4, 0, -2, 2, 3, -1];
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 2200;
      filter.connect(ctx.destination);
      for (const [i, hit] of hits.entries()) {
        const start = hit * step;
        const hz = midiToFreq(scaleDegreeToMidi(musicalScale, degrees[i], 4));
        const duration = Math.min(seconds - start, step * 2.6);
        const pan = ctx.createStereoPanner();
        pan.pan.value = i % 2 ? 0.32 : -0.32;
        pan.connect(filter);
        tone(ctx, pan, { start, duration, frequency: hz, level: .25, type: 'triangle' });
        tone(ctx, pan, { start, duration: duration * 0.72, frequency: hz * 2, level: 0.075 });
      }
      break;
    }
    case 'chords': {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 2100;
      filter.connect(ctx.destination);
      const chordRoots = [0, -2, -1, 2];
      for (const [index, root] of chordRoots.entries()) {
        const chordSeconds = barSeconds / 2;
        const start = index * chordSeconds;
        for (const [voiceIndex, degree] of [root, root + 2, root + 4].entries()) {
          const pan = ctx.createStereoPanner();
          pan.pan.value = (voiceIndex - 1) * 0.45;
          pan.connect(filter);
          const attackOffset = voiceIndex * 0.007;
          tone(ctx, pan, {
            start: start + attackOffset, duration: chordSeconds - attackOffset - 0.005,
            frequency: midiToFreq(scaleDegreeToMidi(musicalScale, degree, 4)),
            type: voiceIndex === 0 ? 'sine' : 'triangle', level: 0.12, attack: 0.018, sustain: 0.46,
          });
        }
      }
      break;
    }
    case 'beat': {
      const stepSeconds = barSeconds / 16;
      for (const step of [0, 6, 8, 13]) drum(ctx, 'kick', step * stepSeconds, step === 0 ? 0.66 : 0.52);
      for (const step of [4, 12]) {
        drum(ctx, 'snare', step * stepSeconds, 0.55);
        drum(ctx, 'clap', step * stepSeconds, 0.15);
      }
      for (const step of [0, 2, 4, 6, 8, 10, 12, 14, 14.5, 15]) {
        drum(ctx, 'hihat', step * stepSeconds, step % 4 === 0 ? 0.55 : 0.35);
      }
      break;
    }
    case 'bassLoop': {
      const notes = [
        { step: 0, length: 4.8, degree: 0 },
        { step: 6, length: 1.75, degree: 0 },
        { step: 8, length: 4.4, degree: -1 },
        { step: 13, length: 2.9, degree: -2 },
      ];
      const stepSeconds = barSeconds / 16;
      for (const { step, length, degree } of notes) {
        bass(ctx, step * stepSeconds, length * stepSeconds, midiToFreq(scaleDegreeToMidi(musicalScale, degree, 1)), 0.53);
      }
      break;
    }
  }

  return ctx.startRendering();
}
