export const VISUAL_ASPECTS = ['16:9', '9:16', '1:1'] as const;
export const VISUAL_TYPES = [
  'bars', 'ring', 'wave', 'spectrumLine', 'pulse', 'shockwave',
  'particles', 'starfield', 'embers', 'radialWave', 'orb', 'rays', 'tunnel', 'path', 'image', 'text', 'progressBar',
] as const;
export const VISUAL_SHAPES = ['circle', 'square', 'triangle', 'star', 'heart', 'hexagon'] as const;
export const VISUAL_BANDS = ['all', 'bass', 'mid', 'treble'] as const;
export const VISUAL_BLENDS = ['source-over', 'screen', 'lighter', 'multiply', 'overlay'] as const;
export const VISUAL_FONTS = ['sans-serif', 'serif', 'monospace'] as const;
export const VISUAL_BAR_STYLES = ['solid', 'segmented', 'dots', 'outline'] as const;
export const VISUAL_BG_MODES = ['color', 'video', 'timeline', 'transparent'] as const;

export type VisualAspect = (typeof VISUAL_ASPECTS)[number];
export type VisualType = (typeof VISUAL_TYPES)[number];
export type VisualBand = (typeof VISUAL_BANDS)[number];
export type VisualShape = (typeof VISUAL_SHAPES)[number];
export type VisualBlend = (typeof VISUAL_BLENDS)[number];
export type VisualFont = (typeof VISUAL_FONTS)[number];
export type VisualBarStyle = (typeof VISUAL_BAR_STYLES)[number];
export type VisualBackgroundMode = (typeof VISUAL_BG_MODES)[number];
export interface VisualPoint { x: number; y: number }
export interface VisualContour { points: VisualPoint[]; closed: boolean }

export interface VisualLayer {
  sourceTrackId?: string;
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
  // Pro AE / Avee Player layer options
  symmetry?: boolean;
  peakCaps?: boolean;
  barStyle?: VisualBarStyle;
  rainbow?: boolean;
  audioScale?: number;
  roundMask?: boolean;
  letterSpacing?: number;
  textStroke?: boolean;
  textGlitch?: boolean;
}

export interface VisualizerKeyframe {
  id: string;
  timeSec: number;
  zoom: number;      // 0.6..2.0 (default 1)
  rotation: number;  // -45..45 deg
  bloom: number;     // 0..1
  glitch: number;    // 0..1
  shake: number;     // 0..1
  easing?: 'linear' | 'easeInOut' | 'step';
}

export interface EvaluatedKeyframes {
  zoom: number;
  rotation: number;
  bloom: number;
  glitch: number;
  shake: number;
}

export function evaluateVisualizerKeyframes(keyframes: VisualizerKeyframe[] | undefined, timeSec: number): EvaluatedKeyframes | null {
  if (!keyframes || keyframes.length === 0) return null;
  const sorted = [...keyframes].sort((a, b) => a.timeSec - b.timeSec);
  if (sorted.length === 1 || timeSec <= sorted[0].timeSec) {
    const k = sorted[0];
    return { zoom: k.zoom, rotation: k.rotation, bloom: k.bloom, glitch: k.glitch, shake: k.shake };
  }
  const last = sorted[sorted.length - 1];
  if (timeSec >= last.timeSec) {
    return { zoom: last.zoom, rotation: last.rotation, bloom: last.bloom, glitch: last.glitch, shake: last.shake };
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (timeSec >= a.timeSec && timeSec <= b.timeSec) {
      const span = b.timeSec - a.timeSec;
      let t = span > 1e-5 ? (timeSec - a.timeSec) / span : 0;
      if (a.easing === 'step') t = 0;
      else if (a.easing === 'easeInOut') t = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      return {
        zoom: a.zoom + (b.zoom - a.zoom) * t,
        rotation: a.rotation + (b.rotation - a.rotation) * t,
        bloom: a.bloom + (b.bloom - a.bloom) * t,
        glitch: a.glitch + (b.glitch - a.glitch) * t,
        shake: a.shake + (b.shake - a.shake) * t,
      };
    }
  }
  return { zoom: last.zoom, rotation: last.rotation, bloom: last.bloom, glitch: last.glitch, shake: last.shake };
}

