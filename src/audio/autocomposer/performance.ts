import type { ComposedSong, GenreProfile, SeededRandom, CompositionConfig } from './types';
import type { InstrumentNote } from '@shared/types/instrument';
import { clamp } from '@shared/defaults';
import { chordAt, register, snapToScale } from './theory';
type Style = NonNullable<CompositionConfig['player']>;
export function player(c: CompositionConfig, g: GenreProfile): Style {
  if (c.player && c.player !== 'auto') return c.player;
  switch (g.leadRole) {
    case 'piano':
      return 'keys';
    case 'strings':
      return 'strings';
    case 'brass':
      return 'wind';
    case 'pluck':
      return 'guitar';
    default:
      return 'electronic';
  }
}
// Reprise: bring back the first sung bar, adapt its contour to the current chord and vary the answer.
function reprise(s: ComposedSong, notes: InstrumentNote[]) {
  if (s.config.guide?.length || !notes.length || !s.config.memory) return;
  const start = Math.floor(notes[0].startStep / 16);
  const motif = notes.filter((n) => n.startStep >= start * 16 && n.startStep < (start + 1) * 16);
  if (motif.length < 2) return;
  const source = chordAt(s.chords, start);
  for (const section of s.sections) {
    const bar = section.startBar;
    if (
      !section.hasLead ||
      bar <= start ||
      !['second_drop', 'chorus', 'climax', 'main_theme', 'drop'].includes(section.type)
    )
      continue;
    if (!notes.some((n) => Math.floor(n.startStep / 16) === bar)) continue;
    const target = chordAt(s.chords, bar),
      delta = target.rootMidi - source.rootMidi;
    const replace = motif.slice(0, Math.max(2, Math.round(motif.length * s.config.memory)));
    const cutoff = (replace.at(-1)!.startStep % 16) + replace.at(-1)!.lengthSteps;
    const remain = notes.filter((n) => n.startStep < bar * 16 || n.startStep >= bar * 16 + cutoff);
    for (const [i, n] of replace.entries()) {
      const dest = section.isSecondClimax && i === replace.length - 1 ? target.notes.at(-1)! : n.midi + delta;
      const midi = snapToScale(
        register(dest, 52, 87, n.midi + (section.isSecondClimax ? 6 : 0)),
        s.resolvedRoot,
        s.resolvedScale,
      );
      remain.push({
        ...n,
        midi,
        startStep: bar * 16 + (n.startStep % 16),
        velocity: Math.min(1, n.velocity * (section.isSecondClimax ? 1.09 : 1)),
      });
    }
    notes.splice(0, notes.length, ...remain.sort((a, b) => a.startStep - b.startStep));
  }
}
export function perform(s: ComposedSong, g: GenreProfile, rng: SeededRandom) {
  const style = player(s.config, g),
    amount = s.config.humanization,
    end = s.totalBars * 16;
  for (const track of s.midiTracks) {
    const { notes, role, patch } = track;
    if (role === 'lead' || role === 'cowbell') {
      if (s.config.guide?.length) continue;
      reprise(s, notes);
      if (style === 'wind') {
        patch.attackMs = 25;
        patch.releaseMs = 95;
        patch.noiseLevel = 0.035;
        patch.lfoTarget = 'pitch';
        patch.lfoDepth = 0.08;
        patch.lfoRateHz = 5.1;
        track.notes = notes.filter((n) => n.startStep % 32 < 29.5);
        for (const n of track.notes) n.lengthSteps = Math.min(n.lengthSteps, 30 - (n.startStep % 32));
      }
      if (style === 'strings') {
        patch.attackMs = Math.round((115 * 125) / s.resolvedBpm);
        patch.releaseMs = 235;
        patch.unison = 3;
        notes.forEach((n, i) => {
          const gap = (notes[i + 1]?.startStep ?? end) - n.startStep;
          n.lengthSteps = Math.min(end - n.startStep, Math.max(n.lengthSteps, Math.min(5, gap + 0.08)));
          n.velocity *= 0.76 + 0.2 * Math.sin((Math.PI * (n.startStep % 32)) / 32);
        });
      }
      if (style === 'keys' || style === 'guitar') {
        patch.attackMs = 5;
        patch.decayMs = style === 'guitar' ? 220 : 460;
        patch.sustain = style === 'guitar' ? 0.09 : 0.27;
        patch.releaseMs = 150;
        for (const n of notes) {
          n.velocity = clamp(n.velocity * (n.startStep % 4 < 0.1 ? 1.04 : 0.95), 0.12, 1);
          if (style === 'guitar' && n.startStep % 4 > 1) n.lengthSteps *= 0.73;
        }
      }
    }
    if (role === 'chords' && ['guitar', 'keys'].includes(style)) {
      const groups = new Map<number, InstrumentNote[]>();
      for (const n of notes) {
        const t = Math.floor(n.startStep + 0.1),
          row = groups.get(t) ?? [];
        row.push(n);
        groups.set(t, row);
      }
      for (const [at, row] of groups) {
        const guitar = style === 'guitar';
        const reverse = guitar && at % 4 >= 2;
        row.sort((a, b) => (reverse ? b.midi - a.midi : a.midi - b.midi));
        row.forEach((n, i) => {
          const delay = guitar ? i * (0.085 + 0.08 * amount) : i * amount * 0.042;
          n.startStep = clamp(n.startStep + delay, 0, end - 0.02);
          n.lengthSteps = clamp((n.lengthSteps - delay) * (guitar && reverse ? 0.51 : 1), 0.01, end - n.startStep);
          n.velocity = clamp(
            n.velocity * (1 + amount * rng.range(-0.09, 0.09)) * (guitar ? 1 - i * 0.05 : i === 0 ? 1.06 : 0.93),
            0.08,
            1,
          );
          if (!guitar && i === 0 && n.midi >= 57) n.midi -= 12;
        });
      }
      notes.sort((a, b) => a.startStep - b.startStep);
    }
  }
}
function signature(s: ComposedSong) {
  const set = new Set<string>();
  const line = s.midiTracks.find((t) => t.role === 'lead' || t.role === 'cowbell')?.notes ?? [];
  line
    .slice(0, 64)
    .forEach((n, i) =>
      set.add('n' + Math.round(n.startStep % 16) + '/' + (n.midi - (line[i - 1]?.midi ?? n.midi))),
    );
  s.drumHits
    .filter((h) => h.role === 'kick')
    .slice(0, 50)
    .forEach((h) => set.add('k' + Math.round(h.step % 32)));
  for (const ch of s.chords.slice(0, 16)) set.add('c' + (ch.bar % 4) + '/' + ch.degree);
  return set;
}
export function shortlist(input: ComposedSong[], count = 3) {
  const pool = input.map((s) => ({ s, events: signature(s) })),
    selected: typeof pool = [];
  while (pool.length && selected.length < count) {
    const rank = (one: (typeof pool)[number]) => {
      const match = Math.max(
        0,
        ...selected.map((x) => {
          const shared = [...x.events].filter((v) => one.events.has(v)).length;
          return shared / Math.max(1, x.events.size + one.events.size - shared);
        }),
      );
      return one.s.evaluation.overall - match * 18;
    };
    pool.sort((a, b) => rank(b) - rank(a));
    selected.push(pool.shift()!);
  }
  return selected.map((x) => x.s);
}
