import type { InstrumentNote as Note } from '@shared/types/instrument';
import { chordAt, pc, register, snapToScale } from './theory';
import type { ComposedSong } from './types';

const end = (n: Note) => n.startStep + n.lengthSteps;

/** Pick an octave for each bar as a unit, preserving the intervals within the motif.
 * Looking ahead avoids solving a large jump by moving it to the next bar. */
export function connectPhrases(notes: Note[], loopSteps?: number): Note[] {
  const bars: Note[][] = [];
  for (const note of notes) {
    const row = bars.at(-1);
    if (!row || Math.floor(note.startStep / 16) !== Math.floor(row[0].startStep / 16)) bars.push([note]);
    else row.push(note);
  }
  if (bars.length < 2) return notes;
  const choices = bars.map(row => [0, -12, 12].filter(d =>
    !d || row.every(n => n.midi + d >= 52 && n.midi + d <= 87)));
  function link(i: number, prev: number, next: number) {
    const a = bars[(i || bars.length) - 1].at(-1)!;
    const b = bars[i][0];
    const gap = b.startStep + (i ? 0 : loopSteps!) - end(a);
    if (gap >= 12) return 0; // A rest gives the next phrase room to change register.
    const extra = Math.max(0, Math.abs(b.midi + next - a.midi - prev) - 7);
    return extra * extra * (gap > 5 ? 0.4 : 1);
  }
  let best = Infinity, shifts: number[] = [];
  for (const start of choices[0]) {
    const back: number[][] = [];
    let costs = choices[0].map(d => d === start ? (d ? 6 : 0) : Infinity);
    for (let i = 1; i < bars.length; i++) {
      back[i] = [];
      costs = choices[i].map((shift, j) => {
        const options = costs.map((cost, k) => cost + link(i, choices[i - 1][k], shift));
        const min = Math.min(...options);
        back[i][j] = options.indexOf(min);
        return min + (shift ? 6 : 0);
      });
    }
    const last = bars.length - 1;
    for (const [j, cost] of costs.entries()) {
      const total = cost + (loopSteps ? link(0, choices[last][j], start) : 0);
      if (total >= best) continue;
      best = total;
      shifts = [];
      let index = j;
      for (let i = last; i >= 0; i--) {
        shifts[i] = choices[i][index];
        if (i) index = back[i][index];
      }
    }
  }
  return bars.flatMap((bar, i) => shifts[i] ? bar.map(n => ({ ...n, midi: n.midi + shifts[i] })) : bar);
}

// Index notes by every bar they sound in, including ties across the bar line.
function overlaps(lead: Note[]) {
  const byBar = new Map<number, Note[]>();
  for (const n of lead) {
    for (let bar = Math.floor(n.startStep / 16); bar * 16 < end(n); bar++) {
      const row = byBar.get(bar) ?? [];
      row.push(n);
      byBar.set(bar, row);
    }
  }
  return (bass: Note) => {
    const voices: { midi: number; weight: number }[] = [];
    for (let bar = Math.floor(bass.startStep / 16); bar * 16 < end(bass); bar++) {
      for (const n of byBar.get(bar) ?? []) {
        const from = Math.max(bass.startStep, n.startStep);
        if (Math.floor(from / 16) !== bar) continue;
        const span = Math.min(end(bass), end(n)) - from;
        const attack = Math.abs(n.startStep - bass.startStep) < 0.25;
        if (span > 0 && (attack || span >= 0.75))
          voices.push({ midi: n.midi, weight: (span + (attack ? 1 : 0)) * n.velocity });
      }
    }
    return (pitch: number) => voices.reduce((sum, v) =>
      sum + ([1, 11].includes(pc(v.midi - pitch)) ? v.weight : 0), 0);
  };
}

export function collisionCount(lead: Note[], bass: Note[]) {
  const cost = overlaps(lead);
  return bass.filter(n => cost(n)(n.midi) > 0).length;
}

/** Only revoice newly generated bass notes. Keep intentional tension and short passing tones. */
export function fitBass(song: ComposedSong, selected: (step: number) => boolean) {
  const { config, resolvedRoot, resolvedScale } = song;
  if (config.dissonance >= 0.76) return;
  const lead = song.midiTracks.find(t => t.role === 'lead' || t.role === 'cowbell');
  if (!lead?.notes.length) return;
  const cost = overlaps(lead.notes);
  for (const t of song.midiTracks) {
    if (t.role !== 'bass' && t.role !== 'bass_response') continue;
    t.notes = t.notes.map(n => {
      if (!selected(n.startStep)) return n;
      const weight = cost(n);
      let best = weight(n.midi), midi = n.midi;
      if (!best) return n;
      const ch = chordAt(song.chords, Math.floor(n.startStep / 16));
      for (const alt of [ch.bassMidi, ...ch.notes.map(x => register(x, 32, 52, n.midi))]) {
        const penalty = weight(alt) + 0.025 * Math.abs(alt - n.midi);
        if (penalty < best) {
          best = penalty;
          midi = alt;
        }
      }
      if (midi === n.midi) return n;
      const result = { ...n, midi };
      if (n.slideTo !== undefined)
        result.slideTo = snapToScale(n.slideTo + midi - n.midi, resolvedRoot, resolvedScale);
      return result;
    });
  }
}
