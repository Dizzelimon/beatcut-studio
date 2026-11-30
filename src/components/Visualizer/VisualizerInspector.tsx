import type { ReactNode } from 'react';
import {
  defaultPostEffects,
  defaultVideoBackground,
  VISUAL_BANDS,
  VISUAL_BG_MODES,
  VISUAL_BLENDS,
  VISUAL_FONTS,
  VISUAL_PARTICLE_STYLES,
  VISUAL_SHAPES,
  type VisualBgMode,
  type VisualLayer,
  type VisualParticleStyle,
  type VisualPostEffects,
  type VisualizerScene,
  type VisualVideoBackground,
} from '@shared/visualizer';

export interface ProjectVideoChoice {
  id: string;
  label: string;
  clipId?: string;
  filePath: string;
}

function Slider({ label, value, min, max, step, suffix, change }: {
  label: string; value: number; min: number; max: number; step: number; suffix?: string; change: (n: number) => void;
}) {
  return <label className="viz-slider">
    <span>{label}</span><output>{Number(value.toFixed(2))}{suffix}</output>
    <input type="range" className="bc-range" value={value} min={min} max={max} step={step}
      onChange={(event) => change(Number(event.target.value))} />
  </label>;
}

function Toggle({ children, checked, change }: { children: ReactNode; checked: boolean; change: (value: boolean) => void }) {
  return <label className="viz-toggle">
    <input type="checkbox" className="accent-accent" checked={checked} onChange={(event) => change(event.target.checked)} />
    <span>{children}</span>
  </label>;
}

function Color({ label, value, change }: { label: string; value: string; change: (value: string) => void }) {
  return <label className="viz-color">
    <input type="color" value={value} onChange={(event) => change(event.target.value)} />
    <span>{label}</span>
  </label>;
}

const BAND_TITLES = ['Весь звук', 'Бас', 'Середина', 'Верх'];
const BLEND_TITLES = ['Обычное', 'Экран', 'Добавление', 'Умножение', 'Перекрытие'];
const SHAPE_TITLES = ['Круг', 'Квадрат', 'Треугольник', 'Звезда', 'Сердце', 'Шестиугольник'];
const FONT_TITLES = ['Без засечек', 'С засечками', 'Моноширинный'];
const BG_MODE_TITLES: Record<VisualBgMode, string> = {
  gradient: 'Градиент',
  solid: 'Сплошной цвет',
  transparent: 'Прозрачный (оверлей)',
  video: 'Поверх видео',
};
const PARTICLE_STYLE_TITLES: Record<VisualParticleStyle, string> = {
  orbit: 'Орбита',
  starfield: 'Звёзды 3D',
  sparks: 'Искры вверх',
  plexus: 'Созвездие (Plexus)',
};

type NumericLayerField = {
  [K in keyof VisualLayer]-?: NonNullable<VisualLayer[K]> extends number ? K : never
}[keyof VisualLayer];

