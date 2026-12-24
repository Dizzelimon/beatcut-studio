import type { MusicalScale, NoteName } from '@shared/types/project';

export const NOTE_NAMES: NoteName[] = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
export const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/**
 * Автоопределение BPM по огибающей энергии (Onset Autocorrelation) в диапазоне 70..180 BPM.
 */
export function detectBpmFromBuffer(buffer: AudioBuffer): number | null {
  const sr = buffer.sampleRate;
  const maxSamples = Math.min(buffer.length, sr * 30);
  if (maxSamples < sr * 1.5) return null;

  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
  const hop = Math.max(128, Math.round(sr / 100)); // ~100 Hz envelope rate
  const frames = Math.floor(maxSamples / hop);
  if (frames < 120) return null;

  const env = new Float32Array(frames);
  let prevEnergy = 0;
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    const base = f * hop;
    for (let i = 0; i < hop; i++) {
      const s = (ch0[base + i] + ch1[base + i]) * 0.5;
      sum += s * s;
    }
    const energy = Math.sqrt(sum / hop);
    env[f] = Math.max(0, energy - prevEnergy);
    prevEnergy = energy * 0.75 + prevEnergy * 0.25;
  }

  const envRate = sr / hop;
  const minLag = Math.max(1, Math.floor((60 / 180) * envRate));
  const maxLag = Math.min(frames - 1, Math.ceil((60 / 70) * envRate));

  let bestLag = -1;
  let bestScore = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    const n = frames - lag;
    for (let i = 0; i < n; i++) corr += env[i] * env[i + lag];
    const score = corr / n;
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }
  if (bestLag <= 0 || bestScore < 1e-6) return null;
  const bpm = Math.round((60 * envRate) / bestLag);
  return Math.min(200, Math.max(60, bpm));
}

/**
 * Автоопределение тональности (хромаграмма Goertzel + профили Крумхансла-Шмуклера).
 */
export function detectKeyFromBuffer(buffer: AudioBuffer): MusicalScale | null {
  const sr = buffer.sampleRate;
  const maxSamples = Math.min(buffer.length, sr * 18);
  if (maxSamples < sr * 0.5) return null;

  const ch0 = buffer.getChannelData(0);
  const stride = Math.max(1, Math.round(sr / 11025));
  const effSr = sr / stride;
  const sampleCount = Math.min(44100, Math.floor(maxSamples / stride));
  const mono = new Float32Array(sampleCount);
  let rms = 0;
  for (let i = 0; i < sampleCount; i++) {
    const v = ch0[i * stride];
    mono[i] = v;
    rms += v * v;
  }
  if (Math.sqrt(rms / sampleCount) < 0.004) return null;

  const chroma = new Float64Array(12);
  // Sum Goertzel energy across octaves 2..5 (MIDI 36..83)
  for (let midi = 36; midi <= 83; midi++) {
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const omega = (2 * Math.PI * freq) / effSr;
    const coeff = 2 * Math.cos(omega);
    let q1 = 0;
    let q2 = 0;
    for (let i = 0; i < sampleCount; i++) {
      const q0 = coeff * q1 - q2 + mono[i];
      q2 = q1;
      q1 = q0;
    }
    const power = q1 * q1 + q2 * q2 - coeff * q1 * q2;
    chroma[midi % 12] += Math.sqrt(Math.max(0, power));
  }

  let bestScore = -Infinity;
  let bestRoot = 0;
  let bestMode: 'major' | 'minor' = 'minor';

  const correlate = (profile: number[], shift: number): number => {
    let s = 0;
    for (let i = 0; i < 12; i++) s += chroma[(i + shift) % 12] * profile[i];
    return s;
  };

  for (let root = 0; root < 12; root++) {
    const maj = correlate(MAJOR_PROFILE, root);
    if (maj > bestScore) { bestScore = maj; bestRoot = root; bestMode = 'major'; }
    const min = correlate(MINOR_PROFILE, root);
    if (min > bestScore) { bestScore = min; bestRoot = root; bestMode = 'minor'; }
  }

  const rootName = NOTE_NAMES[bestRoot];
  return {
    root: rootName,
    mode: bestMode,
    label: `${bestMode === 'minor' ? 'Минор' : 'Мажор'} ${rootName}`,
  };
}
