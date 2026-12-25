import { createId } from '@shared/defaults';
import { transitionKey } from '@shared/sound/composer/engine';
import type { InstrumentNote } from '@shared/types/instrument';
import { evaluateSong, group, type SoundOverrides } from './engine';
import { chordAt, snapToScale } from './theory';
import { barWidth, type ComposedSong, type CompositionSection, type Lock } from './types';

export interface Take {
  song: ComposedSong;
  files: SoundOverrides;
  locks: Lock[];
}

// Section IDs contain their position, which can differ between A, B and C.
export function matchingSection(song: ComposedSong, source: ComposedSong, section: CompositionSection) {
  const sameType = (s: CompositionSection) => s.type === section.type;
  const occurrence = song.sections.filter(sameType).indexOf(section);
  return source.sections.filter(sameType)[occurrence];
}

export function hasPart(song: ComposedSong, part: Lock, start = 0, end = song.totalBars) {
  const inside = (bar: number) => bar >= start && bar < end;
  if (part === 'drums') return song.drumHits.some((h) => inside(h.step / 16));
  if (part === 'transitions')
    return song.transitions.some((e) => inside(e.beat / barWidth(song.config.timeSignature)));
  return song.midiTracks.some((t) => group(t.role) === part && t.notes.some((n) => inside(n.startStep / 16)));
}

export function borrowProblem(target: Take, donor: Take, part: Lock, section?: CompositionSection) {
  const { song } = target, source = donor.song;
  if (target.locks.includes(part)) return 'Сначала сними замок с партии.';
  if (song.config.timeSignature.join('/') !== source.config.timeSignature.join('/'))
    return 'У вариантов разный музыкальный размер.';
  if (part !== 'drums' && part !== 'transitions' &&
      (song.resolvedRoot !== source.resolvedRoot || song.resolvedScale !== source.resolvedScale))
    return 'Для переноса нужна одинаковая тональность.';
  if (!section && song.totalBars !== source.totalBars)
    return 'У треков разная длина. Выбери одну секцию.';
  const from = section && matchingSection(song, source, section);
  if (section && !from) return 'В этом варианте нет соответствующей секции.';
  const end = from && section ? from.startBar + Math.min(from.bars, section.bars) : source.totalBars;
  if (!hasPart(source, part, from?.startBar, end)) return 'В этом фрагменте нет такой партии.';
}

function fitBass(note: InstrumentNote, song: ComposedSong, source: ComposedSong, startStep: number) {
  const diff = chordAt(song.chords, startStep / 16).bassMidi - chordAt(source.chords, note.startStep / 16).bassMidi;
  const shift = ((diff + 126) % 12) - 6;
  const adjust = (pitch: number) => snapToScale(pitch + shift, song.resolvedRoot, song.resolvedScale);
  return { ...note, midi: adjust(note.midi), slideTo: note.slideTo === undefined ? undefined : adjust(note.slideTo) };
}

