import { unzipSync } from 'fflate';
import {
  defaultPostEffects, newVisualLayer, parseVisualizerScene, VISUAL_FILE_LIMIT, VISUAL_IMAGE_BUDGET,
  VISUAL_MAX_LAYERS, visualObject, visualPreset, type VisualContour, type VisualizerScene, type VisualLayer,
} from '@shared/visualizer';

const IMAGE_BYTES = 10 * 1024 * 1024;
const NS = 'http://www.w3.org/2000/svg';

export async function importVisualizerImage(file: Blob): Promise<string> {
  if (!file.size || file.size > IMAGE_BYTES) throw new Error('Выбери изображение PNG, JPEG или WebP до 10 МБ.');
  const signature = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const ascii = String.fromCharCode(...signature);
  const type = signature[0] === 137 && ascii.slice(1, 4) === 'PNG' ? 'image/png'
    : signature[0] === 255 && signature[1] === 216 && signature[2] === 255 ? 'image/jpeg'
      : ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP' ? 'image/webp' : null;
  if (!type) throw new Error('Поддерживаются изображения PNG, JPEG и WebP.');
  const bitmap = await createImageBitmap(new Blob([file], { type }));
  try {
    const ratio = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Не удалось обработать изображение.');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const webp = canvas.toDataURL('image/webp', .9);
    if (webp.length > 6 * 1024 * 1024) throw new Error('Это изображение слишком большое для проекта.');
    return webp;
  } finally {
    bitmap.close();
  }
}

const SHAPE_ATTRS: Record<string, string[]> = {
  path: ['d'], rect: ['x','y','width','height','rx','ry'], circle: ['cx','cy','r'],
  ellipse: ['cx','cy','rx','ry'], line: ['x1','y1','x2','y2'], polyline: ['points'], polygon: ['points'],
};

