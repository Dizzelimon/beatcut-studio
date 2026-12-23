import { clamp } from '@shared/defaults';
import { measureBufferLufs } from './LufsMeter';

const db = (n: number) => Math.round(10 * Math.log10(Math.max(1e-10, n)) * 10) / 10;
export const round = (n: number) => Math.round(n * 100) / 100;
const N = 2048;
// A Hann window limits leakage. Power is summed in five ranges and 32 log-spaced display bins.
export function spectrum(x: Float32Array, sr: number, frames = 40) {
  const re = new Float64Array(N),
    im = new Float64Array(N),
    bands = [0, 0, 0, 0, 0],
    map: number[][] = [];
  let peak = 0,
    hz = 0;
  for (let f = 0; f < frames; f++) {
    const first = Math.round((f * Math.max(0, x.length - N)) / (frames - 1));
    im.fill(0);
    for (let i = 0; i < N; i++) re[i] = (x[first + i] || 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
    for (let i = 1, j = 0; i < N; i++) {
      let b = N >> 1;
      for (; j & b; b >>= 1) j ^= b;
      j ^= b;
      if (i < j) [re[i], re[j]] = [re[j], re[i]];
    }
    for (let width = 2; width <= N; width *= 2) {
      const step = (-2 * Math.PI) / width;
      for (let k = 0; k < width / 2; k++) {
        const c = Math.cos(k * step),
          s = Math.sin(k * step);
        for (let i = k; i < N; i += width) {
          const j = i + width / 2,
            a = c * re[j] - s * im[j],
            b = s * re[j] + c * im[j];
          re[j] = re[i] - a;
          im[j] = im[i] - b;
          re[i] += a;
          im[i] += b;
        }
      }
    }
    const bins = Array<number>(32).fill(0);
    for (let i = 1; i < N / 2; i++) {
      const h = (i * sr) / N,
        power = ((re[i] ** 2 + im[i] ** 2) * 16) / (3 * N * N);
      if (power > peak) {
        peak = power;
        hz = h;
      }
      bands[h < 90 ? 0 : h < 260 ? 1 : h < 2000 ? 2 : h < 7000 ? 3 : 4] += power;
      bins[clamp(Math.floor((32 * Math.log(h / 20)) / Math.log(1000)), 0, 31)] += power;
    }
    map.push(bins.map(db));
  }
  const total = bands.reduce((a, b) => a + b, 0) || 1;
  const [sub, bass, mid, presence, air] = bands.map((n) => round(n / total));
  return { bands: { sub, bass, mid, presence, air }, dominantHz: Math.round(hz), map };
}
export function measure(b: AudioBuffer, include = false) {
  const l = b.getChannelData(0),
    r = b.numberOfChannels > 1 ? b.getChannelData(1) : l;
  let ll = 0,
    rr = 0,
    lr = 0,
    clipped = 0;
  const step = Math.round(b.sampleRate * 0.1),
    blocks: number[] = [];
  for (let i = 0; i < l.length; i++) {
    ll += l[i] ** 2;
    rr += r[i] ** 2;
    lr += l[i] * r[i];
    if (Math.max(Math.abs(l[i]), Math.abs(r[i])) >= 1) clipped++;
    const n = Math.floor(i / step);
    blocks[n] = (blocks[n] ?? 0) + (l[i] ** 2 + r[i] ** 2) / (2 * step);
  }
  const energy = blocks.map(db),
    levels = energy.filter((n) => n > -65).sort((a, b) => a - b),
    spread = (levels[Math.floor(levels.length * 0.95)] ?? 0) - (levels[Math.floor(levels.length * 0.1)] ?? 0);
  const { integratedLufs, truePeakDb, samplePeakDb } = measureBufferLufs(b);
  const left = spectrum(l, b.sampleRate),
    right = r === l ? left : spectrum(r, b.sampleRate);
  const bands = left.bands;
  for (const key of Object.keys(bands) as (keyof typeof bands)[])
    bands[key] = round((bands[key] + right.bands[key]) / 2);
  const phase = lr / Math.sqrt(ll * rr || 1);
  const warnings: string[] = [];
  if (integratedLufs <= -69) warnings.push('Почти тишина');
  if (truePeakDb > -1) warnings.push('Мало запаса по пикам');
  if (phase < -0.2) warnings.push('В моно пропадает часть сигнала');
  if (bands.bass + bands.sub > 0.74) warnings.push('Проверь баланс низких частот');
  return {
    lufs: round(integratedLufs),
    samplePeakDb: round(samplePeakDb),
    truePeakDb: round(truePeakDb),
    rmsDb: db((ll + rr) / (2 * b.length)),
    clipped,
    correlation: round(phase),
    sideFraction: round((ll + rr - 2 * lr) / (2 * (ll + rr) || 1)),
    monoLossDb: ll + rr ? db((ll + rr + 2 * lr) / (2 * (ll + rr))) : 0,
    rangeDb: round(spread),
    bands,
    dominantHz: (ll >= rr ? left : right).dominantHz,
    energy100ms: energy,
    warnings,
    spectrum: include ? (ll >= rr ? left : right).map : undefined,
  };
}
