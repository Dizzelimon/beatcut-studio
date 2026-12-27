import { videoSegments } from '../visualizer/timeline';
import { createId } from '@shared/defaults';
import { AudioEngine } from '@audio/AudioEngine';
import { encodeWav16, ExportError, renderProjectToBuffer, renderProjectToWav } from '@audio/WavExporter';
import type { Project } from '@shared/types/project';
import type { GeneratedAudio, ProjectOpenResult, VersionInfo, VersionKind } from '@shared/types/ipc';
import { useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { toast, useUIStore } from '@store/useUIStore';
import { transportStop } from './audioRuntime';
import { reloadProjectAssets } from './mediaService';
import { t } from '../i18n';

let saveInProgress: Promise<boolean> | null = null;
let transitionInProgress = false;
export const projectTransitionInProgress = () => transitionInProgress;

function generatedSounds(project: Project): GeneratedAudio[] {
  const sounds: GeneratedAudio[] = [];
  for (const asset of project.assets) {
    if (asset.sourceKind !== 'generated') continue;
    const buffer = AudioEngine.instance.getBuffer(asset.id);
    if (buffer) sounds.push({ assetId: asset.id, wav: encodeWav16(buffer, false) });
  }
  return sounds;
}

export async function saveVersion(project: Project, kind:VersionKind, name:string, author:VersionInfo['author']='Local'){
  const info=await window.bcut.versions.save(project,generatedSounds(project),kind,name,author);
  window.dispatchEvent(new Event('beatcut:versions'));
  return info;
}

function clearRecovery(): void {
  useUIStore.getState().setRecovery(null);
  void window.bcut.clearRecovery().catch(() => undefined);
}

export function installProjectAutosave(): () => void {
  let timer: number | undefined;
  let started = 0;
  let disposed = false;
  void window.bcut.readRecovery().then((entry) => {
    if (!disposed && !useProjectStore.getState().dirty) {
      useUIStore.getState().setRecovery(entry ? { id: entry.project.id, name: entry.project.name } : null);
    }
  }).catch(() => undefined);

  let saved:Project | undefined;
  let writing=false;
  let warned=false;
  let recoveryWarning = false;
  function reportRecovery(ok: boolean) {
    if (disposed) return;
    if (ok) {
      // The single recovery slot now belongs to this editing session.
      if (useUIStore.getState().recovery !== null) useUIStore.getState().setRecovery(null);
    } else if (!recoveryWarning) {
      toast.error(t('Не удалось обновить аварийную копию. Сохрани проект вручную.'));
    }
    recoveryWarning = !ok;
  }
  const interval=window.setInterval(async()=>{
    const {dirty,project}=useProjectStore.getState();
    if(writing || !dirty || saved===project) return;
    writing=true;
    try {
      await saveVersion(project,'auto','Автокопия');
      saved=project;
      warned=false;
    } catch {
      if(!warned) toast.error('Не удалось записать историю. Проверь диск в Ctrl+K → Версии.');
      warned=true;
    } finally { writing=false; }
  },30000);
  const unsubscribe = useProjectStore.subscribe((state, previous) => {
    if (state.project === previous.project && state.dirty === previous.dirty) return;
    window.clearTimeout(timer);
    if(state.session!==previous.session) { started=0; saved=undefined; }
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
        void window.bcut.saveRecovery(project, generatedSounds(project)).then(reportRecovery, () => reportRecovery(false));
      } catch {
        reportRecovery(false);
      }
    }, Math.max(0, Math.min(3500, 10000 - (performance.now() - started))));
  });

  return () => {
    disposed = true;
    window.clearInterval(interval);
    window.clearTimeout(timer);
    unsubscribe();
  };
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