export async function importSvgContours(file: File): Promise<VisualContour[]> {
  if (file.size > 1024 * 1024) throw new Error('Контур SVG должен занимать до 1 МБ.');
  const doc = new DOMParser().parseFromString(await file.text(), 'image/svg+xml');
  if (doc.documentElement.localName !== 'svg' || doc.querySelector('parsererror')) throw new Error('Файл SVG повреждён.');
  const safe = document.createElementNS(NS, 'svg');
  Object.assign(safe.style, { position: 'fixed', width: '0', height: '0', pointerEvents: 'none', visibility: 'hidden' });
  const shapes: SVGGeometryElement[] = [];
  function walk(from: Element, to: SVGElement, depth: number) {
    if (depth > 16) return;
    for (const entry of from.children) {
      const name = entry.localName;
      if (shapes.length === 12) return;
      const attributes = SHAPE_ATTRS[name];
      if (!attributes && name !== 'g') continue;
      const clean = document.createElementNS(NS, name);
      for (const name of attributes ?? []) {
        const value = entry.getAttribute(name);
        if (value && value.length <= 90000 && /^[MmLlHhVvCcSsQqTtAaZzEe0-9+.,\s-]+$/.test(value)) clean.setAttribute(name, value);
      }
      const transform = entry.getAttribute('transform');
      if (transform && /^(?:\s*(?:matrix|translate|scale|rotate|skewX|skewY)\([-+\dEe.,\s]+\)[\s,]*)+$/.test(transform)) {
        clean.setAttribute('transform', transform);
      }
      to.append(clean);
      if (name === 'g') walk(entry, clean, depth + 1);
      else shapes.push(clean as SVGGeometryElement);
    }
  }
  walk(doc.documentElement, safe, 0);
  document.body.append(safe);
  try {
    const imported = shapes.flatMap((shape) => {
      let length: number;
      try { length = shape.getTotalLength(); } catch { return []; }
      if (!Number.isFinite(length) || length <= 0) return [];
      const transform = shape.getCTM();
      const points = Array.from({ length: 150 }, (_, i) => {
        const p = shape.getPointAtLength(length * i / 149);
        const q = transform ? p.matrixTransform(transform) : p;
        return { x: q.x, y: q.y };
      });
      if (points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return [];
      const closed = /^(rect|circle|ellipse|polygon)$/.test(shape.localName) || /z\s*$/i.test(shape.getAttribute('d') ?? '');
      return [{ points, closed }];
    });
    const all = imported.flatMap((shape) => shape.points);
    if (!all.length) throw new Error('В SVG не нашлось контуров. В редакторе векторной графики преобразуй объект в кривые.');
    const minX = Math.min(...all.map((p) => p.x));
    const maxX = Math.max(...all.map((p) => p.x));
    const minY = Math.min(...all.map((p) => p.y));
    const maxY = Math.max(...all.map((p) => p.y));
    const scale = .8 / (Math.max(maxX - minX, maxY - minY) || 1);
    return imported.map(({ closed, points }) => ({
      closed, points: points.map((p) => ({ x: (p.x - (maxX + minX) / 2) * scale, y: (p.y - (maxY + minY) / 2) * scale })),
    }));
  } finally {
    safe.remove();
  }
}

export function downloadVisualizerFile(scene: VisualizerScene) {
  const blob = new Blob([JSON.stringify({ format: 'beatcut-visualizer', scene }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.download = (scene.title.replace(/[<>:"/\\|?*]/g, '-').trim() || 'BeatCut') + '.viz';
  anchor.href = url;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function prop(o: Record<string, unknown>, key: string): unknown {
  const field = o[key];
  return visualObject(field).v ?? field;
}

function pair(value: unknown): [number, number] | undefined {
  const values = typeof value === 'string' ? value.trim().split(/[ ,]+/).map(Number) : value;
  return Array.isArray(values) && values.length >= 2 && Number.isFinite(values[0]) && Number.isFinite(values[1])
    ? [Number(values[0]), Number(values[1])] : undefined;
}

function aveeColor(raw: unknown): { color: string; opacity: number } | undefined {
  if (typeof raw !== 'number' || !Number.isInteger(raw)) return undefined;
  return { color: '#' + ((raw >>> 0) & 0xFFFFFF).toString(16).padStart(6, '0'), opacity: (raw >>> 24) / 255 };
}

function archiveFiles(bytes: Uint8Array): Record<string, Uint8Array> {
  let total = 0;
  let count = 0;
  let inspected = 0;
  return unzipSync(bytes, { filter: (entry) => {
    if (++inspected > 1200) throw new Error('В архиве VIZ слишком много файлов.');
    const basename = entry.name.split('/').at(-1) ?? '';
    const isScene = basename.toLowerCase() === 'scene.json';
    if (!isScene && (count >= 32 || basename.includes('..') || !basename)) return false;
    const limit = isScene ? 2 * 1024 * 1024 : IMAGE_BYTES;
    if (entry.originalSize > limit || total + entry.originalSize > VISUAL_FILE_LIMIT) return false;
    count++;
    total += entry.originalSize;
    return true;
  } });
}

async function importAvee(data: Record<string, unknown>, files: Record<string, Uint8Array>, title: string) {
  if (!Array.isArray(data.compositions)) throw new Error('Файл не содержит проекта BeatCut или сцены Avee.');
  const base = visualPreset('empty');
  base.title = title;
  const usedImages = new Map<string, string>();
  let converted = 0;
  let skipped = 0;
  let imageBudget = VISUAL_IMAGE_BUDGET;
  const items = data.compositions.slice(0, 24).flatMap((c) => {
    const elements = visualObject(c).elements;
    return Array.isArray(elements) ? elements.slice(0, 48) : [];
  });
  for (const value of items) {
    const item = visualObject(value);
    const type = String(prop(item, 'objType') ?? prop(item, 'type') ?? '').toLowerCase();
    if (type.includes('audioprovider') || type === 'composition') continue;
    if (type.includes('rgbsplit')) {
      base.effects = defaultPostEffects({ ...(base.effects ?? {}), chromatic: 0.6 });
      converted++;
      continue;
    }
    if (type.includes('blureffect') || type.includes('motionblur')) {
      base.effects = defaultPostEffects({ ...(base.effects ?? {}), bloom: 0.45 });
      converted++;
      continue;
    }
    if (type.includes('mirroreffect')) {
      for (const l of base.layers) if (['bars', 'ring', 'wave'].includes(l.type)) l.mirror = true;
      converted++;
      continue;
    }
    if (base.layers.length >= VISUAL_MAX_LAYERS) { skipped++; continue; }
    const position = pair(prop(item, 'position'));
    const scale = pair(prop(item, 'scale'));
    const rotation = prop(item, 'rotation');
    const tag = prop(item, 'tag');
    const tint = aveeColor(prop(item, 'Color') ?? prop(item, 'color') ?? prop(item, 'color1') ?? prop(item, 'colorFrom'));
    const tintEnd = aveeColor(prop(item, 'Color2') ?? prop(item, 'color2') ?? prop(item, 'colorTo'));
    const values: Partial<VisualLayer> = { gradient: Boolean(tintEnd) };
    if (position) [values.x, values.y] = position;
    if (scale) values.scale = (Math.abs(scale[0]) + Math.abs(scale[1])) / 2;
    if (typeof rotation === 'number') values.rotation = rotation;
    if (typeof tag === 'string' && tag.trim()) values.name = tag;
    if (tint) Object.assign(values, tint);
    if (tintEnd) values.colorEnd = tintEnd.color;
    if (prop(item, 'visible') === false) values.visible = false;
    const blend = String(prop(item, 'blendMode') ?? '').toLowerCase();
    if (blend === 'add' || blend === 'additive') values.blend = 'lighter';
    if (blend === 'screen' || blend === 'multiply' || blend === 'overlay') values.blend = blend;
    if (['bars', 'segment', 'segments', 'segmentrenderer', 'waveform'].includes(type)) {
      const path = prop(item, 'ShapePath') ?? prop(item, 'shapePath');
      const name = String(prop(visualObject(path), 't') ?? prop(visualObject(path), 'type') ?? path ?? '').toLowerCase();
      const style = name.includes('circle') || name.includes('polygon') || name.includes('star') ? 'ring'
        : type.includes('wave') ? 'wave' : 'bars';
      if (name.includes('polygon')) values.shape = 'hexagon';
      if (name.includes('star')) values.shape = 'star';
      if (prop(item, 'mirror') === true) values.mirror = true;
      base.layers.push(newVisualLayer(style, values));
    } else if (type === 'text') {
      const body = prop(item, 'text') ?? prop(item, 'Text');
      base.layers.push(newVisualLayer('text', { ...values, text: typeof body === 'string' ? body : title }));
    } else if (type === 'particles') {
      base.layers.push(newVisualLayer('particles', { ...values, particleStyle: 'starfield' }));
    } else if (type === 'image') {
      const path = prop(item, 'customImage') ?? prop(item, 'image');
      if (typeof path !== 'string' || !path.startsWith('local:')) { skipped++; continue; }
      const filename = path.slice(6);
      let image = usedImages.get(filename);
      if (!image) {
        const data = files[filename] ?? Object.entries(files).find(([name]) => name.split('/').at(-1) === filename)?.[1];
        if (data) image = await importVisualizerImage(new Blob([Uint8Array.from(data)])).catch(() => undefined);
        if (!image || image.length > imageBudget) { skipped++; continue; }
        imageBudget -= image.length;
        usedImages.set(filename, image);
      }
      base.layers.push(newVisualLayer('image', { ...values, image, sensitivity: 0,
        fit: prop(item, 'keepAspectRatio') === false ? 'cover' : 'contain' }));
    } else {
      skipped++;
      continue;
    }
    converted++;
  }
  if (!converted) throw new Error('В шаблоне Avee нет поддерживаемых слоёв.');
  return { scene: parseVisualizerScene(base)!, converted, skipped };
}

export async function readVisualizerFile(file: File): Promise<{ scene: VisualizerScene; converted: number; skipped: number }> {
  if (!file.size || file.size > VISUAL_FILE_LIMIT) throw new Error('Поддерживаются файлы VIZ и JSON размером до 32 МБ.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let files: Record<string, Uint8Array> = {};
  let payload: Uint8Array = bytes;
  if (bytes[0] === 0x50 && bytes[1] === 0x4B) {
    files = archiveFiles(bytes);
    const entry = Object.keys(files).find((name) => name.split('/').at(-1)?.toLowerCase() === 'scene.json');
    if (!entry) throw new Error('В архиве VIZ не найден scene.json.');
    payload = files[entry];
  }
  let raw: Record<string, unknown>;
  try { raw = visualObject(JSON.parse(new TextDecoder().decode(payload))); }
  catch { throw new Error('Не удалось прочитать файл VIZ. Проверь, что это шаблон BeatCut или Avee.'); }
  if (raw.format === 'beatcut-visualizer') {
    const scene = parseVisualizerScene(raw.scene);
    if (!scene) throw new Error('Версия шаблона BeatCut не поддерживается.');
    return { scene, converted: 0, skipped: 0 };
  }
  return importAvee(raw, files, file.name.replace(/\.[^.]+$/, '').slice(0, 80));
}
