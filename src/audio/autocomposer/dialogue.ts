import { clamp } from '@shared/defaults';
import type { InstrumentNote } from '@shared/types/instrument';
import { chordAt, register, snapToScale } from './theory';
import { SeededRandom, type ComposedSong, type GenreProfile, type ComposedMidiTrack } from './types';
const endOf = (n: InstrumentNote) => n.startStep + n.lengthSteps;
function bins(notes: InstrumentNote[]) {
  const map = new Map<number, InstrumentNote[]>();
  for (const note of notes) {
    const k = Math.floor(note.startStep / 16);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(note);
  }
  return map;
}

// Reply only after the actual performed phrase, including its legato and any imported sustains.
export function dialogue(song: ComposedSong, lead: InstrumentNote[], g: GenreProfile, rng: SeededRandom) {
  const intensity = song.config.dialogue ?? 0.62;
  if (!intensity || !lead.length || song.config.noLead) return [];
  const byBar = bins(lead),
    out: InstrumentNote[] = [];
  const support = ['ambient', 'halftime'].includes(g.rhythmFeel) ? 0.56 : 1;
  for (const sec of song.sections) {
    if (!sec.hasLead || sec.type === 'intro') continue;
    for (let i = 1; i < sec.bars; i += 2) {
      const bar = sec.startBar + i,
        end = (bar + 1) * 16;
      const notes = [...(byBar.get(bar - 1) ?? []), ...(byBar.get(bar) ?? [])];
      if (!notes.length || !rng.chance(Math.min(1, intensity * (sec.hasCounter ? 1.55 : 1) * support))) continue;
      const free = Math.max(...notes.map(endOf), end - 6) + 0.25;
      const from = Math.ceil(free * 2) / 2;
      if (end - from < 1.6) continue;
      const last = notes.at(-1)!;
      const distance = last.midi - (notes.at(-2)?.midi ?? last.midi);
      const chord = chordAt(song.chords, bar);
      const target = register(last.midi, 56, 78, g.leadRole === 'cowbell' ? 61 : 69);
      const landing =
        chord.notes
          .map((x) => register(x, 53, 79, target))
          .sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0] ?? target;
      const finish = snapToScale(landing, song.resolvedRoot, song.resolvedScale);
      const count = end - from >= 3.3 ? 2 : 1;
      const stride = (end - from - 0.35) / count;
      const start = snapToScale(
        clamp(finish + Math.sign(distance || 1) * clamp(Math.abs(distance), 2, 5), 50, 84),
        song.resolvedRoot,
        song.resolvedScale,
      );
      for (let j = 0; j < count; j++) {
        const midi = j === count - 1 ? finish : start;
        out.push({
          midi,
          startStep: from + stride * j,
          lengthSteps: stride * (g.leadRole === 'cowbell' ? 0.54 : 0.81),
          velocity: clamp(last.velocity * (j ? 0.59 : 0.73), 0.22, 0.7),
        });
      }
    }
  }
  return out.filter((n) => !lead.some((l) => l.startStep < endOf(n) && endOf(l) > n.startStep));
}

// The same seed gives the same break points when regenerating only one part.
// All time values here are subdivisions of a bar, including in non-4/4 meters.
export function phrasing(song: ComposedSong, g: GenreProfile) {
  const { config: c } = song;
  const rng = new SeededRandom(c.seed + ':phrasing');
  const gap = c.breath ?? 0.62;
  const breaks: { from: number; to: number }[] = [];
  if (!c.loop && gap > 0)
    for (const [i, s] of song.sections.entries()) {
      if (!i || !['drop', 'second_drop', 'climax'].includes(s.type) || song.sections[i - 1].type === 'intro')
        continue;
      const width = ['four_on_floor', 'psy'].includes(g.rhythmFeel) ? 2 : g.rhythmFeel === 'halftime' ? 6 : 4;
      const length = Math.min(8, Math.max(1, Math.round((width + rng.pick([0, 0, 2])) * gap * 1.35)));
      breaks.push({ from: s.startBar * 16 - length, to: s.startBar * 16 });
    }
  const density = c.followForm ? c.reference?.density : undefined;
  const weight = c.densityWeight ?? 0.65;
  const level = (step: number) =>
    density?.length
      ? (density[Math.min(density.length - 1, Math.floor((step * density.length) / (16 * song.totalBars)))] ?? 1)
      : 1;
  const cut = (s: number) => breaks.some((b) => s >= b.from && s < b.to);
  function drums(hits: ComposedSong['drumHits']) {
    if (c.sourceBeat) return hits;
    const die = rng.fork('percussion');
    return hits.filter((h) => {
      if (cut(h.step)) return false;
      if (['kick', 'snare', 'clap'].includes(h.role) || h.step % 4 === 0) return true;
      return !density || !die.chance(0.69 * (1 - level(h.step)) * weight);
    });
  }
  function notes(role: ComposedMidiTrack['role'], input: InstrumentNote[]) {
    const melodic = role === 'lead' || role === 'cowbell';
    const soft = ['pad', 'fx_synth'].includes(role);
    const die = rng.fork(role);
    // Source material is immutable, including when a guide extends over a transition.
    const protectedUntil = melodic && c.guide?.length ? c.guide.reduce((m, n) => Math.max(m, endOf(n)), 0) : 0;
    return input
      .filter((n) => {
        if (n.startStep < protectedUntil) return true;
        if (!soft && cut(n.startStep)) return false;
        return (
          !density || !['arp', 'counter'].includes(role) || !die.chance(0.74 * (1 - level(n.startStep)) * weight)
        );
      })
      .map((n) => {
        if (n.startStep < protectedUntil) return n;
        const note = { ...n };
        const nextGap = breaks.find((gap) => n.startStep < gap.from && endOf(n) > gap.from);
        if (nextGap && !soft) note.lengthSteps = nextGap.from - n.startStep;
        if (soft && cut(n.startStep)) note.velocity *= 0.44;
        const bar = Math.floor(n.startStep / 16);
        if (melodic || role === 'arp') {
          const accent = [1.05, 0.94, 1.02, 0.87][bar % 4],
            amount = c.humanization;
          if (bar % 4 === 3 && n.startStep % 16 >= 8 && note.lengthSteps > 0.3)
            note.lengthSteps *= 1 - amount * 0.27;
          note.velocity = clamp(note.velocity * (1 + (accent - 1) * amount), 0.06, 1);
        }
        return note;
      });
  }
  return { drums, notes };
}

export function motifStats(lead: InstrumentNote[]) {
  const forms = new Map<string, number>(),
    phrases = bins(lead);
  let runs = 0,
    streak = 0,
    prev = '',
    last = -2,
    overlap = 0;
  for (const [bar, notes] of phrases) {
    const key = notes.map((n) => Math.round(n.startStep % 16) + ':' + (n.midi - notes[0].midi)).join(',');
    streak = bar === last + 1 && key === prev ? streak + 1 : 1;
    if (streak > 2) runs++;
    for (let i = 1; i < notes.length; i++) if (endOf(notes[i - 1]) - notes[i].startStep > 0.2) overlap++;
    forms.set(key, (forms.get(key) ?? 0) + 1);
    prev = key;
    last = bar;
  }
  return { runs, overlap, bars: phrases.size, echoes: [...forms.values()].filter((n) => n > 1).length };
}