export interface VisualizerScene {
  version: 1;
  title: string;
  aspect: VisualAspect;
  background: string;
  backgroundEnd: string;
  backgroundGradient: boolean;
  backgroundAnimated?: boolean;
  layers: VisualLayer[];
  // Video overlay & background options
  backgroundMode?: VisualBackgroundMode;
  backgroundVideoPath?: string;
  backgroundVideoName?: string;
  backgroundVideoFit?: 'cover' | 'contain';
  backgroundVideoDim?: number;
  backgroundVideoBlur?: number;
  backgroundVideoLoop?: boolean;
  // Global After Effects / Avee Player Post-FX
  fxShake?: number;
  fxBassZoom?: number;
  fxRgbSplit?: number;
  fxVignette?: number;
  fxScanlines?: number;
  fxHueCycle?: number;
  fxFlash?: number;
  fxGlitch?: number;
  fxBloom?: number;
  webglFx?: boolean;
  keyframes?: VisualizerKeyframe[];
}

export const VISUAL_MAX_LAYERS = 32;
export const VISUAL_IMAGE_BUDGET = 24 * 1024 * 1024;
export const VISUAL_FILE_LIMIT = 32 * 1024 * 1024;
export const VISUAL_EXPORT_MAX_SECONDS = 900;
export const VISUAL_LAYER_NAMES: Record<VisualType, string> = {
  bars: 'Спектр',
  ring: 'Кольцо',
  wave: 'Звуковая волна',
  spectrumLine: 'Плавный спектр',
  pulse: 'Пульсирующая фигура',
  shockwave: 'Ударные волны',
  particles: 'Частицы',
  starfield: '3D-звёзды / Варп',
  embers: 'Искры / Огонь',
  radialWave: 'Радиальная волна',
  orb: 'Энергосфера',
  rays: 'Световые лучи',
  tunnel: '3D-сетка / Туннель',
  path: 'Свой контур',
  image: 'Изображение',
  text: 'Текст',
  progressBar: 'Прогресс-бар',
};

let idCounter = 0;
export function newVisualLayer(type: VisualType, values: Partial<VisualLayer> = {}): VisualLayer {
  const defaults: Partial<VisualLayer> =
    type === 'shockwave' ? { band: 'bass', threshold: 0.28, sensitivity: 1.4, count: 6, width: 1.2, glow: 22, blend: 'lighter' }
    : type === 'orb' ? { band: 'bass', sensitivity: 1.35, glow: 28, count: 64, width: 1.15, blend: 'lighter' }
    : type === 'rays' ? { band: 'all', sensitivity: 1.2, count: 16, opacity: 0.42, motion: 0.35, glow: 16, blend: 'lighter' }
    : type === 'tunnel' ? { band: 'bass', sensitivity: 1.25, count: 18, motion: 0.6, glow: 14, opacity: 0.72 }
    : type === 'spectrumLine' ? { band: 'all', count: 72, fill: true, symmetry: true, glow: 18, width: 1.15 }
    : type === 'progressBar' ? { y: 0.92, scale: 1, width: 1.15, glow: 8, opacity: 0.9, sensitivity: 0, gradient: true }
    : type === 'starfield' ? { band: 'bass', count: 140, motion: 0.85, glow: 12, blend: 'lighter', color: '#8BE9FD', colorEnd: '#BD93F9' }
    : type === 'embers' ? { band: 'all', count: 96, motion: 0.65, glow: 18, blend: 'lighter', color: '#FF9100', colorEnd: '#FF1744' }
    : type === 'radialWave' ? { band: 'all', count: 128, glow: 20, width: 1.15, fill: false, mirror: false }
    : {};
  return {
    id: globalThis.crypto?.randomUUID?.() ?? String(++idCounter),
    name: VISUAL_LAYER_NAMES[type],
    type,
    visible: true,
    x: .5,
    y: .5,
    scale: 1,
    rotation: 0,
    opacity: 1,
    blend: 'source-over',
    color: '#8C63FF',
    colorEnd: '#40EBD8',
    gradient: true,
    band: 'all',
    sensitivity: 1.25,
    threshold: .02,
    smoothing: .55,
    motion: 0,
    glow: 14,
    width: 1,
    count: 64,
    thickness: 1.25,
    mirror: false,
    shape: 'circle',
    fill: false,
    fit: 'contain',
    text: 'BEATCUT STUDIO',
    font: 'sans-serif',
    contours: [],
    ...defaults,
    ...values,
  };
}

