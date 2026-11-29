import type { VisualContour, VisualLayer, VisualShape, VisualizerScene, VisualPoint } from '@shared/visualizer';
import { sampleBand, type VisualSignal } from './audio';

const TAU = 2 * Math.PI;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
type Painter = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type ImageFrame = HTMLImageElement;

interface Edge { a: VisualPoint; dx: number; dy: number; length: number; end: number }
const cachedEdges = new WeakMap<VisualContour[], Edge[]>();
function contourEdges(contours: VisualContour[]): Edge[] {
  const old = cachedEdges.get(contours);
  if (old) return old;
  const edges: Edge[] = [];
  let distance = 0;
  for (const { points, closed } of contours) {
    for (let i = 0; i < points.length - (closed ? 0 : 1); i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (length < .0001) continue;
      distance += length;
      edges.push({ a, dx, dy, length, end: distance });
    }
  }
  cachedEdges.set(contours, edges);
  return edges;
}

function outline(shape: VisualShape, angle: number): VisualPoint {
  if (shape === 'heart') {
    const a = angle + Math.PI / 2;
    return {
      x: Math.sin(a) ** 3,
      y: -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 17,
    };
  }
  if (shape === 'circle') return { x: Math.cos(angle), y: Math.sin(angle) };
  const vertexCount = shape === 'triangle' ? 3 : shape === 'square' ? 4 : shape === 'hexagon' ? 6 : 10;
  const offset = shape === 'square' ? Math.PI / 4 : -Math.PI / 2;
  const step = TAU / vertexCount;
  const pos = ((angle - offset) % TAU + TAU) % TAU / step;
  const a = Math.floor(pos);
  const mix = pos - a;
  const first = shape === 'star' && a % 2 ? .46 : 1;
  const second = shape === 'star' && !(a % 2) ? .46 : 1;
  return {
    x: (1 - mix) * first * Math.cos(a * step + offset) + mix * second * Math.cos((a + 1) * step + offset),
    y: (1 - mix) * first * Math.sin(a * step + offset) + mix * second * Math.sin((a + 1) * step + offset),
  };
}

function radial(ctx: Painter, layer: VisualLayer, levels: Float32Array, size: number) {
  const radius = size * .29;
  const n = levels.length;
  for (let i = 0; i < n; i++) {
    const theta = -Math.PI / 2 + i * TAU / n;
    const point = outline(layer.shape, theta);
    const next = outline(layer.shape, theta + .005);
    const dx = next.x - point.x;
    const dy = next.y - point.y;
    const length = Math.hypot(dx, dy) || 1;
    const height = size * (.012 + levels[i] * .22 * layer.width);
    const x = point.x * radius;
    const y = point.y * radius;
    ctx.moveTo(x, y);
    ctx.lineTo(x + dy / length * height, y - dx / length * height);
    if (layer.mirror) {
      ctx.moveTo(x, y);
      ctx.lineTo(x - dy / length * height * .52, y + dx / length * height * .52);
    }
  }
}

function customPath(ctx: Painter, layer: VisualLayer, levels: Float32Array, size: number) {
  const edges = contourEdges(layer.contours);
  if (!edges.length) return;
  const n = levels.length;
  const total = edges[edges.length - 1].end;
  let edgeIndex = 0;
  for (let i = 0; i < n; i++) {
    const distance = total * (i + .5) / n;
    while (edgeIndex + 1 < edges.length && edges[edgeIndex].end < distance) edgeIndex++;
    const edge = edges[edgeIndex];
    const fraction = 1 - (edge.end - distance) / edge.length;
    const x = (edge.a.x + edge.dx * fraction) * size;
    const y = (edge.a.y + edge.dy * fraction) * size;
    const height = size * (.017 + levels[i] * .22 * layer.width);
    const dx = edge.dy / edge.length * height;
    const dy = -edge.dx / edge.length * height;
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    if (layer.mirror) { ctx.moveTo(x, y); ctx.lineTo(x - dx, y - dy); }
  }
}

