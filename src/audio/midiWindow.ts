import { quadChanges } from './QuadEngine';
import { clamp } from '@shared/defaults';
import type { AudioClip, Track, Project } from '@shared/types/project';
import { performanceNotes, portamentoFrom } from './InstrumentEngine';

// The scheduling window controls note onsets. End and start control audible truncation at transport boundaries.
export function* midiWindow(
  clip: AudioClip,
  bpm: number,
  from: number,
  to: number,
  launch = from,
  end = Infinity,
) {
  const seq = clip.midiData;
  if (!seq || clip.muted || clip.gain <= 0 || !Number.isFinite(bpm) || bpm <= 0) return;
  const rate = clamp(clip.playbackRate || 1, 0.25, 4),
    step = (seq.stepBeats ?? 0.25) / rate;
  const cycle = seq.bars * 16 * step;
  const origin = clip.startBeat - (clip.offsetSeconds * bpm) / (60 * rate);
  const start = Math.max(launch, clip.startBeat),
    stop = Math.min(end, clip.startBeat + clip.durationBeats);
  if (!(cycle >= 0.001) || stop <= from || start >= to || !Number.isFinite(origin)) return;
  const notes = performanceNotes(seq),
    shift = clip.pitchSemitones || 0;
  const first = Math.max(0, Math.floor((Math.max(start, from) - origin) / cycle));
  const last = Math.ceil((Math.min(stop, to) - origin) / cycle);
  for (let rep = first; rep < last; rep++) {
    const at = origin + rep * cycle;
    for (const n of notes) {
      const initial = at + n.startStep * step;
      const beat = Math.max(initial, start);
      if (beat < from - 1e-8 || beat >= to - 1e-8 || beat >= stop - 1e-8) continue;
      const duration = Math.min(stop, initial + n.lengthSteps * step) - beat;
      if (duration < 1e-8) continue;
      const previous = portamentoFrom(notes, n, seq.patch);
      const note = shift
        ? {
            ...n,
            midi: clamp(n.midi + shift, 0, 127),
            slideTo: n.slideTo === undefined ? undefined : clamp(n.slideTo + shift, 0, 127),
          }
        : n;
      yield {
        note,
        beat,
        duration,
        stepSeconds: step*60/bpm,
        changes: quadChanges(n,shift,(beat-initial)/step),
        previous: previous === undefined ? undefined : clamp(previous + shift, 0, 127),
      };
    }
  }
}

// Schedule the same attacks for playback and offline renders. A held note is not a new
// attack at each scheduler window. Audio follows the existing beat-grid convention.
export function triggerBeats(source: Track, bpm: number, from: number, to: number) {
  const events = new Set<number>();
  for (const clip of source.clips) {
    if (clip.muted || clip.gain <= 0) continue;
    if (clip.midiData) {
      // Collapse clock round-off after converting a trim offset from seconds back to beats.
      for (const { beat } of midiWindow(clip, bpm, from, to, clip.startBeat, to))
        events.add(Math.round(beat * 1e9) / 1e9);
    } else {
      const stop = Math.min(to, clip.startBeat + clip.durationBeats);
      for (let b = Math.ceil(Math.max(from, clip.startBeat) - 1e-8); b < stop - 1e-8; b++) events.add(b);
    }
  }
  return [...events].sort((a, b) => a - b);
}

export function audiblePitches(p: Project, from: number, to: number, trackId?: unknown) {
  const solo = p.tracks.some((t) => t.solo);
  return p.tracks
    .filter((t) => (trackId ? t.id === trackId : solo ? t.solo : !t.muted))
    .flatMap((t) =>
      t.clips.flatMap((c) =>
        Array.from(midiWindow(c, p.bpm, from, to, from, to), (n) => ({ beat: n.beat, midi: n.note.midi })),
      ),
    )
    .sort((a, b) => a.beat - b.beat)
    .map((n) => n.midi);
}

export function guideFromClip(c: AudioClip, p: Project) {
  const step = (p.timeSignature[0] * 4) / p.timeSignature[1] / 16;
  if (c.durationBeats > step * 16 * 256) throw Error('Для примера выбери фрагмент до 256 тактов.');
  const end = c.startBeat + c.durationBeats;
  const notes = Array.from(
    midiWindow(c, p.bpm, c.startBeat, end, c.startBeat, end),
    ({ note, beat, duration }) => ({
      midi: note.midi,
      startStep: (beat - c.startBeat) / step,
      lengthSteps: duration / step,
      velocity: note.velocity,
      ...(note.slideTo === undefined ? {} : { slideTo: note.slideTo }),
    }),
  );
  if (!notes.length) throw Error('В выбранном MIDI-клипе нет звучащих нот.');
  return notes.sort((a, b) => a.startStep - b.startStep);
}
