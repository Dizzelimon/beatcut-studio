import { t as translate } from './language';
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { ArrowDown, ArrowUp, AudioLines, Copy, Download, Eye, EyeOff, ImagePlus, Move, Pencil, Play, Plus, Redo2, Square, Trash2, Undo2, Upload } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import {
  newVisualLayer, visualPreset, VISUAL_ASPECTS, VISUAL_IMAGE_BUDGET, VISUAL_MAX_LAYERS, VISUAL_LAYER_NAMES,
  type VisualizerScene, type VisualLayer, type VisualPoint, type VisualType,
} from '@shared/visualizer';
import { VisualizerCanvas, type VisualCanvasMode } from '@viz-ui/VisualizerCanvas';
import { VisualizerInspector } from '@viz-ui/VisualizerInspector';
import { importSvgContours, importVisualizerImage, readVisualizerFile } from '@visualizer/sceneFiles';
import type { MobileSession, SessionSnapshot } from '../core/session';
import type { EditorPreferences } from '../core/editorPreferences';
import { safeName } from '../core/projectArchive';
import { saveFile } from '../core/storage';
import { videoTimeline } from '../core/videoTimeline';
import { createId } from '@shared/defaults';
import { saveVisualVideo } from '../core/visualVideo';
import '@viz-ui/studio.css';
import './visualizer.css';

const DEFAULTS = [
  { id: 'orbit', label: 'Орбита', color: '#8c63ff' }, { id: 'street', label: 'Ночной город', color: '#ff5890' },
  { id: 'aurora', label: 'Сияние', color: '#42dcb4' }, { id: 'signal', label: 'Сигнал', color: '#83aaff' },
  { id: 'empty', label: 'Пустая сцена', color: '#697386' },
] as const;
const NEW_LAYERS = ['bars', 'ring', 'wave', 'pulse', 'particles', 'text'] as const;
type Panel = 'layers' | 'settings' | 'export';

