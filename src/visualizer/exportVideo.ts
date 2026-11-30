import { encodeWav16, renderProjectToBuffer } from '@audio/WavExporter';
import {
  VISUAL_EXPORT_MAX_SECONDS,
  visualDimensions,
  visualPreset,
  type VisualAspect,
  type VisualizerScene,
  type VisualVideoBackground,
} from '@shared/visualizer';
import type { Project } from '@shared/types/project';
import type { VideoExportSegment, VisualizerBackgroundVideoSetup, VisualizerExportSetup } from '@shared/types/ipc';
import { useUIStore } from '@store/useUIStore';
import { useTransportStore } from '@store/useTransportStore';
import { offlineVisualSignal } from './audio';
import { VisualizerRenderer } from './render';

export interface ResolvedVideoSource {
  filePath: string;
  fileName: string;
  offsetSeconds: number;
  playbackRate: number;
}

/**
 * Resolves the background video file path and playback parameters from either
 * a project video clip/asset or an external file picked for the visualizer.
 */
export function resolveVisualizerVideoSource(
  project: Project,
  bg: VisualVideoBackground | undefined,
): ResolvedVideoSource | undefined {
  if (!bg) return undefined;
  if (bg.source === 'file') {
    if (!bg.filePath) return undefined;
    return {
      filePath: bg.filePath,
      fileName: bg.fileName || 'Видео с диска',
      offsetSeconds: bg.offsetSeconds || 0,
      playbackRate: bg.playbackRate || 1,
    };
  }
  const assetsById = new Map(project.assets.map((a) => [a.id, a]));
  if (bg.clipId) {
    for (const track of project.tracks) {
      const clip = track.clips.find((c) => c.id === bg.clipId);
      if (!clip) continue;
      const asset = assetsById.get(clip.assetId);
      if (asset?.sourceKind === 'video' && asset.originalPath) {
        return {
          filePath: asset.originalPath,
          fileName: asset.name,
          offsetSeconds: bg.offsetSeconds ?? clip.offsetSeconds ?? 0,
          playbackRate: bg.playbackRate ?? clip.playbackRate ?? 1,
        };
      }
    }
  }
  const firstVideo = project.assets.find((a) => a.sourceKind === 'video' && Boolean(a.originalPath));
  if (firstVideo) {
    return {
      filePath: firstVideo.originalPath,
      fileName: firstVideo.name,
      offsetSeconds: bg.offsetSeconds || 0,
      playbackRate: bg.playbackRate || 1,
    };
  }
  return undefined;
}

function buildBackgroundVideoSetup(project: Project, scene: VisualizerScene): VisualizerBackgroundVideoSetup | undefined {
  if (scene.backgroundMode !== 'video') return undefined;
  const bg = scene.backgroundVideo;
  const resolved = resolveVisualizerVideoSource(project, bg);
  if (!resolved) return undefined;
  return {
    filePath: resolved.filePath,
    fit: bg?.fit ?? 'cover',
    loop: bg?.loop ?? true,
    offsetSeconds: resolved.offsetSeconds,
    playbackRate: resolved.playbackRate,
    dim: bg?.dim ?? 0.25,
    blur: bg?.blur ?? 0,
    saturate: bg?.saturate ?? 1,
  };
}

