import { clamp, FX_LABELS, FX_LENGTHS, renderTransitionFx, type TransitionFxKind } from './transitionFx';

type LegacyKind =
  | 'kick'
  | 'bass808'
  | 'snare'
  | 'hihat'
  | 'clap'
  | 'cowbell'
  | 'impact'
  | 'laser'
  | 'pluck';

export type SoundForgeKind = LegacyKind | TransitionFxKind;
export { type TransitionFxKind };

export interface SoundForgeParams {
  kind: SoundForgeKind;
  name: string;
  baseHz: number;        // 28..1600
  pitchDropSemi: number; // -36..36
  pitchDropMs: number;   // 5..280
  decayMs: number;       // 40..2400
  punch: number;         // 0..1 (click transient)
  noise: number;         // 0..1 (filtered noise texture)
  fmAmount: number;      // 0..1 (metallic FM harmonics)
  cutoffHz: number;      // 120..18000
  resonance: number;     // 0.5..16
  drive: number;         // 0..1 (saturation)
  width?: number;
  seed?: number;
  sampleRate?: number;
  direction?: 'up' | 'down';
  bitcrush: number;      // 0..1 (lo-fi quantization)
}

const LEGACY_DEFAULTS: Record<LegacyKind, SoundForgeParams> = {
  kick: {
    kind: 'kick', name: 'Уникальная бочка', baseHz: 52, pitchDropSemi: 24, pitchDropMs: 55,
    decayMs: 320, punch: 0.72, noise: 0.08, fmAmount: 0.05, cutoffHz: 4800, resonance: 1.2, drive: 0.35, bitcrush: 0,
  },
  bass808: {
    kind: 'bass808', name: 'Уникальный 808', baseHz: 46, pitchDropSemi: 16, pitchDropMs: 42,
    decayMs: 950, punch: 0.45, noise: 0.02, fmAmount: 0.14, cutoffHz: 1400, resonance: 1.4, drive: 0.55, bitcrush: 0,
  },
  snare: {
    kind: 'snare', name: 'Уникальный снейр', baseHz: 185, pitchDropSemi: 12, pitchDropMs: 35,
    decayMs: 240, punch: 0.65, noise: 0.85, fmAmount: 0.18, cutoffHz: 6800, resonance: 1.6, drive: 0.3, bitcrush: 0,
  },
  hihat: {
    kind: 'hihat', name: 'Уникальный хэт', baseHz: 520, pitchDropSemi: 0, pitchDropMs: 12,
    decayMs: 95, punch: 0.4, noise: 0.92, fmAmount: 0.68, cutoffHz: 12000, resonance: 2.2, drive: 0.2, bitcrush: 0.1,
  },
  clap: {
    kind: 'clap', name: 'Уникальный клэп', baseHz: 320, pitchDropSemi: 0, pitchDropMs: 15,
    decayMs: 260, punch: 0.5, noise: 0.95, fmAmount: 0.1, cutoffHz: 4200, resonance: 2.4, drive: 0.32, bitcrush: 0,
  },
  cowbell: {
    kind: 'cowbell', name: 'Фонк-ковбелл', baseHz: 545, pitchDropSemi: 2, pitchDropMs: 18,
    decayMs: 280, punch: 0.55, noise: 0.06, fmAmount: 0.78, cutoffHz: 5600, resonance: 3.2, drive: 0.52, bitcrush: 0.08,
  },
  impact: {
    kind: 'impact', name: 'Бас-дроп / Удар', baseHz: 42, pitchDropSemi: 28, pitchDropMs: 180,
    decayMs: 1650, punch: 0.85, noise: 0.45, fmAmount: 0.25, cutoffHz: 2200, resonance: 2.0, drive: 0.62, bitcrush: 0,
  },
  laser: {
    kind: 'laser', name: 'Кибер-лазер FX', baseHz: 220, pitchDropSemi: 34, pitchDropMs: 160,
    decayMs: 420, punch: 0.5, noise: 0.15, fmAmount: 0.55, cutoffHz: 9500, resonance: 5.5, drive: 0.4, bitcrush: 0.12,
  },
  pluck: {
    kind: 'pluck', name: 'Синт-плак', baseHz: 261.63, pitchDropSemi: 0, pitchDropMs: 20,
    decayMs: 480, punch: 0.4, noise: 0.06, fmAmount: 0.32, cutoffHz: 3800, resonance: 2.5, drive: 0.22, bitcrush: 0,
  },
};

