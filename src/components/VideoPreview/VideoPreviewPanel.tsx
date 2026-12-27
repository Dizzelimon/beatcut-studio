import { useEffect, useMemo, useRef, useState } from 'react';
import { Film, Maximize2, Minimize2, StepBack, StepForward } from 'lucide-react';
import type { AudioClip, MediaAsset, VideoFilterPreset } from '@shared/types/project';
import { useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { toast, useUIStore } from '@store/useUIStore';
import { frameStep, zoomAt } from '@shared/videoMotion';
import { transportPause, transportSeek, transportToggle } from '../../services/audioRuntime';
import { t, useLanguage } from '../../i18n';
import { VideoInspector } from './VideoInspector';

const FILTER_CSS: Record<VideoFilterPreset, string> = {
  none: 'none',
  bw: 'grayscale(100%)',
  warm: 'sepia(35%) saturate(130%)',
  cool: 'hue-rotate(15deg) saturate(110%) contrast(105%)',
  contrast: 'contrast(132%) brightness(104%)',
  vivid: 'saturate(150%) contrast(112%)',
  vignette: 'contrast(112%) brightness(96%)',
};

function VideoLayer({
  asset,
  clip,
  beat,
  bpm,
  playing,
}: {
  asset: MediaAsset;
  clip: AudioClip;
  beat: number;
  bpm: number;
  playing: boolean;
}) {
  const player = useRef<HTMLVideoElement>(null);
  const src = useMemo(() => window.bcut.getMediaUrl(asset.originalPath), [asset.originalPath]);
  const rate = Math.min(4, Math.max(0.25, clip.playbackRate || 1));
  const elapsed = beat - clip.startBeat;
  const target = Math.max(0, clip.offsetSeconds + ((elapsed * 60) / bpm) * rate);
  const filter = clip.video?.filter ?? 'none';
  const zoom = zoomAt(clip.video, elapsed / clip.durationBeats);
  const pulse = clip.video?.pulseToBeat ? 1 + 0.055 * Math.exp((-12 * (beat % 1) * 60) / bpm) : 1;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const video = player.current;
    if (!video) return;
    const sync = () => {
      if (video.playbackRate !== rate) video.playbackRate = rate;
      // Stepping a single output frame must also seek slowed-down footage.
      if (Math.abs(video.currentTime - target) > (playing ? 0.09 * rate : 0.0002)) video.currentTime = target;
      if (playing && video.paused) void video.play().catch(() => undefined);
      if (!playing && !video.paused) video.pause();
    };
    if (video.readyState >= 1) sync();
    else video.addEventListener('loadedmetadata', sync, { once: true });
    return () => video.removeEventListener('loadedmetadata', sync);
  }, [target, rate, playing, src]);

  return (
    <div className="absolute inset-0 overflow-hidden bg-black" style={{ opacity: clip.video?.opacity ?? 1 }}>
      <video
        ref={player}
        src={src}
        muted
        playsInline
        preload="auto"
        onError={() => setFailed(true)}
        onLoadedData={() => setFailed(false)}
        style={{
          filter: FILTER_CSS[filter],
          transform: 'scale(' + zoom * pulse + ')',
          objectFit: clip.video?.fit ?? 'contain',
        }}
        className="h-full w-full"
      />
      {filter === 'vignette' && (
        <div
          className="absolute inset-0"
          style={{ background: 'radial-gradient(circle, transparent 48%, rgba(0,0,0,.75) 100%)' }}
        />
      )}
      {failed && (
        <div
          role="alert"
          className="absolute inset-0 grid place-items-center bg-black p-3 text-center text-xs text-white"
        >
          {t('Не удалось показать видео')} · {asset.name}
        </div>
      )}
    </div>
  );
}

export function VideoPreviewPanel() {
  useLanguage();
  const root = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const project = useProjectStore((s) => s.project);
  const playing = useTransportStore((s) => s.status === 'playing');
  const beat = useTransportStore((s) => s.positionBeat);
  const aspect = useUIStore((s) => s.videoAspect);
  const fps = useUIStore((s) => s.videoFps);
  const edit = useUIStore((s) => s.workspaceMode === 'edit');
  const ratio = aspect === '9:16' ? 9 / 16 : aspect === '1:1' ? 1 : 16 / 9;
  const layers = useMemo(() => {
    const assets = new Map(
      project.assets.filter((a) => a.sourceKind === 'video' && a.originalPath).map((a) => [a.id, a]),
    );
    return project.tracks.flatMap((track) =>
      track.muted
        ? []
        : track.clips.flatMap((clip) => {
            const asset = assets.get(clip.assetId);
            return asset && clip.video?.enabled !== false ? [{ clip, asset }] : [];
          }),
    );
  }, [project.assets, project.tracks]);
  const visible = layers.filter(({ clip }) => beat >= clip.startBeat && beat < clip.startBeat + clip.durationBeats);

  function step(direction: -1 | 1) {
    if (playing) transportPause();
    transportSeek(frameStep(beat, project.bpm, fps, direction));
  }
  useEffect(() => {
    const change = () => setFull(document.fullscreenElement === root.current);
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);

  return (
    <aside className="flex h-full flex-col overflow-auto">
      <div className={'bc-monitor ' + (edit ? 'flex-1' : 'h-56 shrink-0')} ref={root}>
        <div className="bc-screen">
          <div
            className="relative overflow-hidden bg-black"
            style={{
              width: 'min(100cqw, ' + 100 * ratio + 'cqh)',
              aspectRatio: ratio,
            }}
          >
            {!layers.length && (
              <div className="bc-monitor-empty">
                <Film size={26} />
                {t('Добавь видео на таймлайн')}
              </div>
            )}
            {visible.map(({ clip, asset }) => (
              <VideoLayer asset={asset} clip={clip} key={clip.id} beat={beat} bpm={project.bpm} playing={playing} />
            ))}
          </div>
        </div>
        <div className="bc-monitor-controls">
          <span>
            {aspect} · {fps} fps
          </span>
          <button title={t('Кадр назад')} onClick={() => step(-1)}>
            <StepBack size={15} />
          </button>
          <button title={t('Кадр вперёд')} onClick={() => step(1)}>
            <StepForward size={15} />
          </button>
          {full && <button onClick={() => void transportToggle()}>{t(playing ? 'Пауза' : 'Играть')}</button>}
          <button
            title={t(full ? 'Выйти из полного экрана' : 'На весь экран')}
            className="ml-auto"
            onClick={async () => {
              try {
                if (full) await document.exitFullscreen();
                else await root.current?.requestFullscreen();
              } catch {
                toast.error(t('Полноэкранный режим недоступен'));
              }
            }}
          >
            {full ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
        </div>
      </div>
      {!edit && <VideoInspector />}
    </aside>
  );
}