export type VisualPresetId =
  | 'orbit'
  | 'ncs'
  | 'street'
  | 'phonk'
  | 'aurora'
  | 'signal'
  | 'monstercat'
  | 'tunnel'
  | 'lofi'
  | 'plasma'
  | 'cyberpunk'
  | 'inferno'
  | 'hyperspace'
  | 'liquid'
  | 'overlay'
  | 'empty';

export const VISUAL_PRESET_LIST: readonly { id: VisualPresetId; label: string; a: string; b: string }[] = [
  { id: 'orbit', label: 'Орбита', a: '#8C63FF', b: '#40EBD8' },
  { id: 'ncs', label: 'NCS Волна', a: '#00E5FF', b: '#7C4DFF' },
  { id: 'street', label: 'Ночной город', a: '#FF378B', b: '#FFB13F' },
  { id: 'phonk', label: 'Фонк Глитч', a: '#FF1744', b: '#AA00FF' },
  { id: 'aurora', label: 'Сияние', a: '#24FFBB', b: '#A77EFF' },
  { id: 'monstercat', label: 'Клуб LED', a: '#00FF88', b: '#00B0FF' },
  { id: 'tunnel', label: 'Неон Туннель', a: '#FF00CC', b: '#3333FF' },
  { id: 'plasma', label: 'Энергосфера', a: '#FF9100', b: '#FF2E93' },
  { id: 'signal', label: 'Сигнал HUD', a: '#82A9FF', b: '#CBE6D6' },
  { id: 'lofi', label: 'Lo-Fi Винил', a: '#FF9A8B', b: '#FF6A88' },
  { id: 'cyberpunk', label: 'Киберпанк VHS', a: '#00F0FF', b: '#FF006E' },
  { id: 'inferno', label: 'Огонь и искры', a: '#FF6D00', b: '#FF1744' },
  { id: 'hyperspace', label: 'Гиперпрыжок 3D', a: '#38BDF8', b: '#818CF8' },
  { id: 'liquid', label: 'Жидкий неон', a: '#00FFA3', b: '#DC1FFF' },
  { id: 'overlay', label: 'Поверх видео', a: '#38BDF8', b: '#F472B6' },
  { id: 'empty', label: 'Пустая сцена', a: '#242737', b: '#45516B' },
];

