import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';

export function startVisualizerEncoder(ffmpeg: string, audio: string, output: string, fps: number, size: [number, number]) {
  const child = spawn(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'image2pipe', '-framerate', String(fps), '-vcodec', 'mjpeg', '-i', 'pipe:0',
    '-i', audio, '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'libx264', '-profile:v', 'high', '-vf', `scale=${size[0]}:${size[1]},setsar=1`,
    '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '19',
    '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', output,
  ], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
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
