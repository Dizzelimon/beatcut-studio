import { clamp } from '@shared/defaults';
import { pitchShiftChannel } from './EnjoykinPitchEngine';

export interface VocalStudioSettings {
  pitchSemitones: number; // -12..+12
  toneDb: number;         // -6..+6 (dark..bright)
  compression: number;    // 0..1
  drive: number;          // 0..1
  chorus: number;         // 0..1
  delay: number;          // 0..1
  reverb: number;         // 0..1
  radio: boolean;         // Megaphone / radio bandpass
  robot: boolean;         // Ring-modulator robot voice
}

export interface VocalStudioPreset {
  id: string;
  name: string;
  desc: string;
  settings: VocalStudioSettings;
}

export const DEFAULT_VOCAL_SETTINGS: VocalStudioSettings = {
  pitchSemitones: 0,
  toneDb: 2.5,
  compression: 0.45,
  drive: 0.1,
  chorus: 0.08,
  delay: 0.12,
  reverb: 0.22,
  radio: false,
  robot: false,
};

export const VOCAL_STUDIO_PRESETS: readonly VocalStudioPreset[] = [
  {
    id: 'studio',
    name: 'Студийный вокал',
    desc: 'Чистый плотный голос + лёгкий объём',
    settings: { ...DEFAULT_VOCAL_SETTINGS },
  },
  {
    id: 'rap',
    name: 'Рэп / Трэп',
    desc: 'Пробивная середина, компрессия и слэп-эхо',
    settings: {
      pitchSemitones: 0, toneDb: 4.5, compression: 0.78, drive: 0.26,
      chorus: 0.05, delay: 0.22, reverb: 0.18, radio: false, robot: false,
    },
  },
  {
    id: 'megaphone',
    name: 'Мегафон / Радио',
    desc: 'Винтажный радиофильтр + перегруз',
    settings: {
      pitchSemitones: 0, toneDb: 3, compression: 0.72, drive: 0.68,
      chorus: 0, delay: 0.08, reverb: 0.1, radio: true, robot: false,
    },
  },
  {
    id: 'phonk',
    name: 'Фонк (Тёмный)',
    desc: 'Низкий мрачный тон -4 п/т + сатурация',
    settings: {
      pitchSemitones: -4, toneDb: -3.5, compression: 0.65, drive: 0.48,
      chorus: 0.12, delay: 0.16, reverb: 0.36, radio: false, robot: false,
    },
  },
  {
    id: 'robot',
    name: 'Робот / Киборг',
    desc: 'Кольцевая модуляция + металлический оттенок',
    settings: {
      pitchSemitones: 0, toneDb: 2, compression: 0.6, drive: 0.35,
      chorus: 0.2, delay: 0.22, reverb: 0.22, radio: false, robot: true,
    },
  },
  {
    id: 'nightcore',
    name: 'Найткор / Выше',
    desc: 'Яркий высокий голос +5 п/т',
    settings: {
      pitchSemitones: 5, toneDb: 4, compression: 0.45, drive: 0.08,
      chorus: 0.16, delay: 0.14, reverb: 0.24, radio: false, robot: false,
    },
  },
  {
    id: 'space',
    name: 'Космос / Эхо',
    desc: 'Широкий хорус, дилей и глубокий реверб',
    settings: {
      pitchSemitones: 0, toneDb: 1.5, compression: 0.4, drive: 0.08,
      chorus: 0.55, delay: 0.48, reverb: 0.68, radio: false, robot: false,
    },
  },
];

function makeDriveCurve(drive: number): Float32Array<ArrayBuffer> {
  const slope = 1 + clamp(drive, 0, 1) * 10;
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) {
    curve[i] = Math.tanh(slope * (i / 512 - 1)) / Math.tanh(slope);
  }
  return curve;
}

function makeReverbIR(ctx: BaseAudioContext, seconds = 1.8): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  let seed = 421987;
  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      seed = (seed * 16807) % 2147483647;
      const white = (seed / 1073741823.5) - 1;
      data[i] = white * Math.pow(1 - i / len, 2.5) * 0.65;
    }
  }
  return ir;
}

