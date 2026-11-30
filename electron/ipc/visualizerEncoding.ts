import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import type { VideoExportSegment, VisualizerBackgroundVideoSetup } from '../../src/shared/types/ipc';
import { buildSegmentFilter } from './mediaHandlers';

export interface VisualizerEncoderOptions {
  transparent?: boolean;
  backgroundVideo?: VisualizerBackgroundVideoSetup;
  timelineSegments?: VideoExportSegment[];
  totalDurationSeconds?: number;
}

export function startVisualizerEncoder(
  ffmpeg: string,
  audio: string,
  output: string,
  fps: number,
  size: [number, number],
  extra: VisualizerEncoderOptions = {},
) {
  const [width, height] = size;
  const segments = (extra.timelineSegments ?? []).filter((s) => s.durationSeconds > 0.04);
  const usePng = Boolean(extra.transparent || extra.backgroundVideo || segments.length > 0);
  const args: string[] = [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'image2pipe', '-framerate', String(fps), '-vcodec', usePng ? 'png' : 'mjpeg', '-i', 'pipe:0',
  ];

  let videoMap = '0:v:0';
  let audioIndex = 1;
  const filters: string[] = [];

  if (segments.length > 0) {
    const sorted = [...segments].sort((a, b) => a.startSeconds - b.startSeconds);
    const totalDur = Math.max(0.5, extra.totalDurationSeconds ?? 30);
    filters.push(`color=c=black:s=${width}x${height}:r=${fps}:d=${totalDur.toFixed(3)}[base]`);
    let prevLabel = 'base';
    sorted.forEach((seg, idx) => {
      if (seg.loop) args.push('-stream_loop', '-1');
      args.push('-i', seg.filePath);
      const inputIdx = idx + 1;
      filters.push(buildSegmentFilter(seg, inputIdx, width, height, fps));
      const end = seg.startSeconds + seg.durationSeconds;
      const outLabel = `ov${idx}`;
      filters.push(
        `[${prevLabel}][v${inputIdx}]overlay=0:0:enable='between(t,${seg.startSeconds.toFixed(3)},${end.toFixed(3)})':eof_action=pass[${outLabel}]`,
      );
      prevLabel = outLabel;
    });
    filters.push(`[${prevLabel}][0:v]overlay=0:0:shortest=1:format=auto,format=yuv420p[vout]`);
    audioIndex = sorted.length + 1;
    videoMap = '[vout]';
  } else if (extra.backgroundVideo) {
    const bg = extra.backgroundVideo;
    if (bg.loop) args.push('-stream_loop', '-1');
    if (bg.offsetSeconds > 0.01) args.push('-ss', bg.offsetSeconds.toFixed(3));
    args.push('-i', bg.filePath);
    audioIndex = 2;
    const rate = Math.min(4, Math.max(0.25, bg.playbackRate || 1));
    const fitChain = bg.fit === 'contain'
      ? `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black`
      : `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`;
    const blur = bg.blur > 0.2 ? `,gblur=sigma=${Math.min(24, bg.blur).toFixed(1)}:steps=2` : '';
    const dimBright = (-Math.min(0.9, Math.max(0, bg.dim)) * 0.45).toFixed(3);
    const sat = Math.min(2, Math.max(0, bg.saturate ?? 1)).toFixed(3);
    const eq = (bg.dim > 0.01 || Math.abs((bg.saturate ?? 1) - 1) > 0.02)
      ? `,eq=saturation=${sat}:brightness=${dimBright}`
      : '';
    const hold = bg.loop ? '' : `,tpad=stop_mode=clone:stop_duration=${Math.max(1, extra.totalDurationSeconds ?? 900).toFixed(1)}`;
    filters.push(
      `[1:v]setpts=(PTS-STARTPTS)/${rate.toFixed(4)},${fitChain},fps=${fps}${blur}${eq}${hold},setsar=1,format=yuv420p[bg]`,
      `[bg][0:v]overlay=0:0:shortest=1:format=auto,format=yuv420p[vout]`,
    );
    videoMap = '[vout]';
  } else if (usePng) {
    filters.push(
      `color=c=black:s=${width}x${height}:r=${fps}[base]`,
      `[base][0:v]overlay=0:0:shortest=1:format=auto,format=yuv420p[vout]`,
    );
    videoMap = '[vout]';
  }

  args.push('-i', audio);
  if (filters.length > 0) {
    args.push('-filter_complex', filters.join(';'));
  } else {
    args.push('-vf', `scale=${width}:${height},setsar=1`);
  }
  args.push(
    '-map', videoMap, '-map', `${audioIndex}:a:0`,
    '-c:v', 'libx264', '-profile:v', 'high',
    '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '19',
    '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', output,
  );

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