export const TRANSITION_KINDS = Object.keys(FX_LENGTHS) as TransitionFxKind[];

export function isTransitionKind(kind: SoundForgeKind): kind is TransitionFxKind {
  return Object.prototype.hasOwnProperty.call(FX_LENGTHS, kind);
}

const fxDefaults = Object.fromEntries(TRANSITION_KINDS.map((kind) => [kind, {
  ...LEGACY_DEFAULTS.impact, kind, name: FX_LABELS[kind], decayMs: FX_LENGTHS[kind][0],
  baseHz: kind === 'faller' ? 165 : 95, pitchDropSemi: 24, cutoffHz: 3900,
  resonance: 2.5, noise: .8, drive: .1, punch: 0, bitcrush: 0, width: kind === 'whoosh' || kind === 'wash' ? .85 : .42,
}])) as Record<TransitionFxKind, SoundForgeParams>;

export const SOUND_FORGE_DEFAULTS: Record<SoundForgeKind, SoundForgeParams> = { ...LEGACY_DEFAULTS, ...fxDefaults };

export const SOUND_FORGE_LABELS: Record<SoundForgeKind, string> = {
  ...FX_LABELS,
  kick: 'Бочка (Kick)',
  bass808: '808 Бас',
  snare: 'Снейр',
  hihat: 'Хай-хэт',
  clap: 'Клэп',
  cowbell: 'Фонк-ковбелл',
  impact: 'Бас-дроп',
  laser: 'Кибер-FX',
  pluck: 'Синт-плак',
};

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/** Создаёт музыкально сбалансированную случайную мутацию выбранного типа звука. */
export function mutateSoundForgeParams(kind: SoundForgeKind): SoundForgeParams {
  const base = SOUND_FORGE_DEFAULTS[kind];
  const tag = Math.floor(100 + Math.random() * 899);
  return {
    ...base,
    name: `${SOUND_FORGE_LABELS[kind].split(' ')[0]} #${tag}`,
    baseHz: Math.round(clamp(base.baseHz * rand(0.75, 1.35), 28, 1500)),
    pitchDropSemi: Math.round(clamp(base.pitchDropSemi + rand(-8, 10), -36, 36)),
    pitchDropMs: Math.round(clamp(base.pitchDropMs * rand(0.6, 1.6), 5, 280)),
    decayMs: Math.round(clamp(base.decayMs * rand(0.65, 1.45), 40, isTransitionKind(kind) ? 8000 : 2200)),
    punch: Number(clamp(base.punch + rand(-0.25, 0.28), 0, 1).toFixed(2)),
    noise: Number(clamp(base.noise + rand(-0.2, 0.25), 0, 1).toFixed(2)),
    fmAmount: Number(clamp(base.fmAmount + rand(-0.2, 0.35), 0, 1).toFixed(2)),
    cutoffHz: Math.round(clamp(base.cutoffHz * rand(0.55, 1.65), 180, 18000)),
    resonance: Number(clamp(base.resonance * rand(0.65, 1.8), 0.5, 14).toFixed(1)),
    drive: Number(clamp(base.drive + rand(-0.2, 0.35), 0, 1).toFixed(2)),
    bitcrush: Number(clamp(Math.random() < 0.35 ? rand(0.08, 0.45) : 0, 0, 0.7).toFixed(2)),
  };
}

function makeDriveCurve(drive: number): Float32Array<ArrayBuffer> {
  const slope = 1 + clamp(drive, 0, 1) * 11;
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) {
    curve[i] = Math.tanh(slope * (i / 512 - 1)) / Math.tanh(slope);
  }
  return curve;
}

