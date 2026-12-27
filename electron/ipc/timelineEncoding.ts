import { videoSize } from '../../src/shared/videoMotion';
import { spawn } from 'node:child_process';
import type { ExportVideoOptions, VideoExportSegment } from '../../src/shared/types/ipc';
import type { VideoFilterPreset } from '../../src/shared/types/project';

function ffmpegVideoFilter(filter: VideoFilterPreset): string {
  switch (filter) {
    case 'bw':
      return ',hue=s=0';
    case 'warm':
      return ',colorbalance=rs=0.14:gs=0.04:bs=-0.14';
    case 'cool':
      return ',colorbalance=rs=-0.12:gs=0.02:bs=0.15';
    case 'contrast':
      return ',eq=contrast=1.28:brightness=0.02';
    case 'vivid':
      return ',eq=saturation=1.42:contrast=1.1';
    case 'vignette':
      return ',vignette=PI/4';
    default:
      return '';
  }
}

export function timelineGraph(
  segments: VideoExportSegment[],
  width: number,
  height: number,
  fps: number,
  duration: number,
) {
  if (!Number.isFinite(duration) || duration <= 0) throw Error('Некорректная длина видео');
  const args: string[] = [];
  const filters = [`color=c=black:s=${width}x${height}:r=${fps}:d=${duration.toFixed(5)}[v0]`];
  const parts = segments.filter((s) => s.durationSeconds > 0 && s.opacity > 0);
  parts.forEach((s, i) => {
    if (
      ![s.startSeconds, s.durationSeconds, s.offsetSeconds, s.playbackRate, s.zoom, s.endZoom ?? s.zoom, s.opacity].every(
        Number.isFinite,
      )
    )
      throw Error('Проверь параметры клипа');
    const rate = Math.min(4, Math.max(0.25, s.playbackRate));
    const zoom = Math.min(2, Math.max(1, s.zoom));
    const endZoom = Math.min(2, Math.max(1, s.endZoom ?? zoom));
    const factor = zoom === endZoom ? String(zoom)
      : `(${zoom}+(${endZoom}-${zoom})*min(1,t/${s.durationSeconds.toFixed(7)}))`;
    const start = Math.max(0, s.startSeconds).toFixed(5);
    const end = (s.startSeconds + s.durationSeconds).toFixed(5);
    args.push(
      '-threads',
      '1',
      '-ss',
      Math.max(0, s.offsetSeconds).toFixed(5),
      '-t',
      (s.durationSeconds * rate + 0.05).toFixed(5),
      '-i',
      s.filePath,
    );
    const size =
      s.fit === 'cover'
        ? `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`
        : `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black`;
    const beat = Number(s.pulseSeconds);
    const pulse =
      Number.isFinite(beat) && beat >= 0.2 && beat <= 2 && Number.isFinite(s.phaseSeconds)
        ? `*(1+0.055*exp(-12*mod(t+${Number(s.phaseSeconds).toFixed(5)},${beat.toFixed(6)})))`
        : '';
    const scale =
      zoom > 1 || endZoom > 1 || pulse
        ? `,scale=w='2*ceil(iw*${factor}${pulse}/2)':h='2*ceil(ih*${factor}${pulse}/2)':eval=frame,crop=${width}:${height}`
        : '';
    const alpha = s.opacity < 1 ? `,format=yuva420p,colorchannelmixer=aa=${s.opacity.toFixed(4)}` : '';
    filters.push(
      `[${i}:v]setpts=(PTS-STARTPTS)/${rate},fps=${fps},${size}${scale}${ffmpegVideoFilter(s.filter)},setsar=1${alpha},setpts=PTS+${start}/TB[c${i}]`,
    );
    filters.push(`[v${i}][c${i}]overlay=eof_action=pass:enable='gte(t,${start})*lt(t,${end})'[v${i + 1}]`);
  });
  return { args, filters, label: 'v' + parts.length, inputs: parts.length };
}

export async function encodeMp4(
  bin: string,
  options: ExportVideoOptions,
  wavPath: string,
  outputPath: string,
): Promise<void> {
  const { width, height } = videoSize(options.aspect, options.quality);
  const fps = options.fps === 24 || options.fps === 25 || options.fps === 60 ? options.fps : 30;
  const graph = timelineGraph(options.segments, width, height, fps, options.totalDurationSeconds);
  const args = [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    ...graph.args,
    '-i',
    wavPath,
    '-filter_complex_threads',
    '2',
  ];
  const filters = graph.filters;
  const audioInputIdx = graph.inputs;
  args.push(
    '-filter_complex',
    filters.join(';'),
    '-map',
    '[' + graph.label + ']',
    '-map',
    `${audioInputIdx}:a`,
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '21',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '256k',
    '-shortest',
    '-movflags',
    '+faststart',
    '-f',
    'mp4',
    outputPath,
  );

  await new Promise<void>((resolve, reject) => {
    const proc = spawn(bin, args, { windowsHide: true });
    let stderr = '';
    proc.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-4000);
    });
    proc.once('error', reject);
    proc.once('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr || `FFmpeg code ${code}`))));
  });
}
