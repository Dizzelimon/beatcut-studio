import { AudioEngine } from '@audio/AudioEngine';
import { clamp } from '@shared/defaults';
import { clipMinimumBeats, findClipInProject, useProjectStore } from '@store/useProjectStore';
import { toast } from '@store/useUIStore';
import { registerGeneratedBuffer } from './mediaService';

export function reverseClip(clipId: string): void {
  const store = useProjectStore.getState();
  const clip = findClipInProject(store.project, clipId)?.clip;
  if (clip && store.project.assets.some(a => a.id === clip.assetId && a.sourceKind === 'video')) {
    toast.info('Реверс доступен для отдельных звуковых клипов.');
    return;
  }
  const buffer = clip && AudioEngine.instance.getBuffer(clip.assetId);
  if (!clip || !buffer) {
    toast.error('Звук клипа не загружен.');
    return;
  }

  const from = clip.loop ? Math.min(buffer.length - 1, Math.floor(clip.offsetSeconds * buffer.sampleRate)) : 0;
  const reversed = new AudioBuffer({
    length: buffer.length - from, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate,
  });
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const input = buffer.getChannelData(channel);
    const output = reversed.getChannelData(channel);
    for (let index = 0; index < output.length; index++) output[index] = input[input.length - 1 - index];
  }

  const duration = Math.min(buffer.duration - clip.offsetSeconds,
    clip.durationBeats * 60 / store.project.bpm * clip.playbackRate);
  const name = clip.name.endsWith(' · реверс') ? clip.name.slice(0, -9) : `${clip.name} · реверс`;
  store.batchEdits(() => {
    const asset = registerGeneratedBuffer(name, reversed);
    store.replaceClipAsset(clip.id, asset.id, asset.name);
    store.updateClip(clip.id, {
      offsetSeconds: clip.loop ? 0 : Math.max(0, buffer.duration - clip.offsetSeconds - duration),
      fadeInBeats: clip.fadeOutBeats,
      fadeOutBeats: clip.fadeInBeats,
      enjoykinData: undefined,
    });
  });
  toast.success('Клип развёрнут. Исходный звук остался в библиотеке.');
}

export function normalizeClip(clipId: string): void {
  const store = useProjectStore.getState();
  const clip = findClipInProject(store.project, clipId)?.clip;
  const buffer = clip && AudioEngine.instance.getBuffer(clip.assetId);
  if (!clip || !buffer) {
    toast.error('Звук клипа не загружен.');
    return;
  }
  const from = Math.min(buffer.length, Math.round(clip.offsetSeconds * buffer.sampleRate));
  const span = Math.round(clip.durationBeats * 60 / store.project.bpm * clip.playbackRate * buffer.sampleRate);
  const end = Math.min(buffer.length, from + span);
  let peak = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let i = from; i < end; i++) peak = Math.max(peak, Math.abs(samples[i]));
  }
  if (peak < 0.0001) { toast.info('В выбранном фрагменте тишина.'); return; }
  store.updateClip(clipId, { gain: clamp(0.9 / peak, 0, 2) });
  toast.success('Громкость клипа выровнена.');
}

export function editClipTime(clipId: string, field: 'start' | 'length' | 'offset', milliseconds: number): void {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return;
  const store = useProjectStore.getState();
  const { project } = store;
  const clip = findClipInProject(project, clipId)?.clip;
  if (!clip) return;
  const seconds = Math.round(milliseconds) / 1000;
  const beats = seconds * project.bpm / 60;
  if (field === 'start') { store.updateClip(clipId, { startBeat: beats }); return; }
  if (field === 'length') { store.trimClipRight(clipId, clip.startBeat + beats); return; }

  const asset = project.assets.find(({ id }) => id === clip.assetId);
  const sourceRate = 60 / project.bpm * clip.playbackRate;
  const minimum = clipMinimumBeats(project.bpm);
  const maxOffset = asset ? Math.max(0, asset.durationSeconds - sourceRate * minimum) : Infinity;
  const offsetSeconds = Math.min(maxOffset, seconds);
  const durationBeats = asset && !clip.loop
    ? Math.min(clip.durationBeats, (asset.durationSeconds - offsetSeconds) / sourceRate) : clip.durationBeats;
  store.updateClip(clipId, { offsetSeconds, durationBeats });
}
