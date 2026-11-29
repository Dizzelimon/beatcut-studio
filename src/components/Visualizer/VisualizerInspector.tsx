import type { ReactNode } from 'react';
import { VISUAL_BANDS, VISUAL_BLENDS, VISUAL_FONTS, VISUAL_SHAPES, type VisualLayer, type VisualizerScene } from '@shared/visualizer';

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
type NumericLayerField = {
  [K in keyof VisualLayer]-?: VisualLayer[K] extends number ? K : never
}[keyof VisualLayer];

export function VisualizerInspector({ scene, layer, updateScene, updateLayer, replaceImage, redraw, closePath }: {
  scene: VisualizerScene;
  layer: VisualLayer | undefined;
  updateScene: (change: Partial<VisualizerScene>, group?: string) => void;
  updateLayer: (change: Partial<VisualLayer>, group?: string) => void;
  replaceImage: () => void;
  redraw: () => void;
  closePath: (closed: boolean) => void;
}) {
  if (!layer) return <aside className="viz-inspector" aria-label="Настройки фона">
    <header className="viz-column-title">Фон и формат</header>
    <div className="viz-form-group">
      <label className="viz-field">Название сцены
        <input value={scene.title} maxLength={80} onChange={(event) => updateScene({ title: event.target.value }, 'title')} />
      </label>
      <div className="viz-two">
        <Color label="Цвет фона" value={scene.background} change={(background) => updateScene({ background }, 'background')} />
        {scene.backgroundGradient && <Color label="Цвет края" value={scene.backgroundEnd} change={(backgroundEnd) => updateScene({ backgroundEnd }, 'backgroundEnd')} />}
      </div>
      <Toggle checked={scene.backgroundGradient} change={(backgroundGradient) => updateScene({ backgroundGradient })}>Градиент фона</Toggle>
    </div>
  </aside>;
  const slider = (key: NumericLayerField, label: string, min: number, max: number, step: number, suffix?: string) =>
    <Slider label={label} value={layer[key]} min={min} max={max} step={step} suffix={suffix}
      change={(n) => updateLayer({ [key]: n }, key)} />;
  const flip = (key: 'gradient' | 'mirror' | 'fill', title: string) =>
    <Toggle checked={layer[key]} change={(value) => updateLayer({ [key]: value })}>{title}</Toggle>;
  return <aside className="viz-inspector" aria-label="Настройки слоя">
    <header className="viz-column-title">Настройки слоя</header>
    <div className="viz-form-group">
      <label className="viz-field">Название слоя
        <input value={layer.name} maxLength={80} onChange={(event) => updateLayer({ name: event.target.value }, 'name')} />
      </label>
      {layer.type === 'image' ? <div className="viz-two">
        <button type="button" className="viz-button" onClick={replaceImage}>Заменить фото</button>
        <label className="viz-field">Размещение
          <select value={layer.fit} onChange={(event) => updateLayer({ fit: event.target.value as VisualLayer['fit'] })}>
            <option value="contain">Вписать</option><option value="cover">Заполнить</option>
          </select>
        </label>
      </div> : <>
        <div className="viz-two">
          <Color label="Цвет слоя" value={layer.color} change={(color) => updateLayer({ color }, 'color')} />
          {layer.gradient && <Color label="Второй цвет" value={layer.colorEnd} change={(colorEnd) => updateLayer({ colorEnd }, 'colorEnd')} />}
        </div>
        {flip('gradient', 'Градиент')}
      </>}
      {(layer.type === 'pulse' || layer.type === 'ring') && <label className="viz-field">Фигура
        <select value={layer.shape} onChange={(event) => updateLayer({ shape: event.target.value as VisualLayer['shape'] })}>
          {VISUAL_SHAPES.map((value, index) => <option key={value} value={value}>{SHAPE_TITLES[index]}</option>)}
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
      {layer.type === 'pulse' && flip('fill', 'Заливка')}
      {['bars', 'ring', 'wave', 'path'].includes(layer.type) && flip('mirror', 'Зеркальная реакция')}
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
        {['bars', 'ring', 'particles', 'path'].includes(layer.type) && slider('count', 'Детализация', 8, 192, 1)}
      </div>
    </details>
    <details>
      <summary>Положение и эффекты</summary>
      <div className="viz-form-group">
        {slider('x', 'Положение X', -.5, 1.5, .01)}
        {slider('y', 'Положение Y', -.5, 1.5, .01)}
        {slider('scale', 'Масштаб', .05, 4, .01, '×')}
        {slider('rotation', 'Поворот', -360, 360, 1, '°')}
        {slider('motion', 'Автовращение', -2, 2, .02)}
        {slider('opacity', 'Прозрачность', 0, 1, .01)}
        {layer.type !== 'image' && slider('glow', 'Свечение', 0, 55, 1)}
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
