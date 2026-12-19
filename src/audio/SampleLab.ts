import { detectBeatCutPointsSeconds } from './dsp/SmartStudioTools';
import { proStretchAndPitchBuffer } from './dsp/ProTimeStretch';
import { detectSampleRoot } from './SamplePitch';

export type Transform = 'grains' | 'stretch' | 'slice' | 'reverse';
export interface LabOptions {
  action: Transform;
  grainMs?: number;
  spread?: number;
  position?: number;
  seconds?: number;
  seed?: number;
  pitch?: number;
  ratio?: number;
  count?: number;
  grid?: boolean;
}
export function audioRegion(input: AudioBuffer, from: number, to: number, reverse = false) {
  const n = to - from;
  const out = new AudioBuffer({
    numberOfChannels: Math.min(2, input.numberOfChannels),
    length: n,
    sampleRate: input.sampleRate,
  });
  const fade = Math.min(Math.floor(n / 3), Math.round(input.sampleRate * 0.002));
  for (let i = 0; i < out.numberOfChannels; i++) {
    const y = out.getChannelData(i);
    y.set(input.getChannelData(i).subarray(from, to));
    if (reverse) y.reverse();
    for (let j = 0; j < fade; j++) {
      y[j] *= j / fade;
      y[n - j - 1] *= j / fade;
    }
  }
  return out;
}
export function slices(b: AudioBuffer, count = 8, grid = false) {
  const n = Math.min(Math.max(2, Math.floor(count)), 16, b.length);
  if (n < 2) throw Error('Файл слишком короткий');
  const points = grid
    ? []
    : detectBeatCutPointsSeconds(b, Math.max(0.06, b.duration / (2 * n)), 1.6)
        .filter((s) => s > 0.035 && s < b.duration - 0.035)
        .map((t) => Math.round((t - 0.003) * b.sampleRate));
  if (!grid && !points.length) throw Error('Отдельные удары не найдены. Попробуй ровную сетку.');
  const cuts = grid
    ? Array.from({ length: n }, (_, i) => Math.floor((i * b.length) / n))
    : [0, ...points.slice(0, n - 1)];
  return cuts.map((start, i) => audioRegion(b, start, cuts[i + 1] ?? b.length));
}
// Overlap-add with Hann windows. Both channels share grain starts and playback rates.
export function grains(b: AudioBuffer, o: LabOptions) {
  const rate = b.sampleRate,
    n = Math.max(2, Math.round((o.seconds ?? 2) * rate));
  const len = Math.max(4, Math.round(((o.grainMs ?? 90) * rate) / 1000));
  const hop = Math.max(1, Math.floor(len / 4)),
    speed = 2 ** ((o.pitch ?? 0) / 12);
  const out = new AudioBuffer({ numberOfChannels: Math.min(2, b.numberOfChannels), length: n, sampleRate: rate });
  let seed = o.seed ?? 411;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const win = Float32Array.from({ length: len }, (_, j) => 0.25 - 0.25 * Math.cos((2 * Math.PI * j) / (len - 1)));
  for (let pos = -len + hop; pos < n; pos += hop) {
    const center = (o.position ?? 0.5) + (random() - 0.5) * (o.spread ?? 0.4);
    const first = Math.min(1, Math.max(0, center)) * Math.max(0, b.length - len * speed - 1);
    for (let c = 0; c < out.numberOfChannels; c++) {
      const x = b.getChannelData(c),
        y = out.getChannelData(c);
      for (let j = Math.max(0, -pos); j < len && j + pos < n; j++) {
        const at = (first + j * speed) % x.length,
          i = Math.floor(at),
          f = at - i;
        y[j + pos] += (x[i] * (1 - f) + x[(i + 1) % x.length] * f) * win[j];
      }
    }
  }
  const fade = Math.min(Math.floor(n / 4), Math.ceil(0.012 * rate));
  for (let c = 0; c < out.numberOfChannels; c++) {
    const y = out.getChannelData(c);
    for (let j = 0; j < fade; j++) {
      y[j] *= j / fade;
      y[n - j - 1] *= j / fade;
    }
  }
  return out;
}
export async function transformSound(b: AudioBuffer, o: LabOptions) {
  if (b.duration > 30 || b.length < 2) throw Error('Выбери сэмпл до 30 секунд');
  switch (o.action) {
    case 'grains':
      return [grains(b, o)];
    case 'slice':
      return slices(b, o.count, o.grid);
    case 'reverse':
      return [audioRegion(b, 0, b.length, true)];
    case 'stretch': {
      const ratio = o.ratio ?? 1,
        pitch = o.pitch ?? 0;
      if (ratio * 2 ** (pitch / 12) > 4 || ratio * 2 ** (pitch / 12) < 0.25 || b.duration * ratio > 60)
        throw Error('Уменьши растяжение или изменение высоты');
      return [await proStretchAndPitchBuffer(b, ratio, pitch, true)];
    }
  }
}

export function extractCycle(b: AudioBuffer, position = 0.2, midi = detectSampleRoot(b) ?? 60) {
  const x = b.getChannelData(0),
    period = Math.min(x.length - 1, Math.max(2, b.sampleRate / (440 * 2 ** ((midi - 69) / 12))));
  const from = Math.floor((x.length - 1 - period) * Math.min(1, Math.max(0, position)));
  const table = Array.from({ length: 128 }, (_, j) => {
    const at = from + (period * j) / 128,
      i = Math.floor(at),
      f = at - i;
    return x[i] * (1 - f) + x[Math.min(x.length - 1, i + 1)] * f;
  });
  const avg = table.reduce((a, b) => a + b) / table.length,
    peak = Math.max(...table.map((v) => Math.abs(v - avg)));
  if (!Number.isFinite(peak) || peak < 0.0002) throw Error('На выбранном участке тишина');
  return table.map((x) => Math.round(((x - avg) / peak) * 10000) / 10000);
}
