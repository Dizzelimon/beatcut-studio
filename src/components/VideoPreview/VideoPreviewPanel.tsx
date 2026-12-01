import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Film, Scissors, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import { detectBeatCutPointsSeconds } from '@audio/dsp/SmartStudioTools';
import { toast } from '@store/useUIStore';
import { AudioEngine } from '@audio/AudioEngine';
import type { AudioClip, MediaAsset, VideoFilterPreset } from '@shared/types/project';
import { useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { useUIStore, type VideoAspect } from '@store/useUIStore';
import { exportProjectVideoMp4 } from '../../services/projectService';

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
  const setVideoPanelOpen = useUIStore((s) => s.setVideoPanelOpen);
  const exporting = useUIStore((s) => s.exporting);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [pulseScale, setPulseScale] = useState(1);

  const assetsById = useMemo(() => new Map(project.assets.map((a) => [a.id, a])), [project.assets]);
  const videoAssets = useMemo(() => project.assets.filter((a) => a.sourceKind === 'video'), [project.assets]);
  const active = findActiveVideoClip(project.tracks, assetsById, positionBeat);

  const mediaUrl = active ? window.bcut.getMediaUrl(active.asset.originalPath) : '';

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !active) return;

    const spb = 60 / project.bpm;
    const rate = Math.min(4, Math.max(0.25, active.clip.playbackRate || 1));
    const targetTime = Math.max(
      0,
      active.clip.offsetSeconds + (positionBeat - active.clip.startBeat) * spb * rate,
    );

    if (video.playbackRate !== rate) video.playbackRate = rate;
    if (Math.abs(video.currentTime - targetTime) > (status === 'playing' ? 0.18 : 0.04)) {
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


  const runAutoBeatCut = (): void => {
    const store = useProjectStore.getState();
    const curProject = store.project;
    const byId = new Map(curProject.assets.map((a) => [a.id, a]));

    // Find target video clip (active at playhead or first video clip on timeline)
    let targetVideo: AudioClip | null = active?.clip ?? null;
    if (!targetVideo) {
      for (const tr of curProject.tracks) {
        if (tr.muted || tr.locked) continue;
        const foundVid = tr.clips.find((c) => byId.get(c.assetId)?.sourceKind === 'video');
        if (foundVid) { targetVideo = foundVid; break; }
      }
    }
    if (!targetVideo) {
      toast.info('Добавь видео на таймлайн, чтобы запустить авто-монтаж под бит.');
      return;
    }

    // Find best audio clip for beat detection (prefer non-video music track, fallback to video's own audio)
    let beatClip: AudioClip | null = null;
    for (const tr of curProject.tracks) {
      if (tr.muted) continue;
      for (const c of tr.clips) {
        const a = byId.get(c.assetId);
        if (a && a.sourceKind !== 'video' && AudioEngine.instance.hasBuffer(a.id)) {
          if (!beatClip || c.durationBeats > beatClip.durationBeats) beatClip = c;
        }
      }
    }
    const sourceClip = beatClip ?? targetVideo;
    const audioBuf = AudioEngine.instance.getBuffer(sourceClip.assetId);
    if (!audioBuf) {
      toast.error('Аудио для анализа ритма ещё не загружено.');
      return;
    }

    const cutSecs = detectBeatCutPointsSeconds(audioBuf, 0.55, 1.45);
    const spb = 60 / curProject.bpm;
    const cutBeats = cutSecs
      .map((sec) => sourceClip.startBeat + (sec - sourceClip.offsetSeconds) / (spb * (sourceClip.playbackRate || 1)))
      .filter((b) => b > targetVideo!.startBeat + 0.35 && b < targetVideo!.startBeat + targetVideo!.durationBeats - 0.35)
      .slice(0, 48);

    if (cutBeats.length === 0) {
      toast.info('Сильных ударов ритма в пределах видеоклипа не найдено.');
      return;
    }

    const zooms = [1.0, 1.14, 1.06, 1.22];
    const filters: VideoFilterPreset[] = ['none', 'vivid', 'contrast', 'none'];
    let curId = targetVideo.id;
    const createdIds: string[] = [curId];

    store.batchEdits(() => {
      for (const b of cutBeats) {
        const res = store.splitClip(curId, b);
        if (!res) break;
        curId = res[1];
        createdIds.push(curId);
      }
      createdIds.forEach((cid, i) => {
        store.updateClip(cid, {
          video: {
            enabled: true,
            ...(targetVideo!.video ?? {}),
            pulseToBeat: true,
            zoom: zooms[i % zooms.length],
            filter: targetVideo!.video?.filter && targetVideo!.video.filter !== 'none'
              ? targetVideo!.video.filter
              : filters[i % filters.length],
          },
        });
      });
    });

    toast.success(`Авто-монтаж под бит: сделано ${createdIds.length} склеек с динамическим зумом!`);
  };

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
        <div className={`relative overflow-hidden rounded-xl border border-line bg-black ${aspectClass}`}>
          {active ? (
            <>
              <video
                ref={videoRef}
                src={mediaUrl}
                muted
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

        <button
          type="button"
          onClick={runAutoBeatCut}
          title="Автоматически нарезать видео на сильных ударах бита и добавить динамический зум-пульс"
          className="mt-auto flex items-center justify-center gap-2 rounded-xl border border-purple-500/40 bg-purple-500/15 px-3 py-2 text-xs font-bold text-purple-200 hover:bg-purple-500/25"
        >
          <Scissors size={14} />
          <span>Авто-монтаж под бит (BeatCut AI)</span>
        </button>

        <button
          type="button"
          disabled={exporting}
          onClick={() => void exportProjectVideoMp4()}
          className="flex items-center justify-center gap-2 rounded-xl bg-accent px-3 py-2.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
        >
          <Download size={14} />
          <span>{exporting ? 'Собираю видео…' : 'Экспорт видео MP4 (с новым звуком)'}</span>
        </button>
      </div>
    </aside>
  );
}
