import type { Project, Track } from '@shared/types/project';
import { audiblePitches, midiWindow } from '@audio/midiWindow';
import { clamp } from '@shared/defaults';
import { measureBufferLufs } from '@audio/dsp/LufsMeter';
import { ExportError, renderProjectToBuffer } from '@audio/WavExporter';
import { listen } from '@audio/autocomposer/listen';
import type { Request } from '../shared/playground';
import { required, buffer, type Draft } from './editor';
import { addSound } from './music';
const db = (n: number) => Math.round(10 * Math.log10(Math.max(1e-10, n)) * 10) / 10;
const round = (n: number) => Math.round(n * 100) / 100;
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
  const { integratedLufs, truePeakDb } = measureBufferLufs(b);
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
    samplePeakDb: round(truePeakDb),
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
export async function excerpt(p: Project, args: Request['args']) {
  const t =
    args.trackId === undefined
      ? undefined
      : required(
          p.tracks.find((t) => t.id === args.trackId),
          'trackId',
        );
  const startBeat = Number(args.beat ?? 0),
    endBeat = startBeat + Number(args.beats ?? 12);
  return renderProjectToBuffer(t ? { ...p, tracks: [{ ...t, muted: false, solo: false }], masterVolume: 1 } : p, {
    normalize: 'off',
    tailSeconds: 0,
    range: { startBeat, endBeat },
  });
}
let measuring = false;
export async function analyze(p: Project, r: Request, signal: AbortSignal) {
  if (measuring) throw Error('Анализ уже выполняется');
  measuring = true;
  try {
    if (r.name === 'analyze_asset') {
      const b = buffer(p, r.args.assetId, 90),
        a = listen(b, p.bpm);
      return { ...measure(b), bpm: a.detected ? a.bpm : null, key: a.key, groove: a.reference };
    }
    const audio = await excerpt(p, r.args).catch((err: unknown) => {
      // A take can be the first music in an empty session. Compare against silence.
      if (r.name !== 'measure_take' || !(err instanceof ExportError) || err.code !== 'EMPTY') throw err;
      return new AudioBuffer({
        sampleRate: 44100,
        numberOfChannels: 2,
        length: Math.ceil(((Number(r.args.beats ?? 12) * 60) / p.bpm) * 44100),
      });
    });
    signal.throwIfAborted();
    const start = Number(r.args.beat ?? 0),
      end = start + Number(r.args.beats ?? 12);
    const pitch = audiblePitches(p, start, end, r.args.trackId);
    return {
      ...measure(audio, r.args.spectrum === true),
      notes: pitch.length,
      distinctNotes: new Set(pitch).size,
      adjacentRepeats: pitch.filter((n, i) => n === pitch[i - 1]).length,
    };
  } finally {
    measuring = false;
  }
}
function classify(p: Project, id: unknown, re: RegExp) {
  return id
    ? required(
        p.tracks.find((t) => t.id === id),
        'trackId',
      )
    : p.tracks.find((t) => !t.locked && !t.muted && t.clips.length && re.test(t.name));
}
function onsets(t: Track, bpm: number, start: number, end: number) {
  return t.clips.flatMap((c) =>
    c.muted || c.gain <= 0
      ? []
      : c.midiData
        ? Array.from(midiWindow(c, bpm, start, end, c.startBeat, end), (n) => n.beat)
        : c.startBeat >= start && c.startBeat < end
          ? [c.startBeat]
          : [],
  );
}
export async function mix(d: Draft, r: Request, signal: AbortSignal, only?: Set<string>) {
  const s = d.getState(),
    p = s.project,
    a = r.args;
  const target = only ? { ...p, tracks: p.tracks.filter((t) => only.has(t.id)) } : p;
  const kick = classify(target, a.kickId, /бочк|kick/i),
    bass = classify(target, a.bassId, /бас|bass|808/i),
    vocal = classify(target, a.vocalId, /голос|вокал|vocal/i);
  const before = measure(await excerpt(p, a)),
    strength = Number(a.strength ?? 0.65),
    changes: string[] = [];
  signal.throwIfAborted();
  if (before.lufs <= -69) throw Error('Выбери участок со звуком');
  let overlaps = 0;
  if (kick && bass && kick !== bass) {
    const start = Number(a.beat ?? 0),
      end = start + Number(a.beats ?? 12);
    const beats = onsets(kick, p.bpm, start, end).slice(0, 2000),
      low = onsets(bass, p.bpm, start, end).slice(0, 2000);
    overlaps = beats.filter((b) => low.some((n) => Math.abs(n - b) < 0.12)).length;
    if (overlaps || (a.kickId && a.bassId)) {
      s.updateTrackRouting(bass.id, { sidechainSourceTrackId: kick.id, sidechainAmount: 0.58 * strength });
      changes.push('Бас мягче в момент удара бочки');
    }
  }
  const heavy = before.bands.sub + before.bands.bass > 0.63;
  if (a.clarity !== false)
    for (const t of target.tracks) {
      if (t.locked || t.muted || !t.clips.length || t === kick) continue;
      if (t === bass && heavy) {
        s.updateTrackEq(t.id, { enabled: true, lowDb: clamp((t.eq?.lowDb ?? 0) - strength * 3, -12, 12) });
        changes.push('Снижен низ у баса');
      }
      if (t === vocal) {
        s.updateTrackEq(t.id, { enabled: true, highPassHz: 82 });
        s.updateTrackCompressor(t.id, { enabled: true, amount: strength * 0.5 });
        changes.push('Фильтр и компрессия голоса');
      }
      if (t.type === 'melody' && t !== bass && t !== vocal && (heavy || vocal)) {
        s.updateTrackEq(t.id, {
          enabled: true,
          highPassHz: Math.max(t.eq?.highPassHz ?? 0, heavy ? 88 : 55),
          ...(vocal ? { highMidDb: clamp((t.eq?.highMidDb ?? 0) - 2 * strength, -12, 12) } : {}),
        });
        changes.push('Больше места в миксе · ' + t.name);
      }
    }
  if (a.headroom !== false) {
    const gain = clamp(Math.min(-14 - before.lufs, -1.2 - before.samplePeakDb), -12, 5) * strength;
    s.setMasterVolume(clamp((p.masterVolume ?? 1) * 10 ** (gain / 20), 0.01, 1.5));
    changes.push('Мастер · ' + round(gain) + ' дБ');
  }
  signal.throwIfAborted();
  const after = measure(await excerpt(d.getState().project, a));
  return { before, after, overlaps, changes };
}
export async function freeze(d: Draft, r: Request, signal: AbortSignal) {
  const s = d.getState(),
    p = s.project,
    t = required(
      p.tracks.find((t) => t.id === r.args.trackId),
      'trackId',
    );
  if (r.name === 'thaw') {
    const original = required(t.frozenSource, 'замороженную копию');
    required(
      p.tracks.find((x) => x.id === original.id),
      'исходную дорожку',
    );
    s.updateTrack(original.id, { muted: original.muted, solo: original.solo });
    s.removeTrack(t.id);
    return { trackId: original.id };
  }
  if (!t.clips.length || t.frozenSource || p.tracks.some((x) => x.frozenSource?.id === t.id) || t.muted)
    throw Error('Выбери активную исходную дорожку со звуком');
  if (t.routing?.sidechainSourceTrackId || p.tracks.some((x) => x.routing?.sidechainSourceTrackId === t.id))
    throw Error('Эта дорожка участвует в сайдчейне');
  const end = Math.max(...t.clips.map((c) => c.startBeat + c.durationBeats));
  if ((end * 60) / p.bpm > 240) throw Error('Заморозка ограничена четырьмя минутами');
  const b = await renderProjectToBuffer(
    { ...p, masterVolume: 1, tracks: [{ ...t, solo: false }] },
    { normalize: 'off', tailSeconds: 1.5 },
  );
  signal.throwIfAborted();
  const id = s.addTrack(t.type, '❄ ' + t.name);
  d.setState((st) => ({
    project: {
      ...st.project,
      tracks: st.project.tracks.map((x) =>
        x.id === id ? { ...x, frozenSource: { id: t.id, muted: t.muted, solo: t.solo }, solo: t.solo } : x,
      ),
    },
  }));
  const result = addSound(d, b, '❄ ' + t.name, id, 0);
  s.updateTrack(t.id, { muted: true, solo: false });
  return { ...result, trackId: id };
}
