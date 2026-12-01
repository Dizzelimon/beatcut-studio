import { encodeWav16, renderProjectToBuffer } from '@audio/WavExporter';
import { VISUAL_EXPORT_MAX_SECONDS, visualDimensions, type VisualizerScene } from '@shared/visualizer';
import type { Project } from '@shared/types/project';
import type { VisualizerBackgroundVideo, VisualizerExportSetup } from '@shared/types/ipc';
import { useUIStore } from '@store/useUIStore';
import { useTransportStore } from '@store/useTransportStore';
import { offlineVisualSignal } from './audio';
import { VisualizerRenderer } from './render';

function resolveBackgroundVideo(project: Project, scene: VisualizerScene, rangeStartSec: number): VisualizerBackgroundVideo | undefined {
  const mode = scene.backgroundMode ?? 'color';
  if (mode === 'video' && scene.backgroundVideoPath) {
    return {
      path: scene.backgroundVideoPath,
      fit: scene.backgroundVideoFit ?? 'cover',
      dim: scene.backgroundVideoDim ?? 0,
      blur: scene.backgroundVideoBlur ?? 0,
      loop: scene.backgroundVideoLoop ?? true,
      startOffsetSeconds: 0,
    };
  }
  if (mode === 'timeline') {
    const assetsById = new Map(project.assets.map((a) => [a.id, a]));
    for (let t = project.tracks.length - 1; t >= 0; t--) {
      const track = project.tracks[t];
      if (track.muted) continue;
      const sorted = [...track.clips].sort((a, b) => a.startBeat - b.startBeat);
      for (const clip of sorted) {
        if (clip.video?.enabled === false) continue;
        const asset = assetsById.get(clip.assetId);
        if (asset?.sourceKind === 'video' && asset.originalPath) {
          const offset = Math.max(0, clip.offsetSeconds + Math.max(0, rangeStartSec - clip.startBeat * 60 / project.bpm));
          return {
            path: asset.originalPath,
            fit: scene.backgroundVideoFit ?? clip.video?.fit ?? 'cover',
            dim: scene.backgroundVideoDim ?? 0,
            blur: scene.backgroundVideoBlur ?? 0,
            loop: scene.backgroundVideoLoop ?? true,
            startOffsetSeconds: offset,
          };
        }
      }
    }
  }
  return undefined;
}

export async function exportVisualizerVideo(
  project: Project,
  scene: VisualizerScene,
  options: Pick<VisualizerExportSetup, 'quality' | 'fps'> & { loopOnly: boolean },
  signal: AbortSignal,
  progress: (value: number) => void,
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
    const rangeStartSec = (range?.startBeat ?? 0) * 60 / project.bpm;
    if ((end - (range?.startBeat ?? 0)) * 60 / project.bpm > VISUAL_EXPORT_MAX_SECONDS) {
      throw new Error('Экспорт поддерживает видео до 15 минут. Можно выделить фрагмент петлёй.');
    }
    const audio = await renderProjectToBuffer(project, {
      range, sampleRate: ui.exportSampleRate, normalize: ui.exportNormalize, tailSeconds: 0,
    });
    signal.throwIfAborted();
    const frames = Math.min(options.fps * VISUAL_EXPORT_MAX_SECONDS, Math.ceil(audio.duration * options.fps));
    const backgroundVideo = resolveBackgroundVideo(project, scene, rangeStartSec);
    const usePng = Boolean(backgroundVideo);

    const started = await window.bcut.visualizerStart({
      wav: encodeWav16(audio, false),
      name: project.name + ' — ' + scene.title,
      aspect: scene.aspect,
      fps: options.fps,
      quality: options.quality,
      frames,
      frameFormat: usePng ? 'png' : 'jpeg',
      backgroundVideo,
    });
    if (!started.ok) {
      if (started.error.code === 'CANCELLED') return null;
      throw new Error(started.error.message);
    }
    job = started.data;
    signal.throwIfAborted();
    const [width, height] = visualDimensions(scene.aspect, options.quality);
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { alpha: usePng });
    if (!context) throw new Error('Не удалось создать холст для экспорта.');
    const renderer = new VisualizerRenderer();
    const analysis = offlineVisualSignal(audio);
    await renderer.loadImages(scene);
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      const time = i / options.fps;
      renderer.draw(
        context,
        scene,
        analysis(time),
        width,
        height,
        time + rangeStartSec,
        1 / options.fps,
        { transparentOutput: usePng, duration: audio.duration },
      );
      const blob = await canvas.convertToBlob(usePng ? { type: 'image/png' } : { type: 'image/jpeg', quality: .93 });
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