export function VisualizerInspector({
  scene,
  layer,
  projectVideos = [],
  resolvedVideoName,
  pickVideo,
  updateScene,
  updateLayer,
  replaceImage,
  redraw,
  closePath,
}: {
  scene: VisualizerScene;
  layer: VisualLayer | undefined;
  projectVideos?: ProjectVideoChoice[];
  resolvedVideoName?: string;
  pickVideo?: () => void;
  updateScene: (change: Partial<VisualizerScene>, group?: string) => void;
  updateLayer: (change: Partial<VisualLayer>, group?: string) => void;
  replaceImage: () => void;
  redraw: () => void;
  closePath: (closed: boolean) => void;
}) {
  if (!layer) {
    const bgMode: VisualBgMode = scene.backgroundMode ?? (scene.backgroundGradient ? 'gradient' : 'solid');
    const bgVideo = defaultVideoBackground(scene.backgroundVideo);
    const fx = defaultPostEffects(scene.effects);
    const canVideoOverlay = Boolean(pickVideo || projectVideos.length > 0 || bgMode === 'video');
    const availableBgModes = canVideoOverlay
      ? VISUAL_BG_MODES
      : VISUAL_BG_MODES.filter((m) => m !== 'video');
    const updateFx = (patch: Partial<VisualPostEffects>, group?: string) => {
      updateScene({ effects: { ...fx, ...patch } }, group);
    };
    const updateBgVideo = (patch: Partial<VisualVideoBackground>, group?: string) => {
      updateScene({ backgroundMode: 'video', backgroundVideo: { ...bgVideo, ...patch } }, group);
    };

    return <aside className="viz-inspector" aria-label="Настройки сцены и эффектов">
      <header className="viz-column-title">Фон, видео и эффекты</header>
      <div className="viz-form-group">
        <label className="viz-field">Название сцены
          <input value={scene.title} maxLength={80} onChange={(event) => updateScene({ title: event.target.value }, 'title')} />
        </label>
        <label className="viz-field">Режим фона
          <select
            value={bgMode}
            onChange={(event) => {
              const mode = event.target.value as VisualBgMode;
              const next: Partial<VisualizerScene> = {
                backgroundMode: mode,
                backgroundGradient: mode === 'gradient',
              };
              if (mode === 'video' && !scene.backgroundVideo) {
                const firstChoice = projectVideos[0];
                next.backgroundVideo = defaultVideoBackground(
                  firstChoice ? { source: 'project', clipId: firstChoice.clipId } : {},
                );
              }
              updateScene(next);
            }}
          >
            {availableBgModes.map((m) => <option key={m} value={m}>{BG_MODE_TITLES[m]}</option>)}
          </select>
        </label>

        {(bgMode === 'gradient' || bgMode === 'solid') && (
          <div className="viz-two">
            <Color label="Цвет фона" value={scene.background} change={(background) => updateScene({ background }, 'background')} />
            {bgMode === 'gradient' && (
              <Color label="Цвет края" value={scene.backgroundEnd} change={(backgroundEnd) => updateScene({ backgroundEnd }, 'backgroundEnd')} />
            )}
          </div>
        )}
      </div>

      {bgMode === 'video' && (
        <details open>
          <summary>Подложка-видео (оверлей)</summary>
          <div className="viz-form-group">
            {projectVideos.length > 0 && (
              <label className="viz-field">Источник из проекта
                <select
                  value={bgVideo.source === 'project' ? (bgVideo.clipId ?? projectVideos[0]?.id ?? '') : '__file__'}
                  onChange={(event) => {
                    const val = event.target.value;
                    if (val === '__file__') {
                      pickVideo?.();
                      return;
                    }
                    const choice = projectVideos.find((v) => v.id === val || v.clipId === val);
                    if (choice) {
                      updateBgVideo({ source: 'project', clipId: choice.clipId, filePath: undefined, fileName: choice.label });
                    }
                  }}
                >
                  {projectVideos.map((v) => (
                    <option key={v.id} value={v.clipId ?? v.id}>{v.label}</option>
                  ))}
                  {pickVideo && <option value="__file__">Видео с диска…</option>}
                </select>
              </label>
            )}
            {pickVideo && (
              <button type="button" className="viz-button" onClick={() => pickVideo()}>
                {resolvedVideoName ? `Видео: ${resolvedVideoName}` : 'Выбрать видео с диска…'}
              </button>
            )}
            <label className="viz-field">Масштабирование кадра
              <select value={bgVideo.fit} onChange={(e) => updateBgVideo({ fit: e.target.value as 'cover' | 'contain' })}>
                <option value="cover">Заполнить (Cover)</option>
                <option value="contain">Вписать целиком</option>
              </select>
            </label>
            <Toggle checked={bgVideo.loop} change={(loop) => updateBgVideo({ loop })}>Зациклить видео</Toggle>
            <Slider label="Сдвиг старта (сек)" value={bgVideo.offsetSeconds} min={0} max={300} step={0.25} suffix="с"
              change={(offsetSeconds) => updateBgVideo({ offsetSeconds }, 'bgOffset')} />
            <Slider label="Скорость видео" value={bgVideo.playbackRate} min={0.25} max={2.5} step={0.05} suffix="×"
              change={(playbackRate) => updateBgVideo({ playbackRate }, 'bgRate')} />
            <Slider label="Затемнение фона" value={bgVideo.dim} min={0} max={0.9} step={0.02}
              change={(dim) => updateBgVideo({ dim }, 'bgDim')} />
            <Slider label="Размытие (Blur)" value={bgVideo.blur} min={0} max={24} step={0.5} suffix="px"
              change={(blur) => updateBgVideo({ blur }, 'bgBlur')} />
            <Slider label="Насыщенность" value={bgVideo.saturate} min={0} max={2} step={0.05}
              change={(saturate) => updateBgVideo({ saturate }, 'bgSat')} />
            <Slider label="Панч-зум видео" value={bgVideo.beatZoom} min={0} max={0.35} step={0.01}
              change={(beatZoom) => updateBgVideo({ beatZoom }, 'bgBeatZoom')} />
          </div>
        </details>
      )}

      <details open>
        <summary>Эффекты (After Effects / Avee)</summary>
        <div className="viz-form-group">
          <label className="viz-field">Триггер эффектов
            <select value={fx.band} onChange={(e) => updateFx({ band: e.target.value as VisualPostEffects['band'] })}>
              {VISUAL_BANDS.map((value, index) => <option key={value} value={value}>{BAND_TITLES[index]}</option>)}
            </select>
          </label>
          <Slider label="Сила реакции FX" value={fx.sensitivity} min={0} max={4} step={0.05}
            change={(sensitivity) => updateFx({ sensitivity }, 'fxSens')} />
          <Slider label="Зум камеры под бит" value={fx.beatZoom} min={0} max={0.35} step={0.01}
            change={(beatZoom) => updateFx({ beatZoom }, 'fxZoom')} />
          <Slider label="Тряска камеры (Shake)" value={fx.cameraShake} min={0} max={1} step={0.02}
            change={(cameraShake) => updateFx({ cameraShake }, 'fxShake')} />
          <Slider label="RGB-сдвиг (Chromatic)" value={fx.chromatic} min={0} max={1} step={0.02}
            change={(chromatic) => updateFx({ chromatic }, 'fxChromatic')} />
          <Slider label="Блум-свечение (Bloom)" value={fx.bloom} min={0} max={1} step={0.02}
            change={(bloom) => updateFx({ bloom }, 'fxBloom')} />
          <Slider label="Вспышка на транзиентах" value={fx.flash} min={0} max={1} step={0.02}
            change={(flash) => updateFx({ flash }, 'fxFlash')} />
          <Slider label="Виньетка" value={fx.vignette} min={0} max={1} step={0.02}
            change={(vignette) => updateFx({ vignette }, 'fxVignette')} />
          <Slider label="Сканлайны (CRT)" value={fx.scanlines} min={0} max={1} step={0.02}
            change={(scanlines) => updateFx({ scanlines }, 'fxScanlines')} />
        </div>
      </details>
    </aside>;
  }

  const slider = (key: NumericLayerField, label: string, min: number, max: number, step: number, suffix?: string, fallback = 0) =>
    <Slider label={label} value={layer[key] ?? fallback} min={min} max={max} step={step} suffix={suffix}
      change={(n) => updateLayer({ [key]: n }, key)} />;
  const flip = (key: 'gradient' | 'mirror' | 'fill' | 'segmented' | 'peaks' | 'circleCrop', title: string) =>
    <Toggle checked={Boolean(layer[key])} change={(value) => updateLayer({ [key]: value })}>{title}</Toggle>;

  const hasShape = ['pulse', 'ring', 'shockwave', 'tunnel'].includes(layer.type);
  const hasCount = ['bars', 'ring', 'particles', 'path', 'ribbon', 'rays', 'tunnel', 'grid', 'shockwave'].includes(layer.type);
  const minCount = layer.type === 'shockwave' || layer.type === 'tunnel' ? 4 : 8;

  return <aside className="viz-inspector" aria-label="Настройки слоя">
    <header className="viz-column-title">Настройки слоя</header>
    <div className="viz-form-group">
      <label className="viz-field">Название слоя
        <input value={layer.name} maxLength={80} onChange={(event) => updateLayer({ name: event.target.value }, 'name')} />
      </label>
      {layer.type === 'image' ? <>
        <div className="viz-two">
          <button type="button" className="viz-button" onClick={replaceImage}>Заменить фото</button>
          <label className="viz-field">Размещение
            <select value={layer.fit} onChange={(event) => updateLayer({ fit: event.target.value as VisualLayer['fit'] })}>
              <option value="contain">Вписать</option><option value="cover">Заполнить</option>
            </select>
          </label>
        </div>
        {flip('circleCrop', 'Круглая обрезка (Avee)')}
      </> : <>
        <div className="viz-two">
          <Color label="Цвет слоя" value={layer.color} change={(color) => updateLayer({ color }, 'color')} />
          {layer.gradient && <Color label="Второй цвет" value={layer.colorEnd} change={(colorEnd) => updateLayer({ colorEnd }, 'colorEnd')} />}
        </div>
        {flip('gradient', 'Градиент')}
        {layer.gradient && slider('gradientAngle', 'Угол градиента', -180, 180, 5, '°')}
      </>}
      {hasShape && <label className="viz-field">Фигура
        <select value={layer.shape} onChange={(event) => updateLayer({ shape: event.target.value as VisualLayer['shape'] })}>
          {VISUAL_SHAPES.map((value, index) => <option key={value} value={value}>{SHAPE_TITLES[index]}</option>)}
        </select>
      </label>}
      {layer.type === 'particles' && <label className="viz-field">Режим частиц
        <select
          value={layer.particleStyle ?? 'orbit'}
          onChange={(event) => updateLayer({ particleStyle: event.target.value as VisualParticleStyle })}
        >
          {VISUAL_PARTICLE_STYLES.map((style) => (
            <option key={style} value={style}>{PARTICLE_STYLE_TITLES[style]}</option>
          ))}
        </select>
      </label>}
      {layer.type === 'text' && <>
        <label className="viz-field">Текст
          <textarea value={layer.text} maxLength={180} rows={3} onChange={(event) => updateLayer({ text: event.target.value }, 'text')} />
        </label>
        <label className="viz-field">Шрифт
          <select value={layer.font} onChange={(event) => updateLayer({ font: event.target.value as VisualLayer['font'] })}>
            {VISUAL_FONTS.map((value, index) => <option key={value} value={value}>{FONT_TITLES[index]}</option>)}
          </select>
        </label>
      </>}
      {layer.type === 'path' && <>
        <button type="button" className="viz-button" onClick={redraw}>Нарисовать заново</button>
        <Toggle checked={layer.contours.length > 0 && layer.contours.every((p) => p.closed)} change={closePath}>Замкнуть контур</Toggle>
      </>}
      {(layer.type === 'pulse' || layer.type === 'ribbon') && flip('fill', 'Заливка')}
      {(layer.type === 'bars' || layer.type === 'ring') && <>
        {flip('segmented', 'Сегменты LED')}
        {flip('peaks', 'Пиковые колпачки')}
      </>}
      {['bars', 'ring', 'wave', 'ribbon', 'path'].includes(layer.type) && flip('mirror', 'Зеркальная реакция')}
    </div>
    <details open>
      <summary>Реакция на музыку</summary>
      <div className="viz-form-group">
        <label className="viz-field">Диапазон частот
          <select value={layer.band} onChange={(event) => updateLayer({ band: event.target.value as VisualLayer['band'] })}>
            {VISUAL_BANDS.map((value, index) => <option key={value} value={value}>{BAND_TITLES[index]}</option>)}
          </select>
        </label>
        {slider('sensitivity', 'Чувствительность', 0, 5, .05)}
        {slider('width', layer.type === 'text' || layer.type === 'image' ? 'Сила пульсации' : 'Глубина реакции', .05, 3, .05)}
        {slider('threshold', 'Порог реакции', 0, 1, .01)}
        {layer.type !== 'wave' && slider('smoothing', 'Плавность', 0, .99, .01)}
        {hasCount && slider('count', 'Детализация', minCount, 192, 1)}
      </div>
    </details>
    <details>
      <summary>Положение и эффекты</summary>
      <div className="viz-form-group">
        {slider('x', 'Положение X', -.5, 1.5, .01)}
        {slider('y', 'Положение Y', -.5, 1.5, .01)}
        {slider('scale', 'Масштаб', .05, 4, .01, '×')}
        {slider('rotation', 'Поворот', -360, 360, 1, '°')}
        {slider('motion', 'Автовращение / движение', -2, 2, .02)}
        {slider('pulseScale', 'Пульс масштаба', 0, 1.5, .02)}
        {slider('shake', 'Вибрация слоя', 0, 1, .02)}
        {slider('opacity', 'Прозрачность', 0, 1, .01)}
        {(layer.type !== 'image' || layer.circleCrop) && slider('glow', 'Свечение', 0, 55, 1)}
        {!['text', 'image'].includes(layer.type) && slider('thickness', 'Толщина', .15, 4, .05)}
        <label className="viz-field">Режим смешивания
          <select value={layer.blend} onChange={(event) => updateLayer({ blend: event.target.value as VisualLayer['blend'] })}>
            {VISUAL_BLENDS.map((value, index) => <option key={value} value={value}>{BLEND_TITLES[index]}</option>)}
          </select>
        </label>
      </div>
    </details>
  </aside>;
}
