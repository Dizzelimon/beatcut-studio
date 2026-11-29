import { encodeWav16, renderProjectToBuffer } from '@audio/WavExporter';
import { VISUAL_EXPORT_MAX_SECONDS, visualDimensions, type VisualizerScene } from '@shared/visualizer';
import type { Project } from '@shared/types/project';
import type { VisualizerExportSetup } from '@shared/types/ipc';
import { useUIStore } from '@store/useUIStore';
import { useTransportStore } from '@store/useTransportStore';
import { offlineVisualSignal } from './audio';
import { VisualizerRenderer } from './render';

export async function exportVisualizerVideo(
  project: Project, scene: VisualizerScene, options: Pick<VisualizerExportSetup, 'quality' | 'fps'> & { loopOnly: boolean },
  signal: AbortSignal, progress: (value: number) => void,
): Promise<string | null> {
  const ui = useUIStore.getState();
  if (ui.exporting) throw new Error('Дождись завершения текущего экспорта.');
  ui.setExporting(true);
  let job: string | undefined;
  const cancel = () => { if (job) void window.bcut.visualizerCancel(job).catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    signal.throwIfAborted();
    const loop = useTransportStore.getState().loop;
    const range = options.loopOnly && loop.enabled && loop.endBeat > loop.startBeat
      ? { startBeat: loop.startBeat, endBeat: loop.endBeat } : undefined;
    const anySolo = project.tracks.some(({ solo }) => solo);
    const tracks = project.tracks.filter(({ muted, solo }) => anySolo ? solo : !muted);
    const end = range?.endBeat ?? tracks.reduce((latest, track) => track.clips.reduce(
      (value, clip) => Math.max(value, clip.startBeat + clip.durationBeats), latest), 0);
    if ((end - (range?.startBeat ?? 0)) * 60 / project.bpm > VISUAL_EXPORT_MAX_SECONDS) {
      throw new Error('Экспорт поддерживает видео до 15 минут. Можно выделить фрагмент петлёй.');
    }
    const audio = await renderProjectToBuffer(project, {
      range, sampleRate: ui.exportSampleRate, normalize: ui.exportNormalize, tailSeconds: 0,
    });
    signal.throwIfAborted();
    const frames = Math.min(options.fps * VISUAL_EXPORT_MAX_SECONDS, Math.ceil(audio.duration * options.fps));
    const started = await window.bcut.visualizerStart({ wav: encodeWav16(audio, false), name: project.name + ' — ' + scene.title,
      aspect: scene.aspect, fps: options.fps, quality: options.quality, frames });
    if (!started.ok) {
      if (started.error.code === 'CANCELLED') return null;
      throw new Error(started.error.message);
    }
    job = started.data;
    signal.throwIfAborted();
    const [width, height] = visualDimensions(scene.aspect, options.quality);
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Не удалось создать холст для экспорта.');
    const renderer = new VisualizerRenderer();
    const analysis = offlineVisualSignal(audio);
    await renderer.loadImages(scene);
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      const time = i / options.fps;
      renderer.draw(context, scene, analysis(time), width, height, time + (range?.startBeat ?? 0) * 60 / project.bpm, 1 / options.fps);
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: .93 });
      const wrote = await window.bcut.visualizerFrame(job, new Uint8Array(await blob.arrayBuffer()));
      if (!wrote.ok) throw new Error(wrote.error.message);
      if (i % 4 === 0 || i === frames - 1) progress((i + 1) / frames);
    }
    signal.throwIfAborted();
    const done = await window.bcut.visualizerFinish(job);
    if (!done.ok) throw new Error(done.error.message);
    job = undefined;
    return done.data.filePath;
  } catch (error) {
    if (signal.aborted) return null;
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
    if (job) await window.bcut.visualizerCancel(job).catch(() => undefined);
    ui.setExporting(false);
  }
}
