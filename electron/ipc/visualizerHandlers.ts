import { BrowserWindow, dialog, ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { IPC, type ExportAudioResult, type IpcResult, type VisualizerExportSetup } from '../../src/shared/types/ipc';
import { VISUAL_ASPECTS, VISUAL_EXPORT_MAX_SECONDS, visualDimensions } from '../../src/shared/visualizer';
import { resolveFfmpegPath, isAuthorizedMediaPath } from './mediaHandlers';
import { detectHardwareVideoEncoder, removeRenderFiles, startVisualizerEncoder } from './visualizerEncoding';

interface RenderJob {
  id: string;
  ownerId: number;
  target: string;
  temporary: string;
  workspace: string;
  encoder: ReturnType<typeof startVisualizerEncoder>;
  frameFormat: 'jpeg' | 'png' | 'rawvideo';
  expectedRawBytes: number;
  frames: number;
  expected: number;
  busy: boolean;
  cancelled: boolean;
  removeWatch: () => void;
  idle: ReturnType<typeof setTimeout>;
}

const jobs = new Map<number, RenderJob>();
const choosing = new Set<number>();
const success = <T>(data: T): IpcResult<T> => ({ ok: true, data });
const failure = <T>(message: string, code: 'FFMPEG_FAILED' | 'FFMPEG_MISSING' | 'WRITE_FAILED' | 'CANCELLED' = 'FFMPEG_FAILED'): IpcResult<T> =>
  ({ ok: false, error: { code, message } });

function validSetup(options: VisualizerExportSetup): boolean {
  if (!options || !(options.wav instanceof Uint8Array) || options.wav.length < 44 || options.wav.length > 185_000_000
    || !VISUAL_ASPECTS.includes(options.aspect) || (options.quality !== 720 && options.quality !== 1080)
    || (options.fps !== 24 && options.fps !== 30 && options.fps !== 60)
    || !Number.isInteger(options.frames) || options.frames < 1 || options.frames > options.fps * VISUAL_EXPORT_MAX_SECONDS
    || typeof options.name !== 'string') return false;
  if (options.frameFormat !== undefined && options.frameFormat !== 'jpeg' && options.frameFormat !== 'png' && options.frameFormat !== 'rawvideo') return false;
  if (options.backgroundVideo) {
    const bg = options.backgroundVideo;
    if (bg.timeline && (!Array.isArray(bg.timeline.segments) || !Number.isFinite(bg.timeline.duration)
      || bg.timeline.duration < 0 || bg.timeline.duration > VISUAL_EXPORT_MAX_SECONDS + .01
      || bg.timeline.segments.some(s => !s || typeof s.filePath !== 'string' || !isAuthorizedMediaPath(s.filePath)))) return false;
    if (typeof bg.path !== 'string' || !bg.path.trim() || (bg.fit !== 'cover' && bg.fit !== 'contain')
      || !Number.isFinite(bg.dim) || !Number.isFinite(bg.blur) || typeof bg.loop !== 'boolean') return false;
  }
  const header = new DataView(options.wav.buffer, options.wav.byteOffset, options.wav.byteLength);
  const rate = header.getUint32(24, true);
  const channels = header.getUint16(22, true);
  const dataSize = header.getUint32(40, true);
  return header.getUint32(0) === 0x52494646 && header.getUint32(8) === 0x57415645
    && (rate === 44100 || rate === 48000) && (channels === 1 || channels === 2)
    && header.getUint16(34, true) === 16 && dataSize === options.wav.length - 44
    && Math.abs(dataSize / (2 * channels * rate) * options.fps - options.frames) <= 1.01;
}

function validFrameBytes(frame: Uint8Array, format: 'jpeg' | 'png' | 'rawvideo', expectedRawBytes: number): boolean {
  if (!(frame instanceof Uint8Array) || frame.length < 8) return false;
  if (format === 'rawvideo') {
    return frame.length === expectedRawBytes;
  }
  if (format === 'png') {
    return frame.length <= 16 * 1024 * 1024
      && frame[0] === 0x89 && frame[1] === 0x50 && frame[2] === 0x4E && frame[3] === 0x47;
  }
  return frame.length <= 6 * 1024 * 1024
    && frame[0] === 255 && frame[1] === 216
    && frame[frame.length - 2] === 255 && frame[frame.length - 1] === 217;
}

function forget(job: RenderJob) {
  clearTimeout(job.idle);
  job.removeWatch();
  if (jobs.get(job.ownerId) === job) jobs.delete(job.ownerId);
}

async function cancel(job: RenderJob) {
  if (job.cancelled) return;
  job.cancelled = true;
  forget(job);
  job.encoder.cancel();
  await job.encoder.done;
  await removeRenderFiles([job.temporary, job.workspace]);
}

export function registerVisualizerHandlers() {
  ipcMain.handle(IPC.visualizerStart, async (event, options: VisualizerExportSetup): Promise<IpcResult<string>> => {
    const sender = event.sender;
    const ownerId = sender.id;
    if (jobs.has(ownerId) || choosing.has(ownerId)) return failure('Экспорт визуализации уже идёт.');
    if (!validSetup(options)) return failure('Параметры видео или дорожка звука повреждены.');
    if (options.backgroundVideo) {
      try {
        await fs.access(options.backgroundVideo.path);
      } catch {
        return failure('Фоновое видео не найдено на диске. Выбери файл заново.');
      }
    }
    const ffmpeg = resolveFfmpegPath();
    if (!ffmpeg) return failure('Встроенный FFmpeg не найден.', 'FFMPEG_MISSING');
    const parent = BrowserWindow.fromWebContents(sender);
    if (!parent) return failure('Окно редактора закрыто.', 'CANCELLED');
    choosing.add(ownerId);
    let workspace: string | undefined;
    let temporary: string | undefined;
    try {
      const name = options.name.slice(0, 120).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim() || 'BeatCut';
      const { canceled, filePath } = await dialog.showSaveDialog(parent, {
        title: 'Сохранить визуализацию',
        defaultPath: name + '.mp4', filters: [{ name: 'Видео MP4', extensions: ['mp4'] }],
      });
      if (canceled || !filePath || sender.isDestroyed()) return failure('Экспорт отменён.', 'CANCELLED');
      const target = /\.mp4$/i.test(filePath) ? filePath : filePath + '.mp4';
      const inputs = options.backgroundVideo?.timeline?.segments.map(s => s.filePath) ?? [options.backgroundVideo?.path];
      if (inputs.some(p => p && path.resolve(p).toLowerCase() === path.resolve(target).toLowerCase()))
        return failure('Сохрани результат под другим именем, чтобы оставить исходник.', 'WRITE_FAILED');
      workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'beatcut-viz-'));
      const audio = path.join(workspace, 'mix.wav');
      await fs.writeFile(audio, options.wav);
      if (sender.isDestroyed()) {
        await removeRenderFiles([workspace]);
        return failure('Окно редактора закрыто.', 'CANCELLED');
      }
      const id = randomUUID();
      temporary = path.join(path.dirname(target), `.beatcut-${id}.mp4`);
      const dims = visualDimensions(options.aspect, options.quality);
      const frameFormat = options.frameFormat ?? 'rawvideo';
      const videoCodec = options.useGpu !== false ? await detectHardwareVideoEncoder(ffmpeg) : 'libx264';
      const encoder = startVisualizerEncoder(
        ffmpeg, audio, temporary, options.fps,
        dims,
        frameFormat,
        options.backgroundVideo,
        videoCodec,
      );
      const onDestroy = () => { void cancel(job); };
      const job: RenderJob = {
        id, ownerId, target, temporary, workspace, encoder, frameFormat,
        expectedRawBytes: dims[0] * dims[1] * 4,
        frames: 0, expected: options.frames,
        busy: false, cancelled: false, removeWatch: () => sender.removeListener('destroyed', onDestroy),
        idle: setTimeout(() => { void cancel(job); }, 90_000),
      };
      job.idle.unref();
      sender.once('destroyed', onDestroy);
      jobs.set(ownerId, job);
      return success(id);
    } catch {
      await removeRenderFiles([workspace, temporary].filter((value): value is string => Boolean(value)));
      return failure('Не удалось подготовить временные файлы экспорта.', 'WRITE_FAILED');
    } finally {
      choosing.delete(ownerId);
    }
  });

  ipcMain.handle(IPC.visualizerFrame, async (event, id: string, frame: Uint8Array): Promise<IpcResult<number>> => {
    const job = jobs.get(event.sender.id);
    if (!job || job.id !== id || job.cancelled) return failure('Экспорт остановлен.', 'CANCELLED');
    if (job.busy || job.frames >= job.expected || !validFrameBytes(frame, job.frameFormat, job.expectedRawBytes)) {
      return failure('Получен повреждённый кадр.');
    }
    job.busy = true;
    job.idle.refresh();
    try {
      await job.encoder.write(frame);
      job.frames++;
      return success(job.frames);
    } catch {
      await cancel(job);
      return failure('FFmpeg не удалось записать кадр видео.');
    } finally {
      job.busy = false;
    }
  });

  ipcMain.handle(IPC.visualizerFinish, async (event, id: string): Promise<IpcResult<ExportAudioResult>> => {
    const job = jobs.get(event.sender.id);
    if (!job || job.id !== id || job.cancelled) return failure('Экспорт остановлен.', 'CANCELLED');
    if (job.busy || job.frames !== job.expected) return failure('Получены не все кадры визуализации.');
    job.busy = true;
    job.idle.refresh();
    job.encoder.finish();
    try {
      const { success: encoded } = await job.encoder.done;
      if (job.cancelled) return failure('Экспорт отменён.', 'CANCELLED');
      if (!encoded) return failure('FFmpeg не удалось собрать MP4. Проверь свободное место на диске.');
      forget(job);
      await fs.rename(job.temporary, job.target);
      return success({ filePath: job.target });
    } catch {
      return failure('Не удалось сохранить MP4 в выбранную папку.', 'WRITE_FAILED');
    } finally {
      forget(job);
      await removeRenderFiles([job.temporary, job.workspace]);
    }
  });

  ipcMain.handle(IPC.visualizerCancel, async (event, id: string) => {
    const job = jobs.get(event.sender.id);
    if (job?.id === id) await cancel(job);
  });
}
