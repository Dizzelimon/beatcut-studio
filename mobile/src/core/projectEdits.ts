import { clamp, createId } from '@shared/defaults';
import type { AudioClip, MediaAsset, Project, Track } from '@shared/types/project';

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

export function minimumClipBeats(bpm: number): number {
  return bpm / 60_000;
}

export type ClipGesture = 'move' | 'trimLeft' | 'trimRight';

export function fitClip(clip: AudioClip, bpm: number): AudioClip {
  const durationBeats = clamp(clip.durationBeats, minimumClipBeats(bpm), MAX_TRACK_BEATS);
  return {
    ...clip,
    startBeat: clamp(clip.startBeat, 0, MAX_TRACK_BEATS - durationBeats),
    durationBeats,
    fadeInBeats: clamp(clip.fadeInBeats, 0, durationBeats),
    fadeOutBeats: clamp(clip.fadeOutBeats, 0, durationBeats),
  };
}

export function resizeClip(
  clip: AudioClip, gesture: ClipGesture, beat: number, bpm: number, asset?: MediaAsset,
): AudioClip {
  const rate = clip.playbackRate * 60 / bpm;
  const end = clip.startBeat + clip.durationBeats;
  const minimum = minimumClipBeats(bpm);

  if (gesture === 'move') {
    return { ...clip, startBeat: clamp(beat, 0, MAX_TRACK_BEATS - clip.durationBeats) };
  }
  if (gesture === 'trimRight') {
    const availableBeats = asset && !clip.loop ? (asset.durationSeconds - clip.offsetSeconds) / rate : Infinity;
    const limit = Math.min(MAX_TRACK_BEATS - clip.startBeat, Math.max(availableBeats, minimum));
    return fitClip({ ...clip, durationBeats: clamp(beat - clip.startBeat, minimum, Math.max(minimum, limit)) }, bpm);
  }

  const leftLimit = Math.max(0, clip.startBeat - clip.offsetSeconds / rate);
  const sourceEnd = asset && !clip.loop
    ? clip.startBeat + (asset.durationSeconds - clip.offsetSeconds) / rate : end;
  const start = clamp(beat, leftLimit, Math.max(leftLimit, Math.min(end, sourceEnd) - minimum));
  const delta = (start - clip.startBeat) * rate;
  const span = (asset?.durationSeconds ?? 0) - clip.offsetSeconds;
  const offsetSeconds = Math.max(0, clip.offsetSeconds + (clip.loop && delta > 0 && span > 0 ? delta % span : delta));
  return fitClip({ ...clip, startBeat: start, durationBeats: end - start, offsetSeconds }, bpm);
}

export function offsetClip(clip: AudioClip, seconds: number, bpm: number, asset?: MediaAsset): AudioClip {
  const rate = clip.playbackRate * 60 / bpm;
  const minimum = minimumClipBeats(bpm);
  const maximum = asset ? Math.max(0, asset.durationSeconds - minimum * rate) : Infinity;
  const offsetSeconds = clamp(seconds, 0, maximum);
  const durationBeats = !clip.loop && asset
    ? Math.min(clip.durationBeats, (asset.durationSeconds - offsetSeconds) / rate) : clip.durationBeats;
  return fitClip({ ...clip, offsetSeconds, durationBeats }, bpm);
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
