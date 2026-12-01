import { AudioEngine } from '@audio/AudioEngine';
import { measureSilence } from '@audio/SilenceTrimmer';
import { computePeaks } from '@audio/WaveformGenerator';
import { createClipDefaults, createId } from '@shared/defaults';
import type { InstrumentSequence } from '@shared/types/instrument';
import type { ProjectOpenResult } from '@shared/types/ipc';
import type { BeatPattern, MediaAsset, Project } from '@shared/types/project';
import { clipMinimumBeats, findClipInProject, useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { toast, useUIStore } from '@store/useUIStore';

export function registerGeneratedBuffer(
  name: string,
  buffer: AudioBuffer,
  starterSample?: string,
  instrument?: InstrumentSequence,
  beatPattern?: BeatPattern,
): MediaAsset {
  const id = createId('ast');
  const { peaks, peaksPerSecond } = computePeaks(buffer);
  const asset: MediaAsset = {
    id,
    name,
    path: `generated://${id}`,
    originalPath: `generated://${id}`,
    sourceKind: 'generated',
    starterSample,
    instrument,
    beatPattern,
    durationSeconds: buffer.duration,
    sampleRate: buffer.sampleRate,
    channels: buffer.numberOfChannels,
    peaks,
    peaksPerSecond,
  };
  AudioEngine.instance.registerBuffer(id, buffer);
  if (!starterSample) useProjectStore.getState().addAsset(asset);
  return asset;
}

export async function importFilePaths(paths: string[]): Promise<MediaAsset[]> {
  if (paths.length === 0) return [];
  const ui = useUIStore.getState();
  ui.addImporting(paths.length);
  const imported: MediaAsset[] = [];
  const { session } = useProjectStore.getState();

  for (const rawPath of paths) {
    try {
      if (useProjectStore.getState().session !== session) continue;
      const prep = await window.bcut.prepareMedia(rawPath);
      if (!prep.ok) {
        toast.error(prep.error.message);
        continue;
      }

      const fileRes = await window.bcut.readFile(prep.data.playablePath);
      if (!fileRes.ok) {
        toast.error(fileRes.error.message);
        continue;
      }

      let buffer: AudioBuffer;
      try {
        buffer = await AudioEngine.instance.decode(fileRes.data);
      } catch {
        toast.error(`Не удалось декодировать «${prep.data.name}». Попробуй другой файл.`);
        continue;
      }

      if (useProjectStore.getState().session !== session) continue;
      const id = createId('ast');
      const { peaks, peaksPerSecond } = computePeaks(buffer);
      const asset: MediaAsset = {
        id,
        name: prep.data.name,
        path: prep.data.playablePath,
        originalPath: prep.data.originalPath,
        sourceKind: prep.data.kind,
        durationSeconds: buffer.duration,
        sampleRate: buffer.sampleRate,
        channels: buffer.numberOfChannels,
        peaks,
        peaksPerSecond,
      };

      AudioEngine.instance.registerBuffer(id, buffer);
      useProjectStore.getState().addAsset(asset);
      imported.push(asset);
    } finally {
      useUIStore.getState().addImporting(-1);
    }
  }

  if (imported.length === 1) {
    toast.success(`Добавлен звук «${imported[0].name}»`);
  } else if (imported.length > 1) {
    toast.success(`Добавлено звуков: ${imported.length}`);
  }
  return imported;
}

export async function importFiles(files: FileList | File[]): Promise<MediaAsset[]> {
  const paths: string[] = [];
  for (const file of Array.from(files)) {
    const p = window.bcut.getPathForFile(file);
    if (p) paths.push(p);
  }
  if (paths.length === 0) {
    toast.error('Не удалось получить путь к перетащенному файлу.');
    return [];
  }
  return importFilePaths(paths);
}

export async function importFromDialog(multiple = true): Promise<MediaAsset[]> {
  const { session } = useProjectStore.getState();
  const res = await window.bcut.pickMediaFiles(multiple);
  if (useProjectStore.getState().session !== session) return [];
  if (!res.ok) {
    if (res.error.code !== 'CANCELLED') toast.error(res.error.message);
    return [];
  }
  return importFilePaths(res.data);
}

export function addAssetToTimeline(assetId: string, trackId?: string, startBeat?: number): string | null {
  const store = useProjectStore.getState();
  const asset = store.project.assets.find((a) => a.id === assetId);
  if (!asset) return null;

  const ui = useUIStore.getState();
  const targetTrackId =
    trackId ??
    (asset.sourceKind === 'video'
      ? (store.project.tracks.find((t) => t.type === 'video')?.id ?? store.addTrack('video'))
      : (store.project.tracks.find(({ id }) => id === ui.selectedTrackId)?.id ??
        store.project.tracks[0]?.id ??
        store.addTrack('meme_sfx')));

  const spb = 60 / store.project.bpm;
  const durationBeats = Math.max(clipMinimumBeats(store.project.bpm), asset.durationSeconds / spb);
  const pos = startBeat ?? useTransportStore.getState().positionBeat;
  const clip = createClipDefaults(asset.id, asset.name, Math.max(0, pos), durationBeats);

  if (asset.sourceKind === 'video') {
    clip.video = {
      enabled: true,
      muted: false,
      opacity: 1,
      filter: 'none',
      fit: 'contain',
      pulseToBeat: false,
      zoom: 1,
    };
    ui.setVideoPanelOpen(true);
  }

  store.addClip(targetTrackId, clip);
  ui.setWelcomeOpen(false);
  ui.setSelection([clip.id]);
  return clip.id;
}

export async function toggleAssetPreview(assetId: string): Promise<void> {
  const ui = useUIStore.getState();
  if (ui.previewingAssetId === assetId) {
    AudioEngine.instance.stopPreview();
    ui.setPreviewing(null);
    return;
  }

  AudioEngine.instance.stopPreview();
  ui.setPreviewing(assetId);
  const ok = await AudioEngine.instance.previewBuffer(assetId, () => {
    if (useUIStore.getState().previewingAssetId === assetId) {
      useUIStore.getState().setPreviewing(null);
    }
  });

  if (!ok && useUIStore.getState().previewingAssetId === assetId) {
    ui.setPreviewing(null);
    toast.error('Буфер звука не загружен. Попробуй добавить файл заново.');
  }
}

export function trimSilenceOnClip(clipId: string): void {
  const { project, updateClip } = useProjectStore.getState();
  const found = findClipInProject(project, clipId);
  if (!found) return;
  const { clip } = found;
  const buffer = AudioEngine.instance.getBuffer(clip.assetId);
  if (!buffer) {
    toast.error('Звук клипа не найден в памяти.');
    return;
  }

  const spb = 60 / project.bpm;
  const sourceDur = clip.durationBeats * spb * clip.playbackRate;
  const fromSec = clip.offsetSeconds;
  const toSec = Math.min(buffer.duration, fromSec + sourceDur);

  const res = measureSilence(buffer, fromSec, toSec);
  if (res.isSilent) {
    toast.info('Похоже, в этом фрагменте только тишина.');
    return;
  }

  const trimmedTotalSec = res.startSeconds + res.endSeconds;
  if (trimmedTotalSec < 0.01) {
    toast.info('Пауз по краям уже нет — звук начинается сразу.');
    return;
  }

  const newOffset = fromSec + res.startSeconds;
  const newSourceDur = Math.max(0.05, toSec - fromSec - trimmedTotalSec);
  const newDurationBeats = Math.max(clipMinimumBeats(project.bpm), newSourceDur / (spb * clip.playbackRate));

  updateClip(clipId, {
    offsetSeconds: newOffset,
    durationBeats: newDurationBeats,
  });
  toast.success(`Паузы убраны (−${trimmedTotalSec.toFixed(2)} сек)`);
}

export async function reloadProjectAssets(
  project: Project,
  generatedPaths: ProjectOpenResult['generatedPaths'],
): Promise<Map<string, AudioBuffer>> {
  const pathsById = new Map(generatedPaths.map(({ assetId, filePath }) => [assetId, filePath]));
  const buffers = new Map<string, AudioBuffer>();

  for (const asset of project.assets) {
    try {
      const generated = asset.sourceKind === 'generated';
      const playablePath = generated ? pathsById.get(asset.id) : asset.path;
      let fileRes = playablePath ? await window.bcut.readFile(playablePath) : null;

      if (!fileRes?.ok && !generated && asset.originalPath) {
        const prep = await window.bcut.prepareMedia(asset.originalPath);
        if (prep.ok) {
          fileRes = await window.bcut.readFile(prep.data.playablePath);
          if (fileRes.ok) asset.path = prep.data.playablePath;
        }
      }

      if (!fileRes?.ok) continue;
      const buffer = await AudioEngine.instance.decode(fileRes.data, generated ? asset.sampleRate : undefined);
      buffers.set(asset.id, buffer);
    } catch {
      // Continue loading the other sounds if this file is unavailable or corrupt.
    }
  }

  return buffers;
}
