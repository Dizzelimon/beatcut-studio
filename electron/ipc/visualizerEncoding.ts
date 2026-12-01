import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import type { VisualizerBackgroundVideo } from '../../src/shared/types/ipc';

export function startVisualizerEncoder(
  ffmpeg: string,
  audio: string,
  output: string,
  fps: number,
  size: [number, number],
  frameFormat: 'jpeg' | 'png' = 'jpeg',
  backgroundVideo?: VisualizerBackgroundVideo,
) {
  const codec = frameFormat === 'png' ? 'png' : 'mjpeg';
  const [w, h] = size;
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

    const filterComplex = [
      `[0:v]${fitFilter},fps=${fps},setsar=1${blurFilter}${dimFilter}[bg]`,
      `[1:v]scale=${w}:${h},setsar=1,format=rgba[fg]`,
      `[bg][fg]overlay=0:0:shortest=1:format=auto,format=yuv420p[vout]`,
    ].join(';');

    args = [
      '-hide_banner', '-loglevel', 'error', '-y',
      ...bgArgs,
      '-f', 'image2pipe', '-framerate', String(fps), '-vcodec', codec, '-i', 'pipe:0',
      '-i', audio,
      '-filter_complex', filterComplex,
      '-map', '[vout]', '-map', '2:a:0',
      '-c:v', 'libx264', '-profile:v', 'high',
      '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '19',
      '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', output,
    ];
  } else {
    args = [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'image2pipe', '-framerate', String(fps), '-vcodec', codec, '-i', 'pipe:0',
      '-i', audio, '-map', '0:v:0', '-map', '1:a:0',
      '-c:v', 'libx264', '-profile:v', 'high', '-vf', `scale=${w}:${h},setsar=1`,
      '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '19',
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
    write: (frame: Uint8Array) => new Promise<void>((resolve, reject) => {
      if (child.stdin.destroyed || child.stdin.writableEnded) {
        reject(new Error(errors || 'FFmpeg остановился.'));
        return;
      }
      child.stdin.write(frame, (error) => error ? reject(error) : resolve());
    }),
    finish: () => { child.stdin.end(); },
    cancel: () => { child.stdin.destroy(); if (child.exitCode === null && child.signalCode === null) child.kill(); },
  };
}

export async function removeRenderFiles(paths: string[]): Promise<void> {
  await Promise.all(paths.map((path) => fs.rm(path, { recursive: true, force: true }).catch(() => undefined)));
}