export async function confirmLeaving(): Promise<boolean> {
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

export function createNewProject(signal?: AbortSignal): Promise<boolean> {
  return withProjectTransition(async () => {
    if (!(await confirmLeaving())) return false;
    signal?.throwIfAborted();
    if (useProjectStore.getState().dirty) clearRecovery();
    resetWorkspace();
    useProjectStore.getState().newProject();
    const ui = useUIStore.getState();
    ui.setWelcomeOpen(ui.startupGuide);
    toast.info('Создан новый проект');
    return true;
  });
}

export function openProjectFromDisk(signal?: AbortSignal): Promise<boolean> {
  return withProjectTransition(async () => {
    if (!(await confirmLeaving())) return false;
    signal?.throwIfAborted();
    const previous = useProjectStore.getState().project;
    const res = await window.bcut.openProject();
    signal?.throwIfAborted();
    if (!res.ok) {
      if (res.error.code !== 'CANCELLED') toast.error(res.error.message);
      return false;
    }

    const { project, generatedPaths } = res.data;
    const buffers = await reloadProjectAssets(project, generatedPaths);
    if (useProjectStore.getState().project !== previous && !(await confirmLeaving())) return false;
    signal?.throwIfAborted();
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

export function openVersionCopy(id:string, signal?:AbortSignal): Promise<boolean>{
  return withProjectTransition(async()=>{
    const previous=useProjectStore.getState().project;
    const entry=await window.bcut.versions.read(id);
    const buffers=await reloadProjectAssets(entry.project,entry.generatedPaths);
    const missing=entry.project.assets.length-buffers.size;
    if(missing>0&&!window.confirm('В копии недоступно звуков — '+missing+'. Открыть её с пропусками?'))return false;
    if(useProjectStore.getState().project!==previous)throw Error('Проект уже изменился');
    if(!(await confirmLeaving()))return false;
    signal?.throwIfAborted();
    mountProject(entry,buffers,true);
    toast.success('Открыта копия. Ctrl+S позволит выбрать новый файл.');
    return true;
  });
}

/** A new standalone file and identity; the active document and its undo stack remain unchanged. */
export async function duplicateCurrentProject(name?: string, signal?: AbortSignal): Promise<boolean> {
  if (transitionInProgress || saveInProgress) return false;
  return withProjectTransition(async () => {
    const { project, filePath } = useProjectStore.getState();
    const copy = { ...project, id: createId('project'), name: name?.trim() || project.name + ' · Copy' };
    signal?.throwIfAborted();
    const res = await window.bcut.saveProject(copy, filePath, generatedSounds(project), true, true);
    return res.ok;
  });
}

async function pendingRecovery() {
  const snapshot = useUIStore.getState().recovery;
  const entry = await window.bcut.readRecovery();
  if (!entry || entry.project.id !== snapshot?.id || useUIStore.getState().recovery !== snapshot) {
    toast.error(t('Аварийная копия больше недоступна.'));
    return null;
  }
  return entry;
}

/** Keep the original WAVs, even when the editor has a different project open. */
export function archiveRecovery(): Promise<boolean> {
  return withProjectTransition(async () => {
    try {
      const entry = await pendingRecovery();
      if (!entry) return false;
      const sounds: GeneratedAudio[] = [];
      for (const { assetId, filePath } of entry.generatedPaths) {
        const file = await window.bcut.readFile(filePath);
        if (!file.ok) throw Error(file.error.message);
        sounds.push({ assetId, wav: file.data });
      }
      await window.bcut.versions.save(entry.project, sounds, 'manual', t('Аварийная копия'), 'Local');
      window.dispatchEvent(new Event('beatcut:versions'));
      toast.success(t('Копия сохранена в Ctrl+K → Версии → Все проекты.'));
      return true;
    } catch {
      toast.error(t('Не удалось сохранить копию в версиях. Проверь файлы и свободное место.'));
      return false;
    }
  });
}

export function restoreRecovery(): Promise<boolean> {
  return withProjectTransition(async () => {
    const entry = await pendingRecovery();
    if (!entry) return false;
    const previous = useProjectStore.getState().project;
    const buffers = await reloadProjectAssets(entry.project, entry.generatedPaths);
    const missing = entry.project.assets.length - buffers.size;
    if (missing && !window.confirm(t('В копии не хватает звуков. Открыть её с пропусками?'))) return false;
    if (previous !== useProjectStore.getState().project || !(await confirmLeaving())) return false;
    mountProject(entry, buffers, true);
    useUIStore.getState().setRecovery(null);
    toast.success('Копия восстановлена. Сохрани проект, чтобы выбрать файл .bcut.');
    return true;
  });
}

export async function bundleCurrentProject(originals=false): Promise<boolean> {
  const state = useProjectStore.getState();
  const ui = useUIStore.getState();
  if (ui.exporting || transitionInProgress) return false;
  ui.setExporting(true);
  try {
    const result = await window.bcut.bundleProject(state.project, state.filePath, generatedSounds(state.project), originals);
    if (result.ok) toast.success(originals?'Проект с исходными файлами упакован в ZIP.':'Проект и звуки упакованы в ZIP.');
    else if (result.error.code !== 'CANCELLED') toast.error(result.error.message);
    return result.ok;
  } catch {
    toast.error('Не удалось упаковать проект.');
    return false;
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

export async function exportProjectAudio(
  format = useUIStore.getState().preferredExport,
  loopOnly = false,
  master = false,
): Promise<void> {
  const { project } = useProjectStore.getState();
  const ui = useUIStore.getState();
  const loop = useTransportStore.getState().loop;
  const range = loopOnly && loop.enabled && loop.endBeat - loop.startBeat >= 0.5
    ? { startBeat: loop.startBeat, endBeat: loop.endBeat }
    : undefined;
  await saveAudioExport(format, project.name, () =>
    renderProjectToWav(project, {
      sampleRate: ui.exportSampleRate,
      normalize: master ? "lufs14" : ui.exportNormalize,
      master,
      range,
    }),
  );
}

export async function exportProjectVideoMp4(): Promise<boolean> {
  const ui = useUIStore.getState();
  if (ui.exporting || transitionInProgress) return false;
  const { project } = useProjectStore.getState();
  ui.setExporting(true);
  try {
    const audioBuf = await renderProjectToBuffer(project, {
      sampleRate: ui.exportSampleRate,
      normalize: ui.exportNormalize,
      tailSeconds: 0,
    });
    const audioWav = encodeWav16(audioBuf);
    const segments = videoSegments(project, 0, audioBuf.duration);
    const res = await window.bcut.exportMp4({
      audioWav,
      suggestedName: project.name || 'beatcut-video',
      aspect: ui.videoAspect,
      quality: ui.videoQuality,
      fps: ui.videoFps,
      segments,
      totalDurationSeconds: audioBuf.duration,
    });
    if (!res.ok) {
      if (res.error.code !== 'CANCELLED') toast.error(res.error.message);
      return false;
    }
    toast.success('Готово! Видео MP4 сохранено с твоим треком.');
    return true;
  } catch (err) {
    toast.error(err instanceof ExportError ? err.message : 'Ошибка при экспорте видео MP4.');
    return false;
  } finally {
    ui.setExporting(false);
  }
}

export async function saveAudioExport(format: 'wav' | 'mp3', name: string, render: () => Promise<Uint8Array>): Promise<'saved' | 'failed' | 'cancelled' | 'busy'> {
  const ui = useUIStore.getState();
  if (ui.exporting || transitionInProgress) return 'busy';
  const label = format.toUpperCase();
  ui.setExporting(true);
  try {
    const bytes = await render();
    const suggestedName = name || 'beatcut-track';
    const res = format === 'wav' ? await window.bcut.exportWav(bytes, suggestedName) : await window.bcut.exportMp3(bytes, suggestedName);
    if (!res.ok) {
      if (res.error.code !== 'CANCELLED') toast.error(res.error.message);
      return res.error.code === 'CANCELLED' ? 'cancelled' : 'failed';
    }
    toast.success(`Готово! Трек сохранён в ${label}`);
    return 'saved';
  } catch (err) {
    toast.error(err instanceof ExportError ? err.message : `Ошибка при экспорте трека в ${label}.`);
    return 'failed';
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
