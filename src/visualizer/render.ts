import { evaluateVisualizerKeyframes, type VisualContour, type VisualLayer, type VisualShape, type VisualizerScene, type VisualPoint } from '@shared/visualizer';
import { WebGL2PostFx } from './webglPostFx';
import { sampleBand, type VisualSignal } from './audio';

const TAU = 2 * Math.PI;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
type Painter = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type ImageFrame = HTMLImageElement;

export interface VisualizerDrawOptions {
  backgroundVideo?: HTMLVideoElement | null;
  transparentOutput?: boolean;
  duration?: number;
  progressTime?: number;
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

function sampleLevelWithSymmetry(levels: Float32Array, index: number, symmetry: boolean): number {
  if (!symmetry) return levels[index];
  const half = Math.max(1, Math.floor(levels.length / 2));
  const dist = Math.abs(index - (levels.length - 1) / 2);
  const mapped = Math.min(levels.length - 1, Math.floor((dist / half) * (levels.length - 1)));
  return levels[mapped];
}

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function customPath(ctx: Painter, layer: VisualLayer, levels: Float32Array, size: number) {
  const edges = contourEdges(layer.contours);
  if (!edges.length) return;
  const n = levels.length;
  const total = edges[edges.length - 1].end;
  let edgeIndex = 0;
  const sym = Boolean(layer.symmetry);
  for (let i = 0; i < n; i++) {
    const distance = total * (i + .5) / n;
    while (edgeIndex + 1 < edges.length && edges[edgeIndex].end < distance) edgeIndex++;
    const edge = edges[edgeIndex];
    const fraction = 1 - (edge.end - distance) / edge.length;
    const x = (edge.a.x + edge.dx * fraction) * size;
    const y = (edge.a.y + edge.dy * fraction) * size;
    const lvl = sampleLevelWithSymmetry(levels, i, sym);
    const height = size * (.017 + lvl * .22 * layer.width);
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

function createLayerBrush(ctx: Painter, layer: VisualLayer, size: number, time: number, hueOffset: number): string | CanvasGradient {
  if (layer.rainbow) {
    const grad = ctx.createLinearGradient(-size * .55, 0, size * .55, 0);
    const base = (time * 55 + hueOffset) % 360;
    for (let s = 0; s <= 5; s++) {
      grad.addColorStop(s / 5, `hsl(${(base + s * 64) % 360}, 92%, 62%)`);
    }
    return grad;
  }
  if (!layer.gradient) return layer.color;
  const stroke = ctx.createLinearGradient(-size * .53, 0, size * .53, 0);
  stroke.addColorStop(0, layer.color);
  stroke.addColorStop(1, layer.colorEnd);
  return stroke;
}

interface ShockwaveRing {
  radius: number;
  alpha: number;
  speed: number;
  width: number;
}

export class VisualizerRenderer {
  private images = new Map<string, ImageFrame>();
  private pending = new Map<string, Promise<void>>();
  private wanted = new Set<string>();
  private levels = new Map<string, Float32Array>();
  private peaks = new Map<string, Float32Array>();
  private shockwaves = new Map<string, ShockwaveRing[]>();
  private lastShockTime = new Map<string, number>();
  private bassSmooth = 0;
  private bassPrev = 0;
  private time = 0;
  private fxCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  private fxCtx: Painter | null = null;
  private webglFx = new WebGL2PostFx();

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

  private ensureFxBuffer(width: number, height: number): Painter | null {
    if (!this.fxCanvas || this.fxCanvas.width !== width || this.fxCanvas.height !== height) {
      if (typeof OffscreenCanvas !== 'undefined') {
        this.fxCanvas = new OffscreenCanvas(width, height);
      } else if (typeof document !== 'undefined') {
        const el = document.createElement('canvas');
        el.width = width;
        el.height = height;
        this.fxCanvas = el;
      } else {
        return null;
      }
      this.fxCtx = this.fxCanvas.getContext('2d') as Painter | null;
    }
    return this.fxCtx;
  }

  private drawBackground(
    ctx: Painter,
    scene: VisualizerScene,
    width: number,
    height: number,
    options?: VisualizerDrawOptions,
  ): void {
    const mode = scene.backgroundMode ?? 'color';
    if (options?.transparentOutput || mode === 'transparent') {
      ctx.clearRect(0, 0, width, height);
      return;
    }

    const video = options?.backgroundVideo;
    if ((mode === 'video' || mode === 'timeline') && video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, height);
      const fit = scene.backgroundVideoFit ?? 'cover';
      const rule = fit === 'cover' ? Math.max : Math.min;
      const ratio = rule(width / video.videoWidth, height / video.videoHeight);
      const drawW = video.videoWidth * ratio;
      const drawH = video.videoHeight * ratio;
      const blur = scene.backgroundVideoBlur ?? 0;
      ctx.save();
      if (blur > 0 && 'filter' in ctx) {
        const px = (blur * Math.min(width, height)) / 720;
        ctx.filter = `blur(${px.toFixed(1)}px)`;
      }
      ctx.drawImage(video, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
      ctx.restore();
      const dim = clamp(scene.backgroundVideoDim ?? 0, 0, 0.9);
      if (dim > 0) {
        ctx.fillStyle = `rgba(0,0,0,${dim.toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      }
      return;
    }

    if (scene.backgroundGradient) {
      let x0 = 0, y0 = 0, x1 = width * .87, y1 = height;
      if (scene.backgroundAnimated) {
        const angle = this.time * 0.45;
        const r = Math.hypot(width, height) * 0.52;
        x0 = width / 2 - Math.cos(angle) * r;
        y0 = height / 2 - Math.sin(angle) * r;
        x1 = width / 2 + Math.cos(angle) * r;
        y1 = height / 2 + Math.sin(angle) * r;
      }
      const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
      gradient.addColorStop(0, scene.background);
      gradient.addColorStop(1, scene.backgroundEnd);
      ctx.fillStyle = gradient;
    } else ctx.fillStyle = scene.background;
    ctx.fillRect(0, 0, width, height);
  }

  draw(
    ctx: Painter,
    scene: VisualizerScene,
    signal: VisualSignal,
    width: number,
    height: number,
    timestamp: number,
    elapsed?: number,
    options?: VisualizerDrawOptions,
  ) {
    const minimum = Math.min(width, height);
    const dt = clamp(elapsed ?? timestamp - this.time, 1 / 180, .1);
    this.time = timestamp;

    // Global bass energy for camera shake, bass zoom, flash, RGB split
    let bassRaw = 0;
    for (let i = 0; i < 8; i++) bassRaw = Math.max(bassRaw, sampleBand(signal, 'bass', i, 8));
    const bassAlpha = 1 - Math.exp(-dt / (bassRaw > this.bassSmooth ? 0.008 : 0.095));
    this.bassPrev = this.bassSmooth;
    this.bassSmooth += (bassRaw - this.bassSmooth) * bassAlpha;
    const bassHit = Math.max(0, this.bassSmooth - this.bassPrev * 0.82);

    const fxShake = clamp(scene.fxShake ?? 0, 0, 1);
    const fxBassZoom = clamp(scene.fxBassZoom ?? 0, 0, 0.35);
    const fxRgbSplit = clamp(scene.fxRgbSplit ?? 0, 0, 1);
    const fxVignette = clamp(scene.fxVignette ?? 0, 0, 1);
    const fxScanlines = clamp(scene.fxScanlines ?? 0, 0, 1);
    const fxHueCycle = clamp(scene.fxHueCycle ?? 0, 0, 2);
    const fxFlash = clamp(scene.fxFlash ?? 0, 0, 1);
    const fxGlitch = clamp(scene.fxGlitch ?? 0, 0, 1);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    if ('filter' in ctx) ctx.filter = 'none';

    const hueOffset = fxHueCycle > 0 ? (timestamp * fxHueCycle * 90) % 360 : 0;

    // Apply global camera transform (bass zoom + beat shake)
    ctx.save();
    if (fxBassZoom > 0 || fxShake > 0) {
      const zoom = 1 + this.bassSmooth * fxBassZoom;
      const shakeAmp = fxShake * this.bassSmooth * minimum * 0.022;
      const sx = shakeAmp > 0.2 ? Math.sin(timestamp * 57.3) * shakeAmp : 0;
      const sy = shakeAmp > 0.2 ? Math.cos(timestamp * 71.1) * shakeAmp : 0;
      ctx.translate(width / 2 + sx, height / 2 + sy);
      ctx.scale(zoom, zoom);
      ctx.translate(-width / 2, -height / 2);
    }

    this.drawBackground(ctx, scene, width, height, options);

    // Subtle hue rotation on full scene if enabled
    if (fxHueCycle > 0 && 'filter' in ctx) {
      ctx.filter = `hue-rotate(${hueOffset.toFixed(1)}deg)`;
    }

    // Prune stale layer caches
    for (const id of this.levels.keys()) {
      if (!scene.layers.some((layer) => layer.id === id)) {
        this.levels.delete(id);
        this.peaks.delete(id);
        this.shockwaves.delete(id);
        this.lastShockTime.delete(id);
      }
    }

    for (const layer of scene.layers) {
      if (!layer.visible || layer.opacity <= 0) continue;
      const layerSignal = (layer.sourceTrackId && signal.tracks?.get(layer.sourceTrackId)) || signal;
      let levels = this.levels.get(layer.id);
      if (levels?.length !== layer.count) {
        levels = new Float32Array(layer.count);
        this.levels.set(layer.id, levels);
        this.peaks.set(layer.id, new Float32Array(layer.count));
      }
      const peaks = this.peaks.get(layer.id)!;
      let energy = 0;
      for (let i = 0; i < levels.length; i++) {
        const raw = sampleBand(layerSignal, layer.band, i, levels.length);
        const target = clamp((raw - layer.threshold) * layer.sensitivity, 0, 1);
        const tau = target > levels[i] ? (0.008 + layer.smoothing * 0.018) : (0.045 + layer.smoothing ** 2 * 0.42);
        const response = 1 - Math.exp(-dt / tau);
        levels[i] += (target - levels[i]) * response;
        if (levels[i] >= peaks[i]) peaks[i] = levels[i];
        else peaks[i] = Math.max(levels[i], peaks[i] - dt * 0.65);
        energy = Math.max(energy, levels[i]);
      }

      const audioScale = clamp(layer.audioScale ?? 0, 0, 1.5);
      const reactiveScale = layer.scale * (1 + energy * audioScale * 0.35);
      const size = minimum * reactiveScale;

      ctx.save();
      ctx.translate(layer.x * width, layer.y * height);
      ctx.rotate((layer.rotation + timestamp * layer.motion * 13) * Math.PI / 180);
      ctx.globalCompositeOperation = layer.blend;
      ctx.globalAlpha = layer.opacity;
      const stroke = createLayerBrush(ctx, layer, size, timestamp, hueOffset);
      ctx.fillStyle = stroke;
      ctx.strokeStyle = stroke;
      ctx.shadowColor = layer.color;
      const glow = layer.glow * minimum / 720;
      ctx.lineWidth = Math.max(.65, minimum * .0022 * layer.thickness);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      this.paintLayer(ctx, layer, layerSignal, levels, peaks, size, width, height, energy,
        layer.type === 'progressBar' ? (options?.progressTime ?? timestamp) : timestamp, dt, glow, options?.duration);
      ctx.restore();
    }

    ctx.restore();
    if ('filter' in ctx) ctx.filter = 'none';

    // Global Post-FX overlays (drawn in screen space)
    if (fxFlash > 0 && bassHit > 0.04) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = clamp(bassHit * fxFlash * 0.55, 0, 0.35);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    // Chromatic Aberration / RGB Split on strong bass hits
    if (fxRgbSplit > 0 && this.bassSmooth > 0.12 && !options?.transparentOutput) {
      const shift = Math.round(fxRgbSplit * this.bassSmooth * minimum * 0.016);
      if (shift >= 1) {
        const fx = this.ensureFxBuffer(width, height);
        if (fx && this.fxCanvas) {
          fx.setTransform(1, 0, 0, 1, 0, 0);
          fx.globalCompositeOperation = 'source-over';
          fx.globalAlpha = 1;
          fx.clearRect(0, 0, width, height);
          fx.drawImage(ctx.canvas as CanvasImageSource, 0, 0);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = clamp(0.18 + fxRgbSplit * 0.25, 0, 0.45);
          ctx.drawImage(this.fxCanvas as CanvasImageSource, shift, 0);
          ctx.drawImage(this.fxCanvas as CanvasImageSource, -shift, 0);
          ctx.restore();
        }
      }
    }

    // VHS / Cyberpunk horizontal slice glitch blocks on beats
    if (fxGlitch > 0 && this.bassSmooth > 0.16 && !options?.transparentOutput) {
      const fx = this.ensureFxBuffer(width, height);
      if (fx && this.fxCanvas) {
        fx.setTransform(1, 0, 0, 1, 0, 0);
        fx.globalCompositeOperation = 'source-over';
        fx.globalAlpha = 1;
        fx.clearRect(0, 0, width, height);
        fx.drawImage(ctx.canvas as CanvasImageSource, 0, 0);
        const slices = Math.max(2, Math.floor(fxGlitch * 9 * this.bassSmooth));
        const seedBase = Math.floor(timestamp * 24);
        ctx.save();
        for (let s = 0; s < slices; s++) {
          const h1 = Math.abs(Math.sin(seedBase * 12.9898 + s * 78.233)) % 1;
          const h2 = Math.abs(Math.sin(seedBase * 39.346 + s * 11.135)) % 1;
          const sy = Math.floor(h1 * height * 0.9);
          const sh = Math.max(4, Math.floor((0.015 + h2 * 0.055) * height));
          const shift = Math.round((h2 - 0.5) * width * 0.09 * fxGlitch * this.bassSmooth);
          ctx.drawImage(this.fxCanvas as CanvasImageSource, 0, sy, width, sh, shift, sy, width, sh);
          if (s % 2 === 0) {
            ctx.fillStyle = s % 4 === 0 ? 'rgba(0,240,255,0.22)' : 'rgba(255,0,110,0.22)';
            ctx.fillRect(0, sy, width, Math.max(2, Math.floor(sh * 0.25)));
          }
        }
        ctx.restore();
      }
    }

    if (fxScanlines > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = `rgba(0, 0, 0, ${(fxScanlines * 0.36).toFixed(3)})`;
      const step = Math.max(3, Math.round(height / 180));
      for (let y = 0; y < height; y += step) {
        ctx.fillRect(0, y, width, Math.max(1, Math.floor(step * 0.42)));
      }
      ctx.restore();
    }

    if (fxVignette > 0 && !options?.transparentOutput) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      const grad = ctx.createRadialGradient(
        width / 2, height / 2, minimum * 0.28,
        width / 2, height / 2, Math.hypot(width, height) * 0.56,
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,0,0,${(fxVignette * 0.85).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    // Hardware WebGL2 GLSL Post-FX + Keyframe camera animation (with zero-crash 2D fallback)
    const kf = evaluateVisualizerKeyframes(scene.keyframes, this.time);
    const bloomAmt = clamp((scene.fxBloom ?? 0) + (kf?.bloom ?? 0), 0, 1);
    const kfZoom = kf ? kf.zoom : 1;
    const kfRot = kf ? kf.rotation : 0;
    const kfGlitch = kf ? kf.glitch : 0;
    const needsGpuPass = (scene.webglFx !== false) && !options?.transparentOutput && (
      bloomAmt > 0.02 || kfGlitch > 0.02 || Math.abs(kfZoom - 1) > 0.01 || Math.abs(kfRot) > 0.2
    );
    if (needsGpuPass && 'canvas' in ctx && ctx.canvas) {
      const gpuOut = this.webglFx.apply(ctx.canvas as HTMLCanvasElement | OffscreenCanvas, width, height, {
        time: this.time,
        bass: this.bassSmooth,
        bloom: bloomAmt,
        rgbSplit: clamp(scene.fxRgbSplit ?? 0, 0, 1),
        glitch: clamp(Math.max(scene.fxGlitch ?? 0, kfGlitch), 0, 1),
        scanlines: 0,
        vignette: 0,
        zoom: kfZoom,
        rotation: kfRot,
      });
      if (gpuOut) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(gpuOut, 0, 0, width, height);
        ctx.restore();
      }
    }
  }

  private paintLayer(
    ctx: Painter,
    layer: VisualLayer,
    signal: VisualSignal,
    levels: Float32Array,
    peaks: Float32Array,
    size: number,
    width: number,
    height: number,
    energy: number,
    time: number,
    dt: number,
    glow: number,
    duration?: number,
  ) {
    const sym = Boolean(layer.symmetry);
    const style = layer.barStyle ?? 'solid';

    switch (layer.type) {
      case 'bars': {
        const n = levels.length;
        const pitch = size * .92 / n;
        const barW = Math.max(1.2, pitch * clamp(layer.thickness / 2.65, .12, .88));
        ctx.lineWidth = barW;

        if (style === 'segmented') {
          const segH = Math.max(2.5, size * 0.011);
          const segGap = segH * 0.55;
          for (let i = 0; i < n; i++) {
            const x = pitch * (i + .5 - n / 2);
            const lvl = sampleLevelWithSymmetry(levels, i, sym);
            const val = size * (.012 + lvl * .3 * layer.width);
            const count = Math.max(1, Math.floor(val / (segH + segGap)));
            for (let s = 0; s < count; s++) {
              const yTop = -(s * (segH + segGap) + segH);
              ctx.rect(x - barW / 2, yTop, barW, segH);
              if (layer.mirror) ctx.rect(x - barW / 2, s * (segH + segGap), barW, segH);
            }
          }
          paintPath(ctx, true, glow * 0.45);
        } else if (style === 'dots') {
          const dotR = Math.max(1.5, barW * 0.52);
          for (let i = 0; i < n; i++) {
            const x = pitch * (i + .5 - n / 2);
            const lvl = sampleLevelWithSymmetry(levels, i, sym);
            const val = size * (.012 + lvl * .3 * layer.width);
            ctx.moveTo(x + dotR, -val);
            ctx.arc(x, -val, dotR, 0, TAU);
            if (layer.mirror) {
              ctx.moveTo(x + dotR, val);
              ctx.arc(x, val, dotR, 0, TAU);
            }
          }
          paintPath(ctx, true, glow);
        } else if (style === 'outline') {
          ctx.lineWidth = Math.max(1, size * 0.0025 * layer.thickness);
          for (let i = 0; i < n; i++) {
            const x = pitch * (i + .5 - n / 2);
            const lvl = sampleLevelWithSymmetry(levels, i, sym);
            const val = size * (.012 + lvl * .3 * layer.width);
            const top = -val;
            const h = layer.mirror ? val * 2 : val;
            ctx.rect(x - barW / 2, top, barW, h);
          }
          paintPath(ctx, false, glow);
        } else {
          for (let i = 0; i < n; i++) {
            const x = pitch * (i + .5 - n / 2);
            const lvl = sampleLevelWithSymmetry(levels, i, sym);
            const value = size * (.012 + lvl * .3 * layer.width);
            ctx.moveTo(x, layer.mirror ? value : 0);
            ctx.lineTo(x, -value);
          }
          paintPath(ctx, false, glow);
        }

        if (layer.peakCaps) {
          ctx.beginPath();
          const capH = Math.max(2, size * 0.006);
          for (let i = 0; i < n; i++) {
            const x = pitch * (i + .5 - n / 2);
            const pk = sampleLevelWithSymmetry(peaks, i, sym);
            const y = -(size * (.018 + pk * .3 * layer.width) + capH);
            ctx.rect(x - barW * 0.48, y, barW * 0.96, capH);
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.globalAlpha = layer.opacity * 0.88;
          ctx.fill();
        }
        break;
      }

      case 'ring': {
        const radius = size * .29;
        const n = levels.length;
        const dotR = Math.max(1.5, size * 0.004 * layer.thickness);
        for (let i = 0; i < n; i++) {
          const theta = -Math.PI / 2 + i * TAU / n;
          const point = outline(layer.shape, theta);
          const next = outline(layer.shape, theta + .005);
          const dx = next.x - point.x;
          const dy = next.y - point.y;
          const length = Math.hypot(dx, dy) || 1;
          const nx = dy / length;
          const ny = -dx / length;
          const lvl = sampleLevelWithSymmetry(levels, i, sym);
          const h = size * (.012 + lvl * .22 * layer.width);
          const x = point.x * radius;
          const y = point.y * radius;
          if (style === 'dots') {
            const tx = x + nx * h;
            const ty = y + ny * h;
            ctx.moveTo(tx + dotR, ty);
            ctx.arc(tx, ty, dotR, 0, TAU);
          } else {
            ctx.moveTo(x, y);
            ctx.lineTo(x + nx * h, y + ny * h);
            if (layer.mirror) {
              ctx.moveTo(x, y);
              ctx.lineTo(x - nx * h * .52, y - ny * h * .52);
            }
          }
        }
        paintPath(ctx, style === 'dots', glow);

        if (layer.peakCaps) {
          ctx.beginPath();
          const capR = Math.max(1.3, size * 0.0032 * layer.thickness);
          for (let i = 0; i < n; i++) {
            const theta = -Math.PI / 2 + i * TAU / n;
            const point = outline(layer.shape, theta);
            const next = outline(layer.shape, theta + .005);
            const dx = next.x - point.x;
            const dy = next.y - point.y;
            const length = Math.hypot(dx, dy) || 1;
            const pk = sampleLevelWithSymmetry(peaks, i, sym);
            const h = size * (.022 + pk * .22 * layer.width);
            const px = point.x * radius + (dy / length) * h;
            const py = point.y * radius - (dx / length) * h;
            ctx.moveTo(px + capR, py);
            ctx.arc(px, py, capR, 0, TAU);
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.globalAlpha = layer.opacity * 0.85;
          ctx.fill();
        }
        break;
      }

      case 'spectrumLine': {
        const n = levels.length;
        const span = size * 0.96;
        const pts: VisualPoint[] = [];
        for (let i = 0; i < n; i++) {
          const t = i / Math.max(1, n - 1);
          const lvl = sampleLevelWithSymmetry(levels, i, sym);
          pts.push({
            x: (t - 0.5) * span,
            y: -size * (0.01 + lvl * 0.28 * layer.width),
          });
        }
        if (pts.length >= 2) {
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length - 1; i++) {
            const midX = (pts[i].x + pts[i + 1].x) / 2;
            const midY = (pts[i].y + pts[i + 1].y) / 2;
            ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
          }
          const last = pts[pts.length - 1];
          ctx.lineTo(last.x, last.y);
          paintPath(ctx, false, glow);

          if (layer.fill) {
            ctx.lineTo(last.x, 0);
            ctx.lineTo(pts[0].x, 0);
            ctx.closePath();
            const alpha = ctx.globalAlpha;
            ctx.globalAlpha = alpha * 0.28;
            ctx.fill();
            ctx.globalAlpha = alpha;
          }
          if (layer.mirror) {
            ctx.beginPath();
            ctx.moveTo(pts[0].x, -pts[0].y * 0.55);
            for (let i = 1; i < pts.length - 1; i++) {
              const midX = (pts[i].x + pts[i + 1].x) / 2;
              const midY = -(pts[i].y + pts[i + 1].y) * 0.275;
              ctx.quadraticCurveTo(pts[i].x, -pts[i].y * 0.55, midX, midY);
            }
            ctx.lineTo(last.x, -last.y * 0.55);
            ctx.globalAlpha = layer.opacity * 0.5;
            paintPath(ctx, false, glow * 0.6);
          }
        }
        break;
      }

      case 'shockwave': {
        let rings = this.shockwaves.get(layer.id);
        if (!rings) {
          rings = [];
          this.shockwaves.set(layer.id, rings);
        }
        const prevTime = this.lastShockTime.get(layer.id) ?? -10;
        if (energy > 0.35 && time - prevTime > 0.16 && rings.length < Math.max(4, Math.min(20, layer.count))) {
          rings.push({
            radius: size * 0.14,
            alpha: clamp(0.45 + energy * 0.55, 0, 1),
            speed: size * (0.45 + energy * 0.65 * layer.width),
            width: Math.max(1.5, size * 0.0045 * layer.thickness * (0.8 + energy)),
          });
          this.lastShockTime.set(layer.id, time);
        }
        const nextRings: ShockwaveRing[] = [];
        for (const ring of rings) {
          ring.radius += ring.speed * dt;
          ring.alpha -= dt * 0.95;
          if (ring.alpha <= 0.02 || ring.radius > Math.max(width, height) * 1.1) continue;
          nextRings.push(ring);
          ctx.beginPath();
          ctx.globalAlpha = layer.opacity * ring.alpha;
          ctx.lineWidth = ring.width;
          if (layer.shape === 'circle') {
            ctx.arc(0, 0, ring.radius, 0, TAU);
          } else {
            for (let i = 0; i < 96; i++) {
              const p = outline(layer.shape, (i / 96) * TAU);
              if (i === 0) ctx.moveTo(p.x * ring.radius, p.y * ring.radius);
              else ctx.lineTo(p.x * ring.radius, p.y * ring.radius);
            }
            ctx.closePath();
          }
          paintPath(ctx, false, glow);
        }
        this.shockwaves.set(layer.id, nextRings);
        break;
      }

      case 'orb': {
        const coreR = size * (0.14 + energy * 0.09 * layer.width);
        const outerR = coreR * 2.2;
        const grad = ctx.createRadialGradient(0, 0, coreR * 0.12, 0, 0, outerR);
        grad.addColorStop(0, '#FFFFFF');
        grad.addColorStop(0.28, layer.color);
        grad.addColorStop(0.62, layer.colorEnd);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.arc(0, 0, outerR, 0, TAU);
        ctx.fill();

        // Reactive plasma tendrils around core
        const n = Math.min(96, levels.length);
        for (let ringIdx = 0; ringIdx < 2; ringIdx++) {
          ctx.beginPath();
          const dir = ringIdx === 0 ? 1 : -1;
          const baseR = coreR * (1.1 + ringIdx * 0.34);
          for (let i = 0; i <= n; i++) {
            const idx = i % n;
            const theta = (idx / n) * TAU + time * (0.7 + ringIdx * 0.4) * dir;
            const wave = Math.sin(theta * 5 + time * 4 * dir) * size * 0.012;
            const r = baseR + levels[idx] * size * 0.11 * layer.width + wave;
            const x = Math.cos(theta) * r;
            const y = Math.sin(theta) * r;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.strokeStyle = ringIdx === 0 ? layer.color : layer.colorEnd;
          ctx.lineWidth = Math.max(1.2, size * 0.003 * layer.thickness);
          paintPath(ctx, false, glow);
        }
        break;
      }

      case 'rays': {
        const count = Math.max(4, Math.min(48, layer.count));
        const maxLen = Math.hypot(width, height) * 0.72 * layer.scale;
        const spread = (TAU / count) * clamp(layer.thickness * 0.22, 0.05, 0.45);
        for (let i = 0; i < count; i++) {
          const lvl = levels[Math.floor((i / count) * levels.length)] ?? energy;
          const angle = (i / count) * TAU;
          const len = maxLen * (0.42 + lvl * 0.58 * layer.width);
          const x1 = Math.cos(angle - spread) * len;
          const y1 = Math.sin(angle - spread) * len;
          const x2 = Math.cos(angle + spread) * len;
          const y2 = Math.sin(angle + spread) * len;
          const grad = ctx.createRadialGradient(0, 0, size * 0.02, 0, 0, len);
          grad.addColorStop(0, i % 2 === 0 ? layer.color : layer.colorEnd);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();
        }
        break;
      }

      case 'tunnel': {
        const rings = Math.max(6, Math.min(36, layer.count));
        const speed = (layer.motion || 0.6) * 0.55;
        const maxR = Math.hypot(width, height) * 0.65;
        ctx.lineWidth = Math.max(1, size * 0.0024 * layer.thickness);
        for (let i = 0; i < rings; i++) {
          const depth = ((i / rings) + time * speed) % 1;
          const z = Math.pow(depth, 2.2);
          const r = maxR * z * (1 + energy * 0.14 * layer.width);
          if (r < 4) continue;
          ctx.beginPath();
          ctx.globalAlpha = layer.opacity * clamp(depth * 1.3, 0, 1);
          const shape = layer.shape === 'circle' ? 'square' : layer.shape;
          const verts = shape === 'triangle' ? 3 : shape === 'hexagon' ? 6 : shape === 'star' ? 10 : 4;
          for (let v = 0; v <= verts; v++) {
            const a = (v / verts) * TAU + (shape === 'square' ? Math.PI / 4 : -Math.PI / 2) + depth * 0.25;
            const px = Math.cos(a) * r;
            const py = Math.sin(a) * r;
            if (v === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          paintPath(ctx, false, glow * 0.5);
        }
        // Perspective guide spokes
        ctx.beginPath();
        ctx.globalAlpha = layer.opacity * 0.35;
        for (let s = 0; s < 8; s++) {
          const a = (s / 8) * TAU + Math.PI / 8;
          ctx.moveTo(Math.cos(a) * size * 0.04, Math.sin(a) * size * 0.04);
          ctx.lineTo(Math.cos(a) * maxR, Math.sin(a) * maxR);
        }
        ctx.stroke();
        break;
      }

      case 'progressBar': {
        const barW = Math.min(width * 0.78, size * 0.88 * layer.width);
        const barH = Math.max(3, size * 0.008 * layer.thickness);
        const total = duration && duration > 0 ? duration : 180;
        const ratio = clamp((time % total) / total, 0, 1);
        const left = -barW / 2;

        // Track rail
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.beginPath();
        ctx.roundRect(left, -barH / 2, barW, barH, barH / 2);
        ctx.fill();

        // Active fill
        ctx.fillStyle = createLayerBrush(ctx, layer, barW, time, 0);
        ctx.beginPath();
        ctx.roundRect(left, -barH / 2, Math.max(barH, barW * ratio), barH, barH / 2);
        ctx.fill();

        // Glowing playhead dot
        const headX = left + barW * ratio;
        ctx.beginPath();
        ctx.fillStyle = '#FFFFFF';
        ctx.shadowBlur = glow * 0.8;
        ctx.arc(headX, 0, barH * 0.95, 0, TAU);
        ctx.fill();

        // Time labels
        const fontSize = Math.max(10, Math.round(size * 0.022));
        ctx.shadowBlur = 0;
        ctx.font = `600 ${fontSize}px ${layer.font}`;
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.textBaseline = 'top';
        ctx.textAlign = 'left';
        ctx.fillText(formatTime(time), left, barH + 6);
        ctx.textAlign = 'right';
        ctx.fillText(formatTime(total), left + barW, barH + 6);
        break;
      }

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

      case 'starfield': {
        const n = Math.max(16, levels.length);
        const speed = (0.35 + Math.abs(layer.motion) * 0.9) * (1 + energy * 1.45 * layer.width);
        const fov = Math.min(width, height) * 0.85 * layer.scale;
        ctx.lineWidth = Math.max(1, size * 0.0022 * layer.thickness);
        for (let i = 0; i < n; i++) {
          const a = i * 2.39996323;
          const r = 0.14 + ((i * 73) % 100) / 100 * 0.86;
          const sx = Math.cos(a) * r;
          const sy = Math.sin(a) * r;
          const z = 1 - (((i / n) + time * speed * 0.38) % 1);
          const zPrev = Math.min(1, z + 0.035 + energy * 0.075 * layer.width);
          const px = (sx / Math.max(0.04, z)) * fov;
          const py = (sy / Math.max(0.04, z)) * fov;
          const ox = (sx / Math.max(0.04, zPrev)) * fov;
          const oy = (sy / Math.max(0.04, zPrev)) * fov;
          if (Math.abs(px) > width && Math.abs(py) > height) continue;
          ctx.moveTo(ox, oy);
          ctx.lineTo(px, py);
        }
        paintPath(ctx, false, glow * 0.7);
        break;
      }

      case 'embers': {
        const n = Math.max(12, levels.length);
        const speed = 0.18 + Math.abs(layer.motion) * 0.48;
        const spanW = width * 0.95;
        const spanH = height * 1.1;
        for (let i = 0; i < n; i++) {
          const seed = (i * 0.6180339887) % 1;
          const life = (seed + time * speed * (0.55 + (i % 5) * 0.14)) % 1;
          const xBase = (((i * 37) % 97) / 97 - 0.5) * spanW;
          const wind = Math.sin(time * 2.2 + i * 1.7) * size * 0.045;
          const x = xBase + wind;
          const y = (0.5 - life) * spanH;
          const fade = Math.sin(life * Math.PI);
          const dot = size * (0.002 + (i % 6) * 0.0008 + levels[i] * 0.0085 * layer.width) * layer.thickness * fade;
          if (dot < 0.4) continue;
          ctx.moveTo(x + dot, y);
          ctx.arc(x, y, dot, 0, TAU);
        }
        paintPath(ctx, true, glow * 0.8);
        break;
      }

      case 'radialWave': {
        const n = Math.max(32, Math.min(192, levels.length));
        const baseR = size * 0.28;
        for (const sign of layer.mirror ? [1, -1] : [1]) {
          ctx.beginPath();
          for (let i = 0; i <= n; i++) {
            const idx = i % n;
            const theta = (idx / n) * TAU - Math.PI / 2;
            const wVal = sourceWaveform(signal, idx, n, layer);
            const r = baseR + sign * wVal * size * 0.14 * layer.width;
            const x = Math.cos(theta) * r;
            const y = Math.sin(theta) * r;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          paintPath(ctx, layer.fill && sign === 1, glow);
        }
        break;
      }

      case 'particles': {
        const n = levels.length;
        const speed = 0.2 + Math.abs(layer.motion) * 0.9;
        for (let i = 0; i < n; i++) {
          const seed = i * 2.39996323;
          const phase = seed + time * ((i % 5) - 2) * .04 * speed;
          const drift = ((i % 19) / 19 + time * 0.06 * speed) % 1;
          const radius = size * (.08 + drift * .52 + levels[i] * .14 * layer.width);
          const dot = size * (.0014 + (i % 7) * .00055 + levels[i] * .0075) * layer.thickness;
          const x = Math.cos(phase) * radius;
          const y = Math.sin(phase) * radius;
          ctx.moveTo(x + dot, y);
          ctx.arc(x, y, dot, 0, TAU);
        }
        paintPath(ctx, true, glow * 0.55);
        break;
      }

      case 'text': {
        ctx.shadowBlur = glow * .75;
        const px = Math.round(size * (.064 + energy * .016 * layer.width));
        ctx.font = `700 ${Math.max(8, px)}px ${layer.font}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if ('letterSpacing' in ctx && (layer.letterSpacing ?? 0) > 0) {
          (ctx as CanvasRenderingContext2D).letterSpacing = `${((layer.letterSpacing ?? 0) * px / 48).toFixed(1)}px`;
        }
        const lines = layer.text.split('\n').slice(0, 5);
        lines.forEach((line, index) => {
          const ty = (index - (lines.length - 1) / 2) * px * 1.17;
          if (layer.textStroke) {
            ctx.save();
            ctx.shadowBlur = 0;
            ctx.strokeStyle = 'rgba(0,0,0,0.78)';
            ctx.lineWidth = Math.max(2, px * 0.085);
            ctx.strokeText(line, 0, ty, size * 1.75);
            ctx.restore();
          }
          if (layer.textGlitch && energy > 0.22) {
            const off = Math.round(px * 0.09 * energy * layer.width);
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = '#00F0FF';
            ctx.fillText(line, -off, ty, size * 1.75);
            ctx.fillStyle = '#FF006E';
            ctx.fillText(line, off, ty + (energy > 0.55 ? 2 : 0), size * 1.75);
            ctx.restore();
          }
          ctx.fillText(line, 0, ty, size * 1.75);
        });
        if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D).letterSpacing = '0px';
        break;
      }

      case 'image': {
        const image = layer.image && this.images.get(layer.image);
        if (!image) break;
        const rule = layer.fit === 'cover' ? Math.max : Math.min;
        const ratio = rule(width / image.naturalWidth, height / image.naturalHeight);
        const pulse = 1 + energy * layer.width * .16;
        const w = image.naturalWidth * ratio * layer.scale * pulse;
        const h = image.naturalHeight * ratio * layer.scale * pulse;
        if (layer.roundMask) {
          const r = Math.min(w, h) / 2;
          ctx.save();
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, TAU);
          ctx.clip();
          ctx.drawImage(image, -w / 2, -h / 2, w, h);
          ctx.restore();
          if (glow > 0) {
            ctx.beginPath();
            ctx.arc(0, 0, r, 0, TAU);
            ctx.strokeStyle = layer.color;
            ctx.lineWidth = Math.max(1.5, size * 0.004 * layer.thickness);
            paintPath(ctx, false, glow);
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
