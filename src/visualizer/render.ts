import type {
  VisualContour, VisualLayer, VisualPoint, VisualShape, VisualizerScene,
} from '@shared/visualizer';
import { computeBandEnergy, sampleBand, type VisualSignal } from './audio';

const TAU = 2 * Math.PI;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
type Painter = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type ScratchSurface = HTMLCanvasElement | OffscreenCanvas;
type ImageFrame = HTMLImageElement;

function makeSurface(width: number, height: number): ScratchSurface {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const el = document.createElement('canvas');
  el.width = width;
  el.height = height;
  return el;
}

function get2d(surface: ScratchSurface, alpha = true): Painter | null {
  return surface.getContext('2d', { alpha }) as Painter | null;
}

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

function traceShape(ctx: Painter, shape: VisualShape, radius: number, steps = 96): void {
  if (shape === 'circle') {
    ctx.arc(0, 0, radius, 0, TAU);
    return;
  }
  for (let i = 0; i < steps; i++) {
    const p = outline(shape, (i / steps) * TAU);
    if (i === 0) ctx.moveTo(p.x * radius, p.y * radius);
    else ctx.lineTo(p.x * radius, p.y * radius);
  }
  ctx.closePath();
}

function radial(ctx: Painter, layer: VisualLayer, levels: Float32Array, peaks: Float32Array | undefined, size: number): void {
  const radius = size * .29;
  const n = levels.length;
  for (let i = 0; i < n; i++) {
    const theta = -Math.PI / 2 + i * TAU / n;
    const point = outline(layer.shape, theta);
    const next = outline(layer.shape, theta + .005);
    const dx = next.x - point.x;
    const dy = next.y - point.y;
    const length = Math.hypot(dx, dy) || 1;
    const nx = dy / length;
    const ny = -dx / length;
    const height = size * (.012 + levels[i] * .22 * layer.width);
    const x = point.x * radius;
    const y = point.y * radius;
    if (layer.segmented) {
      const segLen = Math.max(2.5, size * 0.012);
      const gap = Math.max(1.5, size * 0.006);
      const step = segLen + gap;
      for (let d = 0; d < height; d += step) {
        const endD = Math.min(height, d + segLen);
        ctx.moveTo(x + nx * d, y + ny * d);
        ctx.lineTo(x + nx * endD, y + ny * endD);
        if (layer.mirror) {
          ctx.moveTo(x - nx * d * 0.52, y - ny * d * 0.52);
          ctx.lineTo(x - nx * endD * 0.52, y - ny * endD * 0.52);
        }
      }
    } else {
      ctx.moveTo(x, y);
      ctx.lineTo(x + nx * height, y + ny * height);
      if (layer.mirror) {
        ctx.moveTo(x, y);
        ctx.lineTo(x - nx * height * .52, y - ny * height * .52);
      }
    }
    if (layer.peaks && peaks) {
      const ph = size * (.018 + peaks[i] * .22 * layer.width);
      const px = x + nx * ph;
      const py = y + ny * ph;
      ctx.moveTo(px, py);
      ctx.lineTo(px + nx * Math.max(2, size * 0.008), py + ny * Math.max(2, size * 0.008));
    }
  }
}

