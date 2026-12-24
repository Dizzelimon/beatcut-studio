import {sourceIds} from "../shared/mixer";
import type { Project, Track } from '@shared/types/project';
import { audiblePitches, midiWindow } from '@audio/midiWindow';
import { clamp } from '@shared/defaults';
import { measure, round } from '@audio/dsp/MixAnalysis';
export { measure, spectrum } from '@audio/dsp/MixAnalysis';
import { ExportError, renderProjectToBuffer } from '@audio/WavExporter';
import { listen } from '@audio/autocomposer/listen';
import { soloStem } from '@audio/stems';
import type { Request } from '../shared/playground';
import { required, buffer, type Draft } from './editor';
import { addSound } from './music';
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
  return renderProjectToBuffer(t ? { ...soloStem(p, [t.id]), masterVolume: 1 } : p, {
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
    const gain = clamp(Math.min(-14 - before.lufs, -1.2 - before.truePeakDb), -12, 5) * strength;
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
  if (sourceIds(t.routing).length || p.tracks.some((x) => sourceIds(x.routing).includes(t.id)))
    throw Error('Эта дорожка участвует в сайдчейне');
  const end = Math.max(...t.clips.map((c) => c.startBeat + c.durationBeats));
  if ((end * 60) / p.bpm > 240) throw Error('Заморозка ограничена четырьмя минутами');
  const b = await renderProjectToBuffer(
    { ...p, masterVolume: 1, tracks: [{ ...t, solo: false }] },
    { normalize: 'off', tailSeconds: 1.5 },
  );
  signal.throwIfAborted();
  if(r.name==='render_plugin'){
    const fx=required(t.nativeFX,'VST3 / CLAP');
    const audio=new Float32Array(b.length*2);
    const left=b.getChannelData(0),right=b.getChannelData(1);
    for(let i=0;i<b.length;i++){audio[2*i]=left[i];audio[2*i+1]=right[i];}
    const rendered=required((await window.bcut.studio.plugins({action:'render',fx,bpm:p.bpm,audio})).audio,'Audio');
    signal.throwIfAborted();
    if(rendered.length!==audio.length)throw Error('Incomplete output');
    for(let i=0;i<b.length;i++){left[i]=rendered[2*i];right[i]=rendered[2*i+1];}
  }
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
