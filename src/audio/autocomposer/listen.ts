import { detectKeyFromBuffer, detectBpmFromBuffer } from '@audio/dsp/AudioAnalyzer';
import { detectPitchYin } from '@audio/dsp/EnjoykinPitchEngine';
import { freqToMidi } from '@audio/dsp/MusicTheory';
import { clamp, createId } from '@shared/defaults';
import type { InstrumentNote } from '@shared/types/instrument';
import type { BeatPattern } from '@shared/types/project';
import type { Reference } from './types';

function pulse(onsets: number[], fps: number, prior: number) {
  // Suppress steady spectral energy so the cycle follows transients, even in a dense mix.
  const baseline = onsets.reduce((sum, n) => sum + n, 0) / Math.max(onsets.length, 1);
  onsets = onsets.map((n) => Math.max(0, n - baseline));
  const limit = Math.min(onsets.length - 1, Math.ceil(4 * fps + 3)),
    corr = new Float64Array(limit + 1);
  const norm = onsets.reduce((s, n) => s + n * n, 0) || 1;
  for (let lag = 2; lag <= limit; lag++) {
    let sum = 0;
    for (let i = lag; i < onsets.length; i++) sum += onsets[i] * onsets[i - lag];
    corr[lag] = sum / norm;
  }
  const at = (t: number) => {
    const i = Math.round(t);
    return ((corr[i - 1] || 0) + 2 * (corr[i] || 0) + (corr[i + 1] || 0)) / 4;
  };
  let score = 0.035,
    result = 0;
  for (let bpm = 60; bpm <= 200; bpm++) {
    const t = (60 * fps) / bpm,
      value =
        (at(t) + 0.68 * at(t * 2) + 1.1 * at(t * 4) + 0.48 * at(t / 2) + 0.15 * at(t * 3)) *
        (1 - 0.115 * Math.abs(Math.log2(bpm / prior)));
    if (value > score) {
      score = value;
      result = bpm;
    }
  }
  return result;
}
const normalize = (a: number[]) => {
  const peak = Math.max(...a) || 1;
  return a.map((v) => v / peak);
};
export function listen(buffer: AudioBuffer, prior = 120) {
  const sr = buffer.sampleRate,
    x = buffer.getChannelData(0),
    y = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : x;
  const hop = Math.max(1, Math.round(sr * 0.005)),
    alpha = (hz: number) => 1 - Math.exp((-2 * Math.PI * hz) / sr),
    lo = alpha(140),
    hi = alpha(4700);
  const bins: number[] = Array(16).fill(0),
    prev = [0, 0, 0],
    flux: number[] = [],
    hits: { sec: number; power: number }[] = [];
  let low = 0,
    mid = 0,
    bassEnergy = 0,
    airEnergy = 0,
    total = 0;
  for (let i = 0; i < x.length; i += hop) {
    let a = 0,
      b = 0,
      c = 0,
      d = 0;
    for (let j = i; j < Math.min(i + hop, x.length); j++) {
      const v = (x[j] + y[j]) * 0.5;
      low += lo * (v - low);
      mid += hi * (v - mid);
      a += low * low;
      b += (mid - low) ** 2;
      c += (v - mid) ** 2;
      d += v * v;
    }
    total += d;
    bassEnergy += a;
    airEnergy += c;
    bins[Math.floor((16 * i) / x.length)] += d;
    if (i < 48 * sr) {
      let power = 0;
      for (const [k, v] of [a, b, c].entries()) {
        const level = Math.log1p(Math.sqrt(v / hop) * 90);
        power += Math.max(0, level - prev[k]) * [0.52, 1, 1.55][k];
        prev[k] = Math.max(level, prev[k] * 0.8);
      }
      flux.push(power);
      if (power > 0.12) hits.push({ sec: i / sr, power });
    }
  }
  if (!x.length || total / x.length < 1e-8) throw Error('В записи тишина. Попробуй другой фрагмент.');
  const detected = pulse(flux, sr / hop, prior) || detectBpmFromBuffer(buffer),
    bpm = clamp(Math.round(detected || prior), 60, 200);
  const energy = normalize(bins.map(Math.sqrt));
  const timing = (tempo: number) => {
    const rhythm: number[] = Array(16).fill(0);
    let late = 0,
      weight = 0,
      origin = hits[0]?.sec ?? 0;
    for (const hit of hits) {
      const pos = ((hit.sec - origin) * tempo) / 15,
        step = Math.round(pos);
      rhythm[step % 16] += hit.power;
      if (step % 2) {
        late += (pos - step) * hit.power;
        weight += hit.power;
      }
    }
    return { rhythm: normalize(rhythm), swing: clamp(late / (weight || 1), 0, 0.35) };
  };
  let gain = 0,
    drop = 0;
  for (let i = 1; i < 16; i++)
    if (energy[i] - energy[i - 1] > gain) {
      gain = energy[i] - energy[i - 1];
      drop = i / 16;
    }
  const reference: Reference = {
    ...timing(bpm),
    energy,
    low: clamp(bassEnergy / total, 0, 1),
    air: clamp(Math.sqrt(airEnergy / total) * 3, 0, 1),
    drop,
  };
  return { reference, bpm, timing, detected: !!detected, key: detectKeyFromBuffer(buffer) };
}
export function transcribe(buffer: AudioBuffer, bpm: number) {
  const stride = Math.max(1, Math.floor(buffer.sampleRate / 11025)),
    sr = buffer.sampleRate / stride,
    x = buffer.getChannelData(0);
  const mono = new Float32Array(Math.min(Math.floor(x.length / stride), Math.floor(sr * 60)));
  for (let i = 0; i < mono.length; i++) {
    let sum = 0;
    for (let j = 0; j < stride; j++) sum += x[i * stride + j];
    mono[i] = sum / stride;
  }
  const hop = Math.round(0.025 * sr),
    len = Math.round(sr * 0.055);
  const runs: { start: number; end: number; midi: number; rms: number }[] = [];
  for (let i = 0; i + len <= mono.length; i += hop) {
    const frame = mono.subarray(i, i + len);
    let power = 0;
    for (const value of frame) power += value * value;
    const rms = Math.sqrt(power / len);
    if (rms < 0.005) continue;
    const { hz, confidence } = detectPitchYin(frame, sr, 75, 980);
    if (!hz || confidence < 0.74) continue;
    const midi = Math.round(freqToMidi(hz)),
      last = runs.at(-1);
    if (last?.midi === midi && i - last.end <= hop) {
      last.end = i + hop;
      last.rms = Math.max(last.rms, rms);
    } else runs.push({ start: i, end: i + hop, midi, rms });
  }
  const valid = runs.filter((r) => r.end - r.start >= 3 * hop),
    notes: InstrumentNote[] = [];
  if (!valid.length) throw Error('Не удалось выделить ноты. Напой один голос без аккомпанемента.');
  const quant = (n: number) => Math.round(((n - valid[0].start) * bpm * 2) / (sr * 15)) * 0.5;
  for (const r of valid) {
    const startStep = quant(r.start),
      end = quant(r.end),
      last = notes.at(-1);
    if (last) {
      if (last.midi === r.midi && last.startStep + last.lengthSteps >= startStep) {
        last.lengthSteps = Math.max(last.lengthSteps, end - last.startStep);
        continue;
      }
      if (startStep <= last.startStep) continue;
      last.lengthSteps = Math.min(last.lengthSteps, startStep - last.startStep);
    }
    notes.push({
      midi: r.midi,
      startStep,
      lengthSteps: Math.max(0.5, end - startStep),
      velocity: clamp(0.53 + r.rms * 1.5, 0.57, 0.97),
    });
  }
  return notes;
}
export function tappedBeat(times: number[], bpm: number): BeatPattern {
  const active = new Set(times.map((t) => Math.round(((t - times[0]) * bpm) / 15000) % 16));
  return {
    id: createId('beat'),
    name: 'Мой ритм',
    stepCount: 16,
    lanes: [
      {
        id: createId('lane'),
        name: 'Бочка',
        assetId: null,
        kind: 'kick',
        gain: 1,
        muted: false,
        steps: Array.from({ length: 16 }, (_, i) => ({ active: active.has(i), velocity: 0.85 })),
      },
    ],
  };
}
