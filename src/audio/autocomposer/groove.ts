import { clamp } from '@shared/defaults';
import type { InstrumentNote } from '@shared/types/instrument';
import { chordAt, pc, register, snapToScale } from './theory';
import type { BeatPattern } from '@shared/types/project';
import type {
  ComposedSong,
  CompositionSection,
  CompositionConfig,
  GenreProfile,
  DrumHit,
  DrumRole,
  MoodEffect,
  SeededRandom,
} from './types';
const fours = [0, 4, 8, 12];
const kickGrids: Record<GenreProfile['rhythmFeel'], number[][]> = {
  halftime: [
    [0, 6, 11],
    [0, 3, 7, 10, 14],
    [0, 7, 14],
    [0, 5, 10, 13],
  ],
  four_on_floor: [fours, [...fours, 14]],
  psy: [fours],
  trap: [
    [0, 6, 10],
    [0, 3, 7, 13],
    [0, 7, 10, 14],
    [0, 5, 11],
  ],
  drill: [
    [0, 7, 10],
    [0, 3, 10, 14],
    [0, 6, 11],
    [0, 6, 9, 13],
  ],
  phonk: [
    [0, 6, 10],
    [0, 4, 7, 12],
    [0, 3, 8, 14],
    [0, 7, 10, 13],
  ],
  breakbeat: [
    [0, 10],
    [0, 6, 10],
    [0, 7, 10, 14],
    [0, 8, 11],
  ],
  boom_bap: [
    [0, 6, 9],
    [0, 7, 10],
    [0, 3, 10, 14],
    [0, 6, 10],
  ],
  garage: [
    [0, 10],
    [0, 7, 10, 14],
    [0, 3, 10],
  ],
  ambient: [[0], [0, 10], [0], [0, 8]],
};
export function laneRole(kind: BeatPattern['lanes'][number]['kind'], i: number): DrumRole {
  const fallback: DrumRole[] = ['kick', 'snare', 'hat_closed', 'clap', 'perc', 'ride', 'hat_open', 'crash'];
  return kind === 'hihat' ? 'hat_closed' : (kind ?? fallback[i % fallback.length]);
}
function copyBeat(p: BeatPattern, bars: number): DrumHit[] {
  const hits: DrumHit[] = [];
  p.lanes.forEach((lane, i) => {
    if (lane.muted || lane.gain <= 0) return;
    const role = laneRole(lane.kind, i);
    for (let step = 0; step < bars * 16; step++) {
      const n = lane.steps[step % p.stepCount];
      if (n?.active)
        hits.push({
          role,
          step,
          velocity: clamp(n.velocity * lane.gain, 0.01, 1),
          roll: n.roll,
          microShift: step % 2 ? (p.swing ?? 0) * 0.5 : 0,
        });
    }
  });
  return hits.sort((a, b) => a.step - b.step);
}
export function generateDrums(
  sections: CompositionSection[],
  g: GenreProfile,
  mood: MoodEffect,
  c: CompositionConfig,
  rng: SeededRandom,
): DrumHit[] {
  if (c.noDrums) return [];
  if (c.sourceBeat)
    return copyBeat(
      c.sourceBeat,
      sections.reduce((s, t) => s + t.bars, 0),
    );
  const hits: DrumHit[] = [],
    feel = g.rhythmFeel;
  const club = feel === 'psy' || feel === 'four_on_floor' || g.id === 'drift_phonk',
    live = ['boom_bap', 'garage', 'breakbeat'].includes(feel),
    trap = ['trap', 'drill', 'phonk'].includes(feel);
  const family = kickGrids[feel],
    main = rng.pick(family),
    answer = rng.pick(family.length > 1 ? family.filter((p) => p !== main) : family);
  const swing =
      c.followGroove && c.reference ? g.swing + (c.reference.swing - g.swing) * (c.grooveWeight ?? 0.8) : g.swing,
    density = clamp(g.drumDensity + mood.densityDelta * 0.4 + (c.intensity - 0.5) * 0.24, 0.15, 1);
  const human = c.humanization,
    snare = feel === 'halftime' || (!club && trap && g.id !== 'brazilian_phonk') ? [8] : [4, 12],
    lean = live ? 0.18 * human : 0;
  const rhythm = c.followGroove ? c.reference?.rhythm : undefined;
  const picked = rhythm
    ?.map((v, i) => ({ v, i }))
    .filter((x) => x.v > 0.45 && x.i !== 0)
    .sort((a, b) => b.v - a.v)
    .slice(0, 3)
    .map((x) => x.i);
  const odd =
    feel === 'drill'
      ? [0, 3, 6, 8, 11, 14]
      : feel === 'garage'
        ? [2, 6, 7, 10, 14, 15]
        : [0, 2, 4, 6, 8, 10, 12, 14];
  for (const [ix, sec] of sections.entries()) {
    if (!sec.hasDrums) continue;
    for (let bar = 0; bar < sec.bars; bar++) {
      const offset = (sec.startBar + bar) * 16,
        end = bar === sec.bars - 1,
        build = sec.type === 'build_up';
      const limit = end && build ? (c.aggression > 0.72 ? 8 : 12) : 16,
        accent = 0.66 + 0.34 * sec.energy;
      const emit = (role: DrumRole, s: number, v: number, shift = 0, roll?: DrumHit['roll']) => {
        if (s >= limit) return;
        const jitter = role === 'kick' && s % 4 === 0 ? 0 : human * rng.range(-0.055, 0.055);
        hits.push({
          role,
          step: offset + s,
          velocity: clamp(v * accent * (0.91 + c.aggression * 0.14) * (1 + rng.range(-0.1, 0.1) * human), 0.08, 1),
          microShift: Math.max(s === 0 ? 0 : -0.3, shift + jitter),
          roll,
        });
      };
      if (bar === 0 && sec.energy > 0.73 && !c.loop) emit('crash', 0, 0.49);
      let pattern = club ? fours : bar % 4 === 3 ? family[(ix + bar) % family.length] : bar % 2 ? answer : main;
      if (g.id === 'brazilian_phonk') pattern = bar % 2 ? [0, 3, 7, 10, 14] : [0, 3, 6, 10, 13];
      if (g.id === 'jungle' && bar % 2) pattern = [0, 3, 6, 10, 13];
      if (picked?.length && (c.grooveWeight ?? 0.8) > 0) {
        const influence = c.grooveWeight ?? 0.8;
        const random = rng.fork('reference-' + offset);
        pattern = Array.from(
          new Set([
            0,
            ...pattern.filter(() => !random.chance(influence)),
            ...picked.filter(() => random.chance(influence)),
          ]),
        ).sort((a, b) => a - b);
      } else if (!club && c.syncopation < 0.25)
        pattern = [...new Set(pattern.map((n) => Math.min(14, Math.round(n / 2) * 2)))];
      else if (c.syncopation > 0.64 && !pattern.includes(11) && bar % 2) pattern = [...pattern, 11];
      for (const s of pattern) emit('kick', s, s === 0 ? 0.97 : s === 14 ? 0.69 : 0.85);
      if (feel === 'ambient') continue;
      if (build && bar >= sec.bars / 2) {
        for (let s = 0; s < limit; s += end ? 1 : 2)
          emit('snare', s, 0.33 + (0.5 * s) / limit, 0, end && s >= limit - 3 ? 2 : 1);
      } else {
        for (const s of snare) {
          emit('snare', s, 0.91, lean);
          if (club || (sec.energy > 0.74 && bar % 2)) emit('clap', s, club ? 0.52 : 0.39, lean + 0.035);
        }
        if (live || g.id === 'memphis_phonk')
          for (const s of g.id === 'jungle' ? [3, 6, 7, 9, 11, 15] : [7, 9, 15])
            if (rng.chance(density * 0.63)) emit('snare', s, rng.range(0.18, 0.37), lean);
      }
      for (const s of odd) {
        if (sec.energy < 0.6 && s % 4 === 2 && rng.chance(0.22)) continue;
        const open =
          s % 4 === 2 &&
          (club ? s === 6 || (s === 14 && bar % 2 === 1) : s === 14 && bar % 2 === 0 && rng.chance(0.5));
        const roll = trap && !open && (s === 14 || s === 6) && rng.chance(density * 0.28);
        emit(
          open ? 'hat_open' : 'hat_closed',
          s,
          (s % 4 === 0) !== club ? 0.57 : 0.36,
          s % 4 === 2 ? swing * 0.77 : 0,
          roll ? rng.pick([2, 3]) : 1,
        );
      }
      if (sec.energy > 0.56 && rng.chance(density * 0.9)) emit('perc', bar % 2 ? 11 : 3, 0.38, swing * 0.38);
      if (bar % 4 === 3 && c.transitionIntensity > 0.15 && !build) {
        const last = limit - 1;
        if (!odd.includes(last - 2)) emit('hat_closed', last - 2, 0.35, swing * 0.3);
        emit(g.id === 'jungle' ? 'snare' : 'perc', last, 0.52, 0, rng.chance(c.complexity * 0.46) ? 2 : 1);
      }
      if (['hard_techno', 'neurofunk', 'jungle'].includes(g.id) && sec.isSecondClimax)
        for (const step of [2, 10]) emit('ride', step, 0.37);
    }
  }
  return hits.sort((a, b) => a.step - b.step);
}
export function bassParts(
  song: ComposedSong,
  g: GenreProfile,
  rng: SeededRandom,
  lead = song.midiTracks.find((t) => t.role === 'lead' || t.role === 'cowbell')?.notes ?? [],
) {
  const attacks = new Map<number, number[]>();
  for (const n of lead) {
    const index = Math.round(n.startStep);
    const list = attacks.get(index) ?? [];
    list.push(n.midi);
    attacks.set(index, list);
  }
  const bass: InstrumentNote[] = [],
    response: InstrumentNote[] = [],
    kicks = new Map<number, number[]>();
  for (const h of song.drumHits)
    if (h.role === 'kick') {
      const bar = Math.floor(h.step / 16);
      kicks.set(bar, [...(kicks.get(bar) ?? []), h.step % 16]);
    }
  const c = song.config,
    dual = ['wobble', 'growl', 'fm'].includes(g.bassStyle) || g.id === 'neurofunk',
    slide = ['808', 'distorted'].includes(g.bassStyle),
    club = ['four_on_floor', 'psy'].includes(g.rhythmFeel);
  for (const s of song.sections)
    if (s.hasBass && !c.noBass) {
      for (let i = 0; i < s.bars; i++) {
        const bar = s.startBar + i,
          ch = chordAt(song.chords, bar),
          kick = kicks.get(bar) ?? [],
          root = ch.bassMidi;
        const stop = s.type === 'build_up' && i === s.bars - 1 ? (c.aggression > 0.72 ? 8 : 12) : 16;
        let grid: number[];
        if (dual) grid = i % 2 ? [0, 3, 6, 10, 13] : s.isSecondClimax ? [0, 2, 5, 9, 11, 14] : [0, 4, 6, 10, 12];
        else if (g.rhythmFeel === 'psy') grid = [1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15];
        else if (club)
          grid = g.bassStyle === 'acid' ? [1, 2, 5, 6, 9, 10, 13, 14] : i % 2 ? [2, 6, 10, 14] : [2, 6, 10];
        else if (g.rhythmFeel === 'ambient') grid = [0];
        else if (g.id === 'drift_phonk') grid = i % 2 ? [0, 7, 10, 14] : [0, 6, 10];
        else grid = kick.length ? [...new Set(kick)] : [0, 6, 10];
        if (c.sourceBeat && kick.length) grid = [...new Set(kick)];
        grid = grid.filter((n) => n < stop).sort((a, b) => a - b);
        for (const [j, step] of grid.entries()) {
          const last = j === grid.length - 1,
            answer = dual && ((i % 2 === 1 && j % 2 === 1) || (s.isSecondClimax && j === 2));
          const gap = (grid[j + 1] ?? stop) - step,
            pickup = last && i % 2 === 1 && (bar + 1 < song.totalBars || c.loop);
          let midi = pickup && rng.chance(0.6) ? chordAt(song.chords, (bar + 1) % song.totalBars).bassMidi : root;
          if (j > 0 && rng.chance(dual ? 0.42 : 0.19 + c.complexity * 0.14))
            midi = register(rng.pick(ch.notes), 32, 52, root + 4);
          const together = attacks.get(bar * 16 + step);
          if (together && c.dissonance < 0.76) {
            const safe = (pitch: number) => together.every((n) => ![1, 11].includes(pc(n - pitch)));
            if (!safe(midi))
              midi =
                [root, ...ch.notes.map((n) => register(n, 32, 49, root))]
                  .filter(safe)
                  .sort((a, b) => Math.abs(a - midi) - Math.abs(b - midi))[0] ?? midi;
          }
          const lengthSteps = Math.max(
            0.5,
            Math.min(gap * (club ? 0.72 : dual ? 0.78 : 0.87), dual ? 3.5 : slide ? 8 : 12),
          );
          const n: InstrumentNote = {
            midi,
            startStep: bar * 16 + step,
            lengthSteps,
            velocity: clamp((step === 0 ? 0.94 : 0.8) * (0.65 + s.energy * 0.34), 0.35, 0.96),
          };
          if (slide && last && i % 2 === 1 && lengthSteps >= 1.15 && rng.chance(0.42 + c.aggression * 0.42)) {
            n.slideTo = snapToScale(midi + (i % 4 === 3 ? -5 : 12), song.resolvedRoot, song.resolvedScale);
            n.slideMs = rng.int(65, 154);
          }
          (answer ? response : bass).push(n);
        }
      }
    }
  return { bass, bass_response: response };
}
