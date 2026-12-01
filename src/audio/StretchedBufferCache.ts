import { clamp } from '@shared/defaults';
import type { AudioClip, Project } from '@shared/types/project';
import { AudioEngine } from './AudioEngine';
import { stretchAudioBufferAsync } from './dsp/pitchWorkerClient';
import { proStretchAndPitchBuffer } from './dsp/ProTimeStretch';

const MAX_CACHE_ENTRIES = 40;
const cache = new Map<string, AudioBuffer>();
const inflight = new Map<string, Promise<AudioBuffer>>();
const listeners = new Set<() => void>();

export function clipNeedsStretch(clip: AudioClip): boolean {
  const rate = clamp(clip.playbackRate || 1, 0.25, 4);
  const pitch = clamp(clip.pitchSemitones || 0, -24, 24);
  if (!clip.preservePitch) return false;
  return Math.abs(pitch) > 0.05 || Math.abs(rate - 1) > 0.01;
}

export function stretchCacheKey(clip: AudioClip): string {
  const rate = clamp(clip.playbackRate || 1, 0.25, 4).toFixed(3);
  const pitch = clamp(clip.pitchSemitones || 0, -24, 24).toFixed(2);
  return `${clip.assetId}:${rate}:${pitch}:${clip.formantPreserve ? "f1" : "f0"}`;
}

export function getStretchedClipBuffer(clip: AudioClip): AudioBuffer | undefined {
  if (!clipNeedsStretch(clip)) return undefined;
  return cache.get(stretchCacheKey(clip));
}

export function onStretchReady(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setCached(key: string, buffer: AudioBuffer): void {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, buffer);
}

export function requestStretchedClipBuffer(clip: AudioClip): Promise<AudioBuffer | undefined> {
  if (!clipNeedsStretch(clip)) return Promise.resolve(undefined);
  const key = stretchCacheKey(clip);
  const existing = cache.get(key);
  if (existing) return Promise.resolve(existing);

  const running = inflight.get(key);
  if (running) return running;

  const source = AudioEngine.instance.getBuffer(clip.assetId);
  if (!source) return Promise.resolve(undefined);

  const rate = clamp(clip.playbackRate || 1, 0.25, 4);
  const pitch = clamp(clip.pitchSemitones || 0, -24, 24);
  const task = (clip.formantPreserve ? proStretchAndPitchBuffer(source, 1 / rate, pitch, true) : stretchAudioBufferAsync(source, rate, pitch, true))
    .then((rendered) => {
      setCached(key, rendered);
      for (const listener of listeners) listener();
      return rendered;
    })
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, task);
  return task;
}

export async function prepareStretchedProjectBuffers(project: Project): Promise<void> {
  const tasks: Promise<unknown>[] = [];
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      if (clipNeedsStretch(clip)) {
        tasks.push(requestStretchedClipBuffer(clip));
      }
    }
  }
  if (tasks.length > 0) await Promise.all(tasks);
}

export function clearStretchedCacheForAssets(keepAssetIds?: Set<string>): void {
  if (!keepAssetIds) {
    cache.clear();
    return;
  }
  for (const key of cache.keys()) {
    const assetId = key.split(':')[0];
    if (!keepAssetIds.has(assetId)) cache.delete(key);
  }
}
