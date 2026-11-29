import { encodeWav16, renderProjectToBuffer } from '@audio/WavExporter';
import type { AudioClip, Project } from '@shared/types/project';
import type { ExportLoudnessMode, LoopRegion } from '@shared/types/audio';
import { visualDimensions, type VisualizerScene } from '@shared/visualizer';
import { offlineVisualSignal } from '@visualizer/audio';
import { VisualizerRenderer } from '@visualizer/render';
import { base64Chunk } from './storage';
import { safeName } from './projectArchive';

interface AndroidVisualVideo {
  start(width: number, height: number, fps: number, frames: number, sampleRate: number, audioFrames: number): string | null;
  audio(encoded: string): boolean;
  frame(encoded: string): string | null;
  finish(name: string): string | null;
  cancel(): void;
}

declare global {
  interface Window { BeatCutVideo?: AndroidVisualVideo }
}

export const MOBILE_VISUAL_DURATION = 180;

function frameImage(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => {
    if (!blob) { reject(new Error('Холст не сформировал видеокадр.')); return; }
    const file = new FileReader();
    file.onload = () => resolve(String(file.result).split(',', 2)[1] ?? '');
    file.onerror = () => reject(new Error('Не удалось прочитать видеокадр.'));
    file.readAsDataURL(blob);
  }, 'image/jpeg', .9));
}

export async function saveVisualVideo(project: Project, scene: VisualizerScene, config: {
  fps: 24 | 30 | 60; quality: 720 | 1080; loop?: LoopRegion; normalize: ExportLoudnessMode;
}, signal: AbortSignal, update: (value: number) => void): Promise<boolean> {
  const bridge = window.BeatCutVideo;
  if (!bridge) throw new Error('Экспорт MP4 доступен в приложении BeatCut для Android.');
  const range = config.loop?.enabled ? config.loop : undefined;
  const anySolo = project.tracks.some((track) => track.solo);
  const audible = project.tracks.filter((track) => anySolo ? track.solo : !track.muted);
  const endBeat = (clip: AudioClip) => clip.startBeat + clip.durationBeats;
  const end = range?.endBeat ?? audible.reduce((next, track) => track.clips.reduce((last, clip) => Math.max(last, endBeat(clip)), next), 0);
  const start = range?.startBeat ?? 0;
  if ((end - start) * 60 / project.bpm > MOBILE_VISUAL_DURATION) {
    throw new Error('На Android можно экспортировать до трёх минут за раз. Включи петлю на нужном участке.');
  }
  let started = false;
  try {
    signal.throwIfAborted();
    const audio = await renderProjectToBuffer(project, { range, normalize: config.normalize, tailSeconds: 0 });
    signal.throwIfAborted();
    const frames = Math.min(config.fps * MOBILE_VISUAL_DURATION, Math.ceil(audio.duration * config.fps));
    const [w, h] = visualDimensions(scene.aspect, config.quality);
    const unsupported = bridge.start(w, h, config.fps, frames, audio.sampleRate, audio.length);
    if (unsupported) throw new Error(unsupported);
    started = true;
    const pcm = encodeWav16(audio, false).subarray(44);
    const chunkSize = 48 * 1024;
    for (let offset = 0; offset < pcm.length; offset += chunkSize) {
      signal.throwIfAborted();
      if (!bridge.audio(base64Chunk(pcm.subarray(offset, offset + chunkSize)))) throw new Error('Не удалось передать звук на кодирование.');
      if (offset % (chunkSize * 12) === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Не удалось создать видеокадр.');
    const renderer = new VisualizerRenderer();
    await renderer.loadImages(scene);
    const analysis = offlineVisualSignal(audio);
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      const time = i / config.fps;
      renderer.draw(context, scene, analysis(time), w, h, time + start * 60 / project.bpm, 1 / config.fps);
      const image = await frameImage(canvas);
      signal.throwIfAborted();
      const failed = bridge.frame(image);
      if (failed) throw new Error(failed);
      if (i % 4 === 0 || i === frames - 1) update((i + 1) / frames);
    }
    signal.throwIfAborted();
    const failed = bridge.finish(safeName(`${project.name} — ${scene.title}`) + '.mp4');
    if (failed) throw new Error(failed);
    started = false;
    return true;
  } catch (error) {
    if (signal.aborted) return false;
    throw error;
  } finally {
    if (started) bridge.cancel();
  }
}
