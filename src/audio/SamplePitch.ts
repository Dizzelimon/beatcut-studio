import { detectPitchYin } from './dsp/EnjoykinPitchEngine';
import { freqToMidi } from './dsp/MusicTheory';

const onsetCache = new WeakMap<AudioBuffer, number>();

function scanPeakAndOnset(buffer: AudioBuffer, threshold = 0.01): { peak: number; onsetSample: number; channel: Float32Array } {
  const limit = Math.min(buffer.length, buffer.sampleRate * 15);
  let peak = 0;
  let bestChannel = buffer.getChannelData(0);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < limit; i++) {
      const a = Math.abs(data[i]);
      if (a > peak) {
        peak = a;
        bestChannel = data;
      }
    }
  }
  if (peak < 0.002) return { peak, onsetSample: limit, channel: bestChannel };

  const effectiveThreshold = Math.max(threshold, peak * 0.045);
  const hop = Math.max(1, Math.round(buffer.sampleRate / 400));
  let onset = limit;
  let onsetChannel = bestChannel;

  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let offset = 0; offset < onset; offset += hop) {
      const end = Math.min(limit, offset + hop);
      for (let i = offset; i < end; i++) {
        if (Math.abs(data[i]) >= effectiveThreshold) {
          onset = i;
          onsetChannel = data;
          break;
        }
      }
    }
  }

  const preRoll = Math.round(buffer.sampleRate * 0.002);
  return { peak, onsetSample: Math.max(0, onset - preRoll), channel: onsetChannel };
}

/** Определяет начало полезного звука (в секундах), чтобы обрезать ведущую тишину у сэмпла. */
export function detectSampleOnsetSeconds(buffer: AudioBuffer, threshold = 0.01): number {
  const cached = onsetCache.get(buffer);
  if (cached !== undefined) return cached;
  const { peak, onsetSample } = scanPeakAndOnset(buffer, threshold);
  const seconds = peak >= 0.002 && onsetSample < buffer.length ? onsetSample / buffer.sampleRate : 0;
  onsetCache.set(buffer, seconds);
  return seconds;
}

export function detectSampleRoot(buffer: AudioBuffer): number | null {
  const stride = Math.max(1, Math.round(buffer.sampleRate / 11025));
  const rate = buffer.sampleRate / stride;
  const { peak, onsetSample, channel } = scanPeakAndOnset(buffer, 0.008);
  if (peak < 0.002 || onsetSample >= buffer.length) return null;

  const frame = new Float32Array(2048);
  const candidates: Array<{ midi: number; weight: number }> = [];
  for (const delay of [0.008, 0.025, 0.05, 0.09, 0.14, 0.22, 0.34, 0.5]) {
    const start = onsetSample + Math.round(delay * buffer.sampleRate);
    const length = Math.min(frame.length, Math.floor((channel.length - start) / stride));
    if (length < rate * 0.032) continue;

    let winPeak = 0;
    for (let i = 0; i < length; i++) {
      let sum = 0;
      for (let j = 0; j < stride; j++) sum += channel[start + i * stride + j];
      const v = sum / stride;
      frame[i] = v;
      const a = Math.abs(v);
      if (a > winPeak) winPeak = a;
    }
    if (winPeak < 0.002) continue;
    const norm = 0.65 / winPeak;
    for (let i = 0; i < length; i++) frame[i] *= norm;

    const minHz = Math.max(26, (2.2 * rate) / length);
    const { hz, confidence } = detectPitchYin(frame.subarray(0, length), rate, minHz, 1750);
    if (hz && confidence >= 0.74) {
      candidates.push({ midi: freqToMidi(hz), weight: confidence });
    }
  }

  if (candidates.length === 0) return null;

  let bestGroup: typeof candidates = [];
  let bestScore = 0;
  for (const anchor of candidates) {
    const group = candidates.filter((other) => Math.abs(anchor.midi - other.midi) < 0.45);
    const score = group.reduce((acc, item) => acc + item.weight, 0);
    if (score > bestScore) {
      bestScore = score;
      bestGroup = group;
    }
  }

  if (bestGroup.length < Math.max(2, Math.ceil(candidates.length * 0.45))) return null;
  const totalWeight = bestGroup.reduce((sum, item) => sum + item.weight, 0);
  const weightedMidi = bestGroup.reduce((sum, item) => sum + item.midi * item.weight, 0) / totalWeight;
  return Math.round(weightedMidi * 100) / 100;
}