export function visualPreset(id: VisualPresetId): VisualizerScene {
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
  if (id === 'ncs') return {
    ...scene, title: 'NCS Волна', background: '#070B18', backgroundEnd: '#101F3E',
    fxBassZoom: 0.08, fxVignette: 0.45,
    layers: [
      newVisualLayer('rays', { color: '#00E5FF', colorEnd: '#7C4DFF', opacity: 0.25, count: 14, motion: 0.22, scale: 1.4 }),
      newVisualLayer('particles', { color: '#40EBD8', colorEnd: '#7C4DFF', opacity: 0.6, scale: 1.6, count: 120, motion: 0.45 }),
      newVisualLayer('shockwave', { y: 0.46, color: '#00E5FF', colorEnd: '#B388FF', scale: 1.15, opacity: 0.7 }),
      newVisualLayer('ring', { y: 0.46, scale: 0.88, count: 128, thickness: 1.35, symmetry: true, peakCaps: true, color: '#00E5FF', colorEnd: '#7C4DFF', glow: 22 }),
      newVisualLayer('spectrumLine', { y: 0.78, scale: 1.5, count: 84, color: '#00E5FF', colorEnd: '#7C4DFF', opacity: 0.42, fill: true, symmetry: true, glow: 14 }),
      text('NCS STYLE', { y: 0.46, scale: 0.95, glow: 14, audioScale: 0.14, letterSpacing: 6 }),
      newVisualLayer('progressBar', { y: 0.93, color: '#00E5FF', colorEnd: '#7C4DFF', width: 1.2 }),
    ],
  };
  if (id === 'street') return {
    ...scene, title: 'Ночной город', background: '#130D18', backgroundEnd: '#431330',
    fxVignette: 0.4, fxScanlines: 0.22, fxBassZoom: 0.06,
    layers: [
      newVisualLayer('tunnel', { y: 0.62, scale: 1.35, color: '#FF378B', colorEnd: '#FFB13F', opacity: 0.65, motion: 0.7 }),
      newVisualLayer('pulse', { shape: 'triangle', y: .40, scale: 1.0, color: '#FF468E', colorEnd: '#FFA662', opacity: .72, band: 'bass', glow: 24 }),
      newVisualLayer('bars', { y: .74, scale: 1.45, color: '#FF378B', colorEnd: '#FFB13F', mirror: true, symmetry: true, peakCaps: true, count: 64 }),
      text('NIGHT DRIVE', { y: .22, glow: 18, letterSpacing: 8, textStroke: true }),
    ],
  };
  if (id === 'phonk') return {
    ...scene, title: 'Фонк Глитч', background: '#0B040D', backgroundEnd: '#2B061E',
    fxShake: 0.48, fxBassZoom: 0.14, fxRgbSplit: 0.65, fxVignette: 0.65, fxScanlines: 0.35, fxFlash: 0.22,
    layers: [
      newVisualLayer('rays', { color: '#FF1744', colorEnd: '#AA00FF', opacity: 0.3, count: 12, motion: -0.5, scale: 1.5 }),
      newVisualLayer('shockwave', { color: '#FF1744', colorEnd: '#FF5252', scale: 1.25, sensitivity: 1.6, threshold: 0.24, glow: 28 }),
      newVisualLayer('bars', { y: 0.56, scale: 1.55, count: 56, barStyle: 'segmented', symmetry: true, mirror: true, peakCaps: true, color: '#FF1744', colorEnd: '#D500F9', glow: 24, sensitivity: 1.5 }),
      newVisualLayer('particles', { color: '#FF5252', colorEnd: '#E040FB', count: 90, scale: 1.5, motion: 0.85, opacity: 0.65 }),
      text('PHONK', { y: 0.24, scale: 1.25, color: '#FFFFFF', glow: 22, audioScale: 0.22, letterSpacing: 12, textStroke: true }),
    ],
  };
  if (id === 'aurora') return {
    ...scene, title: 'Полярное сияние', background: '#09212C', backgroundEnd: '#151C39',
    fxVignette: 0.35, fxHueCycle: 0.15,
    layers: [
      newVisualLayer('rays', { y: 0.2, color: '#24FFBB', colorEnd: '#A77EFF', opacity: 0.22, count: 10, motion: 0.12, scale: 1.7 }),
      newVisualLayer('particles', { scale: 1.6, opacity: .5, color: '#30E8B7', colorEnd: '#B671FF', motion: .17, count: 96 }),
      newVisualLayer('spectrumLine', { scale: 1.65, color: '#24FFBB', colorEnd: '#A77EFF', y: .58, fill: true, opacity: 0.52, symmetry: true, glow: 22 }),
      newVisualLayer('wave', { scale: 1.64, color: '#24FFBB', colorEnd: '#A77EFF', y: .51, mirror: true, width: 1.4, glow: 18 }),
      text('AURORA', { y: .76, color: '#B2FFEC', letterSpacing: 10, glow: 12 }),
    ],
  };
  if (id === 'monstercat') return {
    ...scene, title: 'Клуб LED', background: '#0A0E17', backgroundEnd: '#131D2E',
    fxBassZoom: 0.05, fxVignette: 0.5,
    layers: [
      newVisualLayer('particles', { color: '#00FF88', colorEnd: '#00B0FF', opacity: 0.42, count: 110, scale: 1.65, motion: 0.25 }),
      newVisualLayer('bars', { y: 0.66, scale: 1.6, count: 80, barStyle: 'segmented', symmetry: true, peakCaps: true, color: '#00FF88', colorEnd: '#00B0FF', width: 1.25, glow: 16 }),
      text('CLUB MIX', { y: 0.26, scale: 1.05, color: '#E8FFF5', letterSpacing: 10, glow: 10, audioScale: 0.08 }),
      newVisualLayer('progressBar', { y: 0.88, color: '#00FF88', colorEnd: '#00B0FF', width: 1.3 }),
    ],
  };
  if (id === 'tunnel') return {
    ...scene, title: 'Неон Туннель', background: '#070312', backgroundEnd: '#1A0836',
    fxBassZoom: 0.12, fxRgbSplit: 0.32, fxVignette: 0.55,
    layers: [
      newVisualLayer('tunnel', { y: 0.5, scale: 1.45, color: '#FF00CC', colorEnd: '#3333FF', count: 22, motion: 1.05, glow: 20 }),
      newVisualLayer('rays', { y: 0.5, scale: 1.35, color: '#00F0FF', colorEnd: '#FF00CC', count: 18, motion: 0.45, opacity: 0.28 }),
      newVisualLayer('shockwave', { y: 0.5, color: '#00F0FF', colorEnd: '#FF00CC', scale: 1.2 }),
      newVisualLayer('orb', { y: 0.5, scale: 0.62, color: '#FF00CC', colorEnd: '#00F0FF', glow: 30 }),
      text('HYPERDRIVE', { y: 0.84, scale: 0.78, letterSpacing: 10, glow: 14 }),
    ],
  };
  if (id === 'plasma') return {
    ...scene, title: 'Энергосфера', background: '#120710', backgroundEnd: '#260E1F',
    fxBassZoom: 0.1, fxVignette: 0.52, fxFlash: 0.15,
    layers: [
      newVisualLayer('particles', { color: '#FF9100', colorEnd: '#FF2E93', count: 120, scale: 1.6, motion: 0.55, opacity: 0.65 }),
      newVisualLayer('orb', { y: 0.48, scale: 0.95, color: '#FF9100', colorEnd: '#FF2E93', glow: 34, count: 72 }),
      newVisualLayer('ring', { y: 0.48, scale: 1.08, count: 96, barStyle: 'dots', color: '#FFD740', colorEnd: '#FF2E93', motion: 0.4, glow: 20 }),
      newVisualLayer('shockwave', { y: 0.48, color: '#FF9100', colorEnd: '#FF2E93', scale: 1.15 }),
      text('SOLAR PULSE', { y: 0.84, scale: 0.82, color: '#FFF3E0', letterSpacing: 9, glow: 14 }),
    ],
  };
  if (id === 'signal') return {
    ...scene, title: 'Сигнал HUD', background: '#0E141B', backgroundEnd: '#1A2436',
    fxVignette: 0.42, fxScanlines: 0.18,
    layers: [
      newVisualLayer('ring', { shape: 'hexagon', scale: 1.05, color: '#82A9FF', colorEnd: '#EAFFFF', count: 84, peakCaps: true, glow: 16 }),
      newVisualLayer('wave', { scale: .72, color: '#FFF7E9', colorEnd: '#88FFA0', band: 'mid', width: .75, glow: 14 }),
      text('THE SIGNAL', { y: .81, scale: .72, font: 'monospace', letterSpacing: 8 }),
      newVisualLayer('progressBar', { y: 0.92, color: '#82A9FF', colorEnd: '#88FFA0', width: 1.1 }),
    ],
  };
  if (id === 'lofi') return {
    ...scene, title: 'Lo-Fi Винил', background: '#1B1325', backgroundEnd: '#3D223B',
    fxVignette: 0.45,
    layers: [
      newVisualLayer('particles', { color: '#FFD6A5', colorEnd: '#FF9A8B', count: 72, scale: 1.5, motion: 0.1, opacity: 0.4 }),
      newVisualLayer('pulse', { y: 0.46, scale: 0.82, shape: 'circle', color: '#FF9A8B', colorEnd: '#FF6A88', opacity: 0.55, band: 'bass', glow: 20 }),
      newVisualLayer('spectrumLine', { y: 0.75, scale: 1.35, count: 56, color: '#FFD6A5', colorEnd: '#FF6A88', opacity: 0.68, fill: true, symmetry: true, glow: 12 }),
      text('LO-FI BEATS', { y: 0.46, scale: 0.78, color: '#FFF0E6', font: 'serif', letterSpacing: 6 }),
      newVisualLayer('progressBar', { y: 0.91, color: '#FFD6A5', colorEnd: '#FF6A88', width: 1.1 }),
    ],
  };
  if (id === 'cyberpunk') return {
    ...scene, title: 'Киберпанк VHS', background: '#070410', backgroundEnd: '#1B0729', backgroundAnimated: true,
    fxGlitch: 0.55, fxRgbSplit: 0.5, fxScanlines: 0.4, fxShake: 0.3, fxVignette: 0.55,
    layers: [
      newVisualLayer('starfield', { count: 120, color: '#00F0FF', colorEnd: '#FF006E', motion: 0.75, opacity: 0.65 }),
      newVisualLayer('radialWave', { y: 0.48, scale: 0.88, color: '#00F0FF', colorEnd: '#FF006E', glow: 24, mirror: true }),
      newVisualLayer('bars', { y: 0.82, scale: 1.5, count: 64, barStyle: 'segmented', symmetry: true, peakCaps: true, color: '#00F0FF', colorEnd: '#FF006E', glow: 18 }),
      text('CYBERPUNK 2077', { y: 0.2, scale: 0.9, color: '#00F0FF', letterSpacing: 10, glow: 18, textGlitch: true, textStroke: true }),
    ],
  };
  if (id === 'inferno') return {
    ...scene, title: 'Огонь и искры', background: '#140504', backgroundEnd: '#330A06', backgroundAnimated: true,
    fxBassZoom: 0.1, fxVignette: 0.6, fxFlash: 0.2,
    layers: [
      newVisualLayer('embers', { count: 120, color: '#FFD600', colorEnd: '#FF1744', motion: 0.85, opacity: 0.82, scale: 1.3 }),
      newVisualLayer('shockwave', { y: 0.5, color: '#FF6D00', colorEnd: '#FF1744', scale: 1.2 }),
      newVisualLayer('orb', { y: 0.5, scale: 0.86, color: '#FFD600', colorEnd: '#FF1744', glow: 34 }),
      newVisualLayer('ring', { y: 0.5, scale: 1.02, count: 96, symmetry: true, peakCaps: true, color: '#FFAB00', colorEnd: '#FF1744', glow: 22 }),
      text('INFERNO', { y: 0.84, scale: 0.92, color: '#FFF3E0', letterSpacing: 12, glow: 18, audioScale: 0.16 }),
    ],
  };
  if (id === 'hyperspace') return {
    ...scene, title: 'Гиперпрыжок 3D', background: '#030510', backgroundEnd: '#0D1333', backgroundAnimated: true,
    fxBassZoom: 0.14, fxRgbSplit: 0.28, fxVignette: 0.5,
    layers: [
      newVisualLayer('starfield', { count: 180, color: '#38BDF8', colorEnd: '#A78BFA', motion: 1.35, opacity: 0.9 }),
      newVisualLayer('tunnel', { y: 0.5, scale: 1.4, color: '#38BDF8', colorEnd: '#818CF8', count: 18, motion: 1.1, opacity: 0.5 }),
      newVisualLayer('radialWave', { y: 0.5, scale: 0.78, color: '#FFFFFF', colorEnd: '#38BDF8', glow: 24 }),
      text('WARP SPEED', { y: 0.85, scale: 0.76, color: '#E0F2FE', letterSpacing: 12, glow: 14 }),
    ],
  };
  if (id === 'liquid') return {
    ...scene, title: 'Жидкий неон', background: '#050B14', backgroundEnd: '#19082E', backgroundAnimated: true,
    fxHueCycle: 0.25, fxVignette: 0.45, fxBassZoom: 0.07,
    layers: [
      newVisualLayer('embers', { count: 80, color: '#00FFA3', colorEnd: '#DC1FFF', motion: 0.4, opacity: 0.5 }),
      newVisualLayer('radialWave', { y: 0.48, scale: 1.08, color: '#DC1FFF', colorEnd: '#00FFA3', opacity: 0.55, fill: true, glow: 24 }),
      newVisualLayer('radialWave', { y: 0.48, scale: 0.84, color: '#00FFA3', colorEnd: '#00E5FF', opacity: 0.95, glow: 26, motion: 0.35 }),
      newVisualLayer('spectrumLine', { y: 0.84, scale: 1.5, count: 72, color: '#00FFA3', colorEnd: '#DC1FFF', fill: true, symmetry: true, opacity: 0.45 }),
      text('LIQUID NEON', { y: 0.48, scale: 0.82, color: '#FFFFFF', letterSpacing: 8, glow: 16 }),
    ],
  };
  if (id === 'overlay') return {
    ...scene, title: 'Поверх видео (HUD)', background: '#090B12', backgroundEnd: '#161B2A',
    backgroundMode: 'timeline', backgroundVideoFit: 'cover', backgroundVideoDim: 0.25, backgroundVideoLoop: true,
    fxVignette: 0.3,
    layers: [
      newVisualLayer('bars', { y: 0.87, scale: 1.45, count: 64, symmetry: true, peakCaps: true, color: '#38BDF8', colorEnd: '#F472B6', width: 0.75, glow: 16, opacity: 0.9 }),
      newVisualLayer('progressBar', { y: 0.94, color: '#38BDF8', colorEnd: '#F472B6', width: 1.25, opacity: 0.92 }),
      text('BEATCUT LIVE', { y: 0.11, scale: 0.62, color: '#FFFFFF', letterSpacing: 6, textStroke: true, glow: 10 }),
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
  for (const item of data.layers.slice(0, VISUAL_MAX_LAYERS)) {
    const raw = visualObject(item);
    if (!VISUAL_TYPES.includes(raw.type as VisualType)) continue;
    const base = newVisualLayer(raw.type as VisualType);
    const n = (key: keyof VisualLayer, min: number, max: number) => visualNumber(raw[key], base[key] as number, min, max);
    let id = label(raw.id, base.id);
    if (!id || ids.has(id)) id = base.id;
    ids.add(id);
    const image = typeof raw.image === 'string' && raw.image.length <= Math.min(imageBudget, 6 * 1024 * 1024)
      && /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(raw.image) ? raw.image : undefined;
    if (image) imageBudget -= image.length;
    const contours = (Array.isArray(raw.contours) ? raw.contours.slice(0, 12) : []).flatMap((c) => {
      const contour = visualObject(c);
      if (!Array.isArray(contour.points)) return [];
      const points = contour.points.slice(0, 512).flatMap((pt) => {
        const p = visualObject(pt);
        return typeof p.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y)
          ? [{ x: visualNumber(p.x, 0, -2, 2), y: visualNumber(p.y, 0, -2, 2) }] : [];
      });
      return points.length >= 2 ? [{ points, closed: contour.closed === true }] : [];
    });
    const parsedLayer: VisualLayer = {
      id, type: base.type, name: label(raw.name, base.name) || base.name, text: label(raw.text, base.text, 180),
      visible: flag(raw.visible, true), x: n('x', -1, 2), y: n('y', -1, 2), scale: n('scale', .05, 4),
      rotation: n('rotation', -360, 360), opacity: n('opacity', 0, 1), blend: option(VISUAL_BLENDS, raw.blend, base.blend),
      color: color(raw.color, base.color), colorEnd: color(raw.colorEnd, base.colorEnd), gradient: flag(raw.gradient, true),
      band: option(VISUAL_BANDS, raw.band, base.band), sensitivity: n('sensitivity', 0, 5), threshold: n('threshold', 0, 1),
      smoothing: n('smoothing', 0, .99), motion: n('motion', -2, 2), glow: n('glow', 0, 55),
      width: n('width', .05, 3), count: Math.round(n('count', 4, 192)), thickness: n('thickness', .15, 4),
      mirror: flag(raw.mirror, false), fill: flag(raw.fill, false), shape: option(VISUAL_SHAPES, raw.shape, base.shape),
      fit: raw.fit === 'cover' ? 'cover' : 'contain', font: option(VISUAL_FONTS, raw.font, base.font), image, contours,
    };
    if (typeof raw.symmetry === 'boolean') parsedLayer.symmetry = raw.symmetry;
    if (typeof raw.peakCaps === 'boolean') parsedLayer.peakCaps = raw.peakCaps;
    if (VISUAL_BAR_STYLES.includes(raw.barStyle as VisualBarStyle)) parsedLayer.barStyle = raw.barStyle as VisualBarStyle;
    if (typeof raw.rainbow === 'boolean') parsedLayer.rainbow = raw.rainbow;
    if (typeof raw.audioScale === 'number' && Number.isFinite(raw.audioScale)) parsedLayer.audioScale = visualNumber(raw.audioScale, 0, 0, 1.5);
    if (typeof raw.roundMask === 'boolean') parsedLayer.roundMask = raw.roundMask;
    if (typeof raw.letterSpacing === 'number' && Number.isFinite(raw.letterSpacing)) parsedLayer.letterSpacing = visualNumber(raw.letterSpacing, 0, 0, 24);
    if (typeof raw.textStroke === 'boolean') parsedLayer.textStroke = raw.textStroke;
    if (typeof raw.textGlitch === 'boolean') parsedLayer.textGlitch = raw.textGlitch;
    const source = label(raw.sourceTrackId, '', 110);
    if (source) parsedLayer.sourceTrackId = source;
    layers.push(parsedLayer);
  }
  const scene: VisualizerScene = {
    version: 1, title: label(data.title, 'Моя визуализация'), aspect: option(VISUAL_ASPECTS, data.aspect, '16:9'),
    background: color(data.background, '#11121F'), backgroundEnd: color(data.backgroundEnd, '#2B1748'),
    backgroundGradient: flag(data.backgroundGradient, true), layers,
  };
  if (VISUAL_BG_MODES.includes(data.backgroundMode as VisualBackgroundMode)) scene.backgroundMode = data.backgroundMode as VisualBackgroundMode;
  if (typeof data.backgroundVideoPath === 'string' && data.backgroundVideoPath.length <= 1024) scene.backgroundVideoPath = data.backgroundVideoPath;
  if (typeof data.backgroundVideoName === 'string' && data.backgroundVideoName.length <= 120) scene.backgroundVideoName = data.backgroundVideoName;
  if (data.backgroundVideoFit === 'cover' || data.backgroundVideoFit === 'contain') scene.backgroundVideoFit = data.backgroundVideoFit;
  if (typeof data.backgroundVideoDim === 'number') scene.backgroundVideoDim = visualNumber(data.backgroundVideoDim, 0, 0, 0.9);
  if (typeof data.backgroundVideoBlur === 'number') scene.backgroundVideoBlur = visualNumber(data.backgroundVideoBlur, 0, 0, 20);
  if (typeof data.backgroundVideoLoop === 'boolean') scene.backgroundVideoLoop = data.backgroundVideoLoop;
  if (typeof data.fxShake === 'number') scene.fxShake = visualNumber(data.fxShake, 0, 0, 1);
  if (typeof data.fxBassZoom === 'number') scene.fxBassZoom = visualNumber(data.fxBassZoom, 0, 0, 0.35);
  if (typeof data.fxRgbSplit === 'number') scene.fxRgbSplit = visualNumber(data.fxRgbSplit, 0, 0, 1);
  if (typeof data.fxVignette === 'number') scene.fxVignette = visualNumber(data.fxVignette, 0, 0, 1);
  if (typeof data.fxScanlines === 'number') scene.fxScanlines = visualNumber(data.fxScanlines, 0, 0, 1);
  if (typeof data.fxHueCycle === 'number') scene.fxHueCycle = visualNumber(data.fxHueCycle, 0, 0, 2);
  if (typeof data.fxFlash === 'number') scene.fxFlash = visualNumber(data.fxFlash, 0, 0, 1);
  if (typeof data.fxGlitch === 'number') scene.fxGlitch = visualNumber(data.fxGlitch, 0, 0, 1);
  if (typeof data.webglFx === 'boolean') scene.webglFx = data.webglFx;
  if (typeof data.fxBloom === 'number') scene.fxBloom = visualNumber(data.fxBloom, 0, 0, 1);
  if (Array.isArray(data.keyframes)) {
    const used = new Set<string>();
    const keys: VisualizerKeyframe[] = [];
    for (const raw of data.keyframes.slice(0, 4096)) {
      const k = visualObject(raw);
      if (typeof k.timeSec !== 'number' || !Number.isFinite(k.timeSec)) continue;
      let id = label(k.id, '') || 'key-' + keys.length;
      if (used.has(id)) id = 'key-' + keys.length;
      while (used.has(id)) id += '_';
      used.add(id);
      keys.push({
        id, timeSec: visualNumber(k.timeSec, 0, 0, 60000),
        zoom: visualNumber(k.zoom, 1, .6, 2), rotation: visualNumber(k.rotation, 0, -45, 45),
        bloom: visualNumber(k.bloom, 0, 0, 1), glitch: visualNumber(k.glitch, 0, 0, 1),
        shake: visualNumber(k.shake, 0, 0, 1), easing: option(['linear', 'easeInOut', 'step'] as const, k.easing, 'linear'),
      });
    }
    scene.keyframes = keys.sort((a, b) => a.timeSec - b.timeSec);
  }
  if (typeof data.backgroundAnimated === 'boolean') scene.backgroundAnimated = data.backgroundAnimated;
  return scene;
}