function sourceWaveform(signal: VisualSignal, sample: number, length: number, layer: VisualLayer): number {
  const data = signal.waveform;
  const from = Math.floor((.125 + sample / length * .75) * data.length);
  let value = 0;
  for (let i = from; i < Math.min(data.length, from + 8); i++) value += data[i] / 8;
  if (Math.abs(value) < layer.threshold / 2) return 0;
  return clamp(value * layer.sensitivity, -1, 1);
}

function paintPath(ctx: Painter, fill: boolean, glow: number): void {
  if (glow > 0) {
    const alpha = ctx.globalAlpha;
    const thickness = ctx.lineWidth;
    ctx.globalAlpha = alpha * .09;
    ctx.lineWidth = thickness + glow * .85;
    ctx.stroke();
    ctx.globalAlpha = alpha * .2;
    ctx.lineWidth = thickness + glow * .35;
    ctx.stroke();
    ctx.lineWidth = thickness;
    ctx.globalAlpha = alpha;
  }
  if (fill) ctx.fill();
  else ctx.stroke();
}

export class VisualizerRenderer {
  private images = new Map<string, ImageFrame>();
  private pending = new Map<string, Promise<void>>();
  private wanted = new Set<string>();
  private levels = new Map<string, Float32Array>();
  private time = 0;

  async loadImages(scene: VisualizerScene): Promise<void> {
    this.wanted = new Set(scene.layers.flatMap((layer) => layer.image ? [layer.image] : []));
    for (const path of this.images.keys()) if (!this.wanted.has(path)) this.images.delete(path);
    await Promise.all([...this.wanted].map((path) => {
      if (this.images.has(path)) return;
      const existing = this.pending.get(path);
      if (existing) return existing;
      const image = new Image();
      image.src = path;
      const request = image.decode().then(() => {
        if (this.wanted.has(path)) this.images.set(path, image);
      }, () => undefined).finally(() => this.pending.delete(path));
      this.pending.set(path, request);
      return request;
    }));
  }

  draw(ctx: Painter, scene: VisualizerScene, signal: VisualSignal, width: number, height: number, timestamp: number, elapsed?: number) {
    const minimum = Math.min(width, height);
    const dt = clamp(elapsed ?? timestamp - this.time, 1 / 180, .1);
    this.time = timestamp;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    if (scene.backgroundGradient) {
      const gradient = ctx.createLinearGradient(0, 0, width * .87, height);
      gradient.addColorStop(0, scene.background);
      gradient.addColorStop(1, scene.backgroundEnd);
      ctx.fillStyle = gradient;
    } else ctx.fillStyle = scene.background;
    ctx.fillRect(0, 0, width, height);
    for (const id of this.levels.keys()) if (!scene.layers.some((layer) => layer.id === id)) this.levels.delete(id);
    for (const layer of scene.layers) {
      if (!layer.visible || layer.opacity <= 0) continue;
      const size = minimum * layer.scale;
      let levels = this.levels.get(layer.id);
      if (levels?.length !== layer.count) {
        levels = new Float32Array(layer.count);
        this.levels.set(layer.id, levels);
      }
      let energy = 0;
      for (let i = 0; i < levels.length; i++) {
        const raw = sampleBand(signal, layer.band, i, levels.length);
        const target = clamp((raw - layer.threshold) * layer.sensitivity, 0, 1);
        const response = 1 - Math.exp(-dt / ((target > levels[i] ? .025 : .06) + layer.smoothing ** 2 * .52));
        levels[i] += (target - levels[i]) * response;
        energy = Math.max(energy, levels[i]);
      }
      ctx.save();
      ctx.translate(layer.x * width, layer.y * height);
      ctx.rotate((layer.rotation + timestamp * layer.motion * 13) * Math.PI / 180);
      ctx.globalCompositeOperation = layer.blend;
      ctx.globalAlpha = layer.opacity;
      const stroke = layer.gradient ? ctx.createLinearGradient(-size * .53, 0, size * .53, 0) : layer.color;
      if (typeof stroke !== 'string') { stroke.addColorStop(0, layer.color); stroke.addColorStop(1, layer.colorEnd); }
      ctx.fillStyle = stroke;
      ctx.strokeStyle = stroke;
      ctx.shadowColor = layer.color;
      const glow = layer.glow * minimum / 720;
      ctx.lineWidth = Math.max(.65, minimum * .0022 * layer.thickness);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      this.paintLayer(ctx, layer, signal, levels, size, width, height, energy, timestamp, glow);
      ctx.restore();
    }
  }

