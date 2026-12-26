import { attachLiveVisualizer } from '../../services/nativeTransport';
import './studio.css';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  ArrowDown, ArrowUp, AudioLines, Copy, Download, Eye, EyeOff, Film, ImagePlus, Layers3, Move, Pencil,
  Play, Plus, Redo2, Sparkles, Square, Trash2, Undo2, Upload, X,
} from 'lucide-react';
import {
  newVisualLayer, visualPreset, VISUAL_ASPECTS, VISUAL_IMAGE_BUDGET, VISUAL_LAYER_NAMES, VISUAL_MAX_LAYERS,
  VISUAL_PRESET_LIST, type VisualAspect, type VisualizerScene, type VisualLayer, type VisualPoint, type VisualType,
} from '@shared/visualizer';
import { AudioEngine } from '@audio/AudioEngine';
import { useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { toast } from '@store/useUIStore';
import { getScheduler, transportPause, transportPlay, transportStop } from '../../services/audioRuntime';
import { exportVisualizerVideo, type VisualizerExportProgress } from '../../visualizer/exportVideo';
import { downloadVisualizerFile, importSvgContours, importVisualizerImage, readVisualizerFile } from '../../visualizer/sceneFiles';
import { VisualizerCanvas, type VisualCanvasMode } from './VisualizerCanvas';
import { VisualizerInspector } from './VisualizerInspector';

const visualSource = {
  trackAnalyser: (id: string) => getScheduler().trackAnalyser(id),
  analyser: () => AudioEngine.instance.getVisualizerAnalyser(),
  transport: () => {
    const { status, positionBeat } = useTransportStore.getState();
    return { playing: status === 'playing', previewing: AudioEngine.instance.isPreviewing, positionBeat };
  },
};

const ADDABLE: readonly VisualType[] = [
  'bars', 'ring', 'spectrumLine', 'wave', 'pulse', 'shockwave',
  'radialWave', 'particles', 'starfield', 'embers', 'orb', 'rays', 'tunnel', 'text', 'progressBar',
];

const COLORWAYS = [
  { name: 'Ирис', first: '#8C63FF', last: '#40EBD8' },
  { name: 'Жар', first: '#FF3F76', last: '#FFB740' },
  { name: 'Лёд', first: '#22CBFF', last: '#F1FBFF' },
  { name: 'Фонк', first: '#FF1744', last: '#D500F9' },
  { name: 'Неон', first: '#00FF88', last: '#00B0FF' },
  { name: 'Лайм', first: '#7CFC6A', last: '#F7EC70' },
  { name: 'Закат', first: '#FF9A8B', last: '#FF6A88' },
  { name: 'Кибер', first: '#FF00CC', last: '#3333FF' },
];

export default function VisualizerStudio({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const project = useProjectStore((state) => state.project);
  const session = useProjectStore((state) => state.session);
  const canUndo = useProjectStore((state) => state.canUndo);
  const canRedo = useProjectStore((state) => state.canRedo);
  useEffect(attachLiveVisualizer, []);
  const live = useTransportStore((state) => state.status === 'playing');
  const hasLoop = useTransportStore((state) => state.loop.enabled && state.loop.endBeat > state.loop.startBeat);
  const fallback = useMemo(() => visualPreset('orbit'), [session]);
  const scene = project.visualizer ?? fallback;
  const [selectedId, select] = useState<string | null>(() => scene.layers.at(-1)?.id ?? null);
  const [mode, setMode] = useState<VisualCanvasMode>('preview');
  const [demo, setDemo] = useState(false);
  const [closedContour, setClosedContour] = useState(true);
  const [redrawId, setRedrawId] = useState<string | null>(null);
  const [quality, setQuality] = useState<720 | 1080>(1080);
  const [fps, setFps] = useState<24 | 30 | 60>(30);
  const [loopOnly, setLoopOnly] = useState(false);
  const [useGpu, setUseGpu] = useState(true);
  const [progress, setProgress] = useState<VisualizerExportProgress | null>(null);
  const [notice, setNotice] = useState('');
  const [dragLayerId, setDragLayerId] = useState<string | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const svgInput = useRef<HTMLInputElement>(null);
  const vizInput = useRef<HTMLInputElement>(null);
  const replaceImageId = useRef<string | null>(null);
  const exportTask = useRef<AbortController | null>(null);
  const isActive = useRef(false);

  const timelineVideoAsset = useMemo(() => {
    const assetsById = new Map(project.assets.map((a) => [a.id, a]));
    for (let t = project.tracks.length - 1; t >= 0; t--) {
      const track = project.tracks[t];
      if (track.muted) continue;
      for (const clip of track.clips) {
        if (clip.video?.enabled === false) continue;
        const asset = assetsById.get(clip.assetId);
        if (asset?.sourceKind === 'video' && asset.originalPath) return asset;
      }
    }
    return null;
  }, [project.assets, project.tracks]);

  const projectDurationSec = useMemo(() => {
    const endBeat = project.tracks.reduce(
      (max, tr) => tr.clips.reduce((m, c) => Math.max(m, c.startBeat + c.durationBeats), max),
      0,
    );
    return endBeat > 0 ? (endBeat * 60) / project.bpm : 180;
  }, [project.tracks, project.bpm]);

  const backgroundVideoUrl = useMemo(() => {
    const bgMode = scene.backgroundMode ?? 'color';
    if (bgMode === 'video' && scene.backgroundVideoPath) {
      return window.bcut.getMediaUrl(scene.backgroundVideoPath);
    }
    if (bgMode === 'timeline' && timelineVideoAsset?.originalPath) {
      return window.bcut.getMediaUrl(timelineVideoAsset.originalPath);
    }
    return undefined;
  }, [scene.backgroundMode, scene.backgroundVideoPath, timelineVideoAsset]);

  useEffect(() => {
    isActive.current = true;
    const modal = dialog.current;
    if (modal && !modal.open) modal.showModal();
    return () => {
      isActive.current = false;
      exportTask.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (selectedId !== null && !scene.layers.some((layer) => layer.id === selectedId)) select(scene.layers.at(-1)?.id ?? null);
  }, [scene.layers, selectedId]);

  const selected = scene.layers.find((layer) => layer.id === selectedId);
  const count = scene.layers.length;
  const reachedLimit = count >= VISUAL_MAX_LAYERS;

  function currentScene() { return useProjectStore.getState().project.visualizer ?? fallback; }
  function apply(next: VisualizerScene, group?: string) { useProjectStore.getState().setVisualizer(next, group); }
  function updateScene(fields: Partial<VisualizerScene>, group?: string) { apply({ ...currentScene(), ...fields }, group); }

  function changeLayer(id: string, fields: Partial<VisualLayer>, group?: string) {
    const current = currentScene();
    if (!current.layers.some((layer) => layer.id === id)) return;
    apply({ ...current, layers: current.layers.map((layer) => layer.id === id ? { ...layer, ...fields } : layer) },
      group ? `${id}-${group}` : undefined);
  }

  function canLoadLayer(next: VisualLayer, layers: VisualLayer[]) {
    if (layers.reduce((total, layer) => total + (layer.image?.length ?? 0), next.image?.length ?? 0) > VISUAL_IMAGE_BUDGET) {
      setNotice('Слои изображений занимают слишком много места. Уменьши изображение или удали лишний слой.');
      return false;
    }
    return true;
  }

  function addLayer(layer: VisualLayer, bottom = false) {
    const current = currentScene();
    if (current.layers.length >= VISUAL_MAX_LAYERS || !canLoadLayer(layer, current.layers)) return;
    updateScene({ layers: bottom ? [layer, ...current.layers] : [...current.layers, layer] });
    select(layer.id);
  }

  function moveLayer(id: string, distance: number) {
    const layers = [...currentScene().layers];
    const index = layers.findIndex((layer) => layer.id === id);
    const target = index + distance;
    if (index < 0 || target < 0 || target >= layers.length) return;
    [layers[index], layers[target]] = [layers[target], layers[index]];
    updateScene({ layers });
  }

  function reorderLayer(fromId: string, toId: string) {
    if (fromId === toId) return;
    const layers = [...currentScene().layers];
    const fromIdx = layers.findIndex((l) => l.id === fromId);
    const toIdx = layers.findIndex((l) => l.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = layers.splice(fromIdx, 1);
    layers.splice(toIdx, 0, moved);
    updateScene({ layers });
  }

  function deleteSelected() {
    const layers = currentScene().layers.filter(({ id }) => id !== selectedId);
    updateScene({ layers });
    select(layers.at(-1)?.id ?? null);
  }

  function startDraw(replace = false) {
    if (!replace && reachedLimit) return;
    setRedrawId(replace ? selectedId : null);
    setMode('draw');
  }

  function commitDraw(points: VisualPoint[], aspect: number) {
    const contour = {
      closed: closedContour,
      points: points.map(({ x, y }) => ({ x: (x - .5) * Math.max(1, aspect), y: (y - .5) * Math.max(1, 1 / aspect) })),
    };
    if (redrawId) changeLayer(redrawId, { x: .5, y: .5, scale: 1, rotation: 0, motion: 0, contours: [contour] });
    else addLayer(newVisualLayer('path', { contours: [contour] }));
    setRedrawId(null);
    setMode('preview');
  }

  async function pickBackgroundVideo() {
    try {
      const picked = await window.bcut.pickMediaFiles(false);
      if (!picked.ok || !picked.data.length) return;
      const filePath = picked.data[0];
      if (!/\.(mp4|mov|webm|mkv|avi|m4v)$/i.test(filePath)) {
        setNotice('Выбери видеофайл формата MP4, MOV, WebM, MKV или AVI.');
        return;
      }
      const name = filePath.replace(/^.*[/\\]/, '');
      updateScene({
        backgroundMode: 'video',
        backgroundVideoPath: filePath,
        backgroundVideoName: name,
        backgroundVideoFit: currentScene().backgroundVideoFit ?? 'cover',
        backgroundVideoDim: currentScene().backgroundVideoDim ?? 0.2,
        backgroundVideoLoop: currentScene().backgroundVideoLoop ?? true,
      });
      select(null);
      setNotice(`Видеофон подключён: ${name}`);
    } catch {
      setNotice('Не удалось выбрать видеофайл.');
    }
  }

  function handleKeys(event: KeyboardEvent<HTMLDialogElement>) {
    const ctrl = event.ctrlKey || event.metaKey;
    if (event.key === 'Escape' && mode !== 'preview') {
      event.preventDefault();
      setMode('preview');
      return;
    }
    if (event.target instanceof HTMLElement && event.target.closest('input,textarea,select')) return;
    const key = event.key.toLowerCase();
    if (ctrl && (key === 'z' || key === 'y')) {
      event.preventDefault();
      const store = useProjectStore.getState();
      if (key === 'y' || event.shiftKey) store.redo();
      else store.undo();
    } else if (event.key === 'Delete' && selected) {
      event.preventDefault();
      deleteSelected();
    }
  }

  async function readFile(event: ChangeEvent<HTMLInputElement>, kind: 'image' | 'svg' | 'viz') {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    const recent = () => isActive.current && useProjectStore.getState().session === session;
    try {
      if (kind === 'viz') {
        const loaded = await readVisualizerFile(file);
        if (!recent()) return;
        apply(loaded.scene);
        select(loaded.scene.layers.at(-1)?.id ?? null);
        setNotice(loaded.converted ? `Из Avee перенесено слоёв: ${loaded.converted}. Пропущено: ${loaded.skipped}.` : 'Шаблон BeatCut открыт.');
      } else if (kind === 'svg') {
        const contours = await importSvgContours(file);
        if (!recent()) return;
        addLayer(newVisualLayer('path', { name: file.name.slice(0, 80), contours }));
      } else {
        const replace = replaceImageId.current;
        const image = await importVisualizerImage(file);
        if (!recent()) return;
        const current = currentScene();
        if (replace && current.layers.some(({ id }) => id === replace)) {
          const layer = current.layers.find(({ id }) => id === replace)!;
          if (canLoadLayer({ ...layer, image }, current.layers.filter(({ id }) => id !== replace))) changeLayer(replace, { image });
        } else addLayer(newVisualLayer('image', {
          name: file.name.slice(0, 80), image, fit: 'cover', glow: 0, sensitivity: 0, gradient: false,
        }), true);
      }
    } catch (error) {
      if (recent()) setNotice(error instanceof Error ? error.message : 'Не удалось открыть файл.');
    }
  }

  async function exportVideo() {
    if (exportTask.current) return;
    const controller = new AbortController();
    exportTask.current = controller;
    setNotice('');
    setProgress({ ratio: 0, fps: 0, etaSeconds: 0, frame: 0, totalFrames: 0 });
    try {
      const file = await exportVisualizerVideo(project, scene, { quality, fps, loopOnly: hasLoop && loopOnly, useGpu }, controller.signal, setProgress);
      if (file) {
        setNotice('Сохранено · ' + file.replace(/^.*[/\\]/, ''));
        toast.success('Визуализация MP4 сохранена.');
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Не удалось собрать визуализацию.');
    } finally {
      exportTask.current = null;
      setProgress(null);
    }
  }

  const exportActive = progress !== null;
  const keyframes = scene.keyframes ?? [];
  const addKeyframeAtPlayhead = (): void => {
    const posBeat = useTransportStore.getState().positionBeat;
    const timeSec = Math.round(((posBeat * 60) / Math.max(40, project.bpm)) * 10) / 10;
    const existing = keyframes.filter((k) => Math.abs(k.timeSec - timeSec) > 0.2);
    const next = [
      ...existing,
      {
        id: `kf_${Date.now().toString(36)}`,
        timeSec,
        zoom: 1.18,
        rotation: (existing.length % 2 === 0 ? 1 : -1) * 4,
        bloom: 0.65,
        glitch: 0.45,
        shake: 0.35,
        easing: 'easeInOut' as const,
      },
    ].sort((a, b) => a.timeSec - b.timeSec);
    apply({ ...scene, webglFx: true, keyframes: next }, 'keyframes');
    setNotice(`Ключевой кадр добавлен на ${timeSec.toFixed(1)}с (WebGL2 Zoom/Bloom/Glitch)`);
  };
  const isVideoOverlay = scene.backgroundMode === 'video' || scene.backgroundMode === 'timeline';

  return <dialog ref={dialog} aria-labelledby="visualizer-title" className="viz-dialog"
    onKeyDown={handleKeys} onClose={close} onCancel={(event) => {
      if (exportActive) event.preventDefault();
    }}>
    <div className="viz-root">
      <header className="viz-header">
        <div className="viz-heading">
          <div className="viz-brand"><AudioLines size={21} /></div>
          <div><h2 id="visualizer-title">Визуализация звука Pro</h2><p>{scene.title}</p></div>
        </div>
        <div className="viz-header-actions">
          <button type="button" className="viz-icon" title="Отменить" aria-label="Отменить" disabled={!canUndo}
            onClick={() => useProjectStore.getState().undo()}><Undo2 size={15} /></button>
          <button type="button" className="viz-icon" title="Повторить" aria-label="Повторить" disabled={!canRedo}
            onClick={() => useProjectStore.getState().redo()}><Redo2 size={15} /></button>
          <button type="button" className="viz-button" aria-pressed={scene.webglFx !== false}
            title="Аппаратные GLSL-шейдеры WebGL2 (Bloom, Glitch, 3D Zoom/Tilt)"
            onClick={() => apply({ ...scene, webglFx: scene.webglFx === false }, 'webglFx')}>
            <Sparkles size={14} /> {scene.webglFx === false ? '2D' : 'WebGL2 GPU'}
          </button>
          <button type="button" className="viz-button"
            title="Поставить ключевой кадр (Keyframe) камеры и эффектов на текущем времени"
            onClick={addKeyframeAtPlayhead}>
            <Plus size={14} /> Keyframe ({keyframes.length})
          </button>
          {keyframes.length > 0 && (
            <button type="button" className="viz-button" title="Очистить все ключевые кадры"
              onClick={() => apply({ ...scene, keyframes: [] }, 'keyframes')}>
              Сброс KF
            </button>
          )}
          <button type="button" className="viz-button" aria-pressed={isVideoOverlay}
            onClick={() => void pickBackgroundVideo()}><Film size={14} /> Поверх видео</button>
          <button type="button" className="viz-button" onClick={() => vizInput.current?.click()}><Upload size={14} /> Открыть VIZ</button>
          <button type="button" className="viz-button" onClick={() => downloadVisualizerFile(scene)}><Download size={14} /> Сохранить VIZ</button>
          <button type="button" className="viz-icon viz-close" aria-label="Закрыть визуализатор" title="Закрыть"
            onClick={close} disabled={exportActive}><X size={17} /></button>
        </div>
        <input ref={vizInput} type="file" hidden accept=".viz,.json,.zip" onChange={(event) => void readFile(event, 'viz')} />
        <input ref={svgInput} type="file" hidden accept=".svg,image/svg+xml" onChange={(event) => void readFile(event, 'svg')} />
        <input ref={imageInput} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(event) => void readFile(event, 'image')} />
      </header>
      <div className="viz-workarea">
        <aside className="viz-layers" aria-label="Слои визуализации">
          <header className="viz-column-title"><Layers3 size={15} /> Слои <span>{count}/{VISUAL_MAX_LAYERS}</span></header>
          <div className="viz-add-layer">
            <label className="viz-select-add"><Plus size={14} />
              <select aria-label="Добавить слой" disabled={reachedLimit} value="" onChange={(event) => {
                addLayer(newVisualLayer(event.target.value as VisualType));
              }}>
                <option value="" disabled>Добавить слой</option>
                {ADDABLE.map((value) => <option key={value} value={value}>{VISUAL_LAYER_NAMES[value]}</option>)}
              </select>
            </label>
            <button type="button" className="viz-button" disabled={reachedLimit}
              onClick={() => { replaceImageId.current = null; imageInput.current?.click(); }}><ImagePlus size={14} /> Фото</button>
            <button type="button" className="viz-button" disabled={reachedLimit} onClick={() => svgInput.current?.click()}><Upload size={14} /> SVG</button>
          </div>
          <div className="viz-layer-list">
            {[...scene.layers].reverse().map((layer) => <div key={layer.id} draggable
              onDragStart={() => setDragLayerId(layer.id)}
              onDragOver={(e) => { if (dragLayerId && dragLayerId !== layer.id) e.preventDefault(); }}
              onDrop={(e) => { e.preventDefault(); if (dragLayerId) reorderLayer(dragLayerId, layer.id); setDragLayerId(null); }}
              onDragEnd={() => setDragLayerId(null)}
              className={`viz-layer ${layer.id === selectedId ? 'is-active' : ''}`}>
              <button type="button" aria-pressed={layer.id === selectedId} title={layer.name} onClick={() => select(layer.id)}>
                <i style={{ background: layer.type === 'image' ? '#87A1C4' : layer.color }} />
                <span><strong>{layer.name || VISUAL_LAYER_NAMES[layer.type]}</strong><small>{VISUAL_LAYER_NAMES[layer.type]}</small></span>
              </button>
              <button type="button" className="viz-icon" title={layer.visible ? 'Скрыть слой' : 'Показать слой'}
                aria-label={(layer.visible ? 'Скрыть ' : 'Показать ') + layer.name} onClick={() => changeLayer(layer.id, { visible: !layer.visible })}>
                {layer.visible ? <Eye size={14} /> : <EyeOff size={14} />}
              </button>
            </div>)}
            <button type="button" className={`viz-background-layer ${selectedId === null ? 'is-active' : ''}`} onClick={() => select(null)}>
              <i style={{ background: isVideoOverlay ? 'linear-gradient(135deg,#38BDF8,#F472B6)' : scene.background }} />
              <span>Фон, видео и эффекты</span>
            </button>
          </div>
          <div className="viz-layer-commands">
            <button type="button" className="viz-icon" aria-label="Выше на слой" title="Выше на слой" disabled={!selected || scene.layers.at(-1)?.id === selected.id}
              onClick={() => selected && moveLayer(selected.id, 1)}><ArrowUp size={15} /></button>
            <button type="button" className="viz-icon" aria-label="Ниже на слой" title="Ниже на слой" disabled={!selected || scene.layers[0]?.id === selected.id}
              onClick={() => selected && moveLayer(selected.id, -1)}><ArrowDown size={15} /></button>
            <button type="button" className="viz-icon" aria-label="Дублировать слой" title="Дублировать слой" disabled={!selected || reachedLimit}
              onClick={() => selected && addLayer({ ...selected, id: newVisualLayer(selected.type).id, name: selected.name + ' · копия' })}><Copy size={15} /></button>
            <button type="button" className="viz-icon viz-delete" aria-label="Удалить слой" title="Удалить слой" disabled={!selected}
              onClick={deleteSelected}><Trash2 size={15} /></button>
          </div>
        </aside>
        <section className="viz-center">
          <div className="viz-preview-bar">
            <div className="viz-aspects" aria-label="Формат кадра">{VISUAL_ASPECTS.map((aspect) =>
              <button key={aspect} type="button" aria-pressed={aspect === scene.aspect}
                onClick={() => updateScene({ aspect: aspect as VisualAspect })}>{aspect}</button>)}</div>
            <div className="viz-preview-tools">
              <button type="button" className="viz-button" aria-pressed={selectedId === null}
                onClick={() => select(null)}><Sparkles size={14} /> Эффекты / Видео</button>
              <button type="button" className="viz-button" aria-pressed={mode === 'move'}
                disabled={!selected} onClick={() => setMode(mode === 'move' ? 'preview' : 'move')}><Move size={14} /> Переместить</button>
              <button type="button" className="viz-button" aria-pressed={mode === 'draw'}
                disabled={reachedLimit && mode !== 'draw'} onClick={() => mode === 'draw' ? setMode('preview') : startDraw()}><Pencil size={14} /> Контур</button>
            </div>
          </div>
          <VisualizerCanvas
            scene={scene}
            selected={selected}
            bpm={project.bpm}
            duration={projectDurationSec}
            backgroundVideoUrl={backgroundVideoUrl}
            mode={mode}
            demo={demo}
            closeContour={closedContour}
            suspended={exportActive}
            source={visualSource}
            onDraw={commitDraw}
            onMove={(id, x, y) => changeLayer(id, { x, y }, 'position')}
          />
          {mode === 'draw' && <div className="viz-canvas-tip">
            <span>Зажми кнопку мыши и проведи по кадру.</span>
            <label><input type="checkbox" checked={closedContour} className="accent-accent"
              onChange={(event) => setClosedContour(event.target.checked)} /> Замкнуть</label>
          </div>}
          {mode === 'move' && <div className="viz-canvas-tip">Потяни по кадру, чтобы переместить выбранный слой.</div>}
          <div className="viz-transport">
            <button type="button" className="viz-button viz-accent" onClick={() => live ? transportPause() : void transportPlay()}>
              {live ? <Square size={14} /> : <Play size={14} />} {live ? 'Пауза' : 'Слушать проект'}
            </button>
            {live && <button type="button" className="viz-button" onClick={() => transportStop()}>Стоп</button>}
            <button type="button" className="viz-button" aria-pressed={demo} onClick={() => setDemo(!demo)}>Демо-реакция</button>
          </div>
          <div className="viz-presets" aria-label="Готовые сцены">
            {VISUAL_PRESET_LIST.map((value) => <button key={value.id} type="button" className="viz-preset"
              onClick={() => {
                const current = currentScene();
                const preset = {
                  ...visualPreset(value.id),
                  aspect: current.aspect,
                  // Preserve picked video if user already chose one and switches presets (except empty)
                  ...(value.id !== 'empty' && current.backgroundMode === 'video' && current.backgroundVideoPath ? {
                    backgroundMode: 'video' as const,
                    backgroundVideoPath: current.backgroundVideoPath,
                    backgroundVideoName: current.backgroundVideoName,
                    backgroundVideoFit: current.backgroundVideoFit,
                    backgroundVideoDim: current.backgroundVideoDim,
                    backgroundVideoBlur: current.backgroundVideoBlur,
                    backgroundVideoLoop: current.backgroundVideoLoop,
                  } : {}),
                };
                apply(preset);
                select(preset.layers.at(-1)?.id ?? null);
              }}>
              <i style={{ background: `linear-gradient(135deg, ${value.a}, ${value.b})` }} />
              <span>{value.label}</span>
            </button>)}
          </div>
        </section>
        <div className="viz-inspector-shell">
          <VisualizerInspector tracks={project.tracks}
            key={selected?.id ?? 'background'}
            scene={scene}
            layer={selected}
            hasTimelineVideo={Boolean(timelineVideoAsset)}
            updateScene={updateScene}
            updateLayer={(fields, group) => selected && changeLayer(selected.id, fields, group)}
            replaceImage={() => { replaceImageId.current = selectedId; imageInput.current?.click(); }}
            pickBackgroundVideo={() => void pickBackgroundVideo()}
            redraw={() => startDraw(true)}
            closePath={(closed) => selected && changeLayer(selected.id, { contours: selected.contours.map((path) => ({ ...path, closed })) })}
          />
          {selected && selected.type !== 'image' && <div className="viz-swatches" aria-label="Палитры слоя">
            {COLORWAYS.map(({ name, first, last }) => <button key={name} type="button" title={name} aria-label={'Палитра «' + name + '»'}
              style={{ background: `linear-gradient(135deg, ${first}, ${last})` }}
              onClick={() => changeLayer(selected.id, { color: first, colorEnd: last, gradient: true, rainbow: false })} />)}
          </div>}
        </div>
      </div>
      <footer className="viz-footer">
        <div className="viz-export-status" aria-live="polite">{exportActive && progress
          ? <>
            <progress max={1} value={progress.ratio} aria-label="Прогресс экспорта" />
            <span>
              {progress.ratio === 0
                ? 'Подготовка звука и GPU…'
                : `${Math.round(progress.ratio * 100)}% · ${Math.round(progress.fps)} к/с · ~${Math.floor(progress.etaSeconds / 60)}:${String(Math.ceil(progress.etaSeconds % 60)).padStart(2, '0')}`}
            </span>
          </>
          : notice && <span title={notice}>{notice}</span>}</div>
        <div className="viz-export-settings">
          <label title="Аппаратное кодирование NVIDIA NVENC / AMD AMF / Intel QSV с автооткатом на CPU">
            <input type="checkbox" className="accent-accent" checked={useGpu}
              disabled={exportActive} onChange={(event) => setUseGpu(event.target.checked)} /> GPU
          </label>
          <label><input type="checkbox" className="accent-accent" checked={hasLoop && loopOnly}
            disabled={!hasLoop || exportActive} onChange={(event) => setLoopOnly(event.target.checked)} /> Только петля</label>
          <select aria-label="Разрешение видео" value={quality} disabled={exportActive}
            onChange={(event) => setQuality(Number(event.target.value) as 720 | 1080)}>
            <option value={720}>720p</option><option value={1080}>1080p</option>
          </select>
          <select aria-label="Частота кадров" value={fps} disabled={exportActive}
            onChange={(event) => setFps(Number(event.target.value) as 24 | 30 | 60)}>
            <option value={24}>24 кадр/с</option><option value={30}>30 кадр/с</option><option value={60}>60 кадр/с</option>
          </select>
          {exportActive ? <button type="button" className="viz-button" onClick={() => exportTask.current?.abort()}>Отменить экспорт</button>
            : <button type="button" className="viz-button viz-accent" onClick={() => void exportVideo()}><Download size={15} /> Экспорт MP4</button>}
        </div>
      </footer>
    </div>
  </dialog>;
}
