import { videoSegments } from '@visualizer/timeline';
import { createClipDefaults } from '@shared/defaults';
import type { Project, MediaAsset } from '@shared/types/project';

export function cutVideo(asset: MediaAsset, bpm: number, step: number, silent: boolean) {
  const end = asset.durationSeconds * bpm / 60;
  const count = step ? Math.ceil(end / step - 1e-8) : 1;
  if (count < 1 || count > 256) throw Error('До 256 фрагментов. Увеличь шаг нарезки.');
  return Array.from({ length: count }, (_, i) => {
    const start = step * i;
    const c = createClipDefaults(asset.id, asset.name, start, step ? Math.min(step, end - start) : end);
    c.offsetSeconds = start * 60 / bpm;
    c.muted = silent;
    return c;
  });
}

// Never use a filesystem path or URL from a project. Only resolve local bundled data.
export function videoTimeline(project: Project) {
  const assets = project.assets.map(a => ({ ...a, originalPath: a.id }));
  const parts = videoSegments({ ...project, assets });
  return (time: number) => {
    const part = parts.find(p => p.startSeconds <= time + 1e-8 && time + 1e-8 < p.startSeconds + p.durationSeconds);
    if (!part) return;
    return { id: part.filePath, time: part.offsetSeconds + Math.max(0, time - part.startSeconds) * part.playbackRate,
      rate: part.playbackRate };
  };
}

function ready(video: HTMLVideoElement, event: 'loadeddata' | 'seeked', signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener(event, done);
      video.removeEventListener('error', fail);
      signal.removeEventListener('abort', fail);
    };
    const done = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(Error('Не удалось прочитать видеокадр. Проверь кодек и файл.')); };
    const timer = setTimeout(fail, 15000);
    video.addEventListener(event, done);
    video.addEventListener('error', fail);
    signal.addEventListener('abort', fail);
  });
}

function decoder() {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  return video;
}

export async function videoDuration(file: File) {
  const video = decoder();
  const url = URL.createObjectURL(file);
  try {
    video.src = url;
    await ready(video, 'loadeddata', new AbortController().signal);
    if (!video.videoWidth || !Number.isFinite(video.duration) || video.duration < .05 || video.duration > 180)
      throw Error('Выбери видео от 0,05 до 180 секунд.');
    return video.duration;
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

export function videoFrames(project: Project, resolve: (id: string) => string | undefined, signal: AbortSignal) {
  const at = videoTimeline(project);
  const video = decoder();
  return {
    async frame(time: number) {
      const part = at(time);
      if (!part) return null;
      const url = resolve(part.id);
      if (!url) throw Error('В проекте отсутствует исходное видео. Открой ZIP с файлами.');
      if (video.src !== url) {
        video.src = url;
        await ready(video, 'loadeddata', signal);
      }
      const target = Math.min(part.time, Math.max(0, video.duration - .001));
      if (Math.abs(video.currentTime - target) > .00001) {
        video.currentTime = target;
        await ready(video, 'seeked', signal);
      }
      return video;
    },
    close() { video.removeAttribute('src'); video.load(); },
  };
}

export function* stereoPcm(audio: AudioBuffer) {
  const channels = [audio.getChannelData(0), audio.getChannelData(1)];
  const chunk = new Uint8Array(48 * 1024);
  const view = new DataView(chunk.buffer);
  let offset = 0;
  for (let i = 0; i < audio.length; i++) {
    for (const channel of channels) {
      view.setInt16(offset, Math.max(-32768, Math.min(32767, Math.round(channel[i] * 32768))), true);
      offset += 2;
    }
    if (offset === chunk.length) { yield chunk; offset = 0; }
  }
  if (offset) yield chunk.subarray(0, offset);
}
