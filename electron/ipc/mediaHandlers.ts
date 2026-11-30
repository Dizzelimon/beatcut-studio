import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ffmpegStatic from 'ffmpeg-static';
import {
  IPC,
  type ExportAudioResult,
  type ExportVideoOptions,
  type GeneratedAudio,
  type UnsavedChoice,
  type IpcErrorCode,
  type IpcResult,
  type PreparedMedia,
  type ProjectOpenResult,
  type ProjectSaveResult,
  type VideoExportSegment,
} from '../../src/shared/types/ipc';
import type { Project, VideoFilterPreset } from '../../src/shared/types/project';
import { readProjectFiles, writeAtomically, writeProjectFiles } from './projectFiles';

const AUDIO_EXTS = new Set(['.wav', '.mp3', '.ogg', '.flac', '.m4a', '.aac', '.opus', '.weba']);
const CONVERT_AUDIO_EXTS = new Set(['.aif', '.aiff', '.wma', '.caf', '.ac3', '.amr', '.mka']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mkv', '.mov', '.avi', '.m4v']);

const tempDir = path.join(os.tmpdir(), 'beatcut-studio-cache');
const authorizedPaths = new Set<string>();

export function authorizeMediaPath(filePath: string): void {
  if (filePath) authorizedPaths.add(path.resolve(filePath));
}

export function isAuthorizedMediaPath(filePath: string): boolean {
  return Boolean(filePath) && authorizedPaths.has(path.resolve(filePath));
}

function fail<T>(code: IpcErrorCode, message: string): IpcResult<T> {
  return { ok: false, error: { code, message } };
}

function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data };
}

export function resolveFfmpegPath(): string | null {
  if (!ffmpegStatic) return null;
  if (app.isPackaged) {
    return ffmpegStatic.replace('app.asar', 'app.asar.unpacked');
  }
  return ffmpegStatic;
}

export async function extractAudioWithFfmpeg(inputPath: string, outputPath: string): Promise<IpcResult<string>> {
  const bin = resolveFfmpegPath();
  if (!bin) {
    return fail('FFMPEG_MISSING', 'Не найден встроенный FFmpeg. Переустанови зависимости через npm install.');
  }

  return new Promise((resolve) => {
    const args = ['-y', '-i', inputPath, '-vn', '-acodec', 'pcm_s16le', '-ar', '44100', '-ac', '2', outputPath];
    const proc = spawn(bin, args, { windowsHide: true });
    let stderr = '';

    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    proc.on('error', () => {
      resolve(fail('FFMPEG_FAILED', 'Не удалось запустить FFmpeg для извлечения звука из видео.'));
    });

    proc.on('close', (code) => {
      if (code === 0) {
        authorizeMediaPath(outputPath);
        resolve(ok(outputPath));
        return;
      }
      const lower = stderr.toLowerCase();
      if (lower.includes('does not contain any stream') || lower.includes('matches no streams')) {
        resolve(fail('NO_AUDIO_STREAM', 'В этом видео нет звуковой дорожки.'));
      } else {
        resolve(fail('FFMPEG_FAILED', 'Не получилось достать звук из файла — он повреждён или неподдерживаемого формата.'));
      }
    });
  });
}

async function encodeMp3(bin: string, wavPath: string, outputPath: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const args = [
      '-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-i', wavPath,
      '-codec:a', 'libmp3lame', '-b:a', '320k', '-f', 'mp3', outputPath,
    ];
    const proc = spawn(bin, args, { windowsHide: true, stdio: 'ignore' });
    proc.once('error', reject);
    proc.once('close', (code) => code === 0 ? resolve() : reject(new Error(`FFmpeg code: ${code}`)));
  });
}

