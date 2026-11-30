export const VISUAL_ASPECTS = ['16:9', '9:16', '1:1'] as const;
export const VISUAL_TYPES = [
  'bars', 'ring', 'wave', 'ribbon', 'pulse', 'shockwave', 'rays', 'particles', 'tunnel', 'grid', 'path', 'image', 'text',
] as const;
export const VISUAL_SHAPES = ['circle', 'square', 'triangle', 'star', 'heart', 'hexagon'] as const;
export const VISUAL_BANDS = ['all', 'bass', 'mid', 'treble'] as const;
export const VISUAL_BLENDS = ['source-over', 'screen', 'lighter', 'multiply', 'overlay'] as const;
export const VISUAL_FONTS = ['sans-serif', 'serif', 'monospace'] as const;
export const VISUAL_BG_MODES = ['gradient', 'solid', 'transparent', 'video'] as const;
export const VISUAL_PARTICLE_STYLES = ['orbit', 'starfield', 'sparks', 'plexus'] as const;

export type VisualAspect = (typeof VISUAL_ASPECTS)[number];
export type VisualType = (typeof VISUAL_TYPES)[number];
export type VisualBand = (typeof VISUAL_BANDS)[number];
export type VisualShape = (typeof VISUAL_SHAPES)[number];
export type VisualBlend = (typeof VISUAL_BLENDS)[number];
export type VisualFont = (typeof VISUAL_FONTS)[number];
export type VisualBgMode = (typeof VISUAL_BG_MODES)[number];
export type VisualParticleStyle = (typeof VISUAL_PARTICLE_STYLES)[number];
export interface VisualPoint { x: number; y: number }
export interface VisualContour { points: VisualPoint[]; closed: boolean }

export interface VisualVideoBackground {
  source: 'project' | 'file';
  clipId?: string;
  filePath?: string;
  fileName?: string;
  fit: 'cover' | 'contain';
  loop: boolean;
  offsetSeconds: number;
  playbackRate: number;
  muted: boolean;
  dim: number;
  blur: number;
  saturate: number;
  beatZoom: number;
}

export interface VisualPostEffects {
  band: VisualBand;
  sensitivity: number;
  beatZoom: number;
  cameraShake: number;
  chromatic: number;
  flash: number;
  vignette: number;
  scanlines: number;
  bloom: number;
}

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
  gradientAngle?: number;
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
  segmented?: boolean;
  peaks?: boolean;
  pulseScale?: number;
  shake?: number;
  particleStyle?: VisualParticleStyle;
  circleCrop?: boolean;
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
  backgroundMode?: VisualBgMode;
  backgroundVideo?: VisualVideoBackground;
  effects?: VisualPostEffects;
  layers: VisualLayer[];
}

export type VisualPresetId =
  | 'orbit' | 'street' | 'aurora' | 'signal'
  | 'trap_nation' | 'cyberpunk' | 'shockwave' | 'synthwave'
  | 'plexus' | 'led_meter' | 'video_hud' | 'empty';

export const VISUAL_MAX_LAYERS = 24;
export const VISUAL_IMAGE_BUDGET = 24 * 1024 * 1024;
export const VISUAL_FILE_LIMIT = 32 * 1024 * 1024;
export const VISUAL_EXPORT_MAX_SECONDS = 900;
export const VISUAL_LAYER_NAMES: Record<VisualType, string> = {
  bars: 'Спектр (столбцы)',
  ring: 'Кольцо спектра',
  wave: 'Звуковая волна',
  ribbon: 'Плавный спектр (Ribbon)',
  pulse: 'Пульсирующая фигура',
  shockwave: 'Ударные кольца',
  rays: 'Световые лучи',
  particles: 'Частицы / Plexus',
  tunnel: '3D-тоннель',
  grid: 'Ретро-сетка',
  path: 'Свой контур / SVG',
  image: 'Изображение',
  text: 'Текст',
};

export function defaultPostEffects(overrides: Partial<VisualPostEffects> = {}): VisualPostEffects {
  return {
    band: 'bass', sensitivity: 1.2, beatZoom: 0, cameraShake: 0, chromatic: 0,
    flash: 0, vignette: 0, scanlines: 0, bloom: 0, ...overrides,
  };
}

