import { MixTools } from './MixTools';
import { t } from './language';
import { WaveformCanvas } from '@wave-ui';
import { memo, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { AudioEngine } from '@audio/AudioEngine';
import { EFFECT_PRESETS } from '@audio/dsp/EffectPresets';
import { detectBpmFromBuffer } from '@audio/dsp/AudioAnalyzer';
import type { StemMode } from '@audio/dsp/SmartStudioTools';
import { EQ_PRESETS } from '@audio/dsp/ParametricEq';
import { clamp, DEFAULT_TRACK_COMPRESSOR, DEFAULT_TRACK_EQ, TRACK_TYPE_META } from '@shared/defaults';
import type { AudioClip, MediaAsset, Track, TrackBusGroup, TrackType } from '@shared/types/project';
import { gridSize, MAX_TIMELINE_ZOOM, type EditorPreferences } from '../core/editorPreferences';
import { endBeat, findClip, resizeClip, type ClipGesture } from '../core/projectEdits';
import type { MobileSession, SessionSnapshot } from '../core/session';
import { Enjoykin } from './Enjoykin';

export type Operation = (action: () => Promise<string | void>) => Promise<void>;

interface DragControls {
  begin: (event: PointerEvent<HTMLButtonElement>, clip: AudioClip, kind: ClipGesture) => void;
  move: (event: PointerEvent<HTMLButtonElement>) => void;
  end: (event: PointerEvent<HTMLButtonElement>, commit: boolean) => void;
}

const ClipTile = memo(function ClipTile({ clip, asset, zoom, bpm, view, selected, onSelect, onLongPress, controls }: {
  clip: AudioClip; asset?: MediaAsset; zoom: number; bpm: number; selected: boolean; view: { left: number; right: number };
  onSelect: (id: string) => void; onLongPress?: (id: string) => void; controls?: DragControls;
}) {
  const timerRef = useRef<number | null>(null);
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const longFiredRef = useRef(false);

  const clearHold = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    originRef.current = null;
  };

  useEffect(() => clearHold, []);

  const left = clip.startBeat * zoom;
  const width = Math.max(selected ? 48 : 17, clip.durationBeats * zoom);
  const offset = Math.max(0, Math.floor(view.left - left));
  const segment = Math.min(width - offset, Math.ceil(view.right - left - offset));
  return <div className="clip-tile-frame" data-clip={clip.id} data-selected={selected ? 'true' : undefined}
    style={{ left, width }}>
    <button className="clip-tile" type="button" aria-label={clip.name} aria-pressed={selected}
      onClick={() => {
        if (longFiredRef.current) {
          longFiredRef.current = false;
          return;
        }
        onSelect(clip.id);
      }}
      onPointerDown={(event) => {
        longFiredRef.current = false;
        originRef.current = { x: event.clientX, y: event.clientY };
        clearHold();
        originRef.current = { x: event.clientX, y: event.clientY };
        if (onLongPress && event.isPrimary && event.button === 0) {
          timerRef.current = window.setTimeout(() => {
            timerRef.current = null;
            longFiredRef.current = true;
            controls?.end(event, false);
            try { navigator.vibrate?.(12); } catch { /* ignore */ }
            onLongPress(clip.id);
          }, 380);
        }
        controls?.begin(event, clip, 'move');
      }}
      onPointerMove={(event) => {
        if (originRef.current && Math.hypot(event.clientX - originRef.current.x, event.clientY - originRef.current.y) >= 6) {
          clearHold();
        }
        controls?.move(event);
      }}
      onPointerUp={(event) => {
        clearHold();
        controls?.end(event, true);
      }}
      onPointerCancel={(event) => {
        clearHold();
        controls?.end(event, false);
      }}>
      <span>{clip.name}</span>
      <div className="clip-wave" aria-hidden="true">{segment > 0 && <WaveformCanvas asset={asset} clip={clip} bpm={bpm}
        color="#ede3ff" clipWidth={width} offset={offset} width={segment} height={16} />}</div>
    </button>
    {controls && (['trimLeft', 'trimRight'] as const).map((kind) =>
      <button type="button" className={`clip-edge ${kind}`} key={kind}
        aria-label={kind === 'trimLeft' ? t('Перетащить левый край клипа') : t('Перетащить правый край клипа')}
        onPointerDown={(event) => { clearHold(); controls.begin(event, clip, kind); }} onPointerMove={controls.move}
        onPointerUp={(event) => controls.end(event, true)} onPointerCancel={(event) => controls.end(event, false)}>⋮</button>)}
  </div>;
});

function TimelinePlayhead({ session, playing, cursor, zoom }: {
  session: MobileSession; playing: boolean; cursor: number; zoom: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      if (ref.current) ref.current.style.transform = `translateX(${(playing ? session.getPosition() : cursor) * zoom}px)`;
      if (playing) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [session, playing, cursor, zoom]);
  return <div aria-hidden="true" className="playhead" ref={ref} />;
}

