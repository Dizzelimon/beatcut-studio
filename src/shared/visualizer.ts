export const VISUAL_ASPECTS = ['16:9', '9:16', '1:1'] as const;
export const VISUAL_TYPES = ['bars', 'ring', 'wave', 'pulse', 'particles', 'path', 'image', 'text'] as const;
export const VISUAL_SHAPES = ['circle', 'square', 'triangle', 'star', 'heart', 'hexagon'] as const;
export const VISUAL_BANDS = ['all', 'bass', 'mid', 'treble'] as const;
export const VISUAL_BLENDS = ['source-over', 'screen', 'lighter', 'multiply', 'overlay'] as const;
export const VISUAL_FONTS = ['sans-serif', 'serif', 'monospace'] as const;

export type VisualAspect = (typeof VISUAL_ASPECTS)[number];
export type VisualType = (typeof VISUAL_TYPES)[number];
export type VisualBand = (typeof VISUAL_BANDS)[number];
export type VisualShape = (typeof VISUAL_SHAPES)[number];
export type VisualBlend = (typeof VISUAL_BLENDS)[number];
export type VisualFont = (typeof VISUAL_FONTS)[number];
export interface VisualPoint { x: number; y: number }
export interface VisualContour { points: VisualPoint[]; closed: boolean }

export interface VisualLayer {
  id: string;
  name: string;
  type: VisualType;
  visible: boolean;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  blend: VisualBlend;
  color: string;
  colorEnd: string;
  gradient: boolean;
  band: VisualBand;
  sensitivity: number;
  threshold: number;
  smoothing: number;
  motion: number;
  glow: number;
  width: number;
  count: number;
  thickness: number;
  mirror: boolean;
  shape: VisualShape;
  fill: boolean;
  image?: string;
  fit: 'contain' | 'cover';
  text: string;
  font: VisualFont;
  contours: VisualContour[];
}

export interface VisualizerScene {
  version: 1;
  title: string;
  aspect: VisualAspect;
  background: string;
  backgroundEnd: string;
  backgroundGradient: boolean;
  layers: VisualLayer[];
}

export const VISUAL_MAX_LAYERS = 24;
export const VISUAL_IMAGE_BUDGET = 24 * 1024 * 1024;
export const VISUAL_FILE_LIMIT = 32 * 1024 * 1024;
export const VISUAL_EXPORT_MAX_SECONDS = 900;
export const VISUAL_LAYER_NAMES: Record<VisualType, string> = {
  bars: 'Спектр', ring: 'Кольцо', wave: 'Звуковая волна', pulse: 'Пульсирующая фигура',
  particles: 'Частицы', path: 'Свой контур', image: 'Изображение', text: 'Текст',
};

let idCounter = 0;
export function newVisualLayer(type: VisualType, values: Partial<VisualLayer> = {}): VisualLayer {
  return {
    id: globalThis.crypto?.randomUUID?.() ?? String(++idCounter), name: VISUAL_LAYER_NAMES[type],
    type, visible: true, x: .5, y: .5, scale: 1, rotation: 0, opacity: 1, blend: 'source-over',
    color: '#8C63FF', colorEnd: '#40EBD8', gradient: true, band: 'all', sensitivity: 1.25,
    threshold: .02, smoothing: .55, motion: 0, glow: 14, width: 1, count: 64, thickness: 1.25,
    mirror: false, shape: 'circle', fill: false, fit: 'contain', text: 'BEATCUT STUDIO',
    font: 'sans-serif', contours: [], ...values,
  };
}

export function visualPreset(id: 'orbit' | 'street' | 'aurora' | 'signal' | 'empty'): VisualizerScene {
  const scene: VisualizerScene = {
    version: 1, title: 'Моя визуализация', aspect: '16:9',
    background: '#121123', backgroundEnd: '#261338', backgroundGradient: true, layers: [],
  };
  const text = (label: string, settings: Partial<VisualLayer> = {}) => newVisualLayer('text', {
    text: label, name: 'Заголовок', color: '#F6F1FF', gradient: false, glow: 0, scale: .82, y: .79, ...settings,
  });
  if (id === 'orbit') return {
    ...scene, title: 'Орбита',
    layers: [
      newVisualLayer('particles', { color: '#8E68FF', colorEnd: '#42CAB9', opacity: .55, scale: 1.55, count: 106, motion: .35 }),
      newVisualLayer('ring', { scale: .9, thickness: 1.35, count: 112, width: .8, y: .47 }),
      newVisualLayer('pulse', { y: .47, scale: .68, color: '#8D70FF', opacity: .45, band: 'bass', shape: 'circle' }),
      text('BEATCUT', { y: .47, scale: 1.1 }),
    ],
  };
  if (id === 'street') return {
    ...scene, title: 'Ночной город', background: '#130D18', backgroundEnd: '#431330',
    layers: [
      newVisualLayer('pulse', { shape: 'triangle', y: .42, scale: 1.05, color: '#FF468E', colorEnd: '#FFA662', opacity: .66, band: 'bass' }),
      newVisualLayer('bars', { y: .72, scale: 1.45, color: '#FF378B', colorEnd: '#FFB13F', mirror: true, count: 55 }),
      text('NIGHT DRIVE', { y: .25 }),
    ],
  };
  if (id === 'aurora') return {
    ...scene, title: 'Полярное сияние', background: '#09212C', backgroundEnd: '#151C39',
    layers: [
      newVisualLayer('particles', { scale: 1.6, opacity: .45, color: '#30E8B7', colorEnd: '#B671FF', motion: .17 }),
      newVisualLayer('wave', { scale: 1.64, color: '#24FFBB', colorEnd: '#A77EFF', y: .51, mirror: true, width: 1.4 }),
      text('AURORA', { y: .72, color: '#B2FFEC' }),
    ],
  };
  if (id === 'signal') return {
    ...scene, title: 'Сигнал', background: '#151B22', backgroundEnd: '#22283D',
    layers: [
      newVisualLayer('ring', { shape: 'hexagon', scale: 1.05, color: '#82A9FF', colorEnd: '#EAFFFF', count: 84 }),
      newVisualLayer('wave', { scale: .7, color: '#FFF7E9', colorEnd: '#88FFA0', band: 'mid', width: .7 }),
      text('THE SIGNAL', { y: .82, scale: .7 }),
    ],
  };
  return scene;
}

