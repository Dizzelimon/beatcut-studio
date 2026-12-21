import type { VisualBand } from '@shared/visualizer';

export const VISUAL_FFT = 2048;
export const BAND_RANGES: Record<VisualBand, [number, number]> = {
  all: [35, 14500],
  bass: [28, 220],
  mid: [220, 2600],
  treble: [2600, 14500],
};

export interface VisualSignal {
  tracks?: Map<string, VisualSignal>;
  spectrum: Float32Array<ArrayBuffer>;
  waveform: Float32Array<ArrayBuffer>;
  sampleRate: number;
}

export function createVisualSignal(sampleRate: number): VisualSignal {
  return { spectrum: new Float32Array(VISUAL_FFT / 2), waveform: new Float32Array(VISUAL_FFT), sampleRate };
}

export function spectrumLevel(db: number): number {
  if (!Number.isFinite(db)) return 0;
  const norm = Math.min(1, Math.max(0, (db + 74) / 60));
  // Subtle perceptual curve so quiet noise floor stays clean and beat peaks punch crisply
  return Math.pow(norm, 1.22);
}

/**
 * Профессиональная выборка частоты с:
 * 1) Логарифмической интерполяцией соседних бинов на низах (без «лесенок» из одинаковых столбиков).
 * 2) Компенсацией наклона розового шума (~+3.2 дБ/октаву) — низы, середина и верха реагируют равномерно.
 */
export function sampleBand(signal: VisualSignal, band: VisualBand, index: number, count: number): number {
  const [low, high] = BAND_RANGES[band];
  const nyquist = signal.sampleRate / 2.01;
  const maxFreq = Math.min(high, nyquist);
  const ratio = maxFreq / low;
  const scale = VISUAL_FFT / signal.sampleRate;

  const f0 = low * ratio ** (index / count);
  const f1 = low * ratio ** ((index + 1) / count);
  const fCenter = Math.sqrt(f0 * f1);

  const exactStart = Math.max(1, f0 * scale);
  const exactEnd = Math.min(signal.spectrum.length - 1, Math.max(exactStart, f1 * scale));

  let db: number;
  if (exactEnd - exactStart < 1.2) {
    // Sub-bin linear interpolation for smooth bass bars (no staircase duplicates)
    const pos = Math.min(signal.spectrum.length - 1.001, (exactStart + exactEnd) * 0.5);
    const i0 = Math.floor(pos);
    const i1 = Math.min(signal.spectrum.length - 1, i0 + 1);
    const frac = pos - i0;
    const v0 = signal.spectrum[i0];
    const v1 = signal.spectrum[i1];
    db = Number.isFinite(v0) && Number.isFinite(v1) ? v0 + (v1 - v0) * frac : Math.max(v0, v1);
  } else {
    const a = Math.max(1, Math.floor(exactStart));
    const b = Math.min(signal.spectrum.length - 1, Math.ceil(exactEnd));
    let sum = 0;
    let peak = -Infinity;
    let n = 0;
    for (let bin = a; bin <= b; bin++) {
      const v = signal.spectrum[bin];
      if (!Number.isFinite(v)) continue;
      sum += v;
      if (v > peak) peak = v;
      n++;
    }
    // Blend 65% peak + 35% average for energetic yet smooth bars
    db = n > 0 ? peak * 0.65 + (sum / n) * 0.35 : -Infinity;
  }

  if (!Number.isFinite(db)) return 0;

  // Perceptual pink-noise tilt compensation (+3.2 dB per octave above 120 Hz, slight sub-bass tame)
  const octavesFromRef = Math.log2(Math.max(28, fCenter) / 140);
  const tiltDb = band === 'all'
    ? Math.max(-4.5, Math.min(13.5, octavesFromRef * 2.4))
    : band === 'treble'
      ? 6.5
      : band === 'mid'
        ? 2.0
        : -2.0;

  return spectrumLevel(db + tiltDb);
}

export function offlineVisualSignal(buffer: AudioBuffer): (at: number) => VisualSignal {
  const signal = createVisualSignal(buffer.sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  const real = new Float32Array(VISUAL_FFT);
  const imaginary = new Float32Array(VISUAL_FFT);
  const window = new Float32Array(VISUAL_FFT);
  const order = new Uint16Array(VISUAL_FFT);
  for (let i = 0, j = 0; i < VISUAL_FFT; i++) {
    order[i] = j;
    window[i] = .42 - .5 * Math.cos(2 * Math.PI * i / VISUAL_FFT) + .08 * Math.cos(4 * Math.PI * i / VISUAL_FFT);
    let bit = VISUAL_FFT >> 1;
    while (bit && j & bit) { j ^= bit; bit >>= 1; }
    j ^= bit;
  }
  const cos = Float32Array.from({ length: VISUAL_FFT / 2 }, (_, i) => Math.cos(-2 * Math.PI * i / VISUAL_FFT));
  const sin = Float32Array.from({ length: VISUAL_FFT / 2 }, (_, i) => Math.sin(-2 * Math.PI * i / VISUAL_FFT));
  return (at) => {
    const start = Math.round(at * buffer.sampleRate) - VISUAL_FFT / 2;
    imaginary.fill(0);
    for (let i = 0; i < VISUAL_FFT; i++) {
      const l = left[start + i] ?? 0;
      const r = right[start + i] ?? 0;
      const mono = (l + r) / 2;
      signal.waveform[i] = mono;
      real[order[i]] = mono * window[i];
    }
    for (let len = 2; len <= VISUAL_FFT; len *= 2) {
      const half = len / 2;
      for (let base = 0; base < VISUAL_FFT; base += len) {
        for (let i = 0; i < half; i++) {
          const twiddle = i * VISUAL_FFT / len;
          const a = base + i;
          const b = a + half;
          const re = real[b] * cos[twiddle] - imaginary[b] * sin[twiddle];
          const im = real[b] * sin[twiddle] + imaginary[b] * cos[twiddle];
          real[b] = real[a] - re;
          imaginary[b] = imaginary[a] - im;
          real[a] += re;
          imaginary[a] += im;
        }
      }
    }
    for (let bin = 0; bin < signal.spectrum.length; bin++) {
      signal.spectrum[bin] = 20 * Math.log10(Math.max(1e-6, Math.hypot(real[bin], imaginary[bin]) / VISUAL_FFT));
    }
    return signal;
  };
}
