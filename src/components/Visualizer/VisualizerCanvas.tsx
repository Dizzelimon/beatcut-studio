import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { createVisualSignal } from '../../visualizer/audio';
import { renderContourGuide, VisualizerRenderer } from '../../visualizer/render';
import type { VisualLayer, VisualPoint, VisualizerScene } from '@shared/visualizer';

export interface VisualPreviewSource {
  analyser: () => AnalyserNode;
  timelineVideo?: (time: number) => { url: string; time: number; rate: number } | undefined;
  trackAnalyser?: (id: string) => AnalyserNode | undefined;
  transport: () => { playing: boolean; previewing: boolean; positionBeat: number };
}

export type VisualCanvasMode = 'preview' | 'move' | 'draw';

export function VisualizerCanvas({
  scene, selected, mode, demo, closeContour, bpm, duration, backgroundVideoUrl,
  suspended, source, mobile = false, onDraw, onMove,
}: {
  scene: VisualizerScene;
  selected: VisualLayer | undefined;
  mode: VisualCanvasMode;
  demo: boolean;
  closeContour: boolean;
  bpm: number;
  duration?: number;
  backgroundVideoUrl?: string;
  suspended: boolean;
  source: VisualPreviewSource;
  mobile?: boolean;
  onDraw: (points: VisualPoint[], aspect: number) => void;
  onMove: (id: string, x: number, y: number) => void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const renderer = useRef(new VisualizerRenderer());
  const [size, setSize] = useState({ w: 300, h: 170 });
  const draft = useRef<{ type: 'draw'; points: VisualPoint[]; pointer: number }
    | { type: 'move'; initial: VisualPoint; layer: VisualLayer; position: VisualPoint; pointer: number } | null>(null);
  const state = useRef({ scene, mode, demo, closeContour, selected, bpm, duration, suspended });
  state.current = { scene, mode, demo, closeContour, selected, bpm, duration, suspended };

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
    const vid = videoRef.current;
    if (!vid) return;
    vid.loop = scene.backgroundVideoLoop ?? true;
    if (!backgroundVideoUrl) {
      vid.pause();
      vid.removeAttribute('src');
      vid.load();
      return;
    }
    if (vid.src !== backgroundVideoUrl) {
      vid.src = backgroundVideoUrl;
      vid.load();
    }
  }, [backgroundVideoUrl, scene.backgroundVideoLoop]);

  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext('2d', { alpha: true });
    if (!node || !ctx) return;
    const analyser = source.analyser();
    const signal = createVisualSignal(analyser.context.sampleRate);
    const clockStart = performance.now();
    let frame = 0;
    let last = 0;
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

      // Sync background video playback with transport or demo mode
      const vid = videoRef.current;
      let background = vid;
      if (vid && source.timelineVideo && current.scene.backgroundMode === 'timeline') {
        const part = source.timelineVideo(showExample ? time : timelineTime);
        if (!part) {
          vid.pause();
          background = null;
        } else {
          if (vid.src !== part.url) vid.src = part.url;
          vid.loop = false;
          const play = transport.playing || showExample;
          if (!play) vid.pause();
          if (vid.readyState >= 1 && !vid.seeking && Math.abs(vid.currentTime - part.time) > (play ? .09 : .001))
            vid.currentTime = Math.min(part.time, Math.max(0, vid.duration - .001));
          if (play && vid.paused && vid.readyState >= 2 && !vid.ended) {
            vid.playbackRate = part.rate;
            void vid.play().catch(() => undefined);
          }
        }
      } else if (vid && vid.src && (current.scene.backgroundMode === 'video' || current.scene.backgroundMode === 'timeline')) {
        const shouldPlay = transport.playing || showExample;
        if (shouldPlay && vid.paused && vid.readyState >= 2) {
          void vid.play().catch(() => undefined);
        } else if (!shouldPlay && !vid.paused) {
          vid.pause();
        }
        if (transport.playing && vid.duration > 0 && Number.isFinite(vid.duration)) {
          const target = (current.scene.backgroundVideoLoop ?? true)
            ? timelineTime % vid.duration
            : Math.min(vid.duration, timelineTime);
          if (Math.abs(vid.currentTime - target) > 0.35) {
            vid.currentTime = target;
          }
        }
      }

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

      const editing = draft.current;
      const activeScene = editing?.type === 'move' ? { ...current.scene, layers: current.scene.layers.map((layer) =>
        layer.id === editing.layer.id ? { ...layer, ...editing.position } : layer) } : current.scene;
      if (source.trackAnalyser) {
        const inputs = signal.tracks ??= new Map();
        const ids = new Set(showExample ? [] : activeScene.layers.filter(l => l.visible).map(l => l.sourceTrackId));
        for (const id of inputs.keys()) if (!ids.has(id)) inputs.delete(id);
        for (const id of ids) {
          if (!id) continue;
          const sourceNode = source.trackAnalyser(id);
          if (!sourceNode) { inputs.delete(id); continue; }
          const data = inputs.get(id) ?? createVisualSignal(sourceNode.context.sampleRate);
          sourceNode.getFloatFrequencyData(data.spectrum);
          sourceNode.getFloatTimeDomainData(data.waveform);
          inputs.set(id, data);
        }
      }
      renderer.current.draw(
        ctx,
        activeScene,
        signal,
        node.width,
        node.height,
        showExample ? time : timelineTime,
        elapsed,
        { backgroundVideo: background, duration: current.duration },
      );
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
  const isTransparent = scene.backgroundMode === 'transparent';
  return <div ref={area} className="viz-stage">
    <video ref={videoRef} muted playsInline preload="auto" style={{ display: 'none' }} />
    <canvas ref={canvas} aria-label="Предпросмотр визуализации" data-mode={mode}
      className={isTransparent ? 'viz-checker' : undefined}
      width={Math.max(1, Math.round(size.w * density))} height={Math.max(1, Math.round(size.h * density))}
      style={{ width: size.w, height: size.h }}
      onPointerDown={begin} onPointerMove={drag} onPointerUp={(e) => end(e, true)}
      onPointerCancel={(e) => end(e, false)} onLostPointerCapture={(e) => end(e, false)} />
  </div>;
}