function customPath(ctx: Painter, layer: VisualLayer, levels: Float32Array, size: number): void {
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

function makeLayerBrush(ctx: Painter, layer: VisualLayer, size: number): string | CanvasGradient {
  if (!layer.gradient) return layer.color;
  const rad = ((layer.gradientAngle ?? 0) * Math.PI) / 180;
  const span = size * 0.53;
  const dx = Math.cos(rad) * span;
  const dy = Math.sin(rad) * span;
  const grad = ctx.createLinearGradient(-dx, -dy, dx, dy);
  grad.addColorStop(0, layer.color);
  grad.addColorStop(1, layer.colorEnd);
  return grad;
}

export interface DrawSceneOptions {
  forceTransparent?: boolean;
}

export class VisualizerRenderer {
  private images = new Map<string, ImageFrame>();
  private pending = new Map<string, Promise<void>>();
  private wanted = new Set<string>();
  private levels = new Map<string, Float32Array>();
  private peaks = new Map<string, Float32Array>();
  private phaseAccum = new Map<string, number>();
  private fxEnergy = 0;
  private fxPrevEnergy = 0;
  private fxFlash = 0;
  private time = 0;
  private scratchMain: ScratchSurface | null = null;
  private scratchBloom: ScratchSurface | null = null;
  private scratchRed: ScratchSurface | null = null;
  private scratchCyan: ScratchSurface | null = null;

  private ensureSurface(current: ScratchSurface | null, w: number, h: number): ScratchSurface {
    if (!current || current.width !== w || current.height !== h) return makeSurface(w, h);
    return current;
  }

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

  draw(
    ctx: Painter,
    scene: VisualizerScene,
    signal: VisualSignal,
    width: number,
    height: number,
    timestamp: number,
    elapsed?: number,
    options?: DrawSceneOptions,
  ) {
    const minimum = Math.min(width, height);
    const dt = clamp(elapsed ?? timestamp - this.time, 1 / 180, .1);
    this.time = timestamp;

    const bgMode = options?.forceTransparent
      ? 'transparent'
      : (scene.backgroundMode ?? (scene.backgroundGradient ? 'gradient' : 'solid'));

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    if (bgMode === 'transparent' || bgMode === 'video') {
      ctx.clearRect(0, 0, width, height);
    } else if (bgMode === 'gradient' || (bgMode !== 'solid' && scene.backgroundGradient)) {
      const gradient = ctx.createLinearGradient(0, 0, width * .87, height);
      gradient.addColorStop(0, scene.background);
      gradient.addColorStop(1, scene.backgroundEnd);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);
    } else {
      ctx.fillStyle = scene.background;
      ctx.fillRect(0, 0, width, height);
    }

    const fx = scene.effects;
    const rawFx = fx ? computeBandEnergy(signal, fx.band, fx.sensitivity) : 0;
    const fxTau = rawFx > this.fxEnergy ? 0.018 : 0.14;
    this.fxEnergy += (rawFx - this.fxEnergy) * (1 - Math.exp(-dt / fxTau));
    const transient = Math.max(0, rawFx - this.fxPrevEnergy - 0.06);
    this.fxPrevEnergy = this.fxPrevEnergy * Math.exp(-dt / 0.06) + rawFx * (1 - Math.exp(-dt / 0.06));
    this.fxFlash = Math.max(this.fxFlash * Math.exp(-dt / 0.14), transient * 2.2);

    const activeIds = new Set(scene.layers.map((l) => l.id));
    for (const id of this.levels.keys()) if (!activeIds.has(id)) this.levels.delete(id);
    for (const id of this.peaks.keys()) if (!activeIds.has(id)) this.peaks.delete(id);
    for (const id of this.phaseAccum.keys()) if (!activeIds.has(id)) this.phaseAccum.delete(id);

    const needsLayerBuffer = Boolean(fx && (fx.chromatic > 0.01 || fx.bloom > 0.01) && width >= 32 && height >= 32);
    let targetCtx: Painter = ctx;
    if (needsLayerBuffer) {
      this.scratchMain = this.ensureSurface(this.scratchMain, width, height);
      const layerCtx = get2d(this.scratchMain, true);
      if (layerCtx) {
        layerCtx.setTransform(1, 0, 0, 1, 0, 0);
        layerCtx.clearRect(0, 0, width, height);
        targetCtx = layerCtx;
      }
    }

    targetCtx.save();
    if (fx && (fx.beatZoom > 0 || fx.cameraShake > 0)) {
      const zoom = 1 + this.fxEnergy * fx.beatZoom;
      const shakeAmp = fx.cameraShake * this.fxEnergy * minimum * 0.025;
      const sx = Math.sin(timestamp * 47.3) * shakeAmp;
      const sy = Math.cos(timestamp * 61.7) * shakeAmp;
      const srot = Math.sin(timestamp * 31.1) * fx.cameraShake * this.fxEnergy * 0.022;
      targetCtx.translate(width / 2 + sx, height / 2 + sy);
      targetCtx.scale(zoom, zoom);
      targetCtx.rotate(srot);
      targetCtx.translate(-width / 2, -height / 2);
    }

    for (const layer of scene.layers) {
      if (!layer.visible || layer.opacity <= 0) continue;
      const size = minimum * layer.scale;
      let levels = this.levels.get(layer.id);
      if (levels?.length !== layer.count) {
        levels = new Float32Array(layer.count);
        this.levels.set(layer.id, levels);
      }
      let peakArr = this.peaks.get(layer.id);
      if (layer.peaks && peakArr?.length !== layer.count) {
        peakArr = new Float32Array(layer.count);
        this.peaks.set(layer.id, peakArr);
      }

      let energy = 0;
      const attackTau = 0.012 + layer.smoothing * 0.045;
      const releaseTau = 0.045 + (layer.smoothing ** 2) * 0.55;
      const attackRate = 1 - Math.exp(-dt / attackTau);
      const releaseRate = 1 - Math.exp(-dt / releaseTau);
      const peakDecay = dt * 0.42;

      for (let i = 0; i < levels.length; i++) {
        const raw = sampleBand(signal, layer.band, i, levels.length);
        const target = clamp((raw - layer.threshold) * layer.sensitivity, 0, 1);
        levels[i] += (target - levels[i]) * (target > levels[i] ? attackRate : releaseRate);
        energy = Math.max(energy, levels[i]);
        if (peakArr) {
          peakArr[i] = levels[i] >= peakArr[i] ? levels[i] : Math.max(levels[i], peakArr[i] - peakDecay);
        }
      }

      const prevPhase = this.phaseAccum.get(layer.id) ?? 0;
      const nextPhase = prevPhase + dt * (1 + energy * 2.4);
      this.phaseAccum.set(layer.id, nextPhase);

      const layerPulse = 1 + (layer.pulseScale ?? 0) * energy;
      const layerShake = (layer.shake ?? 0) * energy * minimum * 0.022;
      const jx = layerShake ? Math.sin(timestamp * 53 + layer.x * 11) * layerShake : 0;
      const jy = layerShake ? Math.cos(timestamp * 67 + layer.y * 17) * layerShake : 0;

      targetCtx.save();
      targetCtx.translate(layer.x * width + jx, layer.y * height + jy);
      targetCtx.scale(layerPulse, layerPulse);
      targetCtx.rotate((layer.rotation + timestamp * layer.motion * 13) * Math.PI / 180);
      targetCtx.globalCompositeOperation = layer.blend;
      targetCtx.globalAlpha = layer.opacity;
      const stroke = makeLayerBrush(targetCtx, layer, size);
      targetCtx.fillStyle = stroke;
      targetCtx.strokeStyle = stroke;
      targetCtx.shadowColor = layer.color;
      const glow = layer.glow * minimum / 720;
      targetCtx.lineWidth = Math.max(.65, minimum * .0022 * layer.thickness);
      targetCtx.lineCap = 'round';
      targetCtx.lineJoin = 'round';
      targetCtx.beginPath();
      this.paintLayer(targetCtx, layer, signal, levels, peakArr, size, width, height, energy, timestamp, nextPhase, glow);
      targetCtx.restore();
    }
    targetCtx.restore();

    if (needsLayerBuffer && targetCtx !== ctx && this.scratchMain) {
      if (fx && fx.chromatic > 0.01) {
        const shift = fx.chromatic * (0.2 + this.fxEnergy * 1.4) * minimum * 0.014;
        if (shift >= 0.7) {
          this.drawChromaticSplit(ctx, this.scratchMain, width, height, shift, clamp(0.28 + fx.chromatic * 0.32, 0.15, 0.65));
        }
      }
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.drawImage(this.scratchMain, 0, 0);
      if (fx && fx.bloom > 0.01) {
        const bw = Math.max(64, Math.round(width / 4));
        const bh = Math.max(64, Math.round(height / 4));
        this.scratchBloom = this.ensureSurface(this.scratchBloom, bw, bh);
        const bctx = get2d(this.scratchBloom, true);
        if (bctx) {
          bctx.clearRect(0, 0, bw, bh);
          bctx.filter = `blur(${Math.max(2, Math.round(6 + fx.bloom * 10))}px)`;
          bctx.drawImage(this.scratchMain, 0, 0, bw, bh);
          bctx.filter = 'none';
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = fx.bloom * (0.35 + this.fxEnergy * 0.45);
          ctx.drawImage(this.scratchBloom, 0, 0, width, height);
        }
      }
      ctx.restore();
    }

    if (fx) {
      if (fx.flash > 0.01 && this.fxFlash > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = clamp(this.fxFlash * fx.flash * 0.5, 0, 0.55);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
      if (fx.vignette > 0.01) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        const inner = minimum * (0.28 + (1 - this.fxEnergy * 0.15) * 0.14);
        const outer = Math.hypot(width, height) * 0.56;
        const grad = ctx.createRadialGradient(width / 2, height / 2, inner, width / 2, height / 2, outer);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, `rgba(0,0,0,${clamp(fx.vignette * 0.92, 0, 0.95).toFixed(3)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
      if (fx.scanlines > 0.01) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = `rgba(0,0,0,${(fx.scanlines * 0.38).toFixed(3)})`;
        const step = Math.max(3, Math.round(height / 180));
        for (let y = 0; y < height; y += step * 2) {
          ctx.fillRect(0, y, width, step);
        }
        ctx.restore();
      }
    }
  }

  private drawChromaticSplit(ctx: Painter, src: ScratchSurface, w: number, h: number, shift: number, alpha: number): void {
    this.scratchRed = this.ensureSurface(this.scratchRed, w, h);
    this.scratchCyan = this.ensureSurface(this.scratchCyan, w, h);
    const rCtx = get2d(this.scratchRed, true);
    const cCtx = get2d(this.scratchCyan, true);
    if (!rCtx || !cCtx) return;

    rCtx.globalCompositeOperation = 'source-over';
    rCtx.clearRect(0, 0, w, h);
    rCtx.drawImage(src, 0, 0);
    rCtx.globalCompositeOperation = 'source-in';
    rCtx.fillStyle = '#FF2A55';
    rCtx.fillRect(0, 0, w, h);

    cCtx.globalCompositeOperation = 'source-over';
    cCtx.clearRect(0, 0, w, h);
    cCtx.drawImage(src, 0, 0);
    cCtx.globalCompositeOperation = 'source-in';
    cCtx.fillStyle = '#00F0FF';
    cCtx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    ctx.drawImage(this.scratchRed, -shift, 0);
    ctx.drawImage(this.scratchCyan, shift, 0);
    ctx.restore();
  }

  private paintLayer(
    ctx: Painter,
    layer: VisualLayer,
    signal: VisualSignal,
    levels: Float32Array,
    peaks: Float32Array | undefined,
    size: number,
    width: number,
    height: number,
    energy: number,
    time: number,
    phase: number,
    glow: number,
  ) {
    switch (layer.type) {
      case 'bars': {
        const pitch = size * .92 / levels.length;
        ctx.lineWidth = Math.max(.6, pitch * clamp(layer.thickness / 2.65, .075, .9));
        const segLen = Math.max(2.5, size * 0.013);
        const gap = Math.max(1.5, size * 0.007);
        const step = segLen + gap;
        for (let i = 0; i < levels.length; i++) {
          const x = pitch * (i + .5 - levels.length / 2);
          const value = size * (.012 + levels[i] * .3 * layer.width);
          if (layer.segmented) {
            for (let y = 0; y < value; y += step) {
              const endY = Math.min(value, y + segLen);
              ctx.moveTo(x, -y);
              ctx.lineTo(x, -endY);
              if (layer.mirror) {
                ctx.moveTo(x, y);
                ctx.lineTo(x, endY);
              }
            }
          } else {
            ctx.moveTo(x, layer.mirror ? value : 0);
            ctx.lineTo(x, -value);
          }
          if (layer.peaks && peaks) {
            const py = size * (.018 + peaks[i] * .3 * layer.width);
            ctx.moveTo(x, -py);
            ctx.lineTo(x, -py - Math.max(2, size * 0.008));
          }
        }
        paintPath(ctx, false, glow);
        break;
      }
      case 'ring':
        radial(ctx, layer, levels, peaks, size);
        paintPath(ctx, false, glow);
        break;
      case 'path':
        customPath(ctx, layer, levels, size);
        paintPath(ctx, false, glow);
        break;
      case 'ribbon': {
        const n = levels.length;
        const span = size * 0.96;
        const pts: VisualPoint[] = [];
        for (let i = 0; i < n; i++) {
          const x = ((i / Math.max(1, n - 1)) - 0.5) * span;
          const y = -(0.008 * size + levels[i] * size * 0.28 * layer.width);
          pts.push({ x, y });
        }
        const traceCurve = (list: VisualPoint[]) => {
          if (list.length < 2) return;
          ctx.moveTo(list[0].x, list[0].y);
          for (let i = 0; i < list.length - 1; i++) {
            const mx = (list[i].x + list[i + 1].x) * 0.5;
            const my = (list[i].y + list[i + 1].y) * 0.5;
            ctx.quadraticCurveTo(list[i].x, list[i].y, mx, my);
          }
          const last = list[list.length - 1];
          ctx.lineTo(last.x, last.y);
        };
        if (layer.fill) {
          traceCurve(pts);
          if (layer.mirror) {
            const mirrored = [...pts].reverse().map((p) => ({ x: p.x, y: -p.y }));
            ctx.lineTo(mirrored[0].x, mirrored[0].y);
            for (let i = 0; i < mirrored.length - 1; i++) {
              const mx = (mirrored[i].x + mirrored[i + 1].x) * 0.5;
              const my = (mirrored[i].y + mirrored[i + 1].y) * 0.5;
              ctx.quadraticCurveTo(mirrored[i].x, mirrored[i].y, mx, my);
            }
            ctx.lineTo(mirrored[mirrored.length - 1].x, mirrored[mirrored.length - 1].y);
          } else {
            ctx.lineTo(span * 0.5, 0);
            ctx.lineTo(-span * 0.5, 0);
          }
          ctx.closePath();
          const prevAlpha = ctx.globalAlpha;
          ctx.globalAlpha = prevAlpha * 0.34;
          ctx.fill();
          ctx.globalAlpha = prevAlpha;
          ctx.beginPath();
        }
        traceCurve(pts);
        if (layer.mirror) traceCurve(pts.map((p) => ({ x: p.x, y: -p.y })));
        paintPath(ctx, false, glow);
        break;
      }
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
        traceShape(ctx, layer.shape, radius, 144);
        paintPath(ctx, layer.fill, glow);
        break;
      }
      case 'shockwave': {
        const rings = clamp(Math.round(layer.count / 12), 2, 10);
        const speed = 0.55 + Math.abs(layer.motion) * 0.4;
        const baseAlpha = ctx.globalAlpha;
        for (let r = 0; r < rings; r++) {
          const t = ((phase * speed * 0.4 + r / rings) % 1 + 1) % 1;
          const radius = size * (0.06 + t * 0.48 * (1 + energy * 0.35 * layer.width));
          ctx.beginPath();
          traceShape(ctx, layer.shape, radius, 96);
          ctx.globalAlpha = baseAlpha * (1 - t) * (0.35 + energy * 0.65);
          ctx.lineWidth = Math.max(0.6, (1 - t * 0.65) * size * 0.004 * layer.thickness * (0.8 + energy));
          paintPath(ctx, false, glow * (1 - t * 0.5));
        }
        ctx.globalAlpha = baseAlpha;
        break;
      }
      case 'rays': {
        const beams = clamp(layer.count, 8, 96);
        const inner = size * 0.16;
        const baseAlpha = ctx.globalAlpha;
        for (let i = 0; i < beams; i++) {
          const angle = (i / beams) * TAU;
          const level = levels[i % levels.length];
          const outer = inner + size * (0.12 + level * 0.36 * layer.width);
          const halfSpread = (TAU / beams) * 0.24 * clamp(layer.thickness * 0.7, 0.3, 1.4);
          ctx.beginPath();
          ctx.moveTo(Math.cos(angle - halfSpread) * inner, Math.sin(angle - halfSpread) * inner);
          ctx.lineTo(Math.cos(angle - halfSpread * 1.4) * outer, Math.sin(angle - halfSpread * 1.4) * outer);
          ctx.lineTo(Math.cos(angle + halfSpread * 1.4) * outer, Math.sin(angle + halfSpread * 1.4) * outer);
          ctx.lineTo(Math.cos(angle + halfSpread) * inner, Math.sin(angle + halfSpread) * inner);
          ctx.closePath();
          ctx.globalAlpha = baseAlpha * (0.25 + level * 0.75);
          ctx.fill();
        }
        ctx.globalAlpha = baseAlpha;
        break;
      }
      case 'tunnel': {
        const rings = clamp(Math.round(layer.count / 8), 4, 22);
        const speed = 0.5 + Math.abs(layer.motion) * 0.7;
        const baseAlpha = ctx.globalAlpha;
        for (let r = 0; r < rings; r++) {
          const z = ((phase * speed * 0.35 + r / rings) % 1 + 1) % 1;
          const perspective = z * z;
          const radius = size * (0.04 + perspective * 0.55) * (1 + energy * 0.14 * layer.width);
          ctx.save();
          ctx.rotate(z * 0.35 * (layer.motion < 0 ? -1 : 1));
          ctx.beginPath();
          traceShape(ctx, layer.shape, radius, 64);
          ctx.globalAlpha = baseAlpha * Math.sin(z * Math.PI) * (0.4 + energy * 0.6);
          ctx.lineWidth = Math.max(0.6, (0.3 + perspective * 1.6) * size * 0.0028 * layer.thickness);
          paintPath(ctx, false, glow * perspective);
          ctx.restore();
        }
        ctx.globalAlpha = baseAlpha;
        break;
      }
      case 'grid': {
        const cols = clamp(Math.round(layer.count / 2), 6, 36);
        const rows = 12;
        const wSpan = size * 1.3;
        const hSpan = size * 0.52;
        const topY = -hSpan * 0.15;
        const speed = 0.7 + Math.abs(layer.motion) * 0.8;
        const scroll = ((phase * speed * 0.45) % 1 + 1) % 1;
        for (let c = -cols / 2; c <= cols / 2; c++) {
          const xTop = (c / (cols / 2)) * (wSpan * 0.22);
          const xBot = (c / (cols / 2)) * wSpan;
          ctx.moveTo(xTop, topY);
          ctx.lineTo(xBot, topY + hSpan);
        }
        for (let r = 0; r < rows; r++) {
          const t = ((r + scroll) / rows);
          const p = t * t;
          const y = topY + p * hSpan - (levels[r % levels.length] * size * 0.03 * layer.width * p);
          const halfW = wSpan * (0.22 + 0.78 * p);
          ctx.moveTo(-halfW, y);
          ctx.lineTo(halfW, y);
        }
        paintPath(ctx, false, glow);
        break;
      }
      case 'particles': {
        const style = layer.particleStyle ?? 'orbit';
        const n = levels.length;
        if (style === 'starfield') {
          for (let i = 0; i < n; i++) {
            const angle = i * 2.39996323;
            const z = ((phase * (0.22 + (i % 7) * 0.035) + (i / n)) % 1 + 1) % 1;
            const rad = size * (0.02 + z * z * 0.62);
            const prevRad = Math.max(0, rad - size * (0.01 + levels[i] * 0.045 * layer.width) * z);
            const dot = size * (0.001 + z * 0.0045 + levels[i] * 0.004) * layer.thickness;
            const x = Math.cos(angle) * rad;
            const y = Math.sin(angle) * rad;
            ctx.moveTo(Math.cos(angle) * prevRad, Math.sin(angle) * prevRad);
            ctx.lineTo(x, y);
            ctx.moveTo(x + dot, y);
            ctx.arc(x, y, dot, 0, TAU);
          }
          paintPath(ctx, false, glow);
        } else if (style === 'sparks') {
          for (let i = 0; i < n; i++) {
            const seed = (Math.sin(i * 12.9898) * 43758.5453) % 1;
            const seedAbs = seed < 0 ? seed + 1 : seed;
            const yProgress = ((phase * (0.18 + (i % 5) * 0.04) + seedAbs) % 1 + 1) % 1;
            const x = ((i / n - 0.5) * 1.1 + Math.sin(time * 1.7 + i) * 0.04) * size;
            const y = (0.48 - yProgress * 0.96) * size;
            const dot = size * (0.0014 + (i % 5) * 0.0005 + levels[i] * 0.0075 * layer.width) * layer.thickness;
            ctx.moveTo(x + dot, y);
            ctx.arc(x, y, dot, 0, TAU);
          }
          paintPath(ctx, true, glow);
        } else if (style === 'plexus') {
          const count = Math.min(n, 64);
          const nodes: VisualPoint[] = [];
          for (let i = 0; i < count; i++) {
            const ang = i * 2.39996 + time * ((i % 3) - 1) * 0.12;
            const rad = size * (0.1 + ((i * 37) % 100) / 100 * 0.36 + levels[i % levels.length] * 0.09 * layer.width);
            const x = Math.cos(ang) * rad;
            const y = Math.sin(ang) * rad;
            nodes.push({ x, y });
            const dot = size * (0.002 + levels[i % levels.length] * 0.0045) * layer.thickness;
            ctx.moveTo(x + dot, y);
            ctx.arc(x, y, dot, 0, TAU);
          }
          paintPath(ctx, true, glow);
          const maxDist = size * (0.18 + energy * 0.08 * layer.width);
          ctx.beginPath();
          for (let i = 0; i < nodes.length; i++) {
            for (let j = i + 1; j < nodes.length; j++) {
              const dist = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
              if (dist < maxDist) {
                ctx.moveTo(nodes[i].x, nodes[i].y);
                ctx.lineTo(nodes[j].x, nodes[j].y);
              }
            }
          }
          const prevAlpha = ctx.globalAlpha;
          ctx.globalAlpha = prevAlpha * 0.45;
          ctx.lineWidth = Math.max(0.5, size * 0.0014 * layer.thickness);
          ctx.stroke();
          ctx.globalAlpha = prevAlpha;
        } else {
          for (let i = 0; i < n; i++) {
            const itemPhase = i * 2.39996323 + time * (i % 5 - 2) * .027;
            const radius = size * (.09 + (i % 19) / 19 * .44 + levels[i] * .13 * layer.width);
            const dot = size * (.0012 + (i % 7) * .00048 + levels[i] * .007) * layer.thickness;
            const x = Math.cos(itemPhase) * radius;
            const y = Math.sin(itemPhase) * radius;
            ctx.moveTo(x + dot, y);
            ctx.arc(x, y, dot, 0, TAU);
          }
          paintPath(ctx, true, glow);
        }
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
        if (layer.circleCrop) {
          const r = Math.min(w, h) * 0.5;
          ctx.save();
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, TAU);
          ctx.clip();
          ctx.drawImage(image, -w / 2, -h / 2, w, h);
          ctx.restore();
          if (glow > 0) {
            ctx.beginPath();
            ctx.arc(0, 0, r, 0, TAU);
            paintPath(ctx, false, glow * 0.7);
          }
        } else {
          ctx.drawImage(image, -w / 2, -h / 2, w, h);
        }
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
