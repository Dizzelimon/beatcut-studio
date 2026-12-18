import { clamp, createId } from '@shared/defaults';
import type { InstrumentNote } from '@shared/types/instrument';
import { type ComposedSong, barWidth, type Lock } from './types';
import { snapToScale } from './theory';
import { group, evaluateSong } from './engine';
export const regions = {
  theme: 'Тема',
  intro: 'Начало',
  turn: 'Переход',
  drop: 'Дроп',
  part: 'Секция',
  full: 'Весь трек',
};
export type Region = keyof typeof regions;
export function previewRange(song: ComposedSong, region: Region, id?: string) {
  const w = barWidth(song.config.timeSignature),
    all = song.sections;
  const drop =
    all.find((s) => s.type === 'drop' || s.type === 'climax' || s.type === 'second_drop') ??
    all.reduce((a, b) => (a.energy >= b.energy ? a : b));
  const target =
    region === 'part'
      ? (all.find((s) => s.id === id) ?? all[0])
      : region === 'intro' || region === 'full'
        ? all[0]
        : region === 'theme'
          ? (all.find((s) => s.type !== 'intro' && s.hasLead) ?? drop)
          : drop;
  const start = region === 'turn' ? Math.max(0, target.startBar - 2) : target.startBar;
  const bars =
    region === 'full'
      ? song.totalBars
      : region === 'turn'
        ? 4
        : region === 'part'
          ? target.bars
          : Math.min(target.bars, 8);
  return { startBeat: start * w, endBeat: Math.min(song.totalBars, start + bars) * w, enabled: region !== 'full' };
}
export const actions = {
  down: 'Проредить',
  up: 'Усилить',
  vocal: 'Под голос',
  pause: 'Пауза ½',
  answer: 'Ответ',
  left: '←',
  right: '→',
  duplicate: 'Копия',
  double: '×2',
  half: '÷2',
  remove: 'Удалить',
};
export type Action = keyof typeof actions;
export function addAnswer(notes: InstrumentNote[], from: number, to: number) {
  const pool = notes.filter((n) => n.startStep >= from && n.startStep + n.lengthSteps <= to - 4);
  if (!pool.length || notes.some((n) => n.startStep < to && n.startStep + n.lengthSteps > to - 4)) return notes;
  const call = pool
    .slice(-2)
    .reverse()
    .map((n, i) => ({ midi: n.midi, startStep: to - 4 + i * 2, lengthSteps: 1.75, velocity: n.velocity * 0.68 }));
  return [...notes, ...call].sort((a, b) => a.startStep - b.startStep);
}
export function editSection(song: ComposedSong, id: string, action: Action, locks: Lock[] = []): ComposedSong {
  const i = song.sections.findIndex((s) => s.id === id);
  if (i < 0) return song;
  const sec = song.sections[i],
    w = barWidth(song.config.timeSignature),
    lo = sec.startBar * 16,
    hi = lo + sec.bars * 16;
  const next = { ...song, id: createId('song') };
  if (['down', 'up', 'vocal', 'pause', 'answer'].includes(action)) {
    if ((action === 'vocal' || action === 'answer') && locks.includes('melody'))
      throw Error('Сначала сними замок с мелодии.');
    const within = (t: number) => t >= lo && t < hi;
    const gain = action === 'down' ? 0.79 : action === 'up' ? 1.16 : 1;
    const strength = (v: number) => clamp(v * gain, 0.03, 1);
    let added = false;
    next.midiTracks = song.midiTracks.map((t) => {
      const g = group(t.role);
      if (locks.includes(g)) return t;
      let notes = t.notes.flatMap((n) => {
        if (!within(n.startStep)) return [n];
        if (action === 'vocal' && g === 'melody') return [];
        if (action === 'pause')
          return n.startStep >= hi - 8 ? [] : [{ ...n, lengthSteps: Math.min(n.lengthSteps, hi - 8 - n.startStep) }];
        if (action === 'down' && Math.round(n.startStep) % 4 && n.velocity < 0.83) return [];
        return gain === 1 ? [n] : [{ ...n, velocity: strength(n.velocity) }];
      });
      if (action === 'answer' && (t.role === 'lead' || t.role === 'cowbell')) {
        notes = addAnswer(notes, lo, hi);
        added = notes.length > t.notes.length;
      }
      return { ...t, notes };
    });
    if (action === 'answer' && !added) throw Error('Для ответа нужен свободный конец мелодии. Попробуй другую секцию.');
    if (!locks.includes('drums'))
      next.drumHits = song.drumHits.flatMap((n) => {
        if (!within(n.step)) return [n];
        if ((action === 'down' && n.step % 4 && n.velocity < 0.72) || (action === 'pause' && n.step >= hi - 8))
          return [];
        return gain === 1 ? [n] : [{ ...n, velocity: strength(n.velocity) }];
      });
    if (!locks.includes('transitions') && action === 'pause') {
      const cut = ((hi - 8) * w) / 16;
      next.transitions = song.transitions.flatMap((e) =>
        e.beat >= (hi * w) / 16
          ? [e]
          : e.beat >= cut
            ? []
            : [{ ...e, durationBeats: Math.min(e.durationBeats, cut - e.beat) }],
      );
    }
    next.sections = song.sections.map((s) =>
      s !== sec ? s : { ...s, energy: clamp(s.energy * gain, 0.1, 1), hasLead: action === 'vocal' ? false : s.hasLead },
    );
  } else {
    if (locks.length) throw Error('Для изменения длины или порядка сними замки с партий.');
    const order = song.sections.slice();
    if (action === 'left' || action === 'right') {
      const j = i + (action === 'left' ? -1 : 1);
      if (!order[j]) return song;
      [order[i], order[j]] = [order[j], order[i]];
    }
    if (action === 'remove') order.splice(i, 1);
    if (action === 'duplicate') order.splice(i + 1, 0, { ...sec, id: createId('section') });
    if (action === 'half') order[i] = { ...sec, bars: Math.max(1, Math.floor(sec.bars / 2)) };
    if (action === 'double') order[i] = { ...sec, bars: sec.bars * 2 };
    let cursor = 0;
    const slices: { a: number; b: number; d: number }[] = [];
    next.sections = order.map((s) => {
      const startBar = cursor;
      const span = action === 'double' && s.id === id ? sec.bars : s.bars;
      for (let j = 0; j < s.bars; j += span) {
        slices.push({ a: s.startBar, b: s.startBar + span, d: cursor - s.startBar });
        cursor += span;
      }
      return { ...s, startBar };
    });
    if (cursor < 4 || cursor > 256) throw Error('Трек должен занимать от 4 до 256 тактов.');
    next.totalBars = cursor;
    next.totalBeats = cursor * w;
    next.durationSeconds = (cursor * w * 60) / song.resolvedBpm;
    next.config = { ...song.config, targetBars: cursor };
    next.chords = slices.flatMap(({ a, b, d }) =>
      song.chords
        .filter((e) => e.bar < b && e.bar + e.durationBars > a)
        .map((e) => ({
          ...e,
          bar: Math.max(a, e.bar) + d,
          durationBars: Math.min(b, e.bar + e.durationBars) - Math.max(a, e.bar),
        })),
    );
    next.drumHits = slices.flatMap(({ a, b, d }) =>
      song.drumHits.filter((h) => h.step >= a * 16 && h.step < b * 16).map((h) => ({ ...h, step: h.step + d * 16 })),
    );
    next.transitions = slices.flatMap(({ a, b, d }) =>
      song.transitions
        .filter((e) => e.beat >= a * w && e.beat < b * w)
        .map((e) => ({ ...e, beat: e.beat + d * w, durationBeats: Math.min(e.durationBeats, b * w - e.beat) })),
    );
    next.midiTracks = song.midiTracks.map((t) => ({
      ...t,
      notes: slices.flatMap(({ a, b, d }) =>
        t.notes
          .filter((n) => n.startStep >= a * 16 && n.startStep < b * 16)
          .map((n) => ({
            ...n,
            startStep: n.startStep + d * 16,
            lengthSteps: Math.min(n.lengthSteps, b * 16 - n.startStep),
          })),
      ),
      automation: t.automation?.map((l) => ({
        ...l,
        points: slices.flatMap(({ a, b, d }) =>
          l.points.filter((p) => p.beat >= a * w && p.beat <= b * w).map((p) => ({ ...p, beat: p.beat + d * w })),
        ),
      })),
    }));
  }
  next.evaluation = evaluateSong(next);
  return next;
}
export function borrowBass(song: ComposedSong, source: ComposedSong) {
  if (
    song.totalBars !== source.totalBars ||
    song.resolvedRoot !== source.resolvedRoot ||
    song.resolvedScale !== source.resolvedScale
  )
    throw Error('Для переноса нужны одинаковая длина и тональность.');
  const tracks = source.midiTracks.filter((t) => group(t.role) === 'bass');
  if (!tracks.length) throw Error('В этом варианте нет баса.');
  const next = {
    ...song,
    id: createId('song'),
    midiTracks: [
      ...song.midiTracks.filter((t) => group(t.role) !== 'bass'),
      ...tracks.map((t) => ({
        ...t,
        notes: t.notes.map((n) => {
          const at = (s: ComposedSong) =>
            s.chords.find((c) => c.bar <= n.startStep / 16 && c.bar + c.durationBars > n.startStep / 16);
          const diff = (at(song)?.bassMidi ?? n.midi) - (at(source)?.bassMidi ?? n.midi),
            shift = ((diff + 126) % 12) - 6;
          const adjust = (pitch: number) => snapToScale(pitch + shift, song.resolvedRoot, song.resolvedScale);
          return { ...n, midi: adjust(n.midi), slideTo: n.slideTo === undefined ? undefined : adjust(n.slideTo) };
        }),
      })),
    ],
  };
  next.evaluation = evaluateSong(next);
  return next;
}