/** A full transfer takes the sounds too. Section edits keep the destination's shared instruments. */
export function borrowPart(target: Take, donor: Take, part: Lock, section?: CompositionSection): Take {
  const problem = borrowProblem(target, donor, part, section);
  if (problem) throw Error(problem);
  const { song } = target, source = donor.song;
  const from = section && matchingSection(song, source, section);
  const start = section?.startBar ?? 0, end = start + (section?.bars ?? song.totalBars);
  const outside = (bar: number) => bar < start || bar >= end;
  const width = barWidth(song.config.timeSignature);
  const next = { ...song, id: createId('song'), createdAt: Date.now() };
  const files = { ...target.files };
  function copySound(key: string, original = key) {
    const sound = donor.files[original];
    if (sound) files[key] = sound;
    else delete files[key];
  }

  // Repeat a short matching section, or trim a longer one at the destination boundary.
  const ranges = [];
  const span = from?.bars ?? source.totalBars;
  if (span < 1) throw Error('В исходной секции нет тактов.');
  for (let dest = start; dest < end; dest += span) {
    const lo = from?.startBar ?? 0;
    ranges.push({ lo, hi: lo + Math.min(span, end - dest), delta: dest - lo });
  }
  if (part === 'drums') {
    const hits = ranges.flatMap(({ lo, hi, delta }) => source.drumHits
      .filter((h) => h.step >= lo * 16 && h.step < hi * 16)
      .map((h) => ({ ...h, step: h.step + delta * 16 })));
    next.drumHits = [...song.drumHits.filter((h) => outside(h.step / 16)), ...hits].sort((a, b) => a.step - b.step);
    if (!section) {
      for (const key of new Set([...Object.keys(files), ...Object.keys(donor.files)]))
        if (key.startsWith('drum:')) copySound(key);
    }
  } else if (part === 'transitions') {
    for (const e of song.transitions) if (!outside(e.beat / width)) delete files[transitionKey(e)];
    const events = ranges.flatMap(({ lo, hi, delta }) => source.transitions
      .filter((e) => e.beat >= lo * width && e.beat < hi * width)
      .map((e) => {
        const moved = { ...e, beat: e.beat + delta * width, durationBeats: Math.min(e.durationBeats, hi * width - e.beat) };
        copySound(transitionKey(moved), transitionKey(e));
        return moved;
      }));
    next.transitions = [...song.transitions.filter((e) => outside(e.beat / width)), ...events].sort((a, b) => a.beat - b.beat);
  } else {
    if (part === 'chords') {
      const slice = (s: ComposedSong, lo: number, hi: number, delta = 0) => s.chords
        .filter((c) => c.bar < hi && c.bar + c.durationBars > lo)
        .map((c) => ({
          ...c, bar: Math.max(lo, c.bar) + delta,
          durationBars: Math.min(hi, c.bar + c.durationBars) - Math.max(lo, c.bar),
        }));
      next.chords = [
        ...slice(song, 0, start),
        ...ranges.flatMap(({ lo, hi, delta }) => slice(source, lo, hi, delta)),
        ...slice(song, end, song.totalBars),
      ];
    }
    const selected = (t: ComposedSong['midiTracks'][number]) => group(t.role) === part;
    const tracks = source.midiTracks.filter(selected);
    next.midiTracks = song.midiTracks.filter((t) => !selected(t));
    for (const t of song.midiTracks.filter(selected)) {
      if (!section) delete files['midi:' + t.role];
      else if (!tracks.some((other) => other.role === t.role))
        next.midiTracks.push({ ...t, notes: t.notes.filter((n) => outside(n.startStep / 16)) });
    }
    for (const t of tracks) {
      const existing = section && song.midiTracks.find((other) => other.role === t.role);
      const notes = ranges.flatMap(({ lo, hi, delta }) => t.notes
        .filter((n) => n.startStep >= lo * 16 && n.startStep < hi * 16)
        .map((n) => {
          const startStep = n.startStep + delta * 16;
          return {
            ...(part === 'bass' ? fitBass(n, song, source, startStep) : n),
            startStep, lengthSteps: Math.min(n.lengthSteps, hi * 16 - n.startStep),
          };
        }));
      if (existing) {
        notes.push(...existing.notes.filter((n) => outside(n.startStep / 16)));
        notes.sort((a, b) => a.startStep - b.startStep);
      } else {
        if (!notes.length) continue;
        copySound('midi:' + t.role);
      }
      const instrument = existing ?? { ...t, automation: section ? [] : t.automation };
      next.midiTracks.push({ ...instrument, notes });
    }
  }
  // Keep the section flags used by regeneration and the theme selector in sync with the new part.
  if (part !== 'transitions') {
    next.sections = song.sections.map((s) => {
      if (outside(s.startBar)) return s;
      const inSection = (step: number) => step >= s.startBar * 16 && step < (s.startBar + s.bars) * 16;
      const has = (role: ComposedSong['midiTracks'][number]['role']) =>
        next.midiTracks.some((t) => t.role === role && t.notes.some((n) => inSection(n.startStep)));
      if (part === 'drums') return { ...s, hasDrums: next.drumHits.some((h) => inSection(h.step)) };
      if (part === 'bass') return { ...s, hasBass: has('bass') || has('bass_response') };
      if (part === 'melody') return { ...s, hasLead: has('lead') || has('cowbell'), hasCounter: has('counter') };
      return { ...s, hasChords: has('chords'), hasPad: has('pad'), hasArp: has('arp') };
    });
  }
  next.evaluation = evaluateSong(next);
  return { ...target, song: next, files };
}
