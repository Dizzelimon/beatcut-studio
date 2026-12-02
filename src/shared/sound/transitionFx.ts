export const FX_LENGTHS = {
  downlifter: [3300, 5200], downsweep: [340, 720], noise_sweep: [1200, 2300],
  white_noise_decay: [460, 1050], noise_tail: [650, 1350], faller: [620, 1340],
  swoosh: [200, 480], whoosh: [720, 1560], breath: [580, 950],
  wash: [2250, 4200], air_hiss: [1850, 5200], steam: [390, 820],
  riser: [1200, 2600], reverse_cymbal: [650, 1320],
} as const;

export type TransitionFxKind = keyof typeof FX_LENGTHS;

export const FX_LABELS: Record<TransitionFxKind, string> = {
  downlifter: 'Длинный спуск · Downlifter', downsweep: 'Быстрый спуск · Downsweep',
  noise_sweep: 'Шумовой свип · Noise Sweep', white_noise_decay: 'Белый шум · Decay',
  noise_tail: 'Мягкий шумовой хвост', faller: 'Падение тона · Faller',
  swoosh: 'Короткий пролёт · Swoosh', whoosh: 'Широкий пролёт · Whoosh',
  breath: 'Выдох · Breath FX', wash: 'Атмосферный хвост · Wash',
  air_hiss: 'Воздух и шипение · Air/Hiss', steam: 'Выпуск пара · Steam',
  riser: 'Подводка · Riser', reverse_cymbal: 'Обратная тарелка',
};

export function clamp(value: number, low: number, high: number): number {
  return Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : low;
}

function random(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 2147483648 - 1;
  };
}

type Filter = 'lowpass' | 'bandpass' | 'highpass';
type Color = 'white' | 'pink' | 'metal';
interface Band {
  type: Filter;
  color: Color;
  from: number;
  to: number;
  level: number;
  q: number;
}

export interface FxOptions {
  decayMs: number;
  cutoffHz: number;
  baseHz: number;
  pitchDropSemi: number;
  resonance: number;
  noise: number;
  drive: number;
  bitcrush: number;
  width?: number;
  seed?: number;
  sampleRate?: number;
  direction?: 'up' | 'down';
}

function configure(kind: TransitionFxKind, hz: number, q: number): Band[] {
  const band = (from: number, to: number, level = 1, quality = q, color: Color = 'white'): Band =>
    ({ type: 'bandpass', color, from, to, level, q: quality });
  switch (kind) {
    case 'downlifter': return [band(hz * 1.4, 240, .7, 1.35, 'pink'), band(2700, 470, .3, 2, 'metal')];
    case 'downsweep': return [band(hz * 2, 220, 1, q + 1)];
    case 'noise_sweep': return [band(460, hz * 1.7, 1, q, 'pink')];
    case 'white_noise_decay': return [{ type: 'lowpass', color: 'white', from: hz * 2.4, to: 1350, level: 1, q: .72 }];
    case 'noise_tail': return [band(hz * .66, 480, .9, .76, 'pink')];
    case 'faller': return [band(3600, 430, .22, 1, 'pink')];
    case 'swoosh': return [band(1030, hz * 1.25, 1, .77)];
    case 'whoosh': return [band(500, hz * 1.4, .75, .9, 'pink'), band(1600, 5800, .27, 5.7)];
    case 'breath': return [band(670, 490, .65, 4), band(1380, 1120, .47, 5), band(2900, 2230, .18, 7)];
    case 'wash': return [band(hz * .8, 630, .8, .62, 'pink'), band(3400, 1780, .25, 1.1)];
    case 'air_hiss': return [{ type: 'highpass', color: 'white', from: hz, to: hz * 1.24, level: 1, q: .74 }];
    case 'steam': return [band(hz * 1.7, 1180, .85, 1.35), band(5300, 2600, .45, 2.2, 'metal')];
    case 'riser': return [band(320, hz * 2, .86, 1.5, 'pink'), band(1400, 7500, .26, 3, 'metal')];
    case 'reverse_cymbal': return [band(3800, 7100, 1, .7, 'metal')];
  }
}

function shape(kind: TransitionFxKind, x: number): number {
  switch (kind) {
    case 'riser': return x ** 1.75;
    case 'reverse_cymbal': return x ** 3.2;
    case 'swoosh': return Math.sin(Math.PI * x ** .8) ** 1.7;
    case 'whoosh': return Math.sin(Math.PI * x ** 1.2) ** 1.25;
    case 'breath': return (1 - Math.exp(-x * 12)) * Math.exp(-x * 2.5) * (.83 + .17 * Math.sin(x * 49));
    case 'wash': return (1 - Math.exp(-x * 7)) * Math.exp(-x * 2.2);
    case 'noise_sweep': return .25 + .75 * Math.sin(x * Math.PI * .75);
    case 'noise_tail': return (1 - Math.exp(-x * 33)) * Math.exp(-x * 5);
    case 'white_noise_decay': return Math.exp(-x * 6.5);
    case 'air_hiss': return .88 + .12 * Math.sin(19 * x);
    case 'steam': return Math.exp(-x * 3.6) * (.66 + .34 * Math.sin(x * 73) ** 2);
    default: return Math.exp(-x * 2.8);
  }
}

const tau = Math.PI * 2;
const curve = (a: number, b: number, x: number) => a * (b / a) ** x;