export function NumberField({ label, value, min, max, step = 0.25, onValue }: {
  label: string; value: number; min: number; max: number; step?: number; onValue: (value: number) => void;
}) {
  return <label>{label}<input type="number" min={min} max={max} step={step} defaultValue={Number(value.toFixed(3))} key={value}
    onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
    onBlur={(event) => {
      const input = event.currentTarget;
      const next = input.valueAsNumber;
      input.value = Number(value.toFixed(3)).toString();
      if (Number.isFinite(next) && next !== value) onValue(clamp(next, min, max));
    }} /></label>;
}

export function Slider({ label, value, min = 0, max = 1, step = 0.01, onValue }: {
  label: string; value: number; min?: number; max?: number; step?: number; onValue: (value: number) => void;
}) {
  return <label>{label}<input type="range" value={value} min={min} max={max} step={step}
    onChange={(event) => onValue(event.currentTarget.valueAsNumber)} /></label>;
}

export function TimelineEditor({ session, state, disabled, run, selected, setSelected, preferences, onPreferences, onInstrument, onBeatPattern }: {
  session: MobileSession; state: SessionSnapshot; disabled: boolean; run: Operation;
  selected: string; setSelected: (id: string) => void; preferences: EditorPreferences;
  onPreferences: (patch: Partial<EditorPreferences>) => void; onInstrument: (id: string) => void;
  onBeatPattern?: (clipId: string) => void;
}) {
  const { project, cursor, loop, mode } = state;
  const { zoom } = preferences;
  const [addType, setAddType] = useState<TrackType>('melody');
  const [multiMode, setMultiMode] = useState(false);
  const [multiIds, setMultiIds] = useState<string[]>([]);
  const drag = useRef<{ pointerId: number; x: number; clip: AudioClip; tile: HTMLDivElement; kind: ClipGesture } | null>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  const scroll = useRef<HTMLDivElement>(null);
  const inspector = useRef<HTMLElement>(null);
  useEffect(() => {
    const panel = inspector.current;
    if (!panel) return;
    // The inspector scrolls independently only while it is beside the timeline.
    let top = 0;
    panel.scrollTop = 0;
    const remember = () => {
      if (panel.scrollHeight > panel.clientHeight) top = panel.scrollTop;
    };
    const observer = new ResizeObserver(() => {
      if (panel.scrollHeight > panel.clientHeight) panel.scrollTop = top;
    });
    observer.observe(panel);
    panel.addEventListener('scroll', remember, { passive: true });
    return () => { observer.disconnect(); panel.removeEventListener('scroll', remember); };
  }, [selected, project.id]);
  const [view, setView] = useState({ left: 0, right: 512 });
  useEffect(() => {
    const container = scroll.current;
    if (!container) return;
    // A wider viewport can clamp scrollLeft to zero. Keep the requested position
    // until the user actually pans, so returning to portrait restores the same bar.
    let requested = container.scrollLeft;
    const measure = () => {
      const left = Math.max(0, Math.floor(container.scrollLeft / 256) * 256 - 256);
      const right = Math.ceil((container.scrollLeft + container.clientWidth) / 256) * 256 + 256;
      setView((current) => current.left === left && current.right === right ? current : { left, right });
    };
    measure();
    const observer = new ResizeObserver(() => {
      container.scrollLeft = requested;
      measure();
    });
    const onScroll = () => {
      const limit = container.scrollWidth - container.clientWidth;
      if (container.scrollLeft !== Math.min(limit, requested)) requested = container.scrollLeft;
      measure();
    };
    observer.observe(container);
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => { observer.disconnect(); container.removeEventListener('scroll', onScroll); };
  }, []);
  const allClipIds = useMemo(() => project.tracks.flatMap((track) => track.clips.map((clip) => clip.id)), [project.tracks]);
  const existingSet = useMemo(() => new Set(allClipIds), [allClipIds]);
  const activeIds = useMemo(() => (multiMode
    ? multiIds.filter((id) => existingSet.has(id))
    : selected && existingSet.has(selected) ? [selected] : []), [multiMode, multiIds, selected, existingSet]);
  const effectiveSelected = activeIds.length === 1 ? activeIds[0] : (!multiMode ? selected : '');
  const selection = findClip(project, effectiveSelected);
  const assets = useMemo(() => new Map(project.assets.map((asset) => [asset.id, asset])), [project.assets]);
  const bar = project.timeSignature[0];
  const maxEnd = Math.max(0, ...project.tracks.map(endBeat), cursor, loop.enabled ? loop.endBeat : 0);
  const bars = Math.ceil(maxEnd / bar) + 4;
  const gridWidth = bars * bar * zoom;
  const snapStep = gridSize(preferences.grid, bar);
  const quantize = (value: number) => preferences.snap ? Math.round(value / snapStep) * snapStep : value;
  const atPointer = (clientX: number) => Math.max(0, quantize((clientX - (ruler.current?.getBoundingClientRect().left ?? 0)) / zoom));
  const handleLoop = (event: PointerEvent<HTMLButtonElement>, edge: 'startBeat' | 'endBeat') => {
    event.stopPropagation();
    const beat = atPointer(event.clientX);
    const next = edge === 'startBeat' ? Math.min(beat, loop.endBeat - 0.5) : Math.max(beat, loop.startBeat + 0.5);
    session.setLoop({ ...loop, [edge]: next });
  };

  const candidate = (event: PointerEvent<HTMLButtonElement>, active: NonNullable<typeof drag.current>) => {
    const { clip, kind, x } = active;
    const anchor = kind === 'trimRight' ? clip.startBeat + clip.durationBeats : clip.startBeat;
    const raw = anchor + (event.clientX - x) / zoom;
    if (!preferences.snap || event.altKey) return raw;
    let next = quantize(raw);
    if (preferences.clipEdges) {
      const points = project.tracks.flatMap((track) => track.clips.flatMap((item) =>
        item.id === clip.id ? [] : [item.startBeat, item.startBeat + item.durationBeats]));
      points.push(cursor);
      let threshold = 9 / zoom;
      for (const point of points) {
        for (const edge of kind === 'move' ? [point, point - clip.durationBeats] : [point]) {
          const distance = Math.abs(edge - raw);
          if (edge >= 0 && distance < threshold) { threshold = distance; next = edge; }
        }
      }
    }
    return next;
  };
  const controls: DragControls = {
    begin(event, clip, kind) {
      if (disabled || !event.isPrimary || event.button !== 0) return;
      const tile = event.currentTarget.closest<HTMLDivElement>('.clip-tile-frame');
      if (!tile) return;
      drag.current = { pointerId: event.pointerId, x: event.clientX, clip, tile, kind };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    move(event) {
      const active = drag.current;
      if (!active || active.pointerId !== event.pointerId || Math.abs(event.clientX - active.x) < 3) return;
      const { clip, kind, tile } = active;
      const next = resizeClip(clip, kind, candidate(event, active), project.bpm, assets.get(clip.assetId));
      tile.style.transform = `translateX(${(next.startBeat - clip.startBeat) * zoom}px)`;
      tile.style.width = `${Math.max(48, next.durationBeats * zoom)}px`;
    },
    end(event, commit) {
      const active = drag.current;
      if (!active || active.pointerId !== event.pointerId) return;
      drag.current = null;
      active.tile.style.transform = '';
      active.tile.style.width = `${Math.max(48, active.clip.durationBeats * zoom)}px`;
      if (commit && !disabled && Math.abs(event.clientX - active.x) >= 3) {
        session.resizeClip(active.clip.id, active.kind, candidate(event, active));
      }
    },
  };
  const handleSelectClip = (id: string) => {
    if (!multiMode) {
      setSelected(id);
      return;
    }
    setMultiIds((prev) => {
      const valid = prev.filter((item) => existingSet.has(item));
      const next = valid.includes(id) ? valid.filter((item) => item !== id) : [...valid, id];
      setSelected(next.length === 1 ? next[0] : next[next.length - 1] ?? '');
      return next;
    });
  };
  const handleLongPressClip = (id: string) => {
    setMultiMode(true);
    setMultiIds((prev) => {
      const base = multiMode ? prev.filter((item) => existingSet.has(item)) : (selected && existingSet.has(selected) ? [selected] : []);
      const next = base.includes(id) ? base : [...base, id];
      setSelected(next[next.length - 1] ?? id);
      return next;
    });
  };
  const handleSelectAll = () => {
    if (!allClipIds.length) return;
    if (allClipIds.length === 1) {
      setMultiMode(false);
      setMultiIds([]);
      setSelected(allClipIds[0]);
      return;
    }
    setMultiMode(true);
    setMultiIds(allClipIds);
    setSelected(allClipIds[0]);
  };
  const toggleMultiMode = () => {
    if (multiMode) {
      const keep = activeIds[0] ?? '';
      setMultiMode(false);
      setMultiIds([]);
      setSelected(keep);
    } else {
      setMultiMode(true);
      setMultiIds(selected && existingSet.has(selected) ? [selected] : []);
    }
  };
  const splitSelection = () => void run(async () => {
    const count = session.splitClips(activeIds);
    return `Сделано разрезов: ${count}.`;
  });
  useEffect(() => {
    if (disabled || !activeIds.length) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.altKey || event.isComposing ||
        event.target instanceof HTMLElement && event.target.closest('input,textarea,select,[contenteditable="true"]')) return;
      const command = event.ctrlKey || event.metaKey;
      if ((!command && event.code === 'KeyS') || (command && event.code === 'KeyB')) {
        event.preventDefault();
        splitSelection();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return <section className="panel timeline-panel">
    <div className="timeline-main">
    <div className="section-heading"><h2>{t('Таймлайн')}</h2><span className="muted">
      {preferences.ruler === 'time' ? `${Math.round(cursor * 60000 / project.bpm)} мс` : `${t('Доля')} ${cursor.toFixed(2)}`}
    </span></div>
    <div ref={scroll} className="timeline-scroll" aria-label={t('Шкала времени')}>
      <div className="timeline-grid" style={{ width: gridWidth, backgroundSize: `${bar * zoom}px 100%` }}>
        <div className="timeline-ruler" ref={ruler} onPointerUp={(event) => {
          if (!disabled && (event.target === event.currentTarget || (event.target as HTMLElement).classList.contains('bar-label'))) {
            session.seek(atPointer(event.clientX));
          }
        }}>
          {Array.from({ length: bars }, (_, index) => <button className="bar-label" type="button" key={index}
            style={{ width: bar * zoom }} aria-label={`Перейти к такту ${index + 1}`}
            onClick={(event) => { if (event.detail === 0 && !disabled) session.seek(index * bar); }}>
            {preferences.ruler === 'time' ? `${(index * bar * 60 / project.bpm).toFixed(2)} с` : index + 1}
          </button>)}
        </div>
        {loop.enabled && <div className="loop-strip" style={{ left: loop.startBeat * zoom, width: (loop.endBeat - loop.startBeat) * zoom }}>
          {(['startBeat', 'endBeat'] as const).map((edge) => <button key={edge} type="button" disabled={disabled}
            aria-label={edge === 'startBeat' ? t('Левая граница петли') : t('Правая граница петли')}
            onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
            onPointerUp={(event) => handleLoop(event, edge)}>⋮</button>)}
        </div>}
        {project.tracks.map((track) => <div className="clip-row" key={track.id} aria-label={track.name}
          style={{ '--track-color': TRACK_TYPE_META[track.type].color } as React.CSSProperties}>
          <span className="track-label">{track.name}</span>
          {track.clips.map((clip) => {
            const clipSelected = multiMode ? activeIds.includes(clip.id) : selected === clip.id;
            return <ClipTile key={clip.id} asset={assets.get(clip.assetId)} clip={clip}
              selected={clipSelected} zoom={zoom} bpm={project.bpm} view={view} onSelect={handleSelectClip}
              onLongPress={handleLongPressClip}
              controls={clipSelected && !multiMode && !disabled ? controls : undefined} />;
          })}
        </div>)}
        <TimelinePlayhead session={session} playing={mode === 'project'} cursor={cursor} zoom={zoom} />
      </div>
    </div>
    <details>
      <summary>{t('Найти дорожку или клип')}</summary>
      <label>{t('Поиск на таймлайне')}<input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label>
      {search.trim() && project.tracks.map((track, i) => {
        const q = search.toLowerCase().trim();
        const match = track.name.toLowerCase().includes(q);
        const clips = track.clips.filter(c => match || c.name.toLowerCase().includes(q));
        if (!match && !clips.length) return null;
        return <div key={track.id} className="toolbar">
          <button className="secondary" onClick={() => {
            const panel = inspector.current?.querySelectorAll<HTMLDetailsElement>('.mixer')[i];
            if (panel) { panel.open = true; panel.scrollIntoView({ block: 'nearest' }); }
          }}>{track.name}</button>
          {clips.map(c => <button key={c.id} className="secondary" disabled={disabled} onClick={() => {
            setMultiMode(false); setMultiIds([]); setSelected(c.id); session.seek(c.startBeat);
            if (scroll.current) {
              scroll.current.scrollLeft = Math.max(0, c.startBeat * zoom - 72);
              scroll.current.querySelectorAll('.clip-row')[i]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
          }}>{c.name} · {(c.startBeat * 60 / project.bpm).toFixed(3)} {t("с")}</button>)}
        </div>;
      })}
    </details>
    <div className="toolbar">
      <button type="button" className="secondary" aria-pressed={multiMode} onClick={toggleMultiMode}>{t('Выбор нескольких')}</button>
      <button type="button" className="secondary" disabled={!allClipIds.length} onClick={handleSelectAll}>{t('Выделить всё')}</button>
      {activeIds.length > 0 && <button type="button" className="secondary" disabled={disabled}
        onClick={splitSelection}>{t('Разрезать у курсора')} ({activeIds.length})</button>}
      {activeIds.length > 0 && <button type="button" className="secondary" onClick={() => {
        setMultiMode(false); setMultiIds([]); setSelected('');
      }}>{t('Снять')} ({activeIds.length})</button>}
      <button type="button" className="secondary" disabled={disabled} aria-pressed={state.metronome} onClick={() => session.setMetronome(!state.metronome)}>{t('Метроном')}</button>
    </div>
    <div className="fields">
      <button type="button" className="secondary field-button" aria-pressed={preferences.snap}
        onClick={() => onPreferences({ snap: !preferences.snap })}>{t('Магнит')}</button>
      <Slider label={t('Масштаб')} value={Math.log2(zoom / 16)} min={0} max={Math.log2(MAX_TIMELINE_ZOOM / 16)}
        onValue={(level) => onPreferences({ zoom: Math.round(16 * 2 ** level) })} />
    </div>
    {loop.enabled && <div className="fields">
      <NumberField label={t('Начало петли · доля')} value={loop.startBeat} min={0} max={loop.endBeat - 0.5}
        onValue={(startBeat) => session.setLoop({ ...loop, startBeat })} />
      <NumberField label={t('Конец петли · доля')} value={loop.endBeat} min={loop.startBeat + 0.5} max={1024}
        onValue={(endBeat) => session.setLoop({ ...loop, endBeat })} />
    </div>}
    {multiMode && activeIds.length > 1 && <div className="multi-bar">
      <div className="section-heading">
        <h2>{t("Выбрано клипов:")} {activeIds.length}</h2>
        <button type="button" className="secondary" onClick={() => { setMultiMode(false); setMultiIds([]); setSelected(''); }}>{t("Готово")}</button>
      </div>
      <div className="toolbar">
        <button type="button" className="secondary" disabled={disabled} onClick={() => session.moveClipsByDelta(activeIds, -0.25)}>{t("← ¼ доли")}</button>
        <button type="button" className="secondary" disabled={disabled} onClick={() => session.moveClipsByDelta(activeIds, 0.25)}>{t("¼ доли →")}</button>
        <button type="button" className="secondary" disabled={disabled} onClick={() => void run(async () => {
          const created = session.duplicateClips(activeIds);
          if (created.length) { setMultiIds(created); setSelected(created[0]); }
          return `Скопировано клипов: ${created.length}`;
        })}>{t("Копировать (")}{activeIds.length})</button>
        <button type="button" className="danger" disabled={disabled} onClick={() => {
          session.removeClips(activeIds);
          setMultiIds([]);
          setSelected('');
          setMultiMode(false);
        }}>{t("Удалить (")}{activeIds.length})</button>
      </div>
    </div>}
    </div>
    <aside ref={inspector} className="timeline-inspector" aria-label={t('Свойства и микшер')}>
    {selection && (!multiMode || activeIds.length === 1) && <div className="clip-editor">
      <div className="section-heading"><h2>{selection.clip.name}</h2><button className="secondary" onClick={() => setSelected('')}>{t('Свернуть')}</button></div>
      <fieldset disabled={disabled}>
        <div className="toolbar">
          {!selection.clip.midiData && <><button className="secondary" onClick={() => void run(async () => {
            session.reverseClip(selection.clip.id); return 'Клип развёрнут. Исходник остался в звуках.';
          })}>{t("Развернуть звук")}</button>
          <button className="secondary" onClick={() => void run(async () => {
            session.normalizeClip(selection.clip.id); return 'Громкость клипа выровнена.';
          })}>{t("Выровнять громкость")}</button></>}
          {(selection.clip.midiData || assets.get(selection.clip.assetId)?.instrument) && <button className="primary"
            onClick={() => onInstrument(selection.clip.id)}>{t('Открыть ноты клипа')}</button>}
          {assets.get(selection.clip.assetId)?.beatPattern && onBeatPattern && <button className="primary"
            onClick={() => onBeatPattern(selection.clip.id)}>{t("Открыть бит клипа")}</button>}
          <button className="secondary" onClick={() => void run(async () => { session.splitClip(selection.clip.id); })}>{t("Разрезать у курсора")}</button>
          <button className="secondary" onClick={() => void run(async () => session.duplicateClip(selection.clip.id))}>{t("Копировать рядом")}</button>
          {!selection.clip.midiData && <button className="secondary" onClick={() => void run(async () => session.trimSilence(selection.clip.id))}>{t("Убрать тишину")}</button>}
          <button className="danger" onClick={() => session.removeClip(selection.clip.id)}>{t("Удалить клип")}</button>
        </div>
        <label>{t("Дорожка")}<select value={selection.track.id} onChange={(event) => session.moveClipToTrack(selection.clip.id, event.target.value)}>
          {project.tracks.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
        </select></label>
        <ClipSettings clip={selection.clip} bpm={project.bpm} session={session} run={run} />
      </fieldset>
      {!selection.clip.midiData && <Enjoykin key={selected} session={session} state={state} clip={selection.clip} disabled={disabled} run={run} />}
    </div>}
    <div className="fields">
      <label>{t('Тип дорожки')}<select value={addType} onChange={(event) => setAddType(event.target.value as TrackType)}>
        {Object.entries(TRACK_TYPE_META).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      <button className="secondary field-button" type="button" disabled={disabled} onClick={() => session.addTrack(addType)}>{t('Добавить дорожку')}</button>
    </div>
    {project.tracks.map((track) => <Mixer key={track.id} track={track} session={session} disabled={disabled} assets={project.assets} run={run} />)}
    </aside>
  </section>;
}

function ClipSettings({ clip, bpm, session, run }: { clip: AudioClip; bpm: number; session: MobileSession; run: Operation }) {
  const fields = [
    ['fadeInBeats', 'Плавный вход · доли', 0, clip.durationBeats],
    ['fadeOutBeats', 'Плавный выход · доли', 0, clip.durationBeats],
    ['playbackRate', 'Скорость ×', 0.25, 4],
  ] as const;
  const milliseconds = 60_000 / bpm;
  return <>
    <details><summary>{t("Точное время · мс")}</summary>
      <div className="fields">
        <NumberField label={t("Позиция клипа · мс")} value={Math.round(clip.startBeat * milliseconds)} min={0}
          max={Math.floor((1024 - clip.durationBeats) * milliseconds)} step={1}
          onValue={(value) => session.editClipMilliseconds(clip.id, 'start', value)} />
        <NumberField label={t("Длина клипа · мс")} value={Math.round(clip.durationBeats * milliseconds)} min={1}
          max={Math.floor((1024 - clip.startBeat) * milliseconds)} step={1}
          onValue={(value) => session.editClipMilliseconds(clip.id, 'length', value)} />
        <NumberField label={t("Начало в источнике · мс")} value={Math.round(clip.offsetSeconds * 1000)} min={0}
          max={180_000} step={1} onValue={(value) => session.editClipMilliseconds(clip.id, 'offset', value)} />
      </div>
    </details>
    <button className="secondary" aria-pressed={clip.loop} onClick={() => session.updateClip(clip.id, { loop: !clip.loop })}>{t("Повтор клипа")}</button>
    <details><summary>{t("Скорость, тон, громкость и затухание")}</summary>
    <div className="fields">{fields.map(([key, label, min, max]) =>
      <NumberField key={key} label={label} value={clip[key]} min={min} max={max}
        onValue={(value) => session.updateClip(clip.id, { [key]: value })} />)}</div>
    <Slider label={t("Громкость клипа")} value={clip.gain} max={2} onValue={(gain) => session.updateClip(clip.id, { gain }, 'gain')} />
    <Slider label={`Тон (${(clip.pitchSemitones ?? 0) > 0 ? '+' : ''}${Math.round(clip.pitchSemitones ?? 0)} пт)`}
      value={clip.pitchSemitones ?? 0} min={-12} max={12} step={1}
      onValue={(val) => session.updateClip(clip.id, { pitchSemitones: Math.round(val) }, 'pitch')} />
    <div className="toolbar">
      <button type="button" className="secondary" aria-pressed={clip.preservePitch ?? true}
        onClick={() => session.updateClip(clip.id, { preservePitch: !(clip.preservePitch ?? true) })}>{t("Сохранять тон при скорости")}</button>
      <button type="button" className="secondary" aria-pressed={Boolean(clip.formantPreserve)}
        onClick={() => session.patchClipProperties(clip.id, { formantPreserve: !clip.formantPreserve, preservePitch: true })}>{t("Форманты (без бурундука)")}</button>
      <button type="button" className="secondary" onClick={() => void run(async () => {
        const buf = AudioEngine.instance.getBuffer(clip.assetId);
        if (!buf) throw new Error('Звук клипа не загружен.');
        const det = detectBpmFromBuffer(buf);
        if (!det || det < 50) throw new Error('Не удалось определить ритм клипа.');
        const curBpm = session.getSnapshot().project.bpm;
        const ratio = clamp(curBpm / det, 0.5, 2);
        session.patchClipProperties(clip.id, { playbackRate: Number(ratio.toFixed(3)), preservePitch: true, formantPreserve: true });
        return `Auto-Warp: ${det} → ${curBpm} BPM (${ratio.toFixed(2)}×)`;
      })}>Auto-Warp BPM</button>
    </div>
    <div className="toolbar">
      {[0.5, 0.75, 1, 1.25, 1.5, 2].map((spd) => (
        <button key={spd} type="button" className={Math.abs(clip.playbackRate - spd) < 0.02 ? 'primary' : 'secondary'}
          onClick={() => session.patchClipProperties(clip.id, { playbackRate: spd })}>{spd}×</button>
      ))}
    </div>
    <Slider label={t("Панорама клипа")} value={clip.pan ?? 0} min={-1} max={1} step={0.05}
      onValue={(pan) => session.patchClipProperties(clip.id, { pan })} />
    <div className="toolbar">
      <button type="button" className="secondary" aria-pressed={Boolean(clip.reverse)}
        onClick={() => session.patchClipProperties(clip.id, { reverse: !clip.reverse })}>Reverse</button>
      <button type="button" className="secondary" aria-pressed={Boolean(clip.mono)}
        onClick={() => session.patchClipProperties(clip.id, { mono: !clip.mono })}>Mono</button>
      <button type="button" className="secondary" aria-pressed={Boolean(clip.phaseInvert)}
        onClick={() => session.patchClipProperties(clip.id, { phaseInvert: !clip.phaseInvert })}>{t("Ø Фаза")}</button>
      <button type="button" className="secondary" aria-pressed={Boolean(clip.muted)}
        onClick={() => session.patchClipProperties(clip.id, { muted: !clip.muted })}>Mute</button>
    </div>
    <div className="toolbar">
      {([['instrumental', 'Минус'], ['vocal', 'Вокал'], ['drums', 'Ударные'], ['bass', 'Бас']] as [StemMode, string][]).map(([mode, lbl]) => (
        <button key={mode} type="button" className="secondary"
          onClick={() => void run(() => session.splitClipToStem(clip.id, mode))}>
          {t("Стем:")} {lbl}
        </button>
      ))}
    </div>
    <div className="toolbar">
      <button className="secondary" onClick={() => void run(async () => {
        const source = AudioEngine.instance.getBuffer(clip.assetId);
        if (!source) throw new Error('Звук недоступен.');
        const { extractClipAudio, stretchClipAudio } = await import('../core/voice');
        const buffer = await stretchClipAudio(extractClipAudio(source, clip, session.getSnapshot().project.bpm, 180), clip.playbackRate, clip.pitchSemitones);
        session.saveProcessedClip(clip.id, clip.name, buffer, { playbackRate: 1, pitchSemitones: 0, preservePitch: true });
        return 'Скорость применена с сохранением тона.';
      })}>{t("Применить скорость без смены тона")}</button>
    </div>
  </details>
  {clip.video && <details><summary>{t("Видео-настройки (перенос с ПК)")}</summary>
    <div className="toolbar">
      <button type="button" className="secondary" aria-pressed={!!clip.video.muted}
        onClick={() => session.updateClip(clip.id, { video: { ...clip.video!, muted: !clip.video!.muted } })}>
        {clip.video.muted ? t('Звук видео выкл') : t('Приглушить звук видео')}
      </button>
      <button type="button" className="secondary" aria-pressed={!!clip.video.pulseToBeat}
        onClick={() => session.updateClip(clip.id, { video: { ...clip.video!, pulseToBeat: !clip.video!.pulseToBeat } })}>
        Beat Pulse
      </button>
    </div>
    <label>{t("Видеофильтр")}<select value={clip.video.filter ?? 'none'}
      onChange={(e) => session.updateClip(clip.id, { video: { ...clip.video!, filter: e.target.value as NonNullable<AudioClip['video']>['filter'] } })}>
      <option value="none">{t("Оригинал")}</option>
      <option value="bw">{t("Ч/Б")}</option>
      <option value="warm">{t("Тёплый")}</option>
      <option value="cool">{t("Холодный")}</option>
      <option value="contrast">{t("Контраст")}</option>
      <option value="vivid">{t("Насыщенный")}</option>
      <option value="vignette">{t("Виньетка")}</option>
    </select></label>
  </details>}</>;
}

function Mixer({ track, session, disabled, assets, run }: {
  track: Track; session: MobileSession; disabled: boolean; assets: MediaAsset[]; run: Operation;
}) {
  const source = session.getSnapshot().project.tracks.some(t => t.frozenSource?.id === track.id);
  return <details className="mixer">
    <summary>{track.name} {t("· микшер")}</summary>
    <fieldset disabled={disabled}>
      <label>{t("Дорожка")}<input value={track.name} onChange={(event) => session.updateTrack(track.id, { name: event.target.value }, 'name')} /></label>
      <label>{t("Добавить звук")}<select value="" onChange={(event) => {
        const asset = assets.find(({ id }) => id === event.target.value);
        if (asset) void run(async () => session.addAssetClip(asset, track.id));
      }}><option value="">{t("Выбери звук")}</option>{assets.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
      <div className="fields">
        <Slider label={t("Громкость дорожки")} value={track.volume} max={2} onValue={(volume) => session.updateTrack(track.id, { volume }, 'volume')} />
        <Slider label={t("Баланс лево / право")} value={track.pan} min={-1} onValue={(pan) => session.updateTrack(track.id, { pan }, 'pan')} />
      </div>
      <div className="toolbar">
        <button className="secondary" aria-pressed={track.muted} onClick={() => session.updateTrack(track.id, { muted: !track.muted })}>{t("Приглушить")}</button>
        <button className="secondary" aria-pressed={track.solo} onClick={() => session.updateTrack(track.id, { solo: !track.solo })}>{t("Соло")}</button>
        <button className="secondary" disabled={source || track.locked} onClick={() => void run(() => session.freeze(track))}>
          {track.frozenSource ? t('Разморозить') : source ? t('Исходник сохранён') : t('Заморозить')}</button>
        <button className="danger" disabled={source || !!track.frozenSource || track.locked} onClick={() => session.removeTrack(track.id)}>{t("Удалить дорожку")}</button>
      </div>
      <MixTools session={session} track={track} run={run} />
      <h2>{t("Эффекты в один клик")}</h2>
      <div className="effects">{EFFECT_PRESETS.map((preset) => {
        const effect = track.effects.find(({ presetId }) => presetId === preset.id);
        return <div key={preset.id}>
          <button className="secondary fill" aria-pressed={!!effect?.enabled} onClick={() => session.toggleEffect(track, preset.id)}>{preset.name}</button>
          {effect?.enabled && <Slider label={`Сила · ${preset.name}`} value={effect.intensity} onValue={(intensity) =>
            session.updateTrack(track.id, { effects: track.effects.map((item) => item === effect ? { ...item, intensity } : item) }, effect.id)
          } />}
        </div>;
      })}</div>
      <h2>{t("Эквалайзер и компрессор (FL)")}</h2>
      {(() => {
        const eq = track.eq ?? DEFAULT_TRACK_EQ;
        const comp = track.compressor ?? DEFAULT_TRACK_COMPRESSOR;
        return <>
          <div className="toolbar">
            <button type="button" className="secondary" aria-pressed={eq.enabled}
              onClick={() => session.updateTrackEq(track.id, { enabled: !eq.enabled })}>
              {t("Эквалайзер")} {eq.enabled ? t('вкл') : t('выкл')}
            </button>
            <button type="button" className="secondary" aria-pressed={comp.enabled}
              onClick={() => session.updateTrackCompressor(track.id, { enabled: !comp.enabled })}>
              {t("Компрессор")} {comp.enabled ? t('вкл') : t('выкл')}
            </button>
          </div>
          {eq.enabled && <div className="eq-box">
            <label>{t("Пресет EQ")}<select value="" onChange={(e) => {
              const preset = EQ_PRESETS.find((item) => item.id === e.target.value);
              if (preset) session.updateTrackEq(track.id, preset.settings);
            }}>
              <option value="">{t("Выбери пресет...")}</option>
              {EQ_PRESETS.map((item) => <option key={item.id} value={item.id}>{item.name} — {item.hint}</option>)}
            </select></label>
            <div className="fields">
              <Slider label={`Срез низа (${Math.round(eq.highPassHz)} Гц)`} value={eq.highPassHz} min={20} max={240} step={5}
                onValue={(highPassHz) => session.updateTrackEq(track.id, { highPassHz })} />
              <Slider label={`Низ (${eq.lowDb > 0 ? '+' : ''}${eq.lowDb.toFixed(1)} дБ)`} value={eq.lowDb} min={-12} max={12} step={0.5}
                onValue={(lowDb) => session.updateTrackEq(track.id, { lowDb })} />
              <Slider label={`Ниж. сер. (${eq.lowMidDb > 0 ? '+' : ''}${eq.lowMidDb.toFixed(1)} дБ)`} value={eq.lowMidDb} min={-12} max={12} step={0.5}
                onValue={(lowMidDb) => session.updateTrackEq(track.id, { lowMidDb })} />
              <Slider label={`Середина (${eq.midDb > 0 ? '+' : ''}${eq.midDb.toFixed(1)} дБ)`} value={eq.midDb} min={-12} max={12} step={0.5}
                onValue={(midDb) => session.updateTrackEq(track.id, { midDb })} />
              <Slider label={`Верх. сер. (${eq.highMidDb > 0 ? '+' : ''}${eq.highMidDb.toFixed(1)} дБ)`} value={eq.highMidDb} min={-12} max={12} step={0.5}
                onValue={(highMidDb) => session.updateTrackEq(track.id, { highMidDb })} />
              <Slider label={`Воздух (${eq.highDb > 0 ? '+' : ''}${eq.highDb.toFixed(1)} дБ)`} value={eq.highDb} min={-12} max={12} step={0.5}
                onValue={(highDb) => session.updateTrackEq(track.id, { highDb })} />
            </div>
          </div>}
          {comp.enabled && <div className="fields">
            <Slider label={`Сила сжатия (${Math.round(comp.amount * 100)}%)`} value={comp.amount} min={0} max={1} step={0.05}
              onValue={(amount) => session.updateTrackCompressor(track.id, { amount })} />
            <div className="fields" style={{ marginTop: '.4rem' }}>
              <label>{t("Шина (Bus)")}
                <select value={track.routing?.busGroup ?? 'master'}
                  onChange={(e) => session.updateTrackRouting(track.id, { busGroup: e.target.value as TrackBusGroup })}>
                  <option value="master">Master</option>
                  <option value="drums">Drums Bus</option>
                  <option value="bass">Bass Bus</option>
                  <option value="vocal">Vocal Bus</option>
                  <option value="synth">Synth Bus</option>
                </select>
              </label>
              <label>{t("Sidechain от")}
                <select value={track.routing?.sidechainSourceTrackId ?? ''}
                  onChange={(e) => session.updateTrackRouting(track.id, {
                    sidechainSourceTrackId: e.target.value || null,
                    sidechainAmount: e.target.value ? (track.routing?.sidechainAmount || 0.65) : 0,
                  })}>
                  <option value="">{t("Выкл")}</option>
                  {session.getSnapshot().project.tracks.filter((other) => other.id !== track.id).map((other) => (
                    <option key={other.id} value={other.id}>{other.name}</option>
                  ))}
                </select>
              </label>
            </div>
            <Slider label="Sidechain" value={track.routing?.sidechainAmount ?? 0} min={0} max={0.95} step={0.05}
              onValue={(sidechainAmount) => session.updateTrackRouting(track.id, { sidechainAmount })} />
            <Slider label="Send Reverb" value={track.routing?.reverbSend ?? 0} min={0} max={1} step={0.05}
              onValue={(reverbSend) => session.updateTrackRouting(track.id, { reverbSend })} />
            <Slider label="Send Delay" value={track.routing?.delaySend ?? 0} min={0} max={1} step={0.05}
              onValue={(delaySend) => session.updateTrackRouting(track.id, { delaySend })} />
          </div>}
        </>;
      })()}
    </fieldset>
  </details>;
}
