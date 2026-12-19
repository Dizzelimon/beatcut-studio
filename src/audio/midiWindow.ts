import { clamp } from '@shared/defaults';
import type { AudioClip } from '@shared/types/project';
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
        previous: previous === undefined ? undefined : clamp(previous + shift, 0, 127),
      };
    }
  }
}