export function visualDimensions(aspect: VisualAspect, quality: 720 | 1080): [number, number] {
  const longer = quality === 720 ? 1280 : 1920;
  return aspect === '16:9' ? [longer, quality] : aspect === '9:16' ? [quality, longer] : [quality, quality];
}

export function visualObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

export function visualNumber(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function option<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return options.includes(value as T) ? value as T : fallback;
}

function label(value: unknown, fallback: string, max = 80): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : fallback;
}

function color(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function parseVisualizerScene(value: unknown): VisualizerScene | undefined {
  const data = visualObject(value);
  if (data.version !== 1 || !Array.isArray(data.layers)) return;
  const ids = new Set<string>();
  let imageBudget = VISUAL_IMAGE_BUDGET;
  const layers: VisualLayer[] = [];
  for (const value of data.layers.slice(0, VISUAL_MAX_LAYERS)) {
    const raw = visualObject(value);
    if (!VISUAL_TYPES.includes(raw.type as VisualType)) continue;
    const base = newVisualLayer(raw.type as VisualType);
    const n = (key: keyof VisualLayer, min: number, max: number) => visualNumber(raw[key], base[key] as number, min, max);
    let id = label(raw.id, base.id);
    if (!id || ids.has(id)) id = base.id;
    ids.add(id);
    const image = typeof raw.image === 'string' && raw.image.length <= Math.min(imageBudget, 6 * 1024 * 1024)
      && /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(raw.image) ? raw.image : undefined;
    if (image) imageBudget -= image.length;
    const contours = (Array.isArray(raw.contours) ? raw.contours.slice(0, 12) : []).flatMap((value) => {
      const contour = visualObject(value);
      if (!Array.isArray(contour.points)) return [];
      const points = contour.points.slice(0, 512).flatMap((value) => {
        const p = visualObject(value);
        return typeof p.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y)
          ? [{ x: visualNumber(p.x, 0, -2, 2), y: visualNumber(p.y, 0, -2, 2) }] : [];
      });
      return points.length >= 2 ? [{ points, closed: contour.closed === true }] : [];
    });
    layers.push({
      id, type: base.type, name: label(raw.name, base.name) || base.name, text: label(raw.text, base.text, 180),
      visible: flag(raw.visible, true), x: n('x', -1, 2), y: n('y', -1, 2), scale: n('scale', .05, 4),
      rotation: n('rotation', -360, 360), opacity: n('opacity', 0, 1), blend: option(VISUAL_BLENDS, raw.blend, base.blend),
      color: color(raw.color, base.color), colorEnd: color(raw.colorEnd, base.colorEnd), gradient: flag(raw.gradient, true),
      band: option(VISUAL_BANDS, raw.band, base.band), sensitivity: n('sensitivity', 0, 5), threshold: n('threshold', 0, 1),
      smoothing: n('smoothing', 0, .99), motion: n('motion', -2, 2), glow: n('glow', 0, 55),
      width: n('width', .05, 3), count: Math.round(n('count', 8, 192)), thickness: n('thickness', .15, 4),
      mirror: flag(raw.mirror, false), fill: flag(raw.fill, false), shape: option(VISUAL_SHAPES, raw.shape, base.shape),
      fit: raw.fit === 'cover' ? 'cover' : 'contain', font: option(VISUAL_FONTS, raw.font, base.font), image, contours,
    });
  }
  return {
    version: 1, title: label(data.title, 'Моя визуализация'), aspect: option(VISUAL_ASPECTS, data.aspect, '16:9'),
    background: color(data.background, '#11121F'), backgroundEnd: color(data.backgroundEnd, '#2B1748'),
    backgroundGradient: flag(data.backgroundGradient, true), layers,
  };
}