export async function renderSoundForgeBuffer(params: SoundForgeParams): Promise<AudioBuffer> {
  if (isTransitionKind(params.kind)) return renderTransitionFx(params.kind, params);
  const sr = params.sampleRate === 48000 ? 48000 : 44100;
  const durSec = clamp(params.decayMs / 1000, 0.04, 2.5) + 0.06;
  const frames = Math.ceil(durSec * sr);
  const ctx = new OfflineAudioContext(2, frames, sr);

  const master = ctx.createGain();
  master.gain.value = 0.88;

  const filter = ctx.createBiquadFilter();
  filter.type = params.kind === 'hihat' ? 'highpass' : params.kind === 'clap' ? 'bandpass' : 'lowpass';
  filter.frequency.value = clamp(params.cutoffHz, 120, 18000);
  filter.Q.value = clamp(params.resonance, 0.5, 16);

  let tail: AudioNode = filter;
  if (params.drive > 0.01) {
    const shaper = ctx.createWaveShaper();
    shaper.curve = makeDriveCurve(params.drive);
    shaper.oversample = '2x';
    tail.connect(shaper);
    tail = shaper;
  }
  tail.connect(master).connect(ctx.destination);

  const decaySec = clamp(params.decayMs / 1000, 0.04, 2.5);
  const dropSec = clamp(params.pitchDropMs / 1000, 0.005, 0.28);
  const baseHz = clamp(params.baseHz, 28, 1600);
  const startHz = clamp(baseHz * Math.pow(2, clamp(params.pitchDropSemi, -36, 36) / 12), 20, 18000);

  // 1. Primary tonal body oscillator (+ optional FM metallic carrier)
  if (params.kind !== 'clap') {
    const osc = ctx.createOscillator();
    osc.type = params.kind === 'cowbell' || params.kind === 'pluck' ? 'square'
      : params.kind === 'laser' ? 'sawtooth'
      : params.kind === 'snare' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(startHz, 0);
    if (Math.abs(params.pitchDropSemi) > 0.1) {
      osc.frequency.exponentialRampToValueAtTime(baseHz, Math.min(decaySec, dropSec));
    }

    if (params.fmAmount > 0.01) {
      const mod = ctx.createOscillator();
      const modGain = ctx.createGain();
      mod.type = params.kind === 'cowbell' ? 'square' : 'sine';
      const ratio = params.kind === 'cowbell' ? 1.48 : params.kind === 'hihat' ? 3.17 : 2.41;
      mod.frequency.setValueAtTime(baseHz * ratio, 0);
      modGain.gain.setValueAtTime(baseHz * params.fmAmount * 5.2, 0);
      modGain.gain.exponentialRampToValueAtTime(1, decaySec * 0.75);
      mod.connect(modGain).connect(osc.frequency);
      mod.start(0);
      mod.stop(decaySec + 0.02);
    }

    const bodyEnv = ctx.createGain();
    const bodyLevel = params.kind === 'hihat' ? 0.22 : 0.92;
    bodyEnv.gain.setValueAtTime(0.0001, 0);
    bodyEnv.gain.linearRampToValueAtTime(bodyLevel, 0.0025);
    bodyEnv.gain.exponentialRampToValueAtTime(0.0001, decaySec);
    osc.connect(bodyEnv).connect(filter);
    osc.start(0);
    osc.stop(decaySec + 0.02);
  }

  // 2. Transient click / punch layer
  if (params.punch > 0.02) {
    const click = ctx.createOscillator();
    const cEnv = ctx.createGain();
    click.type = 'triangle';
    click.frequency.setValueAtTime(2400, 0);
    click.frequency.exponentialRampToValueAtTime(160, 0.018);
    cEnv.gain.setValueAtTime(params.punch * 0.55, 0);
    cEnv.gain.exponentialRampToValueAtTime(0.0001, 0.022);
    click.connect(cEnv).connect(filter);
    click.start(0);
    click.stop(0.026);
  }

  // 3. Noise texture (with multi-burst for Claps!)
  if (params.noise > 0.01) {
    const nLen = Math.ceil(decaySec * sr);
    const nBuf = ctx.createBuffer(2, nLen, sr);
    let seed = Math.max(1, Math.abs(Math.floor(params.seed ?? (baseHz * 1337 + params.decayMs * 17)))) % 2147483647 || 918273;
    for (let ch = 0; ch < 2; ch++) {
      const data = nBuf.getChannelData(ch);
      for (let i = 0; i < nLen; i++) {
        seed = (seed * 16807) % 2147483647;
        data[i] = (seed / 1073741823.5) - 1;
      }
    }
    const bursts = params.kind === 'clap' ? [0, 0.011, 0.023, 0.036] : [0];
    bursts.forEach((offset, idx) => {
      const src = ctx.createBufferSource();
      src.buffer = nBuf;
      const nEnv = ctx.createGain();
      const peak = params.noise * (idx === bursts.length - 1 ? 0.85 : 0.45);
      const end = idx === bursts.length - 1 ? decaySec : offset + 0.022;
      nEnv.gain.setValueAtTime(0.0001, offset);
      nEnv.gain.linearRampToValueAtTime(peak, offset + 0.002);
      nEnv.gain.exponentialRampToValueAtTime(0.0001, Math.max(offset + 0.01, end));
      src.connect(nEnv).connect(filter);
      src.start(offset);
      src.stop(Math.min(durSec, end + 0.01));
    });
  }

  const rendered = await ctx.startRendering();

  // 4. Optional Bitcrusher / Lo-Fi sample-hold quantization
  if (params.bitcrush > 0.02) {
    const crush = clamp(params.bitcrush, 0, 1);
    const stepHold = Math.max(1, Math.round(1 + crush * 14));
    const levels = Math.max(6, Math.round(256 * Math.pow(1 - crush * 0.88, 2)));
    for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
      const data = rendered.getChannelData(ch);
      let held = 0;
      for (let i = 0; i < data.length; i++) {
        if (i % stepHold === 0) {
          held = Math.round(data[i] * levels) / levels;
        }
        data[i] = held;
      }
    }
  }

  return rendered;
}