async function renderAndEncodeVisualizer(params: {
  scene: VisualizerScene;
  audio: AudioBuffer;
  wav: Uint8Array;
  name: string;
  quality: 720 | 1080;
  fps: 24 | 30 | 60;
  startOffsetSeconds: number;
  forceTransparent?: boolean;
  backgroundVideo?: VisualizerBackgroundVideoSetup;
  timelineSegments?: VideoExportSegment[];
  signal?: AbortSignal;
  progress?: (value: number) => void;
}): Promise<string | null> {
  const {
    scene, audio, wav, name, quality, fps, startOffsetSeconds,
    forceTransparent, backgroundVideo, timelineSegments, signal, progress,
  } = params;
  let job: string | undefined;
  const cancel = () => { if (job) void window.bcut.visualizerCancel(job).catch(() => undefined); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    signal?.throwIfAborted();
    if (audio.duration > VISUAL_EXPORT_MAX_SECONDS) {
      throw new Error('Экспорт поддерживает видео до 15 минут. Можно выделить фрагмент петлёй.');
    }
    const frames = Math.min(fps * VISUAL_EXPORT_MAX_SECONDS, Math.ceil(audio.duration * fps));
    const useAlpha = Boolean(
      forceTransparent
      || backgroundVideo
      || (timelineSegments && timelineSegments.length > 0)
      || scene.backgroundMode === 'transparent'
      || scene.backgroundMode === 'video',
    );
    const started = await window.bcut.visualizerStart({
      wav,
      name,
      aspect: scene.aspect,
      fps,
      quality,
      frames,
      transparent: useAlpha,
      backgroundVideo,
      timelineSegments,
      totalDurationSeconds: audio.duration,
    });
    if (!started.ok) {
      if (started.error.code === 'CANCELLED') return null;
      throw new Error(started.error.message);
    }
    job = started.data;
    signal?.throwIfAborted();

    const [width, height] = visualDimensions(scene.aspect, quality);
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { alpha: useAlpha });
    if (!context) throw new Error('Не удалось создать холст для экспорта.');
    const renderer = new VisualizerRenderer();
    const analysis = offlineVisualSignal(audio);
    await renderer.loadImages(scene);

    for (let i = 0; i < frames; i++) {
      signal?.throwIfAborted();
      const time = i / fps;
      renderer.draw(
        context,
        scene,
        analysis(time),
        width,
        height,
        time + startOffsetSeconds,
        1 / fps,
        forceTransparent ? { forceTransparent: true } : undefined,
      );
      const blob = await canvas.convertToBlob(useAlpha ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.93 });
      const wrote = await window.bcut.visualizerFrame(job, new Uint8Array(await blob.arrayBuffer()));
      if (!wrote.ok) throw new Error(wrote.error.message);
      if (i % 4 === 0 || i === frames - 1) progress?.((i + 1) / frames);
    }
    signal?.throwIfAborted();
    const done = await window.bcut.visualizerFinish(job);
    if (!done.ok) throw new Error(done.error.message);
    job = undefined;
    return done.data.filePath;
  } catch (error) {
    if (signal?.aborted) return null;
    throw error;
  } finally {
    signal?.removeEventListener('abort', cancel);
    if (job) await window.bcut.visualizerCancel(job).catch(() => undefined);
  }
}

export async function exportVisualizerVideo(
  project: Project, scene: VisualizerScene, options: Pick<VisualizerExportSetup, 'quality' | 'fps'> & { loopOnly: boolean },
  signal: AbortSignal, progress: (value: number) => void,
): Promise<string | null> {
  const ui = useUIStore.getState();
  if (ui.exporting) throw new Error('Дождись завершения текущего экспорта.');
  ui.setExporting(true);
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
    const backgroundVideo = buildBackgroundVideoSetup(project, scene);
    return await renderAndEncodeVisualizer({
      scene,
      audio,
      wav: encodeWav16(audio, false),
      name: project.name + ' — ' + scene.title,
      quality: options.quality,
      fps: options.fps,
      startOffsetSeconds: (range?.startBeat ?? 0) * 60 / project.bpm,
      backgroundVideo,
      signal,
      progress,
    });
  } finally {
    ui.setExporting(false);
  }
}

/**
 * Renders the project visualizer transparently on top of timeline video clips (or black if none).
 */
export async function exportTimelineOverlayVideo(options: {
  project: Project;
  audio: AudioBuffer;
  wav: Uint8Array;
  aspect: VisualAspect;
  segments: VideoExportSegment[];
  quality?: 720 | 1080;
  fps?: 24 | 30 | 60;
}): Promise<string | null> {
  const baseScene = options.project.visualizer ?? visualPreset('video_hud');
  const scene: VisualizerScene = { ...baseScene, aspect: options.aspect };
  return renderAndEncodeVisualizer({
    scene,
    audio: options.audio,
    wav: options.wav,
    name: (options.project.name || 'beatcut-video') + ' — visualizer',
    quality: options.quality ?? 1080,
    fps: options.fps ?? 30,
    startOffsetSeconds: 0,
    forceTransparent: options.segments.length > 0,
    timelineSegments: options.segments,
  });
}
