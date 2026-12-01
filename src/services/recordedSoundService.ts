import { AudioEngine } from '@audio/AudioEngine';
import { loadRecordedBuffer, RECORDED_BY_ID, type RecordedSound } from '@audio/RecordedSounds';
import { stretchAudioBufferAsync } from '@audio/dsp/pitchWorkerClient';
import { clamp } from '@shared/defaults';
import type { JamPadSlot, Project } from '@shared/types/project';
import { useProjectStore } from '@store/useProjectStore';
import { useStage2Store } from '@store/useStage2Store';
import { toast } from '@store/useUIStore';
import { addAssetToTimeline, registerGeneratedBuffer } from './mediaService';
import { stopAllJamPads } from './stage2Service';

export const RECORDED_SOUND_DRAG = 'application/x-bcut-recorded-sound';

function existingSound(project: Project, key: string) {
  return project.assets.find((asset) => asset.starterSample === key && AudioEngine.instance.hasBuffer(asset.id));
}

export async function loadRecordedSoundAsAsset(id: string): Promise<{ assetId: string; name: string; rootMidi?: number } | null> {
  const sound = RECORDED_BY_ID.get(id);
  if (!sound) return null;
  const { session } = useProjectStore.getState();
  const key = `recording:1:${id}`;
  const currentInitial = useProjectStore.getState();
  const existing = existingSound(currentInitial.project, key);
  if (existing) {
    return { assetId: existing.id, name: sound.name, rootMidi: sound.rootMidi };
  }
  const buffer = await loadRecordedBuffer(id);
  const current = useProjectStore.getState();
  if (session !== current.session) return null;
  const already = existingSound(current.project, key);
  if (already) return { assetId: already.id, name: sound.name, rootMidi: sound.rootMidi };
  const asset = registerGeneratedBuffer(sound.name, buffer, key);
  current.addStarterAssets([asset]);
  return { assetId: asset.id, name: sound.name, rootMidi: sound.rootMidi };
}

export async function insertRecordedSound(id: string, trackId?: string, startBeat?: number): Promise<void> {
  const sound = RECORDED_BY_ID.get(id);
  if (!sound) return;
  const { session } = useProjectStore.getState();
  const key = `recording:1:${id}`;
  try {
    const buffer = await loadRecordedBuffer(id);
    const current = useProjectStore.getState();
    if (session !== current.session || (trackId && !current.project.tracks.some((track) => track.id === trackId))) return;
    current.batchEdits(() => {
      const existing = existingSound(current.project, key);
      const asset = existing ?? registerGeneratedBuffer(sound.name, buffer, key);
      if (!existing) current.addStarterAssets([asset]);
      const clipId = addAssetToTimeline(asset.id, trackId, startBeat);
      if (clipId && sound.loop) {
        const expected = sound.loop.beats * 60 / current.project.bpm;
        const rate = clamp(buffer.duration / expected, 0.25, 4);
        current.updateClip(clipId, {
          durationBeats: buffer.duration / rate * current.project.bpm / 60,
          playbackRate: rate,
          preservePitch: true,
        });
      }
    });
  } catch {
    toast.error('Не получилось добавить звук из пакета.');
  }
}

export async function assignRecordedSound(padId: string, sound: RecordedSound): Promise<boolean> {
  const initial = useProjectStore.getState();
  const pad = initial.project.jamPads.find(({ id }) => id === padId);
  if (!pad || useStage2Store.getState().jamRecording) return false;
  const { bpm, timeSignature } = initial.project;
  const beatsPerBar = timeSignature[0] || 4;
  const loop = sound.loop;
  const loopBars = loop ? clamp(Math.round(loop.beats / beatsPerBar), 1, 4) : sound.category === 'loops' ? 4 : 1;
  const key = sound.loop ? `recorded-pad:1:${sound.id}:${bpm}:${beatsPerBar}` : `recording:1:${sound.id}`;
  try {
    const existing = existingSound(initial.project, key);
    let buffer = existing ? AudioEngine.instance.getBuffer(existing.id)! : await loadRecordedBuffer(sound.id);
    if (loop && !existing) {
      const nativeSeconds = loopBars * beatsPerBar * 60 / loop.bpm;
      if (loop.beats > loopBars * beatsPerBar) {
        const frames = Math.min(buffer.length, Math.round(nativeSeconds * buffer.sampleRate));
        const segment = AudioEngine.instance.context.createBuffer(buffer.numberOfChannels, frames, buffer.sampleRate);
        for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
          segment.getChannelData(channel).set(buffer.getChannelData(channel).subarray(0, frames));
        }
        buffer = segment;
      }
      const seconds = loopBars * beatsPerBar * 60 / bpm;
      const rate = clamp(buffer.duration / seconds, 0.25, 4);
      if (Math.abs(rate - 1) > 0.01) buffer = await stretchAudioBufferAsync(buffer, rate, 0, true);
    }
    const current = useProjectStore.getState();
    if (current.session !== initial.session || useStage2Store.getState().jamRecording ||
      current.project.jamPads.find(({ id }) => id === padId) !== pad) return false;
    if (current.project.bpm !== bpm || current.project.timeSignature[0] !== beatsPerBar) {
      toast.info('Темп или размер изменились. Выбери звук ещё раз.');
      return false;
    }
    const alreadyLoaded = existingSound(current.project, key);
    const asset = alreadyLoaded ?? registerGeneratedBuffer(sound.name, buffer, key);
    const pads = current.project.jamPads.map((slot): JamPadSlot => slot.id === padId ? {
      ...slot, label: sound.name, assetId: asset.id, loopBars,
    } : slot);
    stopAllJamPads();
    current.addStarterAssets(alreadyLoaded ? [] : [asset], pads);
    return true;
  } catch {
    toast.error('Не удалось загрузить звук на пэд.');
    return false;
  }
}
