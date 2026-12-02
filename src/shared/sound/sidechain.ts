import type { Track } from '@shared/types/project';

const EPSILON = 1e-6;

// Audio clips preserve beat-aligned ducking. MIDI clips trigger on their actual note events.
export function sidechainBeats(source: Track, start: number, end: number): number[] {
  const events = new Set<number>();
  for (const clip of source.clips) {
    const clipEnd = clip.startBeat + clip.durationBeats;
    const stop = Math.min(clipEnd, end);
    const begin = Math.max(clip.startBeat, start);
    if (stop <= begin) continue;
    if (!clip.midiData) {
      for (let beat = Math.ceil(begin - EPSILON); beat < stop - EPSILON; beat++) events.add(beat);
      continue;
    }
    const width = clip.midiData.stepBeats ?? .25;
    const loop = clip.midiData.bars * 16 * width;
    for (let repetition = Math.max(0, Math.floor((begin - clip.startBeat) / loop)); clip.startBeat + repetition * loop < stop; repetition++) {
      const offset = clip.startBeat + repetition * loop;
      for (const note of clip.midiData.notes) {
        const beat = offset + note.startStep * width;
        if (beat >= begin - EPSILON && beat < stop - EPSILON) events.add(beat);
      }
    }
  }
  return [...events].sort((a, b) => a - b);
}
