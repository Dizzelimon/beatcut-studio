import { AudioEngine } from '@audio/AudioEngine';
import { encodeWav16, ExportError, renderProjectToBuffer, renderProjectToWav } from '@audio/WavExporter';
import type { Project } from '@shared/types/project';
import type { GeneratedAudio, ProjectOpenResult, VideoExportSegment } from '@shared/types/ipc';
import { useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { toast, useUIStore } from '@store/useUIStore';
import { transportStop } from './audioRuntime';
import { reloadProjectAssets } from './mediaService';
import { exportTimelineOverlayVideo } from '../visualizer/exportVideo';

let saveInProgress: Promise<boolean> | null = null;
let transitionInProgress = false;

function generatedSounds(project: Project): GeneratedAudio[] {
  const sounds: GeneratedAudio[] = [];
  for (const asset of project.assets) {
    if (asset.sourceKind !== 'generated') continue;
    const buffer = AudioEngine.instance.getBuffer(asset.id);
    if (buffer) sounds.push({ assetId: asset.id, wav: encodeWav16(buffer, false) });
  }
  return sounds;
}

function clearRecovery(): void {
  useUIStore.getState().setRecoveryName(null);
  void window.bcut.clearRecovery().catch(() => undefined);
}

export function installProjectAutosave(): () => void {
  let timer: number | undefined;
  let started = 0;
  let disposed = false;
  void window.bcut.readRecovery().then((entry) => {
    if (!disposed && !useProjectStore.getState().dirty) useUIStore.getState().setRecoveryName(entry?.project.name ?? null);
  }).catch(() => undefined);

  const unsubscribe = useProjectStore.subscribe((state, previous) => {
    if (state.project === previous.project && state.dirty === previous.dirty) return;
    window.clearTimeout(timer);
    if (!state.dirty) {
      started = 0;
      return;
    }
    started ||= performance.now();
    timer = window.setTimeout(() => {
      started = 0;
      const { project, dirty } = useProjectStore.getState();
      if (!dirty) return;
      try {
        void window.bcut.saveRecovery(project, generatedSounds(project)).catch(() => undefined);
      } catch {
        // Manual save remains available if this snapshot cannot be encoded.
      }
    }, Math.max(0, Math.min(3500, 10000 - (performance.now() - started))));
  });

  return () => {
    disposed = true;
    window.clearTimeout(timer);
    unsubscribe();
  };
}

export function discardRecovery(): void {
  clearRecovery();
}

function resetWorkspace(): void {
  transportStop();
  AudioEngine.instance.stopPreview();
  AudioEngine.instance.clearBuffers();
  useTransportStore.getState().setLoop({ enabled: false, startBeat: 0, endBeat: 8 });
  const ui = useUIStore.getState();
  ui.setSelection([]);
  ui.setSelectedTrack(null);
  ui.setPreviewing(null);
}

async function writeCurrentProject(saveAs: boolean): Promise<boolean> {
  const { project, filePath, session } = useProjectStore.getState();
  try {
    const res = await window.bcut.saveProject(project, filePath, generatedSounds(project), saveAs);
    if (!res.ok) {
      if (res.error.code !== 'CANCELLED') toast.error(res.error.message);
      return false;
    }
    const latest = useProjectStore.getState();
    if (latest.session === session) {
      latest.markSaved(res.data.filePath, project);
      if (!useProjectStore.getState().dirty) clearRecovery();
    }
    toast.success('Проект сохранён');
    return true;
  } catch {
    toast.error('Не удалось сохранить проект.');
    return false;
  }
}

export function saveCurrentProject(saveAs = false): Promise<boolean> {
  if (transitionInProgress) return Promise.resolve(false);
  return saveWithoutTransitionGuard(saveAs);
}

function saveWithoutTransitionGuard(saveAs = false): Promise<boolean> {
  if (saveInProgress) return saveInProgress;
  saveInProgress = writeCurrentProject(saveAs).finally(() => { saveInProgress = null; });
  return saveInProgress;
}

async function confirmLeaving(): Promise<boolean> {
  if (saveInProgress) await saveInProgress;
  while (useProjectStore.getState().dirty) {
    const choice = await window.bcut.confirmUnsaved();
    if (choice === 'cancel') return false;
    if (choice === 'discard') return true;
    if (!(await saveWithoutTransitionGuard())) return false;
  }
  return true;
}

async function withProjectTransition(action: () => Promise<boolean>): Promise<boolean> {
  if (transitionInProgress) return false;
  transitionInProgress = true;
  try {
    return await action();
  } catch {
    toast.error('Не удалось завершить действие с проектом.');
    return false;
  } finally {
    transitionInProgress = false;
  }
}

export function createNewProject(): Promise<boolean> {
  return withProjectTransition(async () => {
    if (!(await confirmLeaving())) return false;
    if (useProjectStore.getState().dirty) clearRecovery();
    resetWorkspace();
    useProjectStore.getState().newProject();
    const ui = useUIStore.getState();
    ui.setWelcomeOpen(ui.startupGuide);
    toast.info('Создан новый проект');
    return true;
  });
}

export function openProjectFromDisk(): Promise<boolean> {
  return withProjectTransition(async () => {
    if (!(await confirmLeaving())) return false;
    const previous = useProjectStore.getState().project;
    const res = await window.bcut.openProject();
    if (!res.ok) {
      if (res.error.code !== 'CANCELLED') toast.error(res.error.message);
      return false;
    }

    const { project, generatedPaths } = res.data;
    const buffers = await reloadProjectAssets(project, generatedPaths);
    if (useProjectStore.getState().project !== previous && !(await confirmLeaving())) return false;
    if (useProjectStore.getState().dirty) clearRecovery();
    mountProject(res.data, buffers);
    const missing = project.assets.length - buffers.size;

    if (missing > 0) {
      toast.info(`Проект открыт. Не найдено звуков — ${missing}. Проверь исходные файлы и папку проекта.`);
    } else {
      toast.success(`Открыт проект «${project.name}»`);
    }
    return true;
  });
}

function mountProject(result: ProjectOpenResult, buffers: Map<string, AudioBuffer>, recovered = false): void {
  resetWorkspace();
  for (const [id, buffer] of buffers) AudioEngine.instance.registerBuffer(id, buffer);
  useProjectStore.getState().loadProject(result.project, recovered ? null : result.filePath, recovered);
  useUIStore.getState().setWelcomeOpen(false);
  if (result.project.assets.some((a) => a.sourceKind === 'video')) {
    useUIStore.getState().setVideoPanelOpen(true);
  }
}

export function restoreRecovery(): Promise<boolean> {
  return withProjectTransition(async () => {
    const entry = await window.bcut.readRecovery();
    if (!entry || !(await confirmLeaving())) return false;
    const buffers = await reloadProjectAssets(entry.project, entry.generatedPaths);
    mountProject(entry, buffers, true);
    useUIStore.getState().setRecoveryName(null);
    toast.success('Копия восстановлена. Сохрани проект, чтобы выбрать файл .bcut.');
    return true;
  });
}

export async function bundleCurrentProject(): Promise<void> {
  const state = useProjectStore.getState();
  const ui = useUIStore.getState();
  if (ui.exporting || transitionInProgress) return;
  ui.setExporting(true);
  try {
    const result = await window.bcut.bundleProject(state.project, state.filePath, generatedSounds(state.project));
    if (result.ok) toast.success('Проект и звуки упакованы в ZIP.');
    else if (result.error.code !== 'CANCELLED') toast.error(result.error.message);
  } catch {
    toast.error('Не удалось упаковать проект.');
  } finally {
    ui.setExporting(false);
  }
}

export function installCloseProtection(): () => void {
  return window.bcut.onCloseRequested(() => {
    void withProjectTransition(async () => {
      if (!(await confirmLeaving())) return false;
      if (useProjectStore.getState().dirty) {
        await window.bcut.clearRecovery().catch(() => undefined);
      }
      return true;
    }).then((allow) => window.bcut.respondToClose(allow));
  });
}

export function exportProjectAudio(
  format = useUIStore.getState().preferredExport,
  loopOnly = false,
): Promise<void> {
  const { project } = useProjectStore.getState();
  const ui = useUIStore.getState();
  const loop = useTransportStore.getState().loop;
  const range = loopOnly && loop.enabled && loop.endBeat - loop.startBeat >= 0.5
    ? { startBeat: loop.startBeat, endBeat: loop.endBeat }
    : undefined;
  return saveAudioExport(format, project.name, () =>
    renderProjectToWav(project, {
      sampleRate: ui.exportSampleRate,
      normalize: ui.exportNormalize,
      range,
    }),
  );
}

export async function exportProjectVideoMp4(): Promise<void> {
  const ui = useUIStore.getState();
  if (ui.exporting || transitionInProgress) return;
  const { project } = useProjectStore.getState();
  ui.setExporting(true);
  try {
    const audioBuf = await renderProjectToBuffer(project, {
      sampleRate: ui.exportSampleRate,
      normalize: ui.exportNormalize,
    });
    const audioWav = encodeWav16(audioBuf);
    const spb = 60 / project.bpm;
    const assetsById = new Map(project.assets.map((a) => [a.id, a]));
    const anySolo = project.tracks.some((t) => t.solo);
    const segments: VideoExportSegment[] = [];

    for (const track of project.tracks) {
      if (anySolo ? !track.solo : track.muted) continue;
      for (const clip of track.clips) {
        const asset = assetsById.get(clip.assetId);
        if (!asset || asset.sourceKind !== 'video' || !asset.originalPath) continue;
        if (clip.video?.enabled === false) continue;
        segments.push({
          filePath: asset.originalPath,
          startSeconds: clip.startBeat * spb,
          durationSeconds: clip.durationBeats * spb,
          offsetSeconds: clip.offsetSeconds,
          playbackRate: clip.playbackRate,
          loop: clip.loop,
          filter: clip.video?.filter ?? 'none',
          fit: clip.video?.fit ?? 'contain',
          opacity: clip.video?.opacity ?? 1,
          zoom: clip.video?.zoom ?? 1,
        });
      }
    }

    if (ui.videoOverlayVisualizer) {
      const savedPath = await exportTimelineOverlayVideo({
        project,
        audio: audioBuf,
        wav: audioWav,
        aspect: ui.videoAspect,
        segments,
      });
      if (!savedPath) return;
      toast.success('Готово! Видео MP4 с визуализатором сохранено.');
      return;
    }

    const res = await window.bcut.exportMp4({
      audioWav,
      suggestedName: project.name || 'beatcut-video',
      aspect: ui.videoAspect,
      segments,
      totalDurationSeconds: audioBuf.duration,
    });
    if (!res.ok) {
      if (res.error.code !== 'CANCELLED') toast.error(res.error.message);
      return;
    }
    toast.success('Готово! Видео MP4 сохранено с твоим треком.');
  } catch (err) {
    toast.error(err instanceof ExportError || err instanceof Error ? err.message : 'Ошибка при экспорте видео MP4.');
  } finally {
    ui.setExporting(false);
  }
}

export async function saveAudioExport(format: 'wav' | 'mp3', name: string, render: () => Promise<Uint8Array>): Promise<void> {
  const ui = useUIStore.getState();
  if (ui.exporting || transitionInProgress) return;
  const label = format.toUpperCase();
  ui.setExporting(true);
  try {
    const bytes = await render();
    const suggestedName = name || 'beatcut-track';
    const res = format === 'wav' ? await window.bcut.exportWav(bytes, suggestedName) : await window.bcut.exportMp3(bytes, suggestedName);
    if (!res.ok) {
      if (res.error.code !== 'CANCELLED') toast.error(res.error.message);
      return;
    }
    toast.success(`Готово! Трек сохранён в ${label}`);
  } catch (err) {
    toast.error(err instanceof ExportError ? err.message : `Ошибка при экспорте трека в ${label}.`);
  } finally {
    ui.setExporting(false);
  }
}

export function selectJamRecording(project: Project, clipIds: string[]): Project {
  const clips = new Set(clipIds);
  const tracks = project.tracks.map((track) => ({
    ...track, muted: false, solo: false, clips: track.clips.filter((clip) => clips.has(clip.id)),
  })).filter((track) => track.clips.length > 0);
  return { ...project, name: 'Запись джема', tracks };
}