export function defaultVideoBackground(overrides: Partial<VisualVideoBackground> = {}): VisualVideoBackground {
  return {
    source: 'project', fit: 'cover', loop: true, offsetSeconds: 0, playbackRate: 1,
    muted: true, dim: 0.25, blur: 0, saturate: 1, beatZoom: 0.04, ...overrides,
  };
}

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
  if (id === 'trap_nation') return {
    ...scene, title: 'Бас-пульс (Trap)', background: '#090910', backgroundEnd: '#1C0E2D',
    effects: defaultPostEffects({ beatZoom: 0.08, cameraShake: 0.35, vignette: 0.55, bloom: 0.45 }),
    layers: [
      newVisualLayer('rays', { color: '#FF4FA3', colorEnd: '#7C5CFF', opacity: 0.38, count: 24, motion: 0.4, scale: 1.65, blend: 'lighter' }),
      newVisualLayer('particles', { particleStyle: 'sparks', color: '#FFB84D', colorEnd: '#FF4FA3', count: 96, scale: 1.5, width: 1.35, blend: 'lighter' }),
      newVisualLayer('ring', { shape: 'circle', scale: 0.96, count: 128, thickness: 1.5, width: 1.15, mirror: true, glow: 24, color: '#FF4FA3', colorEnd: '#40EBD8', pulseScale: 0.22 }),
      newVisualLayer('pulse', { shape: 'circle', fill: true, scale: 0.85, color: '#1A1330', colorEnd: '#4F247A', glow: 28, band: 'bass', pulseScale: 0.28 }),
      text('BASS NATION', { scale: 0.9, y: 0.5, pulseScale: 0.22, glow: 18 }),
    ],
  };
  if (id === 'cyberpunk') return {
    ...scene, title: 'Киберпанк RGB', background: '#070B16', backgroundEnd: '#1D0928',
    effects: defaultPostEffects({ chromatic: 0.65, cameraShake: 0.25, scanlines: 0.42, vignette: 0.5, bloom: 0.4 }),
    layers: [
      newVisualLayer('tunnel', { shape: 'hexagon', color: '#00F0FF', colorEnd: '#FF2A85', count: 14, scale: 1.55, opacity: 0.55, motion: 0.25, blend: 'lighter' }),
      newVisualLayer('bars', { y: 0.64, scale: 1.55, count: 64, segmented: true, peaks: true, mirror: true, color: '#00F0FF', colorEnd: '#FF2A85', glow: 22 }),
      newVisualLayer('wave', { y: 0.3, scale: 1.4, color: '#FFE600', colorEnd: '#00F0FF', width: 0.85, glow: 14 }),
      text('CYBER BEAT', { y: 0.22, font: 'monospace', scale: 0.95, color: '#00F0FF', colorEnd: '#FF2A85', glow: 20 }),
    ],
  };
  if (id === 'shockwave') return {
    ...scene, title: 'Ударная волна', background: '#060A14', backgroundEnd: '#10243E',
    effects: defaultPostEffects({ beatZoom: 0.06, flash: 0.32, vignette: 0.45, bloom: 0.5 }),
    layers: [
      newVisualLayer('particles', { particleStyle: 'starfield', count: 110, scale: 1.7, color: '#7CE8FF', colorEnd: '#C77DFF', opacity: 0.85, blend: 'lighter' }),
      newVisualLayer('shockwave', { shape: 'circle', band: 'bass', count: 16, scale: 1.35, color: '#38BDF8', colorEnd: '#F472B6', glow: 26, width: 1.4 }),
      newVisualLayer('ribbon', { y: 0.54, scale: 1.65, count: 72, fill: true, mirror: true, color: '#38BDF8', colorEnd: '#A855F7', opacity: 0.78, glow: 20 }),
      text('SHOCKWAVE', { y: 0.24, scale: 0.85, glow: 16 }),
    ],
  };
  if (id === 'synthwave') return {
    ...scene, title: 'Ретро 80-е', background: '#140826', backgroundEnd: '#3B0F47',
    effects: defaultPostEffects({ scanlines: 0.55, vignette: 0.45, chromatic: 0.28, bloom: 0.35 }),
    layers: [
      newVisualLayer('pulse', { shape: 'circle', y: 0.4, scale: 1.15, fill: true, color: '#FFDF59', colorEnd: '#FF3E7F', gradientAngle: 90, band: 'bass', glow: 28, pulseScale: 0.14 }),
      newVisualLayer('grid', { y: 0.65, scale: 1.7, color: '#FF2EC4', colorEnd: '#2CF6FF', motion: 0.7, count: 24, glow: 14 }),
      newVisualLayer('bars', { y: 0.61, scale: 1.5, count: 52, segmented: false, color: '#2CF6FF', colorEnd: '#FFDF59', glow: 18 }),
      text('SYNTHWAVE', { y: 0.17, font: 'serif', scale: 1.0, color: '#FFE680', colorEnd: '#FF4FA3', glow: 18 }),
    ],
  };
  if (id === 'plexus') return {
    ...scene, title: 'Созвездие (Plexus)', background: '#090D16', backgroundEnd: '#131D30',
    effects: defaultPostEffects({ vignette: 0.4, bloom: 0.3 }),
    layers: [
      newVisualLayer('particles', { particleStyle: 'plexus', count: 48, scale: 1.6, color: '#60A5FA', colorEnd: '#34D399', motion: 0.22, glow: 14, width: 1.2 }),
      newVisualLayer('ribbon', { y: 0.56, scale: 1.55, count: 64, fill: true, mirror: true, color: '#34D399', colorEnd: '#60A5FA', opacity: 0.65, glow: 20 }),
      text('AMBIENT MIX', { y: 0.82, scale: 0.72, color: '#E2E8F0', glow: 10 }),
    ],
  };
  if (id === 'led_meter') return {
    ...scene, title: 'Студийный LED', background: '#0E1017', backgroundEnd: '#181C26',
    effects: defaultPostEffects({ vignette: 0.35, bloom: 0.25 }),
    layers: [
      newVisualLayer('bars', { y: 0.66, scale: 1.6, count: 48, segmented: true, peaks: true, mirror: false, width: 1.25, thickness: 1.7, color: '#22C55E', colorEnd: '#EF4444', gradientAngle: -90, glow: 16 }),
      newVisualLayer('wave', { y: 0.24, scale: 1.5, color: '#38BDF8', colorEnd: '#A855F7', width: 0.75, glow: 12 }),
      text('STUDIO METER', { y: 0.84, font: 'monospace', scale: 0.62, color: '#CBD5E1' }),
    ],
  };
  if (id === 'video_hud') return {
    ...scene, title: 'Поверх видео (HUD)', background: '#0D111A', backgroundEnd: '#1A1F33', backgroundGradient: true,
    backgroundMode: 'transparent',
    effects: defaultPostEffects({ vignette: 0.22, bloom: 0.3, beatZoom: 0.03 }),
    layers: [
      newVisualLayer('bars', { y: 0.88, scale: 1.65, count: 72, segmented: false, peaks: true, mirror: false, width: 0.7, thickness: 1.3, color: '#FFFFFF', colorEnd: '#40EBD8', glow: 16, opacity: 0.92 }),
      newVisualLayer('ring', { x: 0.14, y: 0.24, scale: 0.34, count: 64, width: 0.9, color: '#40EBD8', colorEnd: '#8C63FF', glow: 16, motion: 0.4 }),
      text('MY TRACK', { x: 0.5, y: 0.14, scale: 0.72, color: '#FFFFFF', glow: 14, opacity: 0.95 }),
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

function parseEffects(value: unknown): VisualPostEffects | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = visualObject(value);
  return {
    band: option(VISUAL_BANDS, raw.band, 'bass'),
    sensitivity: visualNumber(raw.sensitivity, 1.2, 0, 4),
    beatZoom: visualNumber(raw.beatZoom, 0, 0, 0.35),
    cameraShake: visualNumber(raw.cameraShake, 0, 0, 1),
    chromatic: visualNumber(raw.chromatic, 0, 0, 1),
    flash: visualNumber(raw.flash, 0, 0, 1),
    vignette: visualNumber(raw.vignette, 0, 0, 1),
    scanlines: visualNumber(raw.scanlines, 0, 0, 1),
    bloom: visualNumber(raw.bloom, 0, 0, 1),
  };
}

function parseVideoBg(value: unknown): VisualVideoBackground | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = visualObject(value);
  return {
    source: raw.source === 'file' ? 'file' : 'project',
    clipId: typeof raw.clipId === 'string' ? raw.clipId.slice(0, 120) : undefined,
    filePath: typeof raw.filePath === 'string' ? raw.filePath.slice(0, 1024) : undefined,
    fileName: typeof raw.fileName === 'string' ? raw.fileName.slice(0, 160) : undefined,
    fit: raw.fit === 'contain' ? 'contain' : 'cover',
    loop: flag(raw.loop, true),
    offsetSeconds: visualNumber(raw.offsetSeconds, 0, 0, 36000),
    playbackRate: visualNumber(raw.playbackRate, 1, 0.25, 4),
    muted: flag(raw.muted, true),
    dim: visualNumber(raw.dim, 0.25, 0, 0.9),
    blur: visualNumber(raw.blur, 0, 0, 24),
    saturate: visualNumber(raw.saturate, 1, 0, 2),
    beatZoom: visualNumber(raw.beatZoom, 0.04, 0, 0.35),
  };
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
    const entry: VisualLayer = {
      id, type: base.type, name: label(raw.name, base.name) || base.name, text: label(raw.text, base.text, 180),
      visible: flag(raw.visible, true), x: n('x', -1, 2), y: n('y', -1, 2), scale: n('scale', .05, 4),
      rotation: n('rotation', -360, 360), opacity: n('opacity', 0, 1), blend: option(VISUAL_BLENDS, raw.blend, base.blend),
      color: color(raw.color, base.color), colorEnd: color(raw.colorEnd, base.colorEnd), gradient: flag(raw.gradient, true),
      band: option(VISUAL_BANDS, raw.band, base.band), sensitivity: n('sensitivity', 0, 5), threshold: n('threshold', 0, 1),
      smoothing: n('smoothing', 0, .99), motion: n('motion', -2, 2), glow: n('glow', 0, 55),
      width: n('width', .05, 3), count: Math.round(n('count', 8, 192)), thickness: n('thickness', .15, 4),
      mirror: flag(raw.mirror, false), fill: flag(raw.fill, false), shape: option(VISUAL_SHAPES, raw.shape, base.shape),
      fit: raw.fit === 'cover' ? 'cover' : 'contain', font: option(VISUAL_FONTS, raw.font, base.font), image, contours,
    };
    if (typeof raw.gradientAngle === 'number') entry.gradientAngle = visualNumber(raw.gradientAngle, 0, -180, 180);
    if (raw.segmented === true) entry.segmented = true;
    if (raw.peaks === true) entry.peaks = true;
    if (typeof raw.pulseScale === 'number' && raw.pulseScale > 0) entry.pulseScale = visualNumber(raw.pulseScale, 0, 0, 1.5);
    if (typeof raw.shake === 'number' && raw.shake > 0) entry.shake = visualNumber(raw.shake, 0, 0, 1);
    if (VISUAL_PARTICLE_STYLES.includes(raw.particleStyle as VisualParticleStyle)) entry.particleStyle = raw.particleStyle as VisualParticleStyle;
    if (raw.circleCrop === true) entry.circleCrop = true;
    layers.push(entry);
  }
  const scene: VisualizerScene = {
    version: 1, title: label(data.title, 'Моя визуализация'), aspect: option(VISUAL_ASPECTS, data.aspect, '16:9'),
    background: color(data.background, '#11121F'), backgroundEnd: color(data.backgroundEnd, '#2B1748'),
    backgroundGradient: flag(data.backgroundGradient, true), layers,
  };
  if (VISUAL_BG_MODES.includes(data.backgroundMode as VisualBgMode)) scene.backgroundMode = data.backgroundMode as VisualBgMode;
  const backgroundVideo = parseVideoBg(data.backgroundVideo);
  if (backgroundVideo) scene.backgroundVideo = backgroundVideo;
  const effects = parseEffects(data.effects);
  if (effects) scene.effects = effects;
  return scene;
}
