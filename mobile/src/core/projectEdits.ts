import { clamp, createId, MIN_CLIP_BEATS } from '@shared/defaults';
import type { AudioClip, Project, Track } from '@shared/types/project';

export const MAX_TRACK_BEATS = 1024;

export function endBeat(track: Track): number {
  return track.clips.reduce((end, clip) => Math.max(end, clip.startBeat + clip.durationBeats), 0);
}

export function findClip(project: Project, clipId: string) {
  for (const track of project.tracks) {
    const clip = track.clips.find(({ id }) => id === clipId);
    if (clip) return { track, clip };
  }
}

export function fitClip(clip: AudioClip): AudioClip {
  const durationBeats = clamp(clip.durationBeats, MIN_CLIP_BEATS, MAX_TRACK_BEATS);
  return {
    ...clip,
    startBeat: clamp(clip.startBeat, 0, MAX_TRACK_BEATS - durationBeats),
    durationBeats,
    fadeInBeats: clamp(clip.fadeInBeats, 0, durationBeats),
    fadeOutBeats: clamp(clip.fadeOutBeats, 0, durationBeats),
  };
}

export function nextClip(clip: AudioClip, startBeat: number, bpm: number, sourceDuration: number): AudioClip {
  const consumed = (startBeat - clip.startBeat) * 60 / bpm * clip.playbackRate;
  const span = sourceDuration - clip.offsetSeconds;
  const offsetSeconds = clip.offsetSeconds + (clip.loop && span > 0 ? consumed % span : consumed);
  return {
    ...clip,
    id: createId('clp'),
    startBeat,
    durationBeats: clip.startBeat + clip.durationBeats - startBeat,
    offsetSeconds,
    fadeInBeats: Math.max(0, clip.fadeInBeats - (startBeat - clip.startBeat)),
  };
}