export async function renderVocalStudioBuffer(
  input: AudioBuffer,
  settings: VocalStudioSettings,
): Promise<AudioBuffer> {
  const sr = input.sampleRate;
  const pitch = clamp(settings.pitchSemitones, -12, 12);
  const tailSec = (settings.reverb > 0.02 ? 1.4 : 0) + (settings.delay > 0.02 ? 0.7 : 0);
  const totalLen = Math.max(1, input.length + Math.ceil(tailSec * sr));

  // Prepare stereo source buffer (with optional WSOLA pitch shift)
  const ctx = new OfflineAudioContext(2, totalLen, sr);
  const srcBuffer = ctx.createBuffer(2, input.length, sr);
  const leftIn = input.getChannelData(0);
  const rightIn = input.numberOfChannels > 1 ? input.getChannelData(1) : leftIn;

  if (Math.abs(pitch) >= 0.1) {
    const shiftedL = pitchShiftChannel(leftIn, sr, pitch, 1);
    const shiftedR = input.numberOfChannels > 1 ? pitchShiftChannel(rightIn, sr, pitch, 1) : shiftedL;
    srcBuffer.getChannelData(0).set(shiftedL);
    srcBuffer.getChannelData(1).set(shiftedR);
  } else {
    srcBuffer.getChannelData(0).set(leftIn);
    srcBuffer.getChannelData(1).set(rightIn);
  }

  const source = ctx.createBufferSource();
  source.buffer = srcBuffer;

  let node: AudioNode = source;

  // High-pass cleanup (removes rumble)
  const hpf = ctx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.value = settings.radio ? 420 : 85;
  node.connect(hpf);
  node = hpf;

  // Optional Megaphone / Radio bandpass
  if (settings.radio) {
    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 2900;
    lpf.Q.value = 1.6;
    node.connect(lpf);
    node = lpf;
  }

  // Tone / Presence shelf EQ
  if (Math.abs(settings.toneDb) > 0.1) {
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'highshelf';
    shelf.frequency.value = 3200;
    shelf.gain.value = clamp(settings.toneDb, -6, 6) * 1.4;
    node.connect(shelf);
    node = shelf;
  }

  // Optional Robot ring-modulator
  if (settings.robot) {
    const ringGain = ctx.createGain();
    ringGain.gain.value = 0;
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.value = 92;
    carrier.connect(ringGain.gain);
    carrier.start(0);
    node.connect(ringGain);

    const mix = ctx.createGain();
    const dry = ctx.createGain();
    dry.gain.value = 0.25;
    node.connect(dry).connect(mix);
    ringGain.connect(mix);
    node = mix;
  }

  // Dynamics Compressor
  const compAmt = clamp(settings.compression, 0, 1);
  if (compAmt > 0.02) {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10 - compAmt * 22;
    comp.ratio.value = 2 + compAmt * 10;
    comp.attack.value = 0.006;
    comp.release.value = 0.14;
    node.connect(comp);
    node = comp;
  }

  // Soft Saturation / Drive
  const driveAmt = clamp(settings.drive, 0, 1);
  if (driveAmt > 0.02) {
    const shaper = ctx.createWaveShaper();
    shaper.curve = makeDriveCurve(driveAmt);
    shaper.oversample = '2x';
    node.connect(shaper);
    node = shaper;
  }

  const master = ctx.createGain();
  master.gain.value = 0.92;
  node.connect(master);

  // Stereo Chorus
  const chorusAmt = clamp(settings.chorus, 0, 1);
  if (chorusAmt > 0.02) {
    const delayNode = ctx.createDelay(0.05);
    delayNode.delayTime.value = 0.019;
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 1.6;
    lfoGain.gain.value = 0.005;
    lfo.connect(lfoGain).connect(delayNode.delayTime);
    lfo.start(0);
    const wet = ctx.createGain();
    wet.gain.value = chorusAmt * 0.45;
    node.connect(delayNode).connect(wet).connect(master);
  }

  // Echo Delay
  const delayAmt = clamp(settings.delay, 0, 1);
  if (delayAmt > 0.02) {
    const dNode = ctx.createDelay(1.0);
    dNode.delayTime.value = 0.24;
    const fb = ctx.createGain();
    fb.gain.value = 0.34;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3200;
    const wet = ctx.createGain();
    wet.gain.value = delayAmt * 0.45;
    node.connect(dNode);
    dNode.connect(lp).connect(fb).connect(dNode);
    lp.connect(wet).connect(master);
  }

  // Studio Reverb
  const revAmt = clamp(settings.reverb, 0, 1);
  if (revAmt > 0.02) {
    const conv = ctx.createConvolver();
    conv.buffer = makeReverbIR(ctx, 1.8);
    const wet = ctx.createGain();
    wet.gain.value = revAmt * 0.55;
    node.connect(conv).connect(wet).connect(master);
  }

  master.connect(ctx.destination);
  source.start(0);
  return ctx.startRendering();
}
