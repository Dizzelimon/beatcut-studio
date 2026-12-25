/**
 * Измеритель громкости ITU-R BS.1770-4 (K-взвешивание: High-Shelf +4 dB @ 1681 Hz + High-Pass @ 38 Hz).
 * Возвращает Momentary (400 мс), Short-Term (3 с), Integrated LUFS и True Peak (dBTP).
 */
import { peak4x, type SampleBuffer } from './TruePeak';
export interface LufsReading {
  momentary: number;
  shortTerm: number;
  integrated: number;
  truePeakDb: number;
}

class BiquadState {
  x1 = 0; x2 = 0; y1 = 0; y2 = 0;
  constructor(
    public readonly b0: number,
    public readonly b1: number,
    public readonly b2: number,
    public readonly a1: number,
    public readonly a2: number,
  ) {}

  process(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }

  reset(): void {
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }
}

export function makePreFilter(sr: number): BiquadState {
  // Stage 1: +4 dB high-shelf around 1681.97 Hz (pre-computed bilinear transform)
  const db = 3.999843853973347;
  const f0 = 1681.974450955533;
  const q = 0.7071752369554196;
  const K = Math.tan((Math.PI * f0) / sr);
  const Vh = Math.pow(10, db / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const a0 = 1 + K / q + K * K;
  return new BiquadState(
    (Vh + (Vb * K) / q + K * K) / a0,
    (2 * (K * K - Vh)) / a0,
    (Vh - (Vb * K) / q + K * K) / a0,
    (2 * (K * K - 1)) / a0,
    (1 - K / q + K * K) / a0,
  );
}

export function makeRlbFilter(sr: number): BiquadState {
  // Stage 2: Revised Low-frequency B-weighting high-pass (~38.13 Hz)
  const f0 = 38.13547087602444;
  const q = 0.5003270373238773;
  const K = Math.tan((Math.PI * f0) / sr);
  const a0 = 1 + K / q + K * K;
  return new BiquadState(
    1 / a0,
    -2 / a0,
    1 / a0,
    (2 * (K * K - 1)) / a0,
    (1 - K / q + K * K) / a0,
  );
}

export function energyToLufs(meanSquare: number): number {
  if (meanSquare <= 1e-10) return -70;
  return Math.max(-70, -0.691 + 10 * Math.log10(meanSquare));
}

export class RealtimeLufsMeter {
  private readonly pre: BiquadState;
  private readonly rlb: BiquadState;
  private readonly blockEnergies: number[] = [];
  private integratedSum = 0;
  private integratedCount = 0;
  private truePeak = 0;

  constructor(sampleRate = 48000) {
    this.pre = makePreFilter(sampleRate);
    this.rlb = makeRlbFilter(sampleRate);
  }

  reset(): void {
    this.pre.reset();
    this.rlb.reset();
    this.blockEnergies.length = 0;
    this.integratedSum = 0;
    this.integratedCount = 0;
    this.truePeak = 0;
  }

  /**
   * Подаёт свежий блок сэмплов из AnalyserNode (getFloatTimeDomainData) и возвращает актуальные показания.
   */
  pushBlock(samples: Float32Array): LufsReading {
    let sumSq = 0;
    const peak = peak4x(samples);
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const k = this.rlb.process(this.pre.process(s));
      sumSq += k * k;
    }
    // Stereo sum approximation (2 identical channels -> * 2)
    const blockMs = (sumSq / Math.max(1, samples.length)) * 2;
    this.blockEnergies.push(blockMs);
    if (this.blockEnergies.length > 90) this.blockEnergies.shift();

    // Absolute gate at -70 LUFS
    if (energyToLufs(blockMs) > -70) {
      this.integratedSum += blockMs;
      this.integratedCount += 1;
    }

    this.truePeak = Math.max(peak, this.truePeak * 0.96);

    const mSlice = this.blockEnergies.slice(-12); // ~400ms
    const momentaryMs = mSlice.reduce((a, b) => a + b, 0) / Math.max(1, mSlice.length);
    const shortTermMs = this.blockEnergies.reduce((a, b) => a + b, 0) / Math.max(1, this.blockEnergies.length);
    const integratedMs = this.integratedCount > 0 ? this.integratedSum / this.integratedCount : 0;

    return {
      momentary: energyToLufs(momentaryMs),
      shortTerm: energyToLufs(shortTermMs),
      integrated: energyToLufs(integratedMs),
      truePeakDb: this.truePeak > 1e-5 ? 20 * Math.log10(this.truePeak) : -60,
    };
  }
}

/** K-weighted gating in a sliding 400 ms window. Keep only the window in memory. */
export function measureLevels(buffer: SampleBuffer) {
  const sr = buffer.sampleRate;
  const chCount = Math.min(2, buffer.numberOfChannels);
  const blockSize = Math.max(256, Math.round(sr * 0.4));
  const hop = Math.max(128, Math.round(sr * 0.1));
  const blocks = new Float64Array(Math.max(0, 1 + Math.floor((buffer.length - blockSize) / hop)));
  const window = new Float64Array(blockSize);
  let maxPeak = 0;
  for (let c = 0; c < chCount; c++) {
    const src = buffer.getChannelData(c);
    const pre = makePreFilter(sr);
    const rlb = makeRlbFilter(sr);
    window.fill(0);
    let sum = 0, cursor = 0, index = 0;
    for (let i = 0; i < src.length; i++) {
      const s = src[i];
      maxPeak = Math.max(maxPeak, Math.abs(s));
      const weighted = Math.fround(rlb.process(pre.process(s)));
      sum -= window[cursor];
      window[cursor] = weighted * weighted;
      sum += window[cursor];
      if (++cursor === blockSize) cursor = 0;
      if (i + 1 === blockSize + index * hop) blocks[index++] += sum / blockSize;
    }
  }

  if (chCount === 1) for (let i = 0; i < blocks.length; i++) blocks[i] *= 2;
  const energies = blocks.filter(e => energyToLufs(e) > -70);
  const samplePeakDb = maxPeak > 1e-5 ? 20 * Math.log10(maxPeak) : -60;
  if (!energies.length) return { integratedLufs: -70, samplePeakDb };
  const average = (values: Float64Array) => values.reduce((a, b) => a + b, 0) / values.length;
  const gate = energyToLufs(average(energies)) - 10;
  const gated = energies.filter(e => energyToLufs(e) >= gate);
  return { integratedLufs: energyToLufs(average(gated.length ? gated : energies)), samplePeakDb };
}

export function measureBufferLufs(buffer: SampleBuffer) {
  let peak = 0;
  for (let c = 0; c < Math.min(2, buffer.numberOfChannels); c++)
    peak = Math.max(peak, peak4x(buffer.getChannelData(c)));
  return { ...measureLevels(buffer), truePeakDb: peak > 1e-5 ? 20 * Math.log10(peak) : -60 };
}
