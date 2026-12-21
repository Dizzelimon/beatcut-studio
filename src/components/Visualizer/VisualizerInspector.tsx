import type { ReactNode } from 'react';
import {
  VISUAL_BANDS, VISUAL_BAR_STYLES, VISUAL_BG_MODES, VISUAL_BLENDS, VISUAL_FONTS, VISUAL_SHAPES,
  type VisualBackgroundMode, type VisualBarStyle, type VisualLayer, type VisualizerScene,
} from '@shared/visualizer';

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
const BAR_STYLE_TITLES: Record<VisualBarStyle, string> = {
  solid: 'Сплошные',
  segmented: 'LED-сегменты',
  dots: 'Точки',
  outline: 'Контур',
};
const BG_MODE_TITLES: Record<VisualBackgroundMode, string> = {
  color: 'Цвет / градиент',
  video: 'Поверх видеофайла',
  timeline: 'Поверх видео с таймлайна',
  transparent: 'Прозрачный фон',
};

type NumericLayerField = {
  [K in keyof VisualLayer]-?: NonNullable<VisualLayer[K]> extends number ? K : never
}[keyof VisualLayer];

export function VisualizerInspector({
  tracks,
  scene, layer, hasTimelineVideo, updateScene, updateLayer, replaceImage, pickBackgroundVideo, redraw, closePath,
}: {
  tracks?: { id: string; name: string }[];
  scene: VisualizerScene;
  layer: VisualLayer | undefined;
  hasTimelineVideo?: boolean;
  updateScene: (change: Partial<VisualizerScene>, group?: string) => void;
  updateLayer: (change: Partial<VisualLayer>, group?: string) => void;
  replaceImage: () => void;
  pickBackgroundVideo?: () => void;
  redraw: () => void;
  closePath: (closed: boolean) => void;
}) {
  if (!layer) {
    const bgMode = scene.backgroundMode ?? 'color';
    return <aside className="viz-inspector" aria-label="Настройки фона и эффектов сцены">
      <header className="viz-column-title">Фон, видео и эффекты</header>
      <div className="viz-form-group">
        <label className="viz-field">Название сцены
          <input value={scene.title} maxLength={80} onChange={(event) => updateScene({ title: event.target.value }, 'title')} />
        </label>
        <label className="viz-field">Режим фона
          <select value={bgMode} onChange={(event) => updateScene({ backgroundMode: event.target.value as VisualBackgroundMode })}>
            {VISUAL_BG_MODES.map((m) => <option key={m} value={m}>{BG_MODE_TITLES[m]}</option>)}
          </select>
        </label>
        {bgMode === 'color' && <>
          <div className="viz-two">
            <Color label="Цвет фона" value={scene.background} change={(background) => updateScene({ background }, 'background')} />
            {scene.backgroundGradient && <Color label="Цвет края" value={scene.backgroundEnd} change={(backgroundEnd) => updateScene({ backgroundEnd }, 'backgroundEnd')} />}
          </div>
          <Toggle checked={scene.backgroundGradient} change={(backgroundGradient) => updateScene({ backgroundGradient })}>Градиент фона</Toggle>
          {scene.backgroundGradient && <Toggle checked={Boolean(scene.backgroundAnimated)} change={(backgroundAnimated) => updateScene({ backgroundAnimated })}>Анимированный фон</Toggle>}
        </>}
        {(bgMode === 'video' || bgMode === 'timeline') && <>
          {bgMode === 'video' && pickBackgroundVideo && (
            <div className="viz-video-pick">
              <button type="button" className="viz-button viz-accent" onClick={pickBackgroundVideo}>
                {scene.backgroundVideoName ? 'Заменить видео' : 'Выбрать видеофайл'}
              </button>
              <small className="viz-hint">
                {scene.backgroundVideoName ? `Файл: ${scene.backgroundVideoName}` : 'Выбери MP4, MOV, WebM или MKV'}
              </small>
            </div>
          )}
          {bgMode === 'timeline' && (
            <small className="viz-hint">
              {hasTimelineVideo
                ? 'Используется видео с дорожки таймлайна. При экспорте визуализация наложится поверх него.'
                : 'На таймлайне пока нет видеоклипа. Перетащи видео на дорожку или выбери режим «Поверх видеофайла».'}
            </small>
          )}
          <label className="viz-field">Заполнение видео
            <select value={scene.backgroundVideoFit ?? 'cover'} onChange={(e) => updateScene({ backgroundVideoFit: e.target.value as 'cover' | 'contain' })}>
              <option value="cover">Заполнить кадр (Crop)</option>
              <option value="contain">Вписать целиком</option>
            </select>
          </label>
          <Slider label="Затемнение видео" value={scene.backgroundVideoDim ?? 0} min={0} max={0.9} step={0.02}
            change={(backgroundVideoDim) => updateScene({ backgroundVideoDim }, 'bgDim')} />
          <Slider label="Размытие фона" value={scene.backgroundVideoBlur ?? 0} min={0} max={20} step={0.5} suffix="px"
            change={(backgroundVideoBlur) => updateScene({ backgroundVideoBlur }, 'bgBlur')} />
          <Toggle checked={scene.backgroundVideoLoop ?? true} change={(backgroundVideoLoop) => updateScene({ backgroundVideoLoop })}>
            Зациклить видео
          </Toggle>
        </>}
      </div>
      <details open>
        <summary>Эффекты камеры (AE / Avee)</summary>
        <div className="viz-form-group">
          <Slider label="Пульс-зум (Бас)" value={scene.fxBassZoom ?? 0} min={0} max={0.35} step={0.01}
            change={(fxBassZoom) => updateScene({ fxBassZoom }, 'fxBassZoom')} />
          <Slider label="Тряска камеры" value={scene.fxShake ?? 0} min={0} max={1} step={0.02}
            change={(fxShake) => updateScene({ fxShake }, 'fxShake')} />
          <Slider label="RGB-сдвиг (Хром.)" value={scene.fxRgbSplit ?? 0} min={0} max={1} step={0.02}
            change={(fxRgbSplit) => updateScene({ fxRgbSplit }, 'fxRgbSplit')} />
          <Slider label="VHS / Cyberpunk Глитч" value={scene.fxGlitch ?? 0} min={0} max={1} step={0.02}
            change={(fxGlitch) => updateScene({ fxGlitch }, 'fxGlitch')} />
          <Slider label="Вспышка на басе" value={scene.fxFlash ?? 0} min={0} max={1} step={0.02}
            change={(fxFlash) => updateScene({ fxFlash }, 'fxFlash')} />
          <Slider label="Виньетка" value={scene.fxVignette ?? 0} min={0} max={1} step={0.02}
            change={(fxVignette) => updateScene({ fxVignette }, 'fxVignette')} />
          <Slider label="Сканлайны / CRT" value={scene.fxScanlines ?? 0} min={0} max={1} step={0.02}
            change={(fxScanlines) => updateScene({ fxScanlines }, 'fxScanlines')} />
          <Slider label="Перелив цветов" value={scene.fxHueCycle ?? 0} min={0} max={2} step={0.05}
            change={(fxHueCycle) => updateScene({ fxHueCycle }, 'fxHueCycle')} />
        </div>
      </details>
    </aside>;
  }

  const slider = (key: NumericLayerField, label: string, min: number, max: number, step: number, suffix?: string, fallback = 0) =>
    <Slider label={label} value={(layer[key] as number | undefined) ?? fallback} min={min} max={max} step={step} suffix={suffix}
      change={(n) => updateLayer({ [key]: n }, key)} />;
  const flip = (key: 'gradient' | 'mirror' | 'fill' | 'symmetry' | 'peakCaps' | 'rainbow' | 'roundMask' | 'textStroke' | 'textGlitch', title: string) =>
    <Toggle checked={Boolean(layer[key])} change={(value) => updateLayer({ [key]: value })}>{title}</Toggle>;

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
        {flip('roundMask', 'Круглая маска (диск)')}
      </> : <>
        <div className="viz-two">
          <Color label="Цвет слоя" value={layer.color} change={(color) => updateLayer({ color }, 'color')} />
          {layer.gradient && <Color label="Второй цвет" value={layer.colorEnd} change={(colorEnd) => updateLayer({ colorEnd }, 'colorEnd')} />}
        </div>
        <div className="viz-two">
          {flip('gradient', 'Градиент')}
          {flip('rainbow', 'Радуга RGB')}
        </div>
      </>}
      {['pulse', 'ring', 'shockwave', 'tunnel'].includes(layer.type) && <label className="viz-field">Фигура
        <select value={layer.shape} onChange={(event) => updateLayer({ shape: event.target.value as VisualLayer['shape'] })}>
          {VISUAL_SHAPES.map((value, index) => <option key={value} value={value}>{SHAPE_TITLES[index]}</option>)}
        </select>
      </label>}
      {(layer.type === 'bars' || layer.type === 'ring') && <label className="viz-field">Стиль столбиков
        <select value={layer.barStyle ?? 'solid'} onChange={(event) => updateLayer({ barStyle: event.target.value as VisualBarStyle })}>
          {VISUAL_BAR_STYLES.map((st) => <option key={st} value={st}>{BAR_STYLE_TITLES[st]}</option>)}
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
        {slider('letterSpacing', 'Интервал букв', 0, 24, 1, 'px', 0)}
        {flip('textStroke', 'Чёрная обводка (для видео)')}
        {flip('textGlitch', 'Аудио-глитч текста')}
      </>}
      {layer.type === 'path' && <>
        <button type="button" className="viz-button" onClick={redraw}>Нарисовать заново</button>
        <Toggle checked={layer.contours.length > 0 && layer.contours.every((p) => p.closed)} change={closePath}>Замкнуть контур</Toggle>
      </>}
      {(layer.type === 'pulse' || layer.type === 'spectrumLine' || layer.type === 'radialWave') && flip('fill', 'Заливка')}
      {['bars', 'ring', 'wave', 'radialWave', 'spectrumLine', 'path'].includes(layer.type) && flip('mirror', 'Зеркальная реакция')}
      {['bars', 'ring', 'spectrumLine', 'path'].includes(layer.type) && flip('symmetry', 'Симметрия от центра')}
      {(layer.type === 'bars' || layer.type === 'ring') && flip('peakCaps', 'Пиковые индикаторы')}
    </div>
    <details open>
      <summary>Реакция на музыку</summary>
      <div className="viz-form-group">
        {tracks && <label className="viz-field">Откуда брать звук
          <select value={layer.sourceTrackId ?? ''} onChange={(e) => updateLayer({ sourceTrackId: e.target.value || undefined })}>
            <option value="">Весь микс</option>
            {tracks.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>}
        <label className="viz-field">Диапазон частот
          <select value={layer.band} onChange={(event) => updateLayer({ band: event.target.value as VisualLayer['band'] })}>
            {VISUAL_BANDS.map((value, index) => <option key={value} value={value}>{BAND_TITLES[index]}</option>)}
          </select>
        </label>
        {slider('sensitivity', 'Чувствительность', 0, 5, .05)}
        {slider('width', layer.type === 'text' || layer.type === 'image' ? 'Сила пульсации' : 'Глубина реакции', .05, 3, .05)}
        {slider('audioScale', 'Пульс масштаба', 0, 1.5, .02, '', 0)}
        {slider('threshold', 'Порог реакции', 0, 1, .01)}
        {layer.type !== 'wave' && slider('smoothing', 'Плавность', 0, .99, .01)}
        {['bars', 'ring', 'spectrumLine', 'radialWave', 'particles', 'starfield', 'embers', 'path', 'shockwave', 'orb', 'rays', 'tunnel'].includes(layer.type)
          && slider('count', 'Детализация', 4, 192, 1)}
      </div>
    </details>
    <details>
      <summary>Положение и эффекты</summary>
      <div className="viz-form-group">
        {slider('x', 'Положение X', -.5, 1.5, .01)}
        {slider('y', 'Положение Y', -.5, 1.5, .01)}
        {slider('scale', 'Масштаб', .05, 4, .01, '×')}
        {slider('rotation', 'Поворот', -360, 360, 1, '°')}
        {slider('motion', 'Автовращение / Скорость', -2, 2, .02)}
        {slider('opacity', 'Прозрачность', 0, 1, .01)}
        {slider('glow', 'Свечение', 0, 55, 1)}
        {!['text'].includes(layer.type) && slider('thickness', 'Толщина', .15, 4, .05)}
        <label className="viz-field">Режим смешивания
          <select value={layer.blend} onChange={(event) => updateLayer({ blend: event.target.value as VisualLayer['blend'] })}>
            {VISUAL_BLENDS.map((value, index) => <option key={value} value={value}>{BLEND_TITLES[index]}</option>)}
          </select>
        </label>
      </div>
    </details>
  </aside>;
}