export function MobileVisualizer({ session, state, preferences, disabled }: {
  session: MobileSession; state: SessionSnapshot; preferences: EditorPreferences; disabled: boolean;
}) {
  const { project, mode } = state;
  const defaultScene = useMemo(() => visualPreset('orbit'), [project.id]);
  const scene = project.visualizer ?? defaultScene;
  const [selection, select] = useState<string | null>(scene.layers.at(-1)?.id ?? null);
  const layer = scene.layers.find(({ id }) => id === selection);
  const [tool, setTool] = useState<VisualCanvasMode>('preview');
  const [section, setSection] = useState<Panel>('layers');
  const [demo, setDemo] = useState(false);
  const [closed, setClosed] = useState(true);
  const [redraw, setRedraw] = useState<string | undefined>();
  const [step, setStep] = useState(4);
  const [zoom, setZoom] = useState(1);
  const [importing, setImporting] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const clips = useMemo(() => videoTimeline(project), [project]);
  const videos = useMemo(() => project.assets.filter(a => a.sourceKind === 'video'), [project.assets]);
  const urls = useRef(new Map<string, string>());
  useEffect(() => {
    const cache = urls.current;
    const files = session.bundle().files;
    for (const asset of videos) {
      const bytes = files.get(asset.id);
      if (!bytes) continue;
      const ext = asset.bundledFile?.split('.').pop()?.toLowerCase();
      const type = ext === 'webm' ? 'video/webm' : ext === 'mov' ? 'video/quicktime' : ext === 'mkv' ? 'video/x-matroska' : 'video/mp4';
      cache.set(asset.id, URL.createObjectURL(new Blob([bytes.slice().buffer], { type })));
    }
    return () => { for (const url of cache.values()) URL.revokeObjectURL(url); cache.clear(); };
  }, [session, videos]);
  const [loopOnly, setLoopOnly] = useState(false);
  const [progress, setProgress] = useState<number | undefined>();
  const [notice, notify] = useState('');
  const abort = useRef<AbortController | null>(null);
  const imageFile = useRef<HTMLInputElement>(null);
  const svgFile = useRef<HTMLInputElement>(null);
  const templateFile = useRef<HTMLInputElement>(null);
  const replacedImage = useRef<string | null>(null);
  const alive = useRef(false);
  const pending = useRef(false);
  const source = useMemo(() => ({
    analyser: () => AudioEngine.instance.getVisualizerAnalyser(),
    trackAnalyser: session.trackAnalyser,
    timelineVideo: (time: number) => {
      const part = clips(time);
      const url = part && urls.current.get(part.id);
      if (part && url) return { ...part, url };
    },
    transport: () => {
      const current = session.getSnapshot();
      return { playing: current.mode !== null, previewing: current.previewId !== null, positionBeat: session.getPosition() };
    },
  }), [session, clips]);
  const exporting = progress !== undefined;
  const blocked = disabled || exporting || importing;
  const full = scene.layers.length >= VISUAL_MAX_LAYERS;

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; abort.current?.abort(); };
  }, []);
  useEffect(() => {
    if (selection && !scene.layers.some(({ id }) => id === selection)) select(null);
  }, [scene.layers, selection]);

  const current = () => session.getSnapshot().project.visualizer ?? defaultScene;
  const apply = (value: VisualizerScene, group?: string) => session.setVisualizer(value, group);
  const update = (patch: Partial<VisualizerScene>, group?: string) => apply({ ...current(), ...patch }, group);
  function patchLayer(id: string, patch: Partial<VisualLayer>, group?: string) {
    const latest = current();
    const layers = latest.layers.map((item) => item.id === id ? { ...item, ...patch } : item);
    apply({ ...latest, layers }, group ? id + ':' + group : undefined);
  }
  function hasImageSpace(layers: VisualLayer[]) {
    if (layers.reduce((total, layer) => total + (layer.image?.length ?? 0), 0) <= VISUAL_IMAGE_BUDGET) return true;
    notify('Слишком много изображений. Удали один из слоёв изображения и попробуй снова.');
    return false;
  }
  function add(item: VisualLayer, background = false) {
    const existing = current().layers;
    if (existing.length >= VISUAL_MAX_LAYERS) return;
    const layers = background ? [item, ...existing] : [...existing, item];
    if (!hasImageSpace(layers)) return;
    update({ layers });
    select(item.id);
  }
  function shift(id: string, amount: number) {
    const layers = [...current().layers];
    const index = layers.findIndex((item) => item.id === id);
    const target = index + amount;
    if (index < 0 || target < 0 || target >= layers.length) return;
    [layers[index], layers[target]] = [layers[target], layers[index]];
    update({ layers });
  }
  function commitPath(points: VisualPoint[], ratio: number) {
    if (blocked) return;
    const contour = { closed, points: points.map(({ x, y }) => ({
      x: (x - .5) * Math.max(1, ratio), y: (y - .5) * Math.max(1, 1 / ratio),
    })) };
    if (redraw) patchLayer(redraw, { x: .5, y: .5, scale: 1, rotation: 0, motion: 0, contours: [contour] });
    else add(newVisualLayer('path', { contours: [contour] }));
    setRedraw(undefined);
    setTool('preview');
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>, type: 'photo' | 'svg' | 'viz') {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || pending.current || blocked) return;
    pending.current = true;
    const valid = () => alive.current && project.id === session.getSnapshot().project.id;
    try {
      if (type === 'viz') {
        const loaded = await readVisualizerFile(file);
        if (!valid()) return;
        apply(loaded.scene);
        select(loaded.scene.layers.at(-1)?.id ?? null);
        notify(loaded.converted ? `Avee · слоёв перенесено: ${loaded.converted}, пропущено: ${loaded.skipped}.` : 'Шаблон визуализации открыт.');
      } else if (type === 'photo') {
        const image = await importVisualizerImage(file);
        if (!valid()) return;
        const id = replacedImage.current;
        if (id) {
          const next = current().layers.map((item) => item.id === id ? { ...item, image } : item);
          if (hasImageSpace(next)) update({ layers: next });
        } else add(newVisualLayer('image', { name: file.name.slice(0, 80), image, fit: 'cover', gradient: false, sensitivity: 0, glow: 0 }), true);
      } else {
        const contours = await importSvgContours(file);
        if (valid()) add(newVisualLayer('path', { name: file.name.slice(0, 80), contours }));
      }
    } catch (error) {
      if (valid()) notify(error instanceof Error ? error.message : 'Не удалось открыть файл.');
    } finally {
      pending.current = false;
    }
  }

  async function downloadPreset() {
    try {
      const bytes = new TextEncoder().encode(JSON.stringify({ format: 'beatcut-visualizer', scene }, null, 2));
      notify(await saveFile(safeName(scene.title) + '.viz', 'application/octet-stream', bytes));
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Не удалось сохранить VIZ.');
    }
  }

  async function exportVideo() {
    if (abort.current || blocked) return;
    const active = new AbortController();
    abort.current = active;
    notify('');
    setProgress(0);
    try {
      const done = await saveVisualVideo(project, scene, {
        quality: 720, fps: 30, resolveVideo: id => urls.current.get(id), normalize: preferences.exportNormalize, loop: loopOnly ? state.loop : undefined,
      }, active.signal, setProgress);
      if (done && alive.current) notify('Выбери папку для MP4.');
    } catch (error) {
      if (alive.current) notify(error instanceof Error ? error.message : 'Не удалось экспортировать MP4.');
    } finally {
      abort.current = null;
      if (alive.current) setProgress(undefined);
    }
  }

  return <section className="mobile-viz panel" aria-label={translate("Визуализация звука")}>
    <header className="mobile-viz-title">
      <div><AudioLines size={23} /><span><strong>{translate("Визуализация звука")}</strong><small>{scene.title}</small></span></div>
      <div>
        <button className="icon-button" title={translate("Отменить")} aria-label={translate("Отменить визуализацию")}
          disabled={blocked || !state.canUndo} onClick={() => session.undo()}><Undo2 size={17} /></button>
        <button className="icon-button" title={translate("Повторить")} aria-label={translate("Повторить визуализацию")}
          disabled={blocked || !state.canRedo} onClick={() => session.redo()}><Redo2 size={17} /></button>
      </div>
    </header>
    <div className="mobile-viz-workarea">
      <div className="mobile-viz-preview">
        <div className="mobile-viz-preview-head">
          <div className="viz-aspects" aria-label={translate("Формат кадра")}>{VISUAL_ASPECTS.map((aspect) =>
            <button type="button" key={aspect} aria-pressed={scene.aspect === aspect} disabled={blocked}
              onClick={() => update({ aspect })}>{aspect}</button>)}</div>
          <div>
            <button type="button" className="secondary" aria-pressed={tool === 'move'} disabled={blocked || !layer}
              onClick={() => setTool((current) => current === 'move' ? 'preview' : 'move')}><Move size={16} /><span>{translate("Двигать")}</span></button>
            <button type="button" className="secondary" aria-pressed={tool === 'draw'} disabled={blocked || (full && tool !== 'draw')}
              onClick={() => { setRedraw(undefined); setTool((current) => current === 'draw' ? 'preview' : 'draw'); }}><Pencil size={16} /><span>{translate("Рисовать")}</span></button>
          </div>
        </div>
        <div className="mobile-viz-stage" data-aspect={scene.aspect}>
          <VisualizerCanvas scene={scene} selected={layer} mode={blocked ? 'preview' : tool}
            demo={demo} suspended={exporting} source={source} bpm={project.bpm} closeContour={closed} mobile
            onDraw={commitPath} onMove={(id, x, y) => patchLayer(id, { x, y }, 'position')} />
        </div>
        {tool === 'draw' && <div className="viz-canvas-tip"><span>{translate("Проведи пальцем по кадру.")}</span>
          <label><input type="checkbox" checked={closed} onChange={(event) => setClosed(event.target.checked)} /> {translate("Замкнуть")}</label></div>}
        {tool === 'move' && <div className="viz-canvas-tip">{translate("Потяни выбранный слой по кадру.")}</div>}
        <div className="toolbar mobile-viz-play">
          <button type="button" className="primary" disabled={blocked} onClick={() => void session.togglePlayback('project')
            .catch((error: Error) => notify(error.message))}>
            {mode === 'project' ? <Square size={16} /> : <Play size={16} />} {mode === 'project' ? translate('Стоп') : translate('Слушать проект')}
          </button>
          <button type="button" className="secondary" aria-pressed={demo} disabled={blocked} onClick={() => setDemo(!demo)}>{translate("Демо")}</button>
        </div>
      </div>

      <div className="mobile-viz-information">
        <nav className="mobile-viz-tabs" aria-label={translate("Панели визуализатора")}>
          {([['layers', 'Слои'], ['settings', 'Настройки'], ['export', 'Экспорт']] as const).map(([id, label]) =>
            <button key={id} type="button" className="secondary" aria-pressed={section === id} onClick={() => setSection(id)}>{label}</button>)}
        </nav>
        {section === 'layers' && <div className="mobile-viz-layers">
          <div className="toolbar mobile-viz-files">
            <label className="mobile-viz-add"><Plus size={15} /><select aria-label={translate("Добавить слой")} value="" disabled={blocked || full}
              onChange={(event) => add(newVisualLayer(event.target.value as VisualType))}>
              <option value="" disabled>{translate("Добавить слой")}</option>
              {NEW_LAYERS.map((id) => <option key={id} value={id}>{VISUAL_LAYER_NAMES[id]}</option>)}
            </select></label>
            <button type="button" className="secondary" disabled={blocked || full}
              onClick={() => { replacedImage.current = null; imageFile.current?.click(); }}><ImagePlus size={16} /> {translate("Фото")}</button>
            <button type="button" className="secondary" disabled={blocked || full} onClick={() => svgFile.current?.click()}><Upload size={15} /> SVG</button>
          </div>
          <div className="viz-layer-list" aria-label={translate("Слои визуализации")}>
            {[...scene.layers].reverse().map((item) => <div key={item.id} className={`viz-layer ${item.id === selection ? 'is-active' : ''}`}>
              <button type="button" aria-pressed={item.id === selection} onClick={() => select(item.id)}>
                <i style={{ background: item.color }} /><span><strong>{item.name || VISUAL_LAYER_NAMES[item.type]}</strong>
                  <small>{VISUAL_LAYER_NAMES[item.type]}</small></span>
              </button>
              <button type="button" className="viz-icon" disabled={blocked} aria-label={(item.visible ? 'Скрыть ' : 'Показать ') + item.name}
                onClick={() => patchLayer(item.id, { visible: !item.visible })}>{item.visible ? <Eye size={18} /> : <EyeOff size={18} />}</button>
            </div>)}
            <button type="button" className={`viz-background-layer ${selection === null ? 'is-active' : ''}`} onClick={() => select(null)}>
              <i style={{ background: scene.background }} /> {translate("Фон")}
            </button>
          </div>
          <div className="toolbar mobile-viz-layer-actions">
            <button className="icon-button" aria-label={translate("Слой выше")} disabled={blocked || !layer || scene.layers.at(-1)?.id === layer.id}
              onClick={() => layer && shift(layer.id, 1)}><ArrowUp size={17} /></button>
            <button className="icon-button" aria-label={translate("Слой ниже")} disabled={blocked || !layer || scene.layers[0]?.id === layer.id}
              onClick={() => layer && shift(layer.id, -1)}><ArrowDown size={17} /></button>
            <button className="icon-button" aria-label={translate("Копировать слой")} disabled={blocked || !layer || full}
              onClick={() => layer && add({ ...layer, id: newVisualLayer(layer.type).id, name: layer.name + ' · копия' })}><Copy size={17} /></button>
            <button className="icon-button" aria-label={translate("Удалить слой")} disabled={blocked || !layer}
              onClick={() => { update({ layers: current().layers.filter(({ id }) => id !== layer?.id) }); select(null); }}><Trash2 size={17} /></button>
            <button className="secondary" onClick={() => setSection('settings')}>{translate("Настроить")}</button>
          </div>
          <div className="mobile-viz-presets" aria-label={translate("Готовые сцены")}>
            {DEFAULTS.map((preset) => <button key={preset.id} type="button" disabled={blocked} className="secondary"
              onClick={() => {
                const next = { ...visualPreset(preset.id), aspect: scene.aspect };
                apply(next); select(next.layers.at(-1)?.id ?? null);
              }}><i style={{ backgroundColor: preset.color }} />{preset.label}</button>)}
          </div>
        </div>}
        {section === 'settings' && <fieldset disabled={blocked}>
          <label>{translate('Шаг нарезки')}<select value={step} onChange={e => setStep(+e.target.value)}>
            <option value={0}>{translate('Целиком')}</option>{[1, 2, 4, 8, 16].map(n => <option value={n} key={n}>{n} {translate("дол.")}</option>)}
          </select></label>
          <input type="file" hidden ref={picker} accept="video/*,.webm,.mp4,.mov,.mkv,.m4v" onChange={async e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file || blocked) return;
            setImporting(true);
            try {
              notify(await session.importVideo(file, step, scene));
              select(null);
            } catch (error) { notify(error instanceof Error ? error.message : 'Ошибка импорта видео.'); }
            finally { setImporting(false); }
          }} />
          <button type="button" className="secondary" onClick={() => picker.current?.click()}>{translate('Видео на таймлайн')}</button>
          <p className="muted">{translate('До 48 МБ и 180 с. В местах наложения видна верхняя дорожка. Используй фон с таймлайна.')}</p>
          <details>
            <summary>{translate('Ключевые кадры')} · {(scene.keyframes ?? []).length}</summary>
            <label>{translate("Масштаб ·")} {zoom}×<input type="range" min={.6} max={2} step={.05} value={zoom}
              onChange={e => setZoom(+e.target.value)} /></label>
            <button type="button" className="secondary" disabled={(scene.keyframes?.length ?? 0) >= 4096} onClick={() => {
              const timeSec = Math.round(session.getPosition() * 60000 / project.bpm) / 1000;
              const keys = scene.keyframes ?? [];
              const old = keys.find(k => k.timeSec === timeSec);
              const key = old ? { ...old, zoom } : { id: createId('key'), timeSec, zoom, rotation: 0,
                bloom: scene.fxBloom ?? 0, glitch: scene.fxGlitch ?? 0, shake: scene.fxShake ?? 0 };
              update({ keyframes: [...keys.filter(k => k !== old), key].sort((a, b) => a.timeSec - b.timeSec) });
            }}>{translate('Кадр у курсора')}</button>
            {scene.keyframes?.map(k => <div key={k.id} className="toolbar">
              <button className="secondary" onClick={() => { session.seek(k.timeSec * project.bpm / 60); setZoom(k.zoom); }}>{k.timeSec} {translate("с ·")} {k.zoom}×</button>
              <button className="secondary" onClick={() => update({ keyframes: scene.keyframes?.filter(x => x !== k) })}>{translate("Удалить")}</button>
            </div>)}
          </details>
          <VisualizerInspector tracks={project.tracks} hasTimelineVideo={videos.length > 0} key={selection ?? 'background'} scene={scene} layer={layer} updateScene={update}
            updateLayer={(patch, group) => layer && patchLayer(layer.id, patch, group)}
            replaceImage={() => { replacedImage.current = selection; imageFile.current?.click(); }}
            redraw={() => { if (layer) { setRedraw(layer.id); setTool('draw'); } }}
            closePath={(closed) => layer && patchLayer(layer.id, { contours: layer.contours.map((contour) => ({ ...contour, closed })) })} />
        </fieldset>}
        {section === 'export' && <div className="mobile-viz-export">
          <div className="toolbar">
            <button type="button" className="secondary" disabled={blocked} onClick={() => templateFile.current?.click()}><Upload size={16} /> {translate("Открыть VIZ")}</button>
            <button type="button" className="secondary" disabled={blocked} onClick={() => void downloadPreset()}><Download size={16} /> {translate("Сохранить VIZ")}</button>
          </div>
          <p className="muted">{translate("MP4 · H.264 + AAC · 720p · 30 кадров/с")}</p>
          <label className="check-line"><input type="checkbox" disabled={blocked || !state.loop.enabled} checked={state.loop.enabled && loopOnly}
            onChange={(event) => setLoopOnly(event.target.checked)} /> {translate('Экспортировать только петлю')}</label>
          {!exporting && <button type="button" className="primary" disabled={blocked} onClick={() => void exportVideo()}><Download size={16} /> {translate('Экспорт MP4')}</button>}
        </div>}
      </div>
    </div>
    {exporting && <div className="mobile-viz-progress" role="status">
      <progress max={1} value={progress} aria-label={translate("Прогресс MP4")} />
      <span>{progress === 0 ? translate('Подготовка') : Math.round((progress ?? 0) * 100) + '%'}</span>
      <button type="button" className="secondary" onClick={() => abort.current?.abort()}>{translate("Отменить")}</button>
    </div>}
    {notice && <p className="muted mobile-viz-notice" role="status">{notice}</p>}
    <input ref={imageFile} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(event) => void importFile(event, 'photo')} />
    <input ref={svgFile} type="file" hidden accept=".svg,image/svg+xml" onChange={(event) => void importFile(event, 'svg')} />
    <input ref={templateFile} type="file" hidden accept=".viz,.zip,.json" onChange={(event) => void importFile(event, 'viz')} />
  </section>;
}