export interface SoundForgeLibraryItem {
  id: string;
  category: string;
  params: SoundForgeParams;
}

const mk = (id: string, category: string, kind: SoundForgeKind, name: string, overrides: Partial<SoundForgeParams>): SoundForgeLibraryItem => ({
  id, category, params: { ...SOUND_FORGE_DEFAULTS[kind], name, ...overrides },
});

export const SOUND_FORGE_LIBRARY: readonly SoundForgeLibraryItem[] = [
  ...TRANSITION_KINDS.flatMap((kind) => [
    { id: `fx-${kind}-short`, category: 'Переходы Pro', params: fxDefaults[kind] },
    { id: `fx-${kind}-long`, category: 'Переходы Pro', params: { ...fxDefaults[kind],
      name: `${FX_LABELS[kind]} · длинный`, decayMs: FX_LENGTHS[kind][1], width: .84,
      cutoffHz: fxDefaults[kind].cutoffHz * .8, direction: kind === 'noise_sweep' ? 'down' as const : undefined,
    } },
  ]),
  // Бочки (6)
  mk('k_trap', 'Бочки', 'kick', 'Бочка · Трэп Панч', { baseHz: 50, pitchDropSemi: 26, pitchDropMs: 48, decayMs: 280, punch: 0.85, drive: 0.45 }),
  mk('k_phonk', 'Бочки', 'kick', 'Бочка · Фонк Перегруз', { baseHz: 48, pitchDropSemi: 28, pitchDropMs: 55, decayMs: 310, punch: 0.9, drive: 0.88, cutoffHz: 3200 }),
  mk('k_house', 'Бочки', 'kick', 'Бочка · Хаус Клуб', { baseHz: 55, pitchDropSemi: 20, pitchDropMs: 42, decayMs: 240, punch: 0.72, drive: 0.25 }),
  mk('k_lofi', 'Бочки', 'kick', 'Бочка · Лоу-фай Мягкая', { baseHz: 58, pitchDropSemi: 14, pitchDropMs: 62, decayMs: 260, punch: 0.35, cutoffHz: 950, drive: 0.2, bitcrush: 0.14 }),
  mk('k_hard', 'Бочки', 'kick', 'Бочка · Хардстайл', { baseHz: 45, pitchDropSemi: 34, pitchDropMs: 75, decayMs: 420, punch: 0.95, drive: 0.96, resonance: 4.5 }),
  mk('k_sub', 'Бочки', 'kick', 'Бочка · Глубокий Саб', { baseHz: 40, pitchDropSemi: 18, pitchDropMs: 65, decayMs: 480, punch: 0.4, drive: 0.22, cutoffHz: 600 }),

  // 808 и Басы (8)
  mk('b_spinz', '808 и Басы', 'bass808', '808 · Spinz Классика', { baseHz: 46, pitchDropSemi: 15, pitchDropMs: 38, decayMs: 920, punch: 0.55, drive: 0.42, cutoffHz: 1600 }),
  mk('b_zay', '808 и Басы', 'bass808', '808 · Zay Короткий', { baseHz: 49, pitchDropSemi: 18, pitchDropMs: 30, decayMs: 520, punch: 0.7, drive: 0.65, cutoffHz: 2200 }),
  mk('b_phonk', '808 и Басы', 'bass808', '808 · Фонк Дёрти', { baseHz: 44, pitchDropSemi: 20, pitchDropMs: 46, decayMs: 1100, punch: 0.65, drive: 0.95, cutoffHz: 2600, fmAmount: 0.22 }),
  mk('b_drill', '808 и Басы', 'bass808', '808 · Дрилл Слайд', { baseHz: 42, pitchDropSemi: -12, pitchDropMs: 140, decayMs: 1250, punch: 0.35, drive: 0.55, cutoffHz: 1100 }),
  mk('b_sub', '808 и Басы', 'bass808', 'Бас · Чистый Саб', { baseHz: 41, pitchDropSemi: 6, pitchDropMs: 25, decayMs: 1300, punch: 0.1, drive: 0.08, cutoffHz: 320 }),
  mk('b_donk', '808 и Басы', 'bass808', 'Бас · FM Донк', { baseHz: 72, pitchDropSemi: 8, pitchDropMs: 28, decayMs: 340, punch: 0.6, fmAmount: 0.82, drive: 0.48, cutoffHz: 3400 }),
  mk('b_reese', '808 и Басы', 'bass808', 'Бас · Тёмный Риз', { baseHz: 45, pitchDropSemi: 0, pitchDropMs: 20, decayMs: 1400, punch: 0.15, fmAmount: 0.35, drive: 0.68, cutoffHz: 850, resonance: 2.8 }),
  mk('b_acid', '808 и Басы', 'bass808', 'Бас · Кислотный 303', { baseHz: 65, pitchDropSemi: 12, pitchDropMs: 90, decayMs: 420, punch: 0.5, fmAmount: 0.2, cutoffHz: 1200, resonance: 10.5, drive: 0.62 }),

  // Снейры (6)
  mk('s_trap', 'Снейры', 'snare', 'Снейр · Трэп Чёткий', { baseHz: 210, pitchDropSemi: 12, pitchDropMs: 28, decayMs: 190, punch: 0.8, noise: 0.88, cutoffHz: 7800, drive: 0.35 }),
  mk('s_phonk', 'Снейры', 'snare', 'Снейр · Мемфис Фонк', { baseHz: 175, pitchDropSemi: 10, pitchDropMs: 36, decayMs: 240, punch: 0.72, noise: 0.92, cutoffHz: 4400, drive: 0.68, bitcrush: 0.18 }),
  mk('s_drill', 'Снейры', 'snare', 'Снейр · Дрилл Резкий', { baseHz: 245, pitchDropSemi: 14, pitchDropMs: 22, decayMs: 150, punch: 0.92, noise: 0.82, cutoffHz: 9200, drive: 0.45 }),
  mk('s_lofi', 'Снейры', 'snare', 'Снейр · Лоу-фай Тёплый', { baseHz: 160, pitchDropSemi: 8, pitchDropMs: 40, decayMs: 220, punch: 0.4, noise: 0.78, cutoffHz: 2600, drive: 0.25, bitcrush: 0.24 }),
  mk('s_edm', 'Снейры', 'snare', 'Снейр · EDM Биг-Рум', { baseHz: 195, pitchDropSemi: 16, pitchDropMs: 45, decayMs: 360, punch: 0.85, noise: 0.95, cutoffHz: 8500, drive: 0.42 }),
  mk('s_rim', 'Снейры', 'snare', 'Снейр · Римшот Щелчок', { baseHz: 390, pitchDropSemi: 8, pitchDropMs: 12, decayMs: 95, punch: 0.95, noise: 0.35, fmAmount: 0.45, cutoffHz: 6200, drive: 0.38 }),

  // Хай-хэты (5)
  mk('h_closed', 'Хай-хэты', 'hihat', 'Хэт · Трэп Закрытый', { baseHz: 620, decayMs: 75, noise: 0.95, fmAmount: 0.72, cutoffHz: 11000, resonance: 2.0 }),
  mk('h_open', 'Хай-хэты', 'hihat', 'Хэт · Открытый Шип', { baseHz: 540, decayMs: 380, noise: 0.96, fmAmount: 0.65, cutoffHz: 8600, resonance: 2.6, drive: 0.22 }),
  mk('h_crispy', 'Хай-хэты', 'hihat', 'Хэт · Кристалл 1/32', { baseHz: 880, decayMs: 52, noise: 0.92, fmAmount: 0.85, cutoffHz: 13500, resonance: 3.0 }),
  mk('h_lofi', 'Хай-хэты', 'hihat', 'Хэт · Лоу-фай Песок', { baseHz: 420, decayMs: 110, noise: 0.85, fmAmount: 0.4, cutoffHz: 6400, bitcrush: 0.28 }),
  mk('h_shaker', 'Хай-хэты', 'hihat', 'Шейкер · Грув', { baseHz: 310, decayMs: 135, punch: 0.1, noise: 0.98, fmAmount: 0.12, cutoffHz: 7200, resonance: 1.5 }),

  // Клэпы (4)
  mk('c_trap', 'Клэпы', 'clap', 'Клэп · Трэп 808', { baseHz: 340, decayMs: 240, noise: 0.96, cutoffHz: 3600, resonance: 2.2, drive: 0.32 }),
  mk('c_phonk', 'Клэпы', 'clap', 'Клэп · Фонк Жёсткий', { baseHz: 290, decayMs: 290, noise: 0.98, cutoffHz: 2800, resonance: 3.2, drive: 0.72, bitcrush: 0.15 }),
  mk('c_tight', 'Клэпы', 'clap', 'Клэп · Короткий Снэп', { baseHz: 420, decayMs: 130, noise: 0.92, cutoffHz: 4800, resonance: 2.6, drive: 0.28 }),
  mk('c_big', 'Клэпы', 'clap', 'Клэп · Стадионный', { baseHz: 260, decayMs: 420, noise: 1.0, cutoffHz: 3100, resonance: 1.8, drive: 0.45 }),

  // Фонк-ковбеллы (5)
  mk('cb_808', 'Ковбеллы', 'cowbell', 'Ковбелл · Классика 808', { baseHz: 545, decayMs: 260, fmAmount: 0.78, cutoffHz: 5400, resonance: 3.2, drive: 0.48 }),
  mk('cb_drift', 'Ковбеллы', 'cowbell', 'Ковбелл · Дрифт Фонк', { baseHz: 587, decayMs: 310, fmAmount: 0.88, cutoffHz: 6200, resonance: 4.0, drive: 0.82, bitcrush: 0.12 }),
  mk('cb_dark', 'Ковбеллы', 'cowbell', 'Ковбелл · Тёмный Мемфис', { baseHz: 440, decayMs: 360, fmAmount: 0.72, cutoffHz: 3400, resonance: 3.5, drive: 0.75, bitcrush: 0.22 }),
  mk('cb_short', 'Ковбеллы', 'cowbell', 'Ковбелл · Короткий Пэрк', { baseHz: 659, decayMs: 145, fmAmount: 0.82, cutoffHz: 7200, resonance: 3.0, drive: 0.52 }),
  mk('cb_metal', 'Ковбеллы', 'cowbell', 'Ковбелл · Металлик FM', { baseHz: 523, decayMs: 420, fmAmount: 0.98, cutoffHz: 8500, resonance: 4.8, drive: 0.65 }),

  // Перкуссия и Томы (4)
  mk('p_tom_lo', 'Перкуссия', 'kick', 'Том · Низкий', { baseHz: 88, pitchDropSemi: 9, pitchDropMs: 65, decayMs: 340, punch: 0.55, drive: 0.22, cutoffHz: 2400 }),
  mk('p_tom_hi', 'Перкуссия', 'kick', 'Том · Высокий', { baseHz: 155, pitchDropSemi: 8, pitchDropMs: 45, decayMs: 250, punch: 0.6, drive: 0.2, cutoffHz: 3600 }),
  mk('p_bongo', 'Перкуссия', 'pluck', 'Бонго / Конга', { baseHz: 240, pitchDropSemi: 7, pitchDropMs: 28, decayMs: 180, punch: 0.72, fmAmount: 0.18, cutoffHz: 2800 }),
  mk('p_zap', 'Перкуссия', 'laser', 'Зап-перкуссия', { baseHz: 190, pitchDropSemi: 24, pitchDropMs: 65, decayMs: 140, punch: 0.6, fmAmount: 0.4, cutoffHz: 6500 }),

  // Дропы и FX (4)
  mk('fx_drop', 'Дропы и FX', 'impact', 'Бас-дроп · Кино', { baseHz: 38, pitchDropSemi: 28, pitchDropMs: 220, decayMs: 1900, punch: 0.9, noise: 0.5, drive: 0.68 }),
  mk('fx_riser', 'Дропы и FX', 'laser', 'Райзер · Подъём', { baseHz: 420, pitchDropSemi: -28, pitchDropMs: 280, decayMs: 1600, punch: 0.2, noise: 0.65, fmAmount: 0.45, resonance: 6.5 }),
  mk('fx_laser', 'Дропы и FX', 'laser', 'Лазер · Пиу-пиу', { baseHz: 180, pitchDropSemi: 36, pitchDropMs: 150, decayMs: 360, punch: 0.6, fmAmount: 0.62, resonance: 7.0 }),
  mk('fx_glitch', 'Дропы и FX', 'laser', 'Глитч · 8-бит Удар', { baseHz: 320, pitchDropSemi: 22, pitchDropMs: 90, decayMs: 280, noise: 0.55, fmAmount: 0.85, bitcrush: 0.65, drive: 0.72 }),

  // Плаки и Синт-шоты (3)
  mk('pl_bell', 'Синт-шоты', 'pluck', 'Колокольчик · Трэп', { baseHz: 523.25, decayMs: 680, punch: 0.35, fmAmount: 0.58, cutoffHz: 7500, resonance: 1.5, drive: 0.1 }),
  mk('pl_stab', 'Синт-шоты', 'pluck', 'Синт-стаб · Рейв', { baseHz: 220, pitchDropSemi: 4, pitchDropMs: 24, decayMs: 340, punch: 0.65, fmAmount: 0.42, cutoffHz: 4200, resonance: 3.4, drive: 0.52 }),
  mk('pl_kalimba', 'Синт-шоты', 'pluck', 'Калимба · Шот', { baseHz: 392, decayMs: 420, punch: 0.48, fmAmount: 0.24, cutoffHz: 3200, resonance: 1.2, drive: 0.08 }),
] as const;

export const SOUND_FORGE_CATEGORIES = Array.from(new Set(SOUND_FORGE_LIBRARY.map((i) => i.category)));
