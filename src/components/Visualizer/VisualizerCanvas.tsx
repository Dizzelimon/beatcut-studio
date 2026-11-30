import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { computeBandEnergy, createVisualSignal } from '../../visualizer/audio';
import { renderContourGuide, VisualizerRenderer } from '../../visualizer/render';
import type { VisualLayer, VisualPoint, VisualizerScene } from '@shared/visualizer';

export interface VisualPreviewSource {
  analyser: () => AnalyserNode;
  transport: () => { playing: boolean; previewing: boolean; positionBeat: number };
}

export type VisualCanvasMode = 'preview' | 'move' | 'draw';

export function VisualizerCanvas({ scene, selected, mode, demo, closeContour, bpm, suspended, source, videoUrl, mobile = false, onDraw, onMove }: {
  scene: VisualizerScene;
  selected: VisualLayer | undefined;
  mode: VisualCanvasMode;
  demo: boolean;
  closeContour: boolean;
  bpm: number;
  suspended: boolean;
  source: VisualPreviewSource;
  videoUrl?: string;
  mobile?: boolean;
  onDraw: (points: VisualPoint[], aspect: number) => void;
  onMove: (id: string, x: number, y: number) => void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const renderer = useRef(new VisualizerRenderer());
  const [size, setSize] = useState({ w: 300, h: 170 });
  const draft = useRef<{ type: 'draw'; points: VisualPoint[]; pointer: number }
    | { type: 'move'; initial: VisualPoint; layer: VisualLayer; position: VisualPoint; pointer: number } | null>(null);
  const state = useRef({ scene, mode, demo, closeContour, selected, bpm, suspended, videoUrl });
  state.current = { scene, mode, demo, closeContour, selected, bpm, suspended, videoUrl };

  useLayoutEffect(() => {
    const root = area.current;
    if (!root) return;
    const resize = () => {
      const ratio = scene.aspect === '16:9' ? 16 / 9 : scene.aspect === '9:16' ? 9 / 16 : 1;
      const width = Math.max(1, Math.min(root.clientWidth, root.clientHeight * ratio));
      setSize({ w: Math.floor(width), h: Math.max(1, Math.floor(width / ratio)) });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(root);
    return () => observer.disconnect();
  }, [scene.aspect]);

  useEffect(() => { void renderer.current.loadImages(scene); }, [scene]);

  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext('2d', { alpha: true });
    if (!node || !ctx) return;
    const analyser = source.analyser();
    const signal = createVisualSignal(analyser.context.sampleRate);
    const clockStart = performance.now();
    let frame = 0;
    let last = 0;
    let smoothVideoZoom = 0;
    const display = (now: number) => {
      frame = requestAnimationFrame(display);
      if (now - last < (mobile ? 24 : 13)) return;
      const time = (now - clockStart) / 1000;
      const elapsed = (now - (last || now - 16)) / 1000;
      last = now;
      const current = state.current;
      if (current.suspended) return;
      const transport = source.transport();
      const showExample = current.demo && !transport.playing && !transport.previewing;
      const timelineTime = transport.positionBeat * 60 / current.bpm;
      if (showExample) {
        const hit = Math.exp(-4.2 * ((time * 1.91) % 1));
        for (let i = 0; i < signal.spectrum.length; i++) {
          signal.spectrum[i] = -75 + 46 * Math.exp(-i / 155) * (.23 + .77 * hit) + 14 * Math.sin(i * .055 + time * 4);
        }
        for (let i = 0; i < signal.waveform.length; i++) {
          signal.waveform[i] = Math.sin(i * .025 + time * 10) * .85 * hit * Math.sin(i / signal.waveform.length * Math.PI);
        }
      } else if (analyser.context.state === 'running') {
        analyser.getFloatFrequencyData(signal.spectrum);
        analyser.getFloatTimeDomainData(signal.waveform);
      } else {
        signal.spectrum.fill(-Infinity);
        signal.waveform.fill(0);
      }

      const video = videoRef.current;
      const bg = current.scene.backgroundVideo;
      if (video && current.scene.backgroundMode === 'video' && current.videoUrl) {
        const rate = Math.min(4, Math.max(0.25, bg?.playbackRate ?? 1));
        const offset = Math.max(0, bg?.offsetSeconds ?? 0);
        const loopVideo = bg?.loop ?? true;
        const activePlay = showExample || transport.playing || transport.previewing;
        const baseSec = showExample ? time : timelineTime;
        const rawTarget = Math.max(0, offset + baseSec * rate);
        const dur = Number.isFinite(video.duration) && video.duration > 0.05 ? video.duration : 0;
        const desired = dur > 0 ? (loopVideo ? rawTarget % dur : Math.min(dur - 0.03, rawTarget)) : rawTarget;

        if (video.playbackRate !== rate) video.playbackRate = rate;
        if (video.muted !== (bg?.muted ?? true)) video.muted = bg?.muted ?? true;
        if (video.readyState >= 1) {
          const threshold = activePlay ? 0.35 : 0.05;
          if (Math.abs(video.currentTime - desired) > threshold) video.currentTime = desired;
        }
        if (activePlay && video.paused) {
          void video.play().catch(() => undefined);
        } else if (!activePlay && !video.paused) {
          video.pause();
        }
        const zoomAmount = bg?.beatZoom ?? 0;
        const targetZoom = zoomAmount > 0
          ? computeBandEnergy(signal, current.scene.effects?.band ?? 'bass', current.scene.effects?.sensitivity ?? 1.2) * zoomAmount
          : 0;
        smoothVideoZoom += (targetZoom - smoothVideoZoom) * (1 - Math.exp(-Math.max(0.005, elapsed) / 0.08));
        video.style.transform = `scale(${(1 + smoothVideoZoom).toFixed(4)})`;
      } else if (video && !video.paused) {
        video.pause();
      }

      const editing = draft.current;
      const scene = editing?.type === 'move' ? { ...current.scene, layers: current.scene.layers.map((layer) =>
        layer.id === editing.layer.id ? { ...layer, ...editing.position } : layer) } : current.scene;
      renderer.current.draw(ctx, scene, signal, node.width, node.height, showExample ? time : timelineTime, elapsed);
      if (editing?.type === 'draw') renderContourGuide(ctx, editing.points, node.width, node.height, current.closeContour);
      if (current.mode === 'move' && current.selected) {
        const anchor = editing?.type === 'move' ? editing.position : current.selected;
        const x = anchor.x * node.width;
        const y = anchor.y * node.height;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x - 11, y); ctx.lineTo(x + 11, y);
        ctx.moveTo(x, y - 11); ctx.lineTo(x, y + 11);
        ctx.stroke();
      }
    };
    frame = requestAnimationFrame(display);
    return () => cancelAnimationFrame(frame);
  }, [source, mobile]);

  function point(event: PointerEvent<HTMLCanvasElement>): VisualPoint {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)),
      y: Math.max(0, Math.min(1, (event.clientY - box.top) / box.height)),
    };
  }
  function begin(event: PointerEvent<HTMLCanvasElement>) {
    if (mode === 'preview' || draft.current || event.button !== 0) return;
    const p = point(event);
    if (mode === 'draw') draft.current = { type: 'draw', points: [p], pointer: event.pointerId };
    else if (selected) draft.current = { type: 'move', layer: selected, position: selected, initial: p, pointer: event.pointerId };
    else return;
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function drag(event: PointerEvent<HTMLCanvasElement>) {
    const editing = draft.current;
    if (!editing || editing.pointer !== event.pointerId) return;
    const p = point(event);
    if (editing.type === 'draw') {
      const last = editing.points[editing.points.length - 1];
      if (editing.points.length < 512 && Math.hypot(last.x - p.x, last.y - p.y) > .0017) editing.points.push(p);
    } else {
      editing.position = { x: editing.layer.x + p.x - editing.initial.x, y: editing.layer.y + p.y - editing.initial.y };
    }
  }
  function end(event: PointerEvent<HTMLCanvasElement>, save: boolean) {
    const editing = draft.current;
    if (!editing || editing.pointer !== event.pointerId) return;
    if (save) drag(event);
    draft.current = null;
    if (!save) return;
    if (editing.type === 'move') onMove(editing.layer.id, editing.position.x, editing.position.y);
    else if (editing.points.length > 2) onDraw(editing.points, size.w / size.h);
  }
  const density = Math.min(mobile ? 1.5 : 2, window.devicePixelRatio || 1, (mobile ? 960 : 1440) / Math.max(size.w, size.h));
  const bg = scene.backgroundVideo;
  const showVideo = scene.backgroundMode === 'video' && Boolean(videoUrl);
  const showChecker = scene.backgroundMode === 'transparent';
  const filterParts: string[] = [];
  if (bg && bg.blur > 0.2) filterParts.push(`blur(${bg.blur.toFixed(1)}px)`);
  if (bg && Math.abs((bg.saturate ?? 1) - 1) > 0.02) filterParts.push(`saturate(${(bg.saturate ?? 1).toFixed(2)})`);

  return <div ref={area} className="viz-stage">
    <div
      className={`viz-stage-frame ${showChecker ? 'is-transparent' : ''}`}
      style={{ width: size.w, height: size.h }}
    >
      {showVideo && (
        <>
          <video
            ref={videoRef}
            src={videoUrl}
            muted={bg?.muted ?? true}
            loop={bg?.loop ?? true}
            playsInline
            preload="auto"
            className="viz-stage-video"
            style={{
              objectFit: bg?.fit === 'contain' ? 'contain' : 'cover',
              filter: filterParts.length > 0 ? filterParts.join(' ') : undefined,
            }}
          />
          {(bg?.dim ?? 0) > 0.01 && (
            <div className="viz-stage-dim" style={{ opacity: bg?.dim ?? 0.25 }} aria-hidden="true" />
          )}
        </>
      )}
      <canvas ref={canvas} aria-label="Предпросмотр визуализации" data-mode={mode}
        width={Math.max(1, Math.round(size.w * density))} height={Math.max(1, Math.round(size.h * density))}
        style={{ width: size.w, height: size.h }}
        onPointerDown={begin} onPointerMove={drag} onPointerUp={(e) => end(e, true)}
        onPointerCancel={(e) => end(e, false)} onLostPointerCapture={(e) => end(e, false)} />
    </div>
  </div>;
}
