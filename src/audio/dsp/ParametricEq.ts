import { clamp, DEFAULT_TRACK_COMPRESSOR, DEFAULT_TRACK_EQ } from '@shared/defaults';
import type { TrackCompressorSettings, TrackEqSettings } from '@shared/types/project';

export interface EqPreset {
  id: string;
  name: string;
  hint: string;
  settings: TrackEqSettings;
}

export const EQ_PRESETS: EqPreset[] = [
  {
    id: 'flat',
    name: 'Ровный (сброс)',
    hint: 'Без изменений частот',
    settings: { ...DEFAULT_TRACK_EQ, enabled: true },
  },
  {
    id: 'clean_vocal',
    name: 'Чистый голос',
    hint: 'Убирает гул и добавляет читаемость речи',
    settings: { enabled: true, highPassHz: 105, lowDb: -2, lowMidDb: -2.5, midDb: 1.5, highMidDb: 3.5, highDb: 2 },
  },
  {
    id: 'punchy_beat',
    name: 'Плотный бит',
    hint: 'Усиливает удар бочки и искру хэтов',
    settings: { enabled: true, highPassHz: 28, lowDb: 3.5, lowMidDb: -2, midDb: 0, highMidDb: 1.5, highDb: 3 },
  },
  {
    id: 'warm_bass',
    name: 'Тёплый бас',
    hint: 'Плотный низ без мути в середине',
    settings: { enabled: true, highPassHz: 25, lowDb: 4.5, lowMidDb: 1.5, midDb: -2.5, highMidDb: -4, highDb: -5 },
  },
  {
    id: 'cut_mud',
    name: 'Убрать гул',
    hint: 'Расчищает место для баса и голоса',
    settings: { enabled: true, highPassHz: 140, lowDb: -3, lowMidDb: -3.5, midDb: 0.5, highMidDb: 1, highDb: 1 },
  },
];

function isOffline(ctx: BaseAudioContext): boolean {
  return typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
}

function setParam(ctx: BaseAudioContext, param: AudioParam, value: number): void {
  if (isOffline(ctx)) param.value = value;
  else param.setTargetAtTime(value, ctx.currentTime, 0.015);
}

/**
 * 5-полосный параметрический эквалайзер + обрезной ФВЧ + мягкий канальный компрессор (в стиле микшера FL Studio).
 */
export class TrackChannelStrip {
  readonly input: GainNode;
  readonly output: GainNode;

  private readonly hpf: BiquadFilterNode;
  private readonly low: BiquadFilterNode;
  private readonly lowMid: BiquadFilterNode;
  private readonly mid: BiquadFilterNode;
  private readonly highMid: BiquadFilterNode;
  private readonly high: BiquadFilterNode;
  private readonly comp: DynamicsCompressorNode;
  private readonly makeup: GainNode;

  constructor(private readonly ctx: BaseAudioContext) {
    this.input = ctx.createGain();
    this.output = ctx.createGain();

    this.hpf = ctx.createBiquadFilter();
    this.hpf.type = 'highpass';
    this.hpf.frequency.value = 20;
    this.hpf.Q.value = 0.707;

    this.low = ctx.createBiquadFilter();
    this.low.type = 'lowshelf';
    this.low.frequency.value = 85;

    this.lowMid = ctx.createBiquadFilter();
    this.lowMid.type = 'peaking';
    this.lowMid.frequency.value = 300;
    this.lowMid.Q.value = 1.0;

    this.mid = ctx.createBiquadFilter();
    this.mid.type = 'peaking';
    this.mid.frequency.value = 1200;
    this.mid.Q.value = 0.9;

    this.highMid = ctx.createBiquadFilter();
    this.highMid.type = 'peaking';
    this.highMid.frequency.value = 4000;
    this.highMid.Q.value = 1.0;

    this.high = ctx.createBiquadFilter();
    this.high.type = 'highshelf';
    this.high.frequency.value = 10000;

    this.comp = ctx.createDynamicsCompressor();
    this.comp.knee.value = 6;
    this.comp.attack.value = 0.008;
    this.comp.release.value = 0.14;
    this.comp.threshold.value = 0;
    this.comp.ratio.value = 1;

    this.makeup = ctx.createGain();
    this.makeup.gain.value = 1;

    this.input
      .connect(this.hpf)
      .connect(this.low)
      .connect(this.lowMid)
      .connect(this.mid)
      .connect(this.highMid)
      .connect(this.high)
      .connect(this.comp)
      .connect(this.makeup)
      .connect(this.output);
  }

  applyEq(eq?: TrackEqSettings): void {
    const cfg = eq ?? DEFAULT_TRACK_EQ;
    const on = cfg.enabled;
    setParam(this.ctx, this.hpf.frequency, on ? clamp(cfg.highPassHz, 20, 320) : 20);
    setParam(this.ctx, this.low.gain, on ? clamp(cfg.lowDb, -12, 12) : 0);
    setParam(this.ctx, this.lowMid.gain, on ? clamp(cfg.lowMidDb, -12, 12) : 0);
    setParam(this.ctx, this.mid.gain, on ? clamp(cfg.midDb, -12, 12) : 0);
    setParam(this.ctx, this.highMid.gain, on ? clamp(cfg.highMidDb, -12, 12) : 0);
    setParam(this.ctx, this.high.gain, on ? clamp(cfg.highDb, -12, 12) : 0);
  }

  applyCompressor(comp?: TrackCompressorSettings): void {
    const cfg = comp ?? DEFAULT_TRACK_COMPRESSOR;
    const amt = cfg.enabled ? clamp(cfg.amount, 0, 1) : 0;
    setParam(this.ctx, this.comp.threshold, amt > 0 ? -6 - amt * 24 : 0);
    setParam(this.ctx, this.comp.ratio, amt > 0 ? 1.5 + amt * 6.5 : 1);
    setParam(this.ctx, this.makeup.gain, amt > 0 ? 1 + amt * 0.55 : 1);
  }

  /** Приблизительный отклик АЧХ в дБ для визуального графика эквалайзера (20 Гц .. 20 кГц). */
  static evaluateCurve(eq: TrackEqSettings, frequencies: Float32Array): Float32Array {
    const out = new Float32Array(frequencies.length);
    if (!eq.enabled) return out;
    for (let i = 0; i < frequencies.length; i++) {
      const f = frequencies[i];
      let db = 0;
      if (eq.highPassHz > 25 && f < eq.highPassHz * 2.5) {
        const ratio = Math.max(0.05, f / eq.highPassHz);
        if (ratio < 1) db += Math.max(-24, 24 * Math.log2(ratio));
      }
      // Smooth bell approximations for visual UI curve
      db += eq.lowDb / (1 + Math.pow(f / 110, 2));
      db += eq.lowMidDb * Math.exp(-Math.pow(Math.log2(f / 300), 2) * 1.4);
      db += eq.midDb * Math.exp(-Math.pow(Math.log2(f / 1200), 2) * 1.2);
      db += eq.highMidDb * Math.exp(-Math.pow(Math.log2(f / 4000), 2) * 1.4);
      db += eq.highDb / (1 + Math.pow(8000 / Math.max(100, f), 2));
      out[i] = clamp(db, -18, 18);
    }
    return out;
  }

  dispose(): void {
    this.input.disconnect();
    this.hpf.disconnect();
    this.low.disconnect();
    this.lowMid.disconnect();
    this.mid.disconnect();
    this.highMid.disconnect();
    this.high.disconnect();
    this.comp.disconnect();
    this.makeup.disconnect();
    this.output.disconnect();
  }
}
