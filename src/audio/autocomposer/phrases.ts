import { clamp } from '@shared/defaults';
import type { InstrumentNote as Note } from '@shared/types/instrument';
import { chordAt, degreeToMidi, pc, register, snapToScale } from './theory';
import type { ComposedSong, GenreProfile, SeededRandom } from './types';
type Frame = Pick<ComposedSong, 'chords' | 'resolvedRoot' | 'resolvedScale' | 'sections' | 'config'>;
const timing = [
  [0, 3, 5, 7, 10, 14],
  [0, 2, 6, 9, 12],
  [2, 4, 7, 10, 13],
  [0, 4, 6, 11, 14],
  [0, 3, 6, 8, 11, 14],
  [0, 5, 7, 12],
  [0, 4, 10],
  [0, 7, 12],
  [2, 6, 9, 11, 14],
];
const contours = [
  [0, 1, 2, 0, -3, -1],
  [0, 2, 4, 2, 1, -1],
  [2, 1, 0, 2, -1, 0],
  [0, -2, -1, 2, 1, 4],
  [4, 2, 1, 0, 1, -1],
  [0, 0, 2, 1, 4, 2],
];
// Move whole phrases by octaves. Only fold individual outliers as a last resort.
function phraseRegister(pitches: number[], previous: number, center: number) {
  const best = [-36, -24, -12, 0, 12, 24, 36]
    .map((offset) => ({
      offset,
      cost: pitches.reduce(
        (sum, n) => {
          const x = n + offset;
          return sum + Math.abs(x - center) + 10 * Math.max(0, center - 11 - x, x - center - 11);
        },
        Math.abs(previous - pitches[0] - offset) * 1.5,
      ),
    }))
    .sort((a, b) => a.cost - b.cost)[0].offset;
  return pitches.map((n) => register(n + best, center - 13, center + 13, n + best));
}
export function leadParts(song: Frame, g: GenreProfile, rng: SeededRandom) {
  const { config: c, resolvedScale: mode, resolvedRoot: root } = song;
  const lead: Note[] = [],
    counter: Note[] = [];
  const mem = c.memory ?? 0.7,
    scatter = c.mode === 'experimental' ? 0.22 : c.mode === 'creative' ? 0.1 : 0;
  const slow = ['boom_bap', 'ambient'].includes(g.rhythmFeel) || g.leadRole === 'strings';
  const center = g.leadRole === 'cowbell' ? 73 : g.leadRole === 'bell' ? 72 : 67;
  const rhythm = rng.pick(slow ? timing.slice(5, 9) : timing.slice(0, 6));
  const signature = rng.pick(contours),
    answer = rng.pick(contours.filter((arr) => arr !== signature)),
    motion = rng.pick([1, 1, -1]);
  const patternLength = 2 + Math.round(4 * c.melodyDensity);
  const guide = c.guide ?? [],
    guideBars = Math.ceil(guide.reduce((m, n) => Math.max(m, n.startStep + n.lengthSteps), 0) / 16),
    base = guide[0]?.midi ?? 60;
  if (guide.length) lead.push(...guide.map((n) => ({ ...n })));
  const raw = guide.filter((n, j) => n.startStep < 16 && (!j || n.startStep !== guide[j - 1].startStep)).slice(0, 6);
  let prev = center;
  for (const s of song.sections) {
    if (!s.hasLead || c.noLead || (guide.length && !c.extend)) continue;
    for (let i = 0; i < s.bars; i++) {
      const bar = s.startBar + i;
      if (bar < guideBars) continue;
      const phrase = (guideBars ? bar - guideBars + 2 : i) % 8;
      const call = phrase % 2 === 0,
        cadence = (i === s.bars - 1 && !c.loop) || phrase === 7,
        ch = chordAt(song.chords, bar);
      const isBassDrop = ['wobble', 'growl', 'fm'].includes(g.bassStyle) && ['drop', 'second_drop'].includes(s.type);
      if (isBassDrop && !call) continue;
      const variation = clamp((1 - mem) * 0.72 + c.variation * 0.22 + scatter + (s.isSecondClimax ? 0.13 : 0), 0, 0.92);
      const returning = phrase === 0 || phrase === 4,
        anchored = returning || (call && rng.chance(mem));
      const line = anchored ? signature : call ? rng.pick(contours) : answer;
      const steps = (
        anchored ? rhythm : (!call && phrase === 3) || rng.chance(variation) ? rng.pick(timing) : rhythm
      ).slice(0, patternLength);
      const shape = raw.length && call ? raw.map((n) => n.startStep) : steps;
      const stop = cadence ? (c.loop ? 15 : 12) : phrase === 3 ? 10 : !call && s.hasCounter ? 11 : 16;
      const attacks = shape.filter(
        (v, j) => v < stop && (!isBassDrop || v < 7) && (j < 2 || s.type !== 'verse' || rng.chance(0.7)),
      );
      if (!attacks.length) continue;
      const notes = attacks.map((step, j) => {
        const strong = step === 0 || j === 0,
          ending = j === attacks.length - 1 && !call;
        let n = degreeToMidi(root, mode, ch.degree + line[j % line.length] * motion, 4);
        if (raw.length && call) n = ch.rootMidi + 12 + raw[j % raw.length].midi - base;
        if (!strong && !ending && (!returning || j >= 3) && rng.chance(variation)) n += rng.pick([-2, -1, 2, 3]);
        if (ending) n = cadence ? ch.rootMidi + 12 : rng.pick(ch.notes) + 12;
        else if (strong)
          n = ch.notes.map((v) => register(v, 48, 90, n)).sort((x, y) => Math.abs(n - x) - Math.abs(n - y))[0];
        return snapToScale(n, root, mode);
      });
      const pitches = phraseRegister(notes, prev, center + (s.isSecondClimax ? 3 : 0));
      for (const [j, step] of attacks.entries()) {
        const gap = (attacks[j + 1] ?? stop) - step,
          accent = step === 0 || j === 0;
        const drift = slow && !accent ? Math.min(gap * 0.2, 0.14 * c.humanization) : 0;
        const length = Math.min(gap - drift, (slow ? 5 : g.leadRole === 'cowbell' ? 2.9 : 4) * (accent ? 1 : 0.8));
        lead.push({
          midi: pitches[j],
          startStep: bar * 16 + step + drift,
          lengthSteps: Math.min(gap - drift, Math.max(0.05, length * 0.9)),
          velocity: clamp(
            (accent ? 0.89 : 0.68) * (s.energy * 0.31 + 0.67) * (1 + rng.range(-0.16, 0.16) * c.humanization),
            0.25,
            0.99,
          ),
        });
        prev = pitches[j];
      }
      if (s.hasCounter && !call && !cadence && stop <= 11) {
        const voice = register(rng.pick(ch.notes), 54, 76, center - 7);
        counter.push(
          { midi: voice, startStep: bar * 16 + 12, lengthSteps: 1.55, velocity: 0.41 },
          { midi: register(ch.rootMidi, 54, 76, voice), startStep: bar * 16 + 14.2, lengthSteps: 1.55, velocity: 0.36 },
        );
      }
    }
  }
  return { lead, counter };
}
export function harmonyParts(song: Frame, g: GenreProfile, rng: SeededRandom) {
  const { config: c } = song;
  const pad: Note[] = [],
    chords: Note[] = [],
    arp: Note[] = [];
  const warm = ['lofi_hiphop', 'chillout', 'boom_bap'].includes(g.id),
    club = ['four_on_floor', 'psy', 'garage'].includes(g.rhythmFeel);
  const pick = rng.pick([
    [0, 2, 1, 3],
    [0, 1, 2, 3],
    [2, 0, 1, 0],
  ]);
  for (const sec of song.sections) {
    if (sec.type === 'intro') continue;
    for (let i = 0; i < sec.bars; i++) {
      const bar = sec.startBar + i,
        ch = chordAt(song.chords, bar),
        start = bar * 16;
      const limit = i === sec.bars - 1 && sec.type === 'build_up' ? (c.aggression > 0.72 ? 8 : 12) : 16;
      if (sec.hasChords && g.rhythmFeel !== 'ambient') {
        const grid = warm
          ? i % 2
            ? [0.06, 10.22]
            : [0.11, 7.24]
          : club
            ? [2, 6, 10, 14]
            : g.leadRole === 'cowbell'
              ? i % 2
                ? [10]
                : []
              : i % 2
                ? [0, 7]
                : [0, 10];
        for (const [j, step] of grid.entries())
          if (step < limit - 0.4)
            ch.notes.forEach((m, k) => {
              const at = step + (warm ? 0.12 * c.humanization * k : 0);
              chords.push({
                midi: m,
                startStep: start + at,
                lengthSteps: Math.max(0.1, Math.min(limit - at, club ? 1.54 : warm ? (j ? 2.45 : 5.7) : 3.75)),
                velocity: clamp((j ? 0.4 : 0.58) * (0.68 + 0.32 * sec.energy) * (1 - 0.035 * k), 0.14, 0.86),
              });
            });
      }
      if (sec.hasPad && (bar === ch.bar || !i)) {
        const voices = ch.notes.filter((n, k) => !k || n - ch.notes[0] > 4).slice(0, 3);
        const span = Math.min(ch.bar + ch.durationBars - bar, sec.bars - i);
        for (const midi of voices)
          pad.push({
            midi,
            startStep: start,
            lengthSteps: span * 16 - (i + span === sec.bars && sec.type === 'build_up' ? 8.1 : 0.4),
            velocity: 0.17 + c.atmosphere * 0.18,
          });
      }
      if (sec.hasArp)
        for (let step = 0; step < limit; step += g.defaultBpm > 145 ? 2 : 1) {
          if (step % 8 === 7 || (step % 8 === 6 && i % 2 === 1)) continue;
          const key = ch.notes[pick[step % 4] % ch.notes.length];
          arp.push({
            midi: register(key, 58, 87, key + 12),
            startStep: start + step,
            lengthSteps: 0.87,
            velocity: step % 4 === 0 ? 0.55 : 0.35,
          });
        }
    }
  }
  return { chords, pad, arp };
}
export function collisionCount(lead: Note[], bass: Note[]) {
  const near = new Map(bass.map((n) => [Math.round(n.startStep), n]));
  return lead.filter((n) => {
    const b = near.get(Math.round(n.startStep));
    return b && [1, 11].includes(pc(b.midi - n.midi));
  }).length;
}