function ffmpegVideoFilter(filter: VideoFilterPreset): string {
  switch (filter) {
    case 'bw': return ',hue=s=0';
    case 'warm': return ',colorbalance=rs=0.14:gs=0.04:bs=-0.14';
    case 'cool': return ',colorbalance=rs=-0.12:gs=0.02:bs=0.15';
    case 'contrast': return ',eq=contrast=1.28:brightness=0.02';
    case 'vivid': return ',eq=saturation=1.42:contrast=1.1';
    case 'vignette': return ',vignette=PI/4';
    default: return '';
  }
}

function aspectDimensions(aspect: ExportVideoOptions['aspect']): { width: number; height: number } {
  if (aspect === '9:16') return { width: 720, height: 1280 };
  if (aspect === '1:1') return { width: 1080, height: 1080 };
  return { width: 1280, height: 720 };
}

export function buildSegmentFilter(
  seg: VideoExportSegment,
  index: number,
  width: number,
  height: number,
  fps = 30,
): string {
  const rate = Math.min(4, Math.max(0.25, seg.playbackRate || 1));
  const zoom = Math.min(2, Math.max(1, seg.zoom || 1));
  const opacity = Math.min(1, Math.max(0, seg.opacity ?? 1));
  const scaledW = Math.round(width * zoom);
  const scaledH = Math.round(height * zoom);
  const fitChain = seg.fit === 'cover'
    ? `scale=${scaledW}:${scaledH}:force_original_aspect_ratio=increase,crop=${width}:${height}`
    : `scale=${scaledW}:${scaledH}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black`;
  const pts = `setpts=(PTS-STARTPTS)/${rate.toFixed(4)}`;
  const shiftPts = seg.startSeconds > 0.001 ? `,setpts=PTS+${seg.startSeconds.toFixed(3)}/TB` : '';
  const fx = ffmpegVideoFilter(seg.filter);
  const alphaChain = opacity < 0.999 ? `,format=rgba,colorchannelmixer=aa=${opacity.toFixed(3)}` : ',format=yuv420p';
  return `[${index}:v]trim=start=${Math.max(0, seg.offsetSeconds).toFixed(3)}:duration=${Math.max(0.05, seg.durationSeconds * rate).toFixed(3)},${pts},${fitChain},fps=${fps}${shiftPts}${fx}${alphaChain},setsar=1[v${index}]`;
}

async function encodeMp4(bin: string, options: ExportVideoOptions, wavPath: string, outputPath: string): Promise<void> {
  const { width, height } = aspectDimensions(options.aspect);
  const segments = options.segments.filter((s) => s.durationSeconds > 0.04);
  const sorted = [...segments].sort((a, b) => a.startSeconds - b.startSeconds);

  const args: string[] = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y'];
  const filters: string[] = [];
  const totalDur = Math.max(0.5, options.totalDurationSeconds);

  // Base black background canvas for the full track duration
  filters.push(`color=c=black:s=${width}x${height}:r=30:d=${totalDur.toFixed(3)}[base]`);

  let prevLabel = 'base';
  sorted.forEach((seg, idx) => {
    if (seg.loop) args.push('-stream_loop', '-1');
    args.push('-i', seg.filePath);
    filters.push(buildSegmentFilter(seg, idx, width, height));
    const end = seg.startSeconds + seg.durationSeconds;
    const outLabel = idx === sorted.length - 1 ? 'vout' : `ov${idx}`;
    filters.push(
      `[${prevLabel}][v${idx}]overlay=0:0:enable='between(t,${seg.startSeconds.toFixed(3)},${end.toFixed(3)})':eof_action=pass[${outLabel}]`,
    );
    prevLabel = outLabel;
  });

  const audioInputIdx = sorted.length;
  args.push('-i', wavPath);
  if (sorted.length === 0) {
    filters.push('[base]copy[vout]');
  }

  args.push(
    '-filter_complex', filters.join(';'),
    '-map', '[vout]',
    '-map', `${audioInputIdx}:a`,
    '-c:v', 'libx264',
    '-preset', 'fast',
    '-crf', '21',
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac',
    '-b:a', '256k',
    '-shortest',
    '-movflags', '+faststart',
    outputPath,
  );

  await new Promise<void>((resolve, reject) => {
    const proc = spawn(bin, args, { windowsHide: true });
    let stderr = '';
    proc.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
    proc.once('error', reject);
    proc.once('close', (code) => code === 0 ? resolve() : reject(new Error(stderr || `FFmpeg code ${code}`)));
  });
}