  private paintLayer(ctx: Painter, layer: VisualLayer, signal: VisualSignal, levels: Float32Array, size: number,
    width: number, height: number, energy: number, time: number, glow: number) {
    switch (layer.type) {
      case 'bars': {
        const pitch = size * .92 / levels.length;
        ctx.lineWidth = Math.max(.6, pitch * clamp(layer.thickness / 2.65, .075, .9));
        for (let i = 0; i < levels.length; i++) {
          const x = pitch * (i + .5 - levels.length / 2);
          const value = size * (.012 + levels[i] * .3 * layer.width);
          ctx.moveTo(x, layer.mirror ? value : 0);
          ctx.lineTo(x, -value);
        }
        paintPath(ctx, false, glow);
        break;
      }
      case 'ring':
        radial(ctx, layer, levels, size);
        paintPath(ctx, false, glow);
        break;
      case 'path':
        customPath(ctx, layer, levels, size);
        paintPath(ctx, false, glow);
        break;
      case 'wave': {
        for (const sign of layer.mirror ? [1, -1] : [1]) {
          for (let i = 0; i <= 256; i++) {
            const x = size * (i / 256 - .5) * .95;
            const y = sign * (.006 * size + sourceWaveform(signal, i, 256, layer) * size * .2 * layer.width);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
        }
        paintPath(ctx, false, glow);
        break;
      }
      case 'pulse': {
        const radius = size * (.22 + .16 * energy * layer.width);
        for (let i = 0; i < 144; i++) {
          const p = outline(layer.shape, i / 144 * TAU);
          if (i === 0) ctx.moveTo(p.x * radius, p.y * radius);
          else ctx.lineTo(p.x * radius, p.y * radius);
        }
        ctx.closePath();
        paintPath(ctx, layer.fill, glow);
        break;
      }
      case 'particles': {
        const n = levels.length;
        for (let i = 0; i < n; i++) {
          const phase = i * 2.39996323 + time * (i % 5 - 2) * .027;
          const radius = size * (.09 + (i % 19) / 19 * .44 + levels[i] * .13 * layer.width);
          const dot = size * (.0012 + (i % 7) * .00048 + levels[i] * .007) * layer.thickness;
          const x = Math.cos(phase) * radius;
          const y = Math.sin(phase) * radius;
          ctx.moveTo(x + dot, y);
          ctx.arc(x, y, dot, 0, TAU);
        }
        paintPath(ctx, true, glow);
        break;
      }
      case 'text': {
        ctx.shadowBlur = glow * .6;
        const px = Math.round(size * (.064 + energy * .014 * layer.width));
        ctx.font = `700 ${Math.max(8, px)}px ${layer.font}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const lines = layer.text.split('\n').slice(0, 5);
        lines.forEach((line, index) => ctx.fillText(line, 0, (index - (lines.length - 1) / 2) * px * 1.17, size * 1.75));
        break;
      }
      case 'image': {
        const image = layer.image && this.images.get(layer.image);
        if (!image) break;
        const rule = layer.fit === 'cover' ? Math.max : Math.min;
        const ratio = rule(width / image.naturalWidth, height / image.naturalHeight);
        const motion = 1 + energy * layer.width * .16;
        const w = image.naturalWidth * ratio * layer.scale * motion;
        const h = image.naturalHeight * ratio * layer.scale * motion;
        ctx.drawImage(image, -w / 2, -h / 2, w, h);
        break;
      }
    }
  }
}

export function renderContourGuide(ctx: Painter, points: VisualPoint[], width: number, height: number, close: boolean) {
  if (!points.length) return;
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(2, Math.min(width, height) / 240);
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  points.forEach((point, i) => {
    if (i === 0) ctx.moveTo(point.x * width, point.y * height);
    else ctx.lineTo(point.x * width, point.y * height);
  });
  if (close) ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
}
