import { useMemo } from 'react';
import { Film, Lock, RotateCcw, Scissors, Volume2, VolumeX } from 'lucide-react';
import { useUIStore, type VideoAspect } from '@store/useUIStore';
import { useProjectStore, findClipInProject } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import type { ClipVideoSettings, VideoFilterPreset } from '@shared/types/project';
import { videoSize } from '@shared/videoMotion';
import { t, useLanguage } from '../../i18n';
import { ClipInspector } from '../BottomDrawer/ClipInspector';
import { LabeledSlider } from '../common/LabeledSlider';
import { runAutoBeatCut } from './beatCut';
import { transportSeek } from '../../services/audioRuntime';

const filters: Record<VideoFilterPreset, string> = {
  none: 'Оригинал',
  vivid: 'Сочный',
  warm: 'Тёплый',
  cool: 'Холодный',
  contrast: 'Контраст',
  bw: 'Ч/Б',
  vignette: 'Виньетка',
};

function OutputFormat() {
  const aspect = useUIStore((s) => s.videoAspect);
  const fps = useUIStore((s) => s.videoFps);
  const quality = useUIStore((s) => s.videoQuality);
  const size = videoSize(aspect, quality);
  return (
    <div className="bc-format">
      <div className="flex items-center justify-between">
        <b>{t('Формат видео')}</b>
        <span className="font-mono text-mute">
          {size.width} × {size.height}
        </span>
      </div>
      <div className="flex gap-1">
        {(['16:9', '9:16', '1:1'] as VideoAspect[]).map((value) => (
          <button
            key={value}
            aria-pressed={value === aspect}
            onClick={() => useUIStore.getState().setVideoAspect(value)}
          >
            <i style={{ aspectRatio: value.replace(':', '/') }} />
            {value}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <select
          aria-label={t('Разрешение MP4')}
          disabled={aspect === '1:1'}
          value={aspect === '1:1' ? 1080 : quality}
          onChange={(e) => useUIStore.setState({ videoQuality: Number(e.target.value) as 720 | 1080 })}
        >
          <option value="720">720p</option>
          <option value="1080">1080p</option>
        </select>
        <select
          aria-label={t('Частота кадров MP4')}
          value={fps}
          onChange={(e) => useUIStore.setState({ videoFps: Number(e.target.value) as typeof fps })}
        >
          {[24, 25, 30, 60].map((n) => (
            <option key={n} value={n}>
              {n} fps
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function PercentSlider({
  label,
  value,
  change,
  min = 1,
  max = 2,
}: {
  label: string;
  value: number;
  change: (n: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <LabeledSlider
      label={t(label)}
      tip={t(label)}
      min={min}
      max={max}
      step={0.01}
      value={value}
      onChange={change}
      format={(n) => Math.round(n * 100) + '%'}
    />
  );
}

export function VideoInspector() {
  useLanguage();
  const project = useProjectStore((s) => s.project);
  const edit = useUIStore((s) => s.workspaceMode === 'edit');
  const selected = useUIStore((s) => s.selectedClipIds);
  const videos = useMemo(() => {
    const ids = new Set(project.assets.filter((a) => a.sourceKind === 'video').map((a) => a.id));
    return project.tracks
      .flatMap((track) => track.clips.filter((c) => ids.has(c.assetId)).map((clip) => ({ clip, track })))
      .reverse();
  }, [project]);
  const atCursor = useTransportStore((s) =>
    videos.find(
      ({ clip, track }) =>
        !track.muted &&
        clip.video?.enabled !== false &&
        s.positionBeat >= clip.startBeat &&
        s.positionBeat < clip.startBeat + clip.durationBeats,
    ),
  );
  const selectedVideo = selected.length === 1 ? videos.find((v) => v.clip.id === selected[0]) : undefined;
  const target = selectedVideo ?? (!edit || !selected.length ? atCursor : undefined);
  const clip = target?.clip;
  const video = clip?.video;
  const locked = !!target?.track.locked;
  const patch = (changes: Partial<ClipVideoSettings>) => {
    if (!clip || locked) return;
    useProjectStore.getState().updateClip(clip.id, { video: { enabled: true, ...video, ...changes } });
  };
  if (edit && !clip && selected.length) {
    const blocked = selected.some((id) => findClipInProject(project, id)?.track.locked);
    return (
      <fieldset className="bc-side-clip" disabled={blocked}>
        <ClipInspector />
      </fieldset>
    );
  }

  return (
    <section className={edit ? 'bc-inspector h-full' : 'bc-inspector'}>
      {clip ? (
        <fieldset disabled={locked} className="bc-clip-video">
          <div className="flex items-center gap-2">
            {locked ? <Lock size={14} /> : <Film size={14} className="shrink-0 text-accent" />}
            <button
              className="truncate text-left font-semibold"
              title={t('К началу клипа')}
              onClick={() => transportSeek(clip.startBeat)}
            >
              {clip.name}
            </button>
            <button
              title={t('Сбросить изображение')}
              className="ml-auto p-1"
              onClick={() =>
                patch({ filter: 'none', fit: 'contain', opacity: 1, zoom: 1, endZoom: undefined, pulseToBeat: false })
              }
            >
              <RotateCcw size={13} />
            </button>
          </div>
          <div className="flex gap-2">
            <select
              aria-label={t('Фильтр')}
              value={video?.filter ?? 'none'}
              onChange={(e) => patch({ filter: e.target.value as VideoFilterPreset })}
            >
              {Object.entries(filters).map(([key, label]) => (
                <option key={key} value={key}>
                  {t(label)}
                </option>
              ))}
            </select>
            <select
              aria-label={t('Кадр')}
              value={video?.fit ?? 'contain'}
              onChange={(e) => patch({ fit: e.target.value as 'contain' | 'cover' })}
            >
              <option value="contain">{t('Целиком')}</option>
              <option value="cover">{t('Заполнить')}</option>
            </select>
          </div>
          <PercentSlider
            label={video?.endZoom != null ? 'Масштаб в начале' : 'Масштаб'}
            value={video?.zoom ?? 1}
            change={(zoom) => patch({ zoom })}
          />
          <label>
            <input
              type="checkbox"
              checked={video?.endZoom != null}
              onChange={(e) => patch({ endZoom: e.target.checked ? ((video?.zoom ?? 1) > 1 ? 1 : 1.2) : undefined })}
            />
            {t('Плавный зум')}
          </label>
          {video?.endZoom != null && (
            <PercentSlider label="Масштаб в конце" value={video.endZoom} change={(endZoom) => patch({ endZoom })} />
          )}
          <PercentSlider
            label="Непрозрачность"
            min={0}
            max={1}
            value={video?.opacity ?? 1}
            change={(opacity) => patch({ opacity })}
          />
          <div className="flex flex-wrap items-center justify-between gap-1">
            <label>
              <input
                type="checkbox"
                checked={!!video?.pulseToBeat}
                onChange={(e) => patch({ pulseToBeat: e.target.checked })}
              />
              {t('Пульс под бит')}
            </label>
            <button
              className="flex items-center gap-1 p-1"
              aria-pressed={!video?.muted}
              onClick={() => patch({ muted: !video?.muted })}
            >
              {video?.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              {t(video?.muted ? 'Без звука' : 'Звук вкл')}
            </button>
          </div>
          <button className="bc-beatcut" disabled={target.track.muted} onClick={() => runAutoBeatCut(clip.id)}>
            <Scissors size={14} />
            {t('Нарезать под бит')}
          </button>
        </fieldset>
      ) : (
        <p className="text-mute">{t('Выбери видеоклип для настройки изображения и звука.')}</p>
      )}
      <OutputFormat />
      {edit && selectedVideo && (
        <details>
          <summary className="cursor-pointer font-semibold">{t('Время и звук')}</summary>
          <fieldset disabled={locked} className="bc-side-clip">
            <ClipInspector />
          </fieldset>
        </details>
      )}
    </section>
  );
}