export async function renderTransitionFx(kind: TransitionFxKind, p: FxOptions): Promise<AudioBuffer> {
  const sr = p.sampleRate === 48000 ? 48000 : 44100;
  const seconds = clamp(p.decayMs / 1000, .08, 8);
  const frames = Math.ceil(seconds * sr);
  const context = new OfflineAudioContext(2, frames, sr);
  const end = frames / sr;
  const output = context.createGain();
  const edge = Math.min(seconds * .075, .016);
  output.gain.setValueAtTime(0, 0);
  output.gain.linearRampToValueAtTime(.72, edge);
  output.gain.setValueAtTime(.72, end - edge);
  output.gain.linearRampToValueAtTime(0, end);
  output.connect(context.destination);
  const sum = context.createGain();
  sum.connect(output);
  const bands = configure(kind, clamp(p.cutoffHz, 240, 12500), clamp(p.resonance, .6, 10));
  const noiseLevel = clamp(p.noise, 0, 1);
  const width = clamp(p.width ?? .45, 0, 1);
  for (const [index, spec] of bands.entries()) {
    const source = context.createBufferSource();
    const buffer = context.createBuffer(2, frames, sr);
    const common = random((p.seed ?? 42113) + index * 853);
    const sides = random((p.seed ?? 42113) + index * 1597 + 83);
    const l = buffer.getChannelData(0);
    const r = buffer.getChannelData(1);
    let pink = 0;
    let pinkSide = 0;
    for (let i = 0; i < frames; i++) {
      const x = i / frames;
      const white = common();
      const side = sides();
      pink = pink * .945 + white * .17;
      pinkSide = pinkSide * .945 + side * .17;
      const metal = (Math.sin(i * 1.371) + Math.sin(i * .853) * .45 + Math.sin(i * .417) * .3) * .24;
      const mid = spec.color === 'pink' ? pink : spec.color === 'metal' ? white * .63 + metal : white;
      const difference = (spec.color === 'pink' ? pinkSide : side) * width * (kind === 'whoosh' || kind === 'wash' ? .8 : .33);
      const envelope = shape(kind, x) * noiseLevel * spec.level;
      l[i] = (mid + difference) * envelope;
      r[i] = (mid - difference) * envelope;
    }
    source.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = spec.type;
    filter.Q.value = spec.q;
    const reversed = p.direction === 'down' && kind === 'noise_sweep';
    const a = reversed ? spec.to : spec.from;
    const b = reversed ? spec.from : spec.to;
    filter.frequency.setValueAtTime(clamp(a, 70, sr * .4), 0);
    filter.frequency.exponentialRampToValueAtTime(clamp(b, 70, sr * .4), seconds * .9);
    source.connect(filter).connect(sum);
    source.start();
  }

  if (kind === 'faller' || kind === 'downlifter' || kind === 'riser' || kind === 'whoosh') {
    const osc = context.createOscillator();
    osc.type = kind === 'faller' ? 'triangle' : 'sine';
    const hz = clamp(p.baseHz, 40, 1450);
    const interval = Math.max(7, clamp(Math.abs(p.pitchDropSemi), 0, 36));
    const ratio = 2 ** (interval / 12);
    const [a, b] = kind === 'riser' || kind === 'whoosh' ? [hz * .6, hz * ratio] : [hz * ratio, hz];
    osc.frequency.setValueAtTime(a, 0);
    osc.frequency.exponentialRampToValueAtTime(curve(a, b, .75), seconds * .54);
    osc.frequency.exponentialRampToValueAtTime(b, seconds * .97);
    const envelope = context.createGain();
    const levels = Float32Array.from({ length: 65 }, (_, i) => shape(kind, i / 64) *
      (kind === 'faller' ? .53 : kind === 'downlifter' ? .11 : .12));
    envelope.gain.setValueCurveAtTime(levels, 0, seconds);
    osc.connect(envelope).connect(sum);
    osc.start();
    osc.stop(seconds);
  }

  if (kind === 'wash') {
    const convolution = context.createConvolver();
    const impulseLength = Math.ceil(sr * Math.min(2.6, seconds * .7));
    const impulse = context.createBuffer(2, impulseLength, sr);
    for (let channel = 0; channel < 2; channel++) {
      const rng = random(61237 + channel * 7919 + (p.seed ?? 0));
      const data = impulse.getChannelData(channel);
      let tone = 0;
      for (let i = Math.min(impulseLength, Math.round(.021 * sr)); i < impulseLength; i++) {
        tone = .66 * tone + .34 * rng();
        data[i] = tone * (1 - i / impulseLength) ** 3;
      }
    }
    const wet = context.createGain();
    wet.gain.value = .78 * (.35 + width * .65);
    convolution.buffer = impulse;
    sum.connect(convolution).connect(wet).connect(output);
  }

  const audio = await context.startRendering();
  const drive = 1.1 + 2.8 * clamp(p.drive, 0, 1);
  const crush = clamp(p.bitcrush, 0, 1);
  const hold = 1 + Math.round(crush * 9);
  const levels = 2 ** (15 - Math.round(crush * 9));
  for (let channel = 0; channel < 2; channel++) {
    const pcm = audio.getChannelData(channel);
    let sample = 0;
    for (let i = 0; i < frames; i++) {
      if (i % hold === 0) sample = Math.round(Math.tanh(pcm[i] * drive) * levels) / levels;
      pcm[i] = sample * .9 * Math.min(1, (frames - 1 - i) / Math.max(1, edge * sr));
    }
  }
  return audio;
}
