import { timelineGraph } from './timelineEncoding';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import type { VisualizerBackgroundVideo } from '../../src/shared/types/ipc';

export type VideoCodecChoice = 'h264_nvenc' | 'h264_amf' | 'h264_qsv' | 'libx264';

let cachedHwCodec: Promise<VideoCodecChoice> | null = null;

function probeCodec(ffmpeg: string, codec: VideoCodecChoice): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(ffmpeg, [
      '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=black:s=256x256:d=0.05',
      '-frames:v', '1', '-pix_fmt', 'yuv420p',
      '-c:v', codec, '-f', 'null', '-',
    ], { windowsHide: true, stdio: 'ignore' });
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      resolve(false);
    }, 3500);
    child.once('error', () => { clearTimeout(timer); resolve(false); });
    child.once('close', (code) => { clearTimeout(timer); resolve(code === 0); });
  });
}

export function detectHardwareVideoEncoder(ffmpeg: string): Promise<VideoCodecChoice> {
  if (cachedHwCodec) return cachedHwCodec;
  cachedHwCodec = (async (): Promise<VideoCodecChoice> => {
    for (const codec of ['h264_nvenc', 'h264_amf', 'h264_qsv'] as const) {
      if (await probeCodec(ffmpeg, codec)) return codec;
    }
    return 'libx264';
  })().catch(() => 'libx264');
  return cachedHwCodec;
}

function codecArgs(codec: VideoCodecChoice): string[] {
  switch (codec) {
    case 'h264_nvenc':
      return ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', '20', '-b:v', '0', '-pix_fmt', 'yuv420p'];
    case 'h264_amf':
      return ['-c:v', 'h264_amf', '-quality', 'balanced', '-rc', 'cqp', '-qp_i', '20', '-qp_p', '20', '-pix_fmt', 'yuv420p'];
    case 'h264_qsv':
      return ['-c:v', 'h264_qsv', '-preset', 'fast', '-global_quality', '20', '-pix_fmt', 'yuv420p'];
    default:
      return ['-c:v', 'libx264', '-profile:v', 'high', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p'];
  }
}

export function startVisualizerEncoder(
  ffmpeg: string,
  audio: string,
  output: string,
  fps: number,
  size: [number, number],
  frameFormat: 'jpeg' | 'png' | 'rawvideo' = 'jpeg',
  backgroundVideo?: VisualizerBackgroundVideo,
  videoCodec: VideoCodecChoice = 'libx264',
) {
  const [w, h] = size;
  const pipeInputArgs = frameFormat === 'rawvideo'
    ? ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-r', String(fps), '-i', 'pipe:0']
    : ['-f', 'image2pipe', '-framerate', String(fps), '-vcodec', frameFormat === 'png' ? 'png' : 'mjpeg', '-i', 'pipe:0'];

  const vCodec = codecArgs(videoCodec);
  let args: string[];

  if (backgroundVideo) {
    const bgArgs: string[] = [];
    if (backgroundVideo.loop) bgArgs.push('-stream_loop', '-1');
    if (backgroundVideo.startOffsetSeconds && backgroundVideo.startOffsetSeconds > 0) {
      bgArgs.push('-ss', backgroundVideo.startOffsetSeconds.toFixed(3));
    }
    bgArgs.push('-i', backgroundVideo.path);

    const fitFilter = backgroundVideo.fit === 'cover'
      ? `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`
      : `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black`;
    const blur = Math.min(20, Math.max(0, backgroundVideo.blur || 0));
    const blurFilter = blur > 0 ? `,boxblur=${Math.max(1, Math.round(blur))}:1` : '';
    const dim = Math.min(0.9, Math.max(0, backgroundVideo.dim || 0));
    const dimFactor = (1 - dim).toFixed(3);
    const dimFilter = dim > 0 ? `,colorchannelmixer=rr=${dimFactor}:gg=${dimFactor}:bb=${dimFactor}` : '';

    const timeline = backgroundVideo.timeline;
    const graph = timeline && timelineGraph(timeline.segments, w, h, fps, timeline.duration);
    const videoInputs = graph?.inputs ?? 1;
    const fgFilter = frameFormat === 'rawvideo'
      ? `[${videoInputs}:v]setsar=1[fg]`
      : `[${videoInputs}:v]scale=${w}:${h},setsar=1,format=rgba[fg]`;

    const filterComplex = [
      ...(graph?.filters ?? []),
      graph ? `[${graph.label}]setsar=1${blurFilter}${dimFilter}[bg]` : `[0:v]${fitFilter},fps=${fps},setsar=1${blurFilter}${dimFilter}[bg]`,
      fgFilter,
      `[bg][fg]overlay=0:0:shortest=1:format=auto,format=yuv420p[vout]`,
    ].join(';');

    args = [
      '-hide_banner', '-loglevel', 'error', '-y',
      ...(graph?.args ?? bgArgs),
      ...pipeInputArgs,
      '-i', audio,
      '-filter_complex_threads', '2', '-filter_complex', filterComplex,
      '-map', '[vout]', '-map', `${videoInputs + 1}:a:0`,
      ...vCodec,
      '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', output,
    ];
  } else {
    const vf = frameFormat === 'rawvideo'
      ? 'setsar=1,format=yuv420p'
      : `scale=${w}:${h},setsar=1`;
    args = [
      '-hide_banner', '-loglevel', 'error', '-y',
      ...pipeInputArgs,
      '-i', audio, '-map', '0:v:0', '-map', '1:a:0',
      '-vf', vf,
      ...vCodec,
      '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', output,
    ];
  }

  const child = spawn(ffmpeg, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  let errors = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => { errors = (errors + chunk).slice(-3000); });
  child.stdin.on('error', () => undefined);
  const result = new Promise<{ success: boolean; errors: string }>((resolve) => {
    child.on('error', (error) => { errors = error.message; });
    child.once('close', (code) => resolve({ success: code === 0, errors }));
  });
  return {
    done: result,
    codec: videoCodec,
    write: (frame: Uint8Array) => new Promise<void>((resolve, reject) => {
      if (child.stdin.destroyed || child.stdin.writableEnded) {
        reject(new Error(errors || 'FFmpeg остановился.'));
        return;
      }
      let settled = false;
      const done = (err?: Error | null) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (err) reject(err);
        else resolve();
      };
      const onDrain = () => done();
      const onClose = () => done(new Error(errors || 'FFmpeg остановился.'));
      const cleanup = () => {
        child.stdin.removeListener('drain', onDrain);
        child.stdin.removeListener('close', onClose);
        child.stdin.removeListener('error', onClose);
      };
      const ok = child.stdin.write(frame, (error) => {
        if (error) done(error);
        else if (ok) done();
      });
      if (!ok) {
        child.stdin.once('drain', onDrain);
        child.stdin.once('close', onClose);
        child.stdin.once('error', onClose);
      }
    }),
    finish: () => { child.stdin.end(); },
    cancel: () => { child.stdin.destroy(); if (child.exitCode === null && child.signalCode === null) child.kill(); },
  };
}

export async function removeRenderFiles(paths: string[]): Promise<void> {
  await Promise.all(paths.map((path) => fs.rm(path, { recursive: true, force: true }).catch(() => undefined)));
}
