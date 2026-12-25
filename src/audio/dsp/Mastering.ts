import { measureBufferLufs, measureLevels } from './LufsMeter';
import { limitTruePeak, type SampleBuffer } from './TruePeak';

export const profiles = {
  dynamic: { target: -16, tone: 0.55, maxCompression: 0, limiterBudget: 1, release: 160 },
  balanced: { target: -14, tone: 0.85, maxCompression: 2, limiterBudget: 3, release: 110 },
  dense: { target: -11, tone: 1, maxCompression: 4, limiterBudget: 5, release: 80 },
} as const;
export type Profile = keyof typeof profiles;
export const ceiling = -1;
const linear = (db: number) => 10 ** (db / 20);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const coefficient = (hz: number, rate: number) => 1 - Math.exp(-2 * Math.PI * hz / rate);

type Reading = ReturnType<typeof measureBufferLufs> & { peaks: Float32Array };
export interface Analysis extends Reading { low: number; high: number }
export interface MasterReport {
  before: Analysis;
  after: Reading;
  bassDb: number;
  airDb: number;
  reductionDb: number;
  gainDb: number;
}

function waveform(buffer: SampleBuffer) {
  const peaks = new Float32Array(360);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      const k = Math.floor(i * peaks.length / data.length);
      peaks[k] = Math.max(peaks[k], Math.abs(data[i]));
    }
  }
  return peaks;
}

// Estimate broad spectral proportions per channel. Summing samples first would cancel wide stereo.
function analyze(buffer: SampleBuffer): Analysis {
  const a = coefficient(150, buffer.sampleRate), b = coefficient(4500, buffer.sampleRate);
  let low = 0, high = 0, total = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    let bass = 0, body = 0;
    for (let i = 0; i < data.length; i++) {
      const x = data[i];
      bass += a * (x - bass);
      body += b * (x - body);
      low += bass * bass;
      high += (x - body) ** 2;
      total += x * x;
    }
  }
  return {
    low: low / Math.max(1e-12, total),
    high: high / Math.max(1e-12, total),
    ...measureBufferLufs(buffer),
    peaks: waveform(buffer),
  };
}

/** Processes a worker-owned copy of the mix, without resampling or shifting the timeline. */
export function masterChannels(channels: Float32Array[], sampleRate: number, id: Profile, cached?: Analysis): MasterReport {
  const length = channels[0]?.length;
  if (!length || channels.length > 2 || channels.some(data => data.length !== length) ||
      !Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000)
    throw Error('Invalid PCM');
  for (const data of channels)
    for (let i = 0; i < length; i++) if (!Number.isFinite(data[i])) data[i] = 0;
  const buffer: SampleBuffer = { sampleRate, length, numberOfChannels: channels.length, getChannelData: c => channels[c] };
  const before = cached ?? analyze(buffer);
  const plan = profiles[id];
  const quiet = before.integratedLufs < -60;
  // Dead bands leave a balanced mix alone. Never try to synthesize a missing band.
  const tone = quiet ? 0 : plan.tone;
  const bassDb = tone * clamp((before.low < 0.2 ? 0.2 - before.low : Math.min(0, 0.5 - before.low)) * 6, -1.8, 1);
  const airDb = tone * clamp((before.high < 0.035 ? 0.035 - before.high : Math.min(0, 0.14 - before.high)) * 20, -1.5, 0.7);
  const a = coefficient(150, sampleRate), b = coefficient(4500, sampleRate);
  const lowGain = linear(bassDb) - 1, highGain = linear(airDb) - 1;
  for (const data of channels) {
    let bass = 0, body = 0;
    for (let i = 0; i < length; i++) {
      const x = data[i];
      bass += a * (x - bass);
      body += b * (x - body);
      data[i] = x + bass * lowGain + (x - body) * highGain;
    }
  }

  // Linked peak detector with 15 ms attack. Already dense mixes need less compression.
  const range = before.truePeakDb - before.integratedLufs;
  const depth = quiet ? 0 : plan.maxCompression * clamp((range - 6) / 8, 0, 1);
  let minimum = 1;
  if (depth > 0) {
    const threshold = linear(before.integratedLufs + 5);
    const attack = 1 - Math.exp(-1 / (0.015 * sampleRate));
    const release = 1 - Math.exp(-1000 / (plan.release * sampleRate));
    const floor = linear(-depth);
    let gain = 1;
    const [left, right] = channels;
    for (let i = 0; i < length; i++) {
      const peak = Math.max(Math.abs(left[i]), right ? Math.abs(right[i]) : 0);
      const target = peak <= threshold ? 1 : floor + (1 - floor) * threshold / peak;
      gain += (target - gain) * (target < gain ? attack : release);
      minimum = Math.min(minimum, gain);
      left[i] *= gain;
      if (right) right[i] *= gain;
    }
  }

  // Account for tone and dynamics before setting make-up gain. Preserve transients
  // even when that means falling short of the loudness target.
  const shaped = measureLevels(buffer);
  const gainDb = quiet ? 0 : Math.min(18, plan.target - shaped.integratedLufs,
    ceiling + plan.limiterBudget - shaped.samplePeakDb);
  const gain = linear(gainDb);
  for (const data of channels)
    for (let i = 0; i < length; i++) data[i] *= gain;
  limitTruePeak(buffer, ceiling, plan.release);
  const after = { ...measureBufferLufs(buffer), peaks: waveform(buffer) };
  return { before, after, bassDb, airDb, reductionDb: -20 * Math.log10(minimum), gainDb };
}

/** Loudness matching changes monitoring only. Neither signal is boosted. */
export function monitorGains({ before, after }: MasterReport, match: boolean) {
  const trim = Math.min(0, ceiling - before.truePeakDb);
  const target = Math.min(before.integratedLufs + trim, after.integratedLufs);
  return match
    ? [linear(target - before.integratedLufs), linear(target - after.integratedLufs)]
    : [linear(trim), 1];
}
