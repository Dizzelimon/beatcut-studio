import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Download, Film, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import type { AudioClip, MediaAsset, VideoFilterPreset } from '@shared/types/project';
import { visualPreset } from '@shared/visualizer';
import { useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { useUIStore, type VideoAspect } from '@store/useUIStore';
import { exportProjectVideoMp4 } from '../../services/projectService';
import { createVisualSignal } from '../../visualizer/audio';
import { VisualizerRenderer } from '../../visualizer/render';

const FILTER_CSS: Record<VideoFilterPreset, string> = {
  none: 'none',
  bw: 'grayscale(100%)',
  warm: 'sepia(35%) saturate(130%)',
  cool: 'hue-rotate(15deg) saturate(110%) contrast(105%)',
  contrast: 'contrast(132%) brightness(104%)',
  vivid: 'saturate(150%) contrast(112%)',
  vignette: 'contrast(112%) brightness(96%)',
};

function findActiveVideoClip(
  tracks: ReturnType<typeof useProjectStore.getState>['project']['tracks'],
  assetsById: Map<string, MediaAsset>,
  beat: number,
): { clip: AudioClip; asset: MediaAsset } | null {
  for (let i = tracks.length - 1; i >= 0; i--) {
    const track = tracks[i];
    if (track.muted) continue;
    for (const clip of track.clips) {
      if (clip.video?.enabled === false) continue;
      if (beat >= clip.startBeat && beat < clip.startBeat + clip.durationBeats) {
        const asset = assetsById.get(clip.assetId);
        if (asset?.sourceKind === 'video' && asset.originalPath) {
          return { clip, asset };
        }
      }
    }
  }
  return null;
}

export function VideoPreviewPanel() {
  const project = useProjectStore((s) => s.project);
  const updateClip = useProjectStore((s) => s.updateClip);
  const status = useTransportStore((s) => s.status);
  const positionBeat = useTransportStore((s) => s.positionBeat);
  const videoAspect = useUIStore((s) => s.videoAspect);
  const setVideoAspect = useUIStore((s) => s.setVideoAspect);
  const videoOverlayVisualizer = useUIStore((s) => s.videoOverlayVisualizer);
  const setVideoOverlayVisualizer = useUIStore((s) => s.setVideoOverlayVisualizer);
  const setVideoPanelOpen = useUIStore((s) => s.setVideoPanelOpen);
  const exporting = useUIStore((s) => s.exporting);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const monitorRef = useRef<HTMLDivElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRendererRef = useRef<VisualizerRenderer | null>(null);
  const [pulseScale, setPulseScale] = useState(1);

  const assetsById = useMemo(() => new Map(project.assets.map((a) => [a.id, a])), [project.assets]);
  const videoAssets = useMemo(() => project.assets.filter((a) => a.sourceKind === 'video'), [project.assets]);
  const active = findActiveVideoClip(project.tracks, assetsById, positionBeat);
  const overlayScene = useMemo(() => project.visualizer ?? visualPreset('video_hud'), [project.visualizer]);
  const overlayStateRef = useRef({ overlayScene, bpm: project.bpm, enabled: videoOverlayVisualizer });
  overlayStateRef.current = { overlayScene, bpm: project.bpm, enabled: videoOverlayVisualizer };

  const mediaUrl = active ? window.bcut.getMediaUrl(active.asset.originalPath) : '';

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !active) return;

    const spb = 60 / project.bpm;
    const rate = Math.min(4, Math.max(0.25, active.clip.playbackRate || 1));
    const rawTime = Math.max(0, active.clip.offsetSeconds + (positionBeat - active.clip.startBeat) * spb * rate);
    const dur = Number.isFinite(video.duration) && video.duration > 0.05 ? video.duration : 0;
    const targetTime = dur > 0
      ? (active.clip.loop ? rawTime % dur : Math.min(dur - 0.03, rawTime))
      : rawTime;

    if (video.playbackRate !== rate) video.playbackRate = rate;
    if (Math.abs(video.currentTime - targetTime) > (status === 'playing' ? 0.22 : 0.04)) {
      video.currentTime = targetTime;
    }

    if (status === 'playing' && video.paused) {
      void video.play().catch(() => undefined);
    } else if (status !== 'playing' && !video.paused) {
      video.pause();
    }
  }, [active, positionBeat, project.bpm, status]);

  // Реактивный пульс видео под бит (CapCut / музыкальные клипы)
  useEffect(() => {
    if (!active?.clip.video?.pulseToBeat || status !== 'playing') {
      setPulseScale(1);
      return;
    }
    let frame = 0;
    const tick = (): void => {
      const peak = AudioEngine.instance.readMasterPeak();
      setPulseScale(1 + Math.min(0.12, peak * 0.11));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active?.clip.video?.pulseToBeat, status]);

  useEffect(() => {
    if (!videoOverlayVisualizer) return;
    const monitor = monitorRef.current;
    const canvas = overlayCanvasRef.current;
    if (!monitor || !canvas) return;
    if (!overlayRendererRef.current) overlayRendererRef.current = new VisualizerRenderer();
    const renderer = overlayRendererRef.current;
    void renderer.loadImages(overlayScene);

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const syncSize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(2, Math.round(monitor.clientWidth * dpr));
      const h = Math.max(2, Math.round(monitor.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(monitor);

    const analyser = AudioEngine.instance.getVisualizerAnalyser();
    const signal = createVisualSignal(analyser.context.sampleRate);
    let raf = 0;
    let last = 0;
    const drawOverlay = (now: number) => {
      raf = requestAnimationFrame(drawOverlay);
      if (now - last < 16) return;
      const elapsed = (now - (last || now - 16)) / 1000;
      last = now;
      const cur = overlayStateRef.current;
      if (!cur.enabled) return;
      if (analyser.context.state === 'running') {
        analyser.getFloatFrequencyData(signal.spectrum);
        analyser.getFloatTimeDomainData(signal.waveform);
      } else {
        signal.spectrum.fill(-Infinity);
        signal.waveform.fill(0);
      }
      const tr = useTransportStore.getState();
      const t = tr.positionBeat * 60 / cur.bpm;
      renderer.draw(ctx, cur.overlayScene, signal, canvas.width, canvas.height, t, elapsed, { forceTransparent: true });
    };
    raf = requestAnimationFrame(drawOverlay);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [videoOverlayVisualizer, overlayScene]);

  const aspectClass =
    videoAspect === '9:16'
      ? 'aspect-[9/16] max-h-72 mx-auto'
      : videoAspect === '1:1'
        ? 'aspect-square max-h-64 mx-auto'
        : 'aspect-video w-full';

  const filterKey = active?.clip.video?.filter ?? 'none';
  const baseZoom = active?.clip.video?.zoom ?? 1;
  const opacity = active?.clip.video?.opacity ?? 1;
  const fit = active?.clip.video?.fit ?? 'contain';

  return (
    <aside className="flex h-full min-w-0 flex-col border-l border-line bg-panel">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-line px-3">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          <Film size={14} className="text-track-sfx" />
          <span>Видео-монитор</span>
        </div>
        <div className="flex items-center gap-1">
          <select
            aria-label="Соотношение сторон видео"
            value={videoAspect}
            onChange={(e) => setVideoAspect(e.target.value as VideoAspect)}
            className="rounded border border-line bg-bg px-1.5 py-0.5 text-[11px] text-ink"
          >
            <option value="16:9">16:9 YouTube</option>
            <option value="9:16">9:16 Shorts / Reels</option>
            <option value="1:1">1:1 Квадрат</option>
          </select>
          <button
            type="button"
            title="Скрыть видео-монитор"
            onClick={() => setVideoPanelOpen(false)}
            className="rounded p-1 text-mute hover:bg-panel2 hover:text-ink"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
        <div ref={monitorRef} className={`relative overflow-hidden rounded-xl border border-line bg-black ${aspectClass}`}>
          {active ? (
            <>
              <video
                ref={videoRef}
                src={mediaUrl}
                muted
                loop={Boolean(active.clip.loop)}
                playsInline
                preload="auto"
                style={{
                  filter: FILTER_CSS[filterKey],
                  opacity,
                  transform: `scale(${(baseZoom * pulseScale).toFixed(3)})`,
                }}
                className={`h-full w-full transition-transform duration-75 ${fit === 'cover' ? 'object-cover' : 'object-contain'}`}
              />
              {filterKey === 'vignette' && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{ background: 'radial-gradient(circle, transparent 48%, rgba(0,0,0,0.75) 100%)' }}
                />
              )}
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-1.5 p-4 text-center text-xs text-mute">
              <Film size={24} className="opacity-50" />
              <span>
                {videoAssets.length > 0
                  ? 'Поставь курсор на видеоклип, чтобы увидеть кадр'
                  : 'Перетащи видео (.mp4, .mov, .webm) на дорожку'}
              </span>
            </div>
          )}
          {videoOverlayVisualizer && (
            <canvas
              ref={overlayCanvasRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full"
            />
          )}
        </div>

        {active && (
          <div className="space-y-2 rounded-xl bg-bg p-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-semibold text-ink">{active.clip.name}</span>
              <button
                type="button"
                title={active.clip.video?.muted ? 'Включить исходный звук клипа' : 'Заглушить звук видео (оставить только картинку)'}
                onClick={() =>
                  updateClip(active.clip.id, {
                    video: { enabled: true, ...(active.clip.video ?? {}), muted: !active.clip.video?.muted },
                  })
                }
                className="flex items-center gap-1 rounded bg-panel2 px-2 py-1 text-[11px] hover:bg-line"
              >
                {active.clip.video?.muted ? <VolumeX size={12} className="text-red-400" /> : <Volume2 size={12} />}
                <span>{active.clip.video?.muted ? 'Без звука' : 'Звук вкл'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="grid gap-0.5 text-[10px] text-mute">
                Фильтр
                <select
                  value={filterKey}
                  onChange={(e) =>
                    updateClip(active.clip.id, {
                      video: { enabled: true, ...(active.clip.video ?? {}), filter: e.target.value as VideoFilterPreset },
                    })
                  }
                  className="rounded border border-line bg-panel2 px-1.5 py-1 text-xs text-ink"
                >
                  <option value="none">Оригинал</option>
                  <option value="vivid">Сочный</option>
                  <option value="warm">Тёплый</option>
                  <option value="cool">Холодный</option>
                  <option value="contrast">Контраст</option>
                  <option value="bw">Ч/Б</option>
                  <option value="vignette">Виньетка</option>
                </select>
              </label>

              <label className="grid gap-0.5 text-[10px] text-mute">
                Кадр
                <select
                  value={fit}
                  onChange={(e) =>
                    updateClip(active.clip.id, {
                      video: { enabled: true, ...(active.clip.video ?? {}), fit: e.target.value as 'contain' | 'cover' },
                    })
                  }
                  className="rounded border border-line bg-panel2 px-1.5 py-1 text-xs text-ink"
                >
                  <option value="contain">Целиком</option>
                  <option value="cover">Заполнить (Crop)</option>
                </select>
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <label className="flex items-center gap-1.5 text-[11px]">
                <input
                  type="checkbox"
                  checked={Boolean(active.clip.video?.pulseToBeat)}
                  onChange={(e) =>
                    updateClip(active.clip.id, {
                      video: { enabled: true, ...(active.clip.video ?? {}), pulseToBeat: e.target.checked },
                    })
                  }
                  className="accent-accent"
                />
                <Sparkles size={12} className="text-track-sfx" />
                <span>Пульс под бит</span>
              </label>
              <label className="flex items-center gap-1 text-[11px] text-mute">
                <span>Зум</span>
                <input
                  type="range"
                  className="bc-range w-16"
                  min={1}
                  max={1.8}
                  step={0.05}
                  value={baseZoom}
                  onChange={(e) =>
                    updateClip(active.clip.id, {
                      video: { enabled: true, ...(active.clip.video ?? {}), zoom: Number(e.target.value) },
                    })
                  }
                />
              </label>
            </div>
          </div>
        )}

        <label
          title="Наложить сцену из окна «Визуализация» прямо поверх видео в предпросмотре и при экспорте MP4"
          className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-line/70 bg-bg px-2.5 py-2 text-[11px] hover:border-line"
        >
          <span className="flex items-center gap-1.5 font-medium text-ink">
            <AudioLines size={13} className="text-accent" />
            <span>Визуализатор поверх видео</span>
          </span>
          <input
            type="checkbox"
            checked={videoOverlayVisualizer}
            onChange={(e) => setVideoOverlayVisualizer(e.target.checked)}
            className="accent-accent"
          />
        </label>

        <button
          type="button"
          disabled={exporting}
          onClick={() => void exportProjectVideoMp4()}
          className="mt-auto flex items-center justify-center gap-2 rounded-xl bg-accent px-3 py-2.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
        >
          <Download size={14} />
          <span>
            {exporting
              ? 'Собираю видео…'
              : videoOverlayVisualizer
                ? 'Экспорт видео MP4 + визуализатор'
                : 'Экспорт видео MP4 (с новым звуком)'}
          </span>
        </button>
      </div>
    </aside>
  );
}
