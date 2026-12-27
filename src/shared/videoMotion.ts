import type { ClipVideoSettings } from './types/project';
import { clamp } from './defaults';

export function zoomAt(video: ClipVideoSettings | undefined, fraction: number) {
  const start = clamp(video?.zoom ?? 1, 1, 2);
  const end = clamp(video?.endZoom ?? start, 1, 2);
  return start + (end - start) * clamp(fraction, 0, 1);
}

export function frameStep(beat: number, bpm: number, fps: number, direction: -1 | 1) {
  const frame = beat * 60 * fps / bpm;
  const next = direction > 0 ? Math.floor(frame + 1e-6) + 1 : Math.ceil(frame - 1e-6) - 1;
  return Math.max(0, next * bpm / (60 * fps));
}

export function videoSize(aspect: '16:9' | '9:16' | '1:1', quality: 720 | 1080 = 720) {
  const side = quality === 1080 ? 1080 : 720;
  const long = side === 1080 ? 1920 : 1280;
  if (aspect === '1:1') return { width: 1080, height: 1080 };
  return aspect === '9:16' ? { width: side, height: long } : { width: long, height: side };
}
