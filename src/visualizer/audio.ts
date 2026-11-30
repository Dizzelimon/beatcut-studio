import type { VisualBand } from '@shared/visualizer';

export const VISUAL_FFT = 2048;
export const BAND_RANGES: Record<VisualBand, [number, number]> = {
  all: [35, 14500], bass: [28, 240], mid: [240, 2500], treble: [2500, 14500],
};
export interface VisualSignal {
  spectrum: Float32Array<ArrayBuffer>;
  waveform: Float32Array<ArrayBuffer>;
  sampleRate: number;
}
export function createVisualSignal(sampleRate: number): VisualSignal {
  return { spectrum: new Float32Array(VISUAL_FFT / 2), waveform: new Float32Array(VISUAL_FFT), sampleRate };
}

export function spectrumLevel(db: number): number {
  return Number.isFinite(db) ? Math.min(1, Math.max(0, (db + 76) / 64)) : 0;
}

export function sampleBand(signal: VisualSignal, band: VisualBand, index: number, count: number): number {
  const [low, high] = BAND_RANGES[band];
  const ratio = Math.min(high, signal.sampleRate / 2.01) / low;
  const scale = VISUAL_FFT / signal.sampleRate;
  const a = Math.max(1, Math.floor(low * ratio ** (index / count) * scale));
  const b = Math.min(signal.spectrum.length - 1, Math.max(a, Math.ceil(low * ratio ** ((index + 1) / count) * scale) - 1));
  let highest = -Infinity;
  for (let bin = a; bin <= b; bin++) highest = Math.max(highest, signal.spectrum[bin]);
  return spectrumLevel(highest);
}

export function computeBandEnergy(signal: VisualSignal, band: VisualBand, sensitivity = 1): number {
  let sum = 0;
  let peak = 0;
  const bins = 12;
  for (let i = 0; i < bins; i++) {
    const v = sampleBand(signal, band, i, bins);
    sum += v;
    if (v > peak) peak = v;
  }
  return Math.min(1, Math.max(0, (peak * 0.65 + (sum / bins) * 0.35) * sensitivity));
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