export async function ensureVideoAudioCached(originalPath: string): Promise<string | null> {
  await fs.mkdir(tempDir, { recursive: true });
  const hash = crypto.createHash('md5').update(originalPath).digest('hex').slice(0, 12);
  const outPath = path.join(tempDir, `${hash}_bundle.wav`);
  try {
    await fs.access(outPath);
    return outPath;
  } catch {
    const res = await extractAudioWithFfmpeg(originalPath, outPath);
    return res.ok ? res.data : null;
  }
}

export function registerMediaHandlers(): void {
  ipcMain.handle(IPC.projectConfirmUnsaved, async (event): Promise<UnsavedChoice> => {
    const options = {
      type: 'warning' as const,
      title: 'Несохранённые изменения',
      message: 'Есть несохранённые изменения. Сохранить проект перед тем, как продолжить?',
      buttons: ['Сохранить', 'Не сохранять', 'Отмена'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    };
    const parent = BrowserWindow.fromWebContents(event.sender);
    const result = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options);
    return result.response === 0 ? 'save' : result.response === 1 ? 'discard' : 'cancel';
  });

  ipcMain.handle(IPC.mediaPickFiles, async (_event, multiple = true): Promise<IpcResult<string[]>> => {
    const res = await dialog.showOpenDialog({
      title: 'Выбери аудио или видео',
      properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: [
        {
          name: 'Аудио и видео',
          extensions: [...AUDIO_EXTS, ...CONVERT_AUDIO_EXTS, ...VIDEO_EXTS].map((ext) => ext.slice(1)),
        },
        { name: 'Все файлы', extensions: ['*'] },
      ],
    });
    if (res.canceled || res.filePaths.length === 0) return fail('CANCELLED', 'Выбор отменён.');
    return ok(res.filePaths);
  });

  ipcMain.handle(IPC.mediaPickVideo, async (event): Promise<IpcResult<{ filePath: string; fileName: string }>> => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const dialogOpts = {
      title: 'Выбери фоновое видео для визуализатора',
      properties: ['openFile'] as ('openFile')[],
      filters: [{ name: 'Видео', extensions: [...VIDEO_EXTS].map((ext) => ext.slice(1)) }],
    };
    const res = parent ? await dialog.showOpenDialog(parent, dialogOpts) : await dialog.showOpenDialog(dialogOpts);
    if (res.canceled || res.filePaths.length === 0) return fail('CANCELLED', 'Выбор отменён.');
    const filePath = res.filePaths[0];
    authorizeMediaPath(filePath);
    return ok({ filePath, fileName: path.basename(filePath) });
  });

  ipcMain.handle(IPC.mediaPrepare, async (_event, filePath: string): Promise<IpcResult<PreparedMedia>> => {
    if (!filePath || typeof filePath !== 'string') {
      return fail('READ_FAILED', 'Не удалось получить путь к файлу.');
    }

    const ext = path.extname(filePath).toLowerCase();
    const baseName = path.basename(filePath, ext);

    try {
      await fs.access(filePath);
    } catch {
      return fail('READ_FAILED', `Файл «${path.basename(filePath)}» не найден на диске.`);
    }

    authorizeMediaPath(filePath);

    if (AUDIO_EXTS.has(ext)) {
      return ok({
        originalPath: filePath,
        playablePath: filePath,
        name: baseName,
        kind: 'audio',
      });
    }

    if (VIDEO_EXTS.has(ext) || CONVERT_AUDIO_EXTS.has(ext)) {
      await fs.mkdir(tempDir, { recursive: true });
      const hash = crypto.createHash('md5').update(filePath).digest('hex').slice(0, 12);
      const outPath = path.join(tempDir, `${hash}_${Date.now()}.wav`);
      const extracted = await extractAudioWithFfmpeg(filePath, outPath);
      if (!extracted.ok) return extracted;
      return ok({
        originalPath: filePath,
        playablePath: extracted.data,
        name: baseName,
        kind: VIDEO_EXTS.has(ext) ? 'video' : 'audio',
      });
    }

    return fail('UNSUPPORTED_FORMAT', `Формат «${ext || 'без расширения'}» не поддерживается. Кидай аудио или видео.`);
  });

  ipcMain.handle(IPC.mediaReadFile, async (_event, filePath: string): Promise<IpcResult<Uint8Array>> => {
    try {
      const buf = await fs.readFile(filePath);
      authorizeMediaPath(filePath);
      return ok(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
    } catch {
      return fail('READ_FAILED', `Не удалось прочитать файл «${path.basename(filePath)}».`);
    }
  });

  ipcMain.handle(
    IPC.projectSave,
    async (_event, project: Project, existingPath: string | null, generated: GeneratedAudio[],
      saveAs: boolean): Promise<IpcResult<ProjectSaveResult>> => {
      let targetPath = saveAs ? null : existingPath;
      if (!targetPath) {
        const safeName = (project.name || 'beatcut-project').replace(/[<>:"/\\|?*]+/g, '_');
        const res = await dialog.showSaveDialog({
          title: 'Сохранить проект BeatCut',
          defaultPath: `${safeName}.bcut`,
          filters: [{ name: 'Проект BeatCut', extensions: ['bcut'] }],
        });
        if (res.canceled || !res.filePath) return fail('CANCELLED', 'Сохранение отменено.');
        targetPath = res.filePath;
      }

      try {
        if (path.extname(targetPath).toLowerCase() !== '.bcut') targetPath += '.bcut';
        await writeProjectFiles(targetPath, existingPath, project, generated);
        return ok({ filePath: targetPath });
      } catch {
        return fail('WRITE_FAILED', 'Не удалось сохранить файл проекта. Проверь права на папку.');
      }
    },
  );

  ipcMain.handle(IPC.projectOpen, async (): Promise<IpcResult<ProjectOpenResult>> => {
    const res = await dialog.showOpenDialog({
      title: 'Открыть проект BeatCut',
      properties: ['openFile'],
      filters: [{ name: 'Проект BeatCut', extensions: ['bcut'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return fail('CANCELLED', 'Открытие отменено.');

    const filePath = res.filePaths[0];
    try {
      const opened = await readProjectFiles(filePath);
      for (const asset of opened.project.assets) {
        if (asset.originalPath) authorizeMediaPath(asset.originalPath);
        if (asset.path) authorizeMediaPath(asset.path);
      }
      if (opened.project.visualizer?.backgroundVideo?.filePath) {
        authorizeMediaPath(opened.project.visualizer.backgroundVideo.filePath);
      }
      for (const gen of opened.generatedPaths) authorizeMediaPath(gen.filePath);
      return ok(opened);
    } catch {
      return fail('INVALID_PROJECT', 'Не удалось открыть проект — файл повреждён.');
    }
  });

  for (const format of ['wav', 'mp3'] as const) {
    ipcMain.handle(format === 'wav' ? IPC.exportWav : IPC.exportMp3,
      async (event, bytes: Uint8Array, suggestedName: string): Promise<IpcResult<ExportAudioResult>> => {
        const label = format.toUpperCase();
        const bin = format === 'mp3' ? resolveFfmpegPath() : null;
        if (format === 'mp3' && !bin) return fail('FFMPEG_MISSING', 'Не найден встроенный FFmpeg.');

        const extension = `.${format}`;
        const safeName = path.basename(suggestedName || 'my-track').replace(/[<>:"/\\|?*]+/g, '_');
        const addExtension = (name: string): string =>
          name.toLowerCase().endsWith(extension) ? name : name + extension;
        const options = {
          title: `Сохранить готовый трек (${label})`,
          defaultPath: addExtension(safeName),
          filters: [{ name: `${label} Аудио`, extensions: [format] }],
        };
        const parent = BrowserWindow.fromWebContents(event.sender);
        const res = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
        if (res.canceled || !res.filePath) return fail('CANCELLED', 'Экспорт отменён.');

        const target = addExtension(res.filePath);
        let temporaryDir: string | undefined;
        let temporaryOutput: string | undefined;
        try {
          if (!bin) {
            await writeAtomically(target, bytes);
          } else {
            temporaryDir = await fs.mkdtemp(path.join(os.tmpdir(), 'beatcut-mp3-'));
            const wav = path.join(temporaryDir, 'mix.wav');
            await fs.writeFile(wav, bytes);
            temporaryOutput = `${target}.${crypto.randomUUID()}.tmp`;
            try {
              await encodeMp3(bin, wav, temporaryOutput);
            } catch {
              return fail('FFMPEG_FAILED', 'FFmpeg не смог собрать MP3. Проверь свободное место и попробуй снова.');
            }
            await fs.rename(temporaryOutput, target);
          }
          return ok({ filePath: target });
        } catch {
          return fail('WRITE_FAILED', `Не удалось сохранить ${label}. Проверь права на папку и свободное место.`);
        } finally {
          if (temporaryDir) await fs.rm(temporaryDir, { recursive: true, force: true }).catch(() => undefined);
          if (temporaryOutput) await fs.rm(temporaryOutput, { force: true }).catch(() => undefined);
        }
      },
    );
  }

  ipcMain.handle(IPC.exportMp4, async (event, options: ExportVideoOptions): Promise<IpcResult<ExportAudioResult>> => {
    const bin = resolveFfmpegPath();
    if (!bin) return fail('FFMPEG_MISSING', 'Не найден встроенный FFmpeg.');
    const safeName = path.basename(options.suggestedName || 'my-video').replace(/[<>:"/\\|?*]+/g, '_');
    const dialogOpts = {
      title: 'Сохранить видео со звуком (MP4)',
      defaultPath: safeName.toLowerCase().endsWith('.mp4') ? safeName : `${safeName}.mp4`,
      filters: [{ name: 'Видео MP4', extensions: ['mp4'] }],
    };
    const parent = BrowserWindow.fromWebContents(event.sender);
    const res = parent ? await dialog.showSaveDialog(parent, dialogOpts) : await dialog.showSaveDialog(dialogOpts);
    if (res.canceled || !res.filePath) return fail('CANCELLED', 'Экспорт видео отменён.');

    const target = res.filePath.toLowerCase().endsWith('.mp4') ? res.filePath : `${res.filePath}.mp4`;
    let temporaryDir: string | undefined;
    let temporaryOutput: string | undefined;
    try {
      temporaryDir = await fs.mkdtemp(path.join(os.tmpdir(), 'beatcut-mp4-'));
      const wav = path.join(temporaryDir, 'mix.wav');
      await fs.writeFile(wav, options.audioWav);
      temporaryOutput = `${target}.${crypto.randomUUID()}.tmp`;
      await encodeMp4(bin, options, wav, temporaryOutput);
      await fs.rename(temporaryOutput, target);
      return ok({ filePath: target });
    } catch {
      return fail('FFMPEG_FAILED', 'Не удалось собрать видео MP4. Проверь исходные видеофайлы и место на диске.');
    } finally {
      if (temporaryDir) await fs.rm(temporaryDir, { recursive: true, force: true }).catch(() => undefined);
      if (temporaryOutput) await fs.rm(temporaryOutput, { force: true }).catch(() => undefined);
    }
  });
}

export async function cleanupTempAudio(): Promise<void> {
  try {
    await fs.rm(tempDir, { recursive: true, force: true });
  } catch {
    /* игнорируем ошибки при закрытии */
  }
}
