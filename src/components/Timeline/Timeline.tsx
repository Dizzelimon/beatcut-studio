import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Magnet,
  MousePointer2,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { TRACK_TYPE_META, clamp } from '@shared/defaults';
import { SNAP_STEP_BEATS, type LoopRegion, type SnapMode } from '@shared/types/audio';
import type { AudioClip, Track, TrackType } from '@shared/types/project';
import { useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { MAX_ZOOM, MIN_ZOOM, useUIStore } from '@store/useUIStore';
import { transportSeek } from '../../services/audioRuntime';
import { addAssetToTimeline, trimSilenceOnClip } from '../../services/mediaService';
import { IconButton } from '../common/IconButton';
import { TrackIcon } from '../common/TrackIcon';
import { TimelineClip, type ClipDragMode } from './TimelineClip';
import { TimelinePlayhead } from './TimelinePlayhead';

const TRACK_HEIGHT = 82;
const HEADER_WIDTH = 224;
const RULER_HEIGHT = 32;
const MIN_LOOP_BEATS = 0.5;

const ADD_TRACK_TYPES: TrackType[] = ['beat', 'melody', 'vocal_enjoykin', 'meme_sfx', 'jam'];

function snapBeat(beat: number, mode: SnapMode, beatsPerBar: number): number {
  const safe = Math.max(0, beat);
  if (mode === 'off') return safe;
  const step = mode === 'bar' ? beatsPerBar : SNAP_STEP_BEATS[mode];
  return Math.max(0, Math.round(safe / step) * step);
}

export function Timeline() {
  const project = useProjectStore((s) => s.project);
  const addTrack = useProjectStore((s) => s.addTrack);
  const removeTrack = useProjectStore((s) => s.removeTrack);
  const updateTrack = useProjectStore((s) => s.updateTrack);
  const removeClips = useProjectStore((s) => s.removeClips);
  const duplicateClips = useProjectStore((s) => s.duplicateClips);

  const loop = useTransportStore((s) => s.loop);

  const zoom = useUIStore((s) => s.zoom);
  const snapMode = useUIStore((s) => s.snapMode);
  const rulerMode = useUIStore((s) => s.rulerMode);
  const tool = useUIStore((s) => s.tool);
  const selectedClipIds = useUIStore((s) => s.selectedClipIds);
  const selectedTrackId = useUIStore((s) => s.selectedTrackId);
  const setZoom = useUIStore((s) => s.setZoom);
  const setSnapMode = useUIStore((s) => s.setSnapMode);
  const setTool = useUIStore((s) => s.setTool);
  const setSelection = useUIStore((s) => s.setSelection);
  const setSelectedTrack = useUIStore((s) => s.setSelectedTrack);
  const setLibraryTab = useUIStore((s) => s.setLibraryTab);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const cancelDrag = useRef<(() => void) | null>(null);
  const rulerDrag = useRef<{ id: number; mode: 'seek' | 'start' | 'end' | 'range'; anchor: number; limit: number } | null>(null);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const ui = useUIStore.getState();
      ui.setZoom(ui.zoom * (event.deltaY < 0 ? 1.15 : 0.87));
    };
    scroll.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      scroll.removeEventListener('wheel', onWheel);
      cancelDrag.current?.();
    };
  }, []);
  const [addMenuOpen, setAddMenuOpen] = useState(false);

  const assetsById = useMemo(
    () => new Map(project.assets.map((a) => [a.id, a])),
    [project.assets],
  );

  const beatsPerBar = project.timeSignature[0] || 4;

  const totalBeats = useMemo(() => {
    let maxBeat = Math.max(32, loop.endBeat);
    for (const track of project.tracks) {
      for (const clip of track.clips) {
        maxBeat = Math.max(maxBeat, clip.startBeat + clip.durationBeats + 16);
      }
    }
    return Math.ceil(maxBeat / beatsPerBar) * beatsPerBar;
  }, [project.tracks, beatsPerBar, loop.endBeat]);

  const timelineWidth = totalBeats * zoom;

  const clientXToBeat = useCallback((clientX: number): number => {
    const el = scrollRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft - HEADER_WIDTH;
    return Math.max(0, x / useUIStore.getState().zoom);
  }, []);

  const updateLoop = (next: LoopRegion): void => {
    const transport = useTransportStore.getState();
    if (!transport.loop.enabled || transport.loop.startBeat !== next.startBeat || transport.loop.endBeat !== next.endBeat) {
      transport.setLoop(next);
    }
  };

  const startRulerDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    const handle = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-loop-edge]');
    handle?.focus({ preventScroll: true });
    const edge = handle?.dataset.loopEdge;
    const mode = edge === 'start' || edge === 'end' ? edge : event.shiftKey ? 'range' : 'seek';
    const beat = clientXToBeat(event.clientX);
    const anchor = clamp(snapBeat(beat, snapMode, beatsPerBar), 0, totalBeats - MIN_LOOP_BEATS);
    rulerDrag.current = { id: event.pointerId, mode, anchor, limit: totalBeats };
    event.currentTarget.setPointerCapture(event.pointerId);
    if (mode === 'seek') transportSeek(beat);
  };

  const moveRulerDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    const drag = rulerDrag.current;
    if (drag?.id !== event.pointerId) return;
    const rawBeat = clientXToBeat(event.clientX);
    if (drag.mode === 'seek') {
      transportSeek(rawBeat);
      return;
    }
    const beat = clamp(snapBeat(rawBeat, event.altKey ? 'off' : snapMode, beatsPerBar), 0, drag.limit);
    const current = useTransportStore.getState().loop;
    if (drag.mode === 'start') {
      updateLoop({ ...current, startBeat: Math.min(beat, current.endBeat - MIN_LOOP_BEATS) });
    } else if (drag.mode === 'end') {
      updateLoop({ ...current, endBeat: Math.max(beat, current.startBeat + MIN_LOOP_BEATS) });
    } else if (Math.abs(beat - drag.anchor) >= MIN_LOOP_BEATS) {
      updateLoop({ enabled: true, startBeat: Math.min(beat, drag.anchor), endBeat: Math.max(beat, drag.anchor) });
    }
  };

  const nudgeLoop = (event: React.KeyboardEvent, edge: 'start' | 'end'): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = (event.key === 'ArrowLeft' ? -1 : 1) * MIN_LOOP_BEATS;
    if (edge === 'start') {
      updateLoop({ ...loop, startBeat: clamp(loop.startBeat + step, 0, loop.endBeat - MIN_LOOP_BEATS) });
    } else {
      updateLoop({ ...loop, endBeat: clamp(loop.endBeat + step, loop.startBeat + MIN_LOOP_BEATS, totalBeats) });
    }
  };

  const startClipDrag = useCallback((
    e: React.PointerEvent, clip: AudioClip, trackIndex: number, mode: ClipDragMode,
  ): void => {
    e.stopPropagation();
    if (e.button !== 0 || !e.isPrimary) return;
    const ui = useUIStore.getState();
    const store = useProjectStore.getState();
    const { tracks, timeSignature } = store.project;
    const { tool, snapMode, zoom } = ui;

    if (tool === 'scissors' && mode === 'move') {
      const cutBeat = snapBeat(clientXToBeat(e.clientX), snapMode, timeSignature[0]);
      const res = store.splitClip(clip.id, cutBeat);
      if (res) ui.setSelection([res[1]]);
      return;
    }

    cancelDrag.current?.();
    ui.setSelection([clip.id]);
    ui.setSelectedTrack(tracks[trackIndex]?.id ?? null);
    const { clientX: startX, clientY: startY, pointerId } = e;
    const origStart = clip.startBeat;
    const origEnd = clip.startBeat + clip.durationBeats;
    const edgeTargets = tracks.flatMap((track) => track.clips.flatMap((part) =>
      part.id === clip.id ? [] : [part.startBeat, part.startBeat + part.durationBeats]));
    edgeTargets.push(useTransportStore.getState().positionBeat);
    const EDGE_PIXELS = 8;
    let hasMoved = false;
    store.beginEditGesture(pointerId);

    const onMove = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointerId) return;
      if (!hasMoved && Math.abs(ev.clientX - startX) < 2 && Math.abs(ev.clientY - startY) < 3) return;
      hasMoved = true;
      const deltaBeats = (ev.clientX - startX) / zoom;
      const curSnap = ev.altKey ? 'off' : snapMode;
      const snap = (beat: number, width = 0): number => {
        const grid = snapBeat(beat, curSnap, timeSignature[0]);
        if (!ui.edgeSnap || curSnap === 'off') return grid;
        let bestDistance = EDGE_PIXELS / zoom;
        let nearest = grid;
        for (const edge of edgeTargets) {
          for (const candidate of [edge, edge - width]) {
            const distance = Math.abs(candidate - beat);
            if (candidate < 0 || distance >= bestDistance) continue;
            bestDistance = distance;
            nearest = candidate;
          }
        }
        return nearest;
      };

      if (mode === 'move') {
        const trackDelta = Math.round((ev.clientY - startY) / TRACK_HEIGHT);
        const targetTrack = tracks[clamp(trackIndex + trackDelta, 0, tracks.length - 1)];
        if (targetTrack) {
          store.moveClips([{ clipId: clip.id, trackId: targetTrack.id, startBeat: snap(origStart + deltaBeats, clip.durationBeats) }]);
          if (useUIStore.getState().selectedTrackId !== targetTrack.id) ui.setSelectedTrack(targetTrack.id);
        }
      } else if (mode === 'trimLeft') {
        store.trimClipLeft(clip.id, snap(origStart + deltaBeats));
      } else {
        store.trimClipRight(clip.id, snap(origEnd + deltaBeats));
      }
    };

    const cleanup = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      window.removeEventListener('blur', cleanup);
      store.endEditGesture(pointerId);
      cancelDrag.current = null;
    };
    const onEnd = (event: PointerEvent): void => {
      if (event.pointerId === pointerId) cleanup();
    };
    cancelDrag.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    window.addEventListener('blur', cleanup);
  }, [clientXToBeat]);

  const handleTrackDrop = (e: React.DragEvent, track: Track): void => {
    const assetId = e.dataTransfer.getData('application/x-bcut-asset');
    if (!assetId) return;
    e.preventDefault();
    e.stopPropagation();
    const dropBeat = snapBeat(clientXToBeat(e.clientX), snapMode, beatsPerBar);
    addAssetToTimeline(assetId, track.id, dropBeat);
    setSelectedTrack(track.id);
  };

  const singleSelectedId = selectedClipIds.length === 1 ? selectedClipIds[0] : null;

  return (
    <div className="flex h-full flex-col bg-bg">
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-line bg-panel/70 px-3">
        <div className="flex items-center gap-1.5">
          <IconButton
            tip="Выбор и перетаскивание клипов (V)"
            active={tool === 'select'}
            className="h-8 px-2.5 text-xs"
            onClick={() => setTool('select')}
          >
            <MousePointer2 size={14} />
            <span>Выбор</span>
          </IconButton>
          <IconButton
            tip="Ножницы — кликни по клипу, чтобы разрезать (B)"
            active={tool === 'scissors'}
            className="h-8 px-2.5 text-xs"
            onClick={() => setTool('scissors')}
          >
            <Scissors size={14} />
            <span>Ножницы</span>
          </IconButton>

          <div className="mx-1 h-5 w-px bg-line" />

          <button type="button" aria-label="Магнит" aria-pressed={snapMode !== 'off'}
            title="Магнит · Alt временно отключает привязку" onClick={() => {
              setSnapMode(snapMode === 'off' ? 'sixteenth' : 'off');
            }} className={`rounded-lg px-2 py-1.5 ${snapMode === 'off' ? 'bg-panel2 text-mute' : 'bg-accent/30 text-accent'}`}>
            <Magnet size={15} />
          </button>
          <label
            title="Шаг магнитной сетки"
            className="flex items-center gap-1.5 rounded-lg bg-panel2 px-2 py-1 text-xs"
          >
            <span className="hidden text-mute md:inline">Ритм:</span>
            <select
              aria-label="Шаг магнитной сетки"
              value={snapMode}
              onChange={(e) => setSnapMode(e.target.value as SnapMode)}
              className="bg-transparent font-medium text-ink outline-none"
            >
              <option value="off" className="bg-panel">Выкл</option>
              <option value="bar" className="bg-panel">1 такт</option>
              <option value="quarter" className="bg-panel">Доля</option>
              <option value="eighth" className="bg-panel">½ доли</option>
              <option value="sixteenth" className="bg-panel">¼ доли</option>
            </select>
          </label>

          {selectedClipIds.length > 0 && (
            <>
              <div className="mx-1 h-5 w-px bg-line" />
              <IconButton
                tip="Дублировать выбранное (Ctrl+D)"
                className="h-8 px-2"
                onClick={() => {
                  const copies = duplicateClips(selectedClipIds);
                  if (copies.length > 0) setSelection(copies);
                }}
              >
                <Copy size={14} />
              </IconButton>
              {singleSelectedId && (
                <IconButton
                  tip="Убрать тишину по краям клипа"
                  className="h-8 px-2.5 text-xs"
                  onClick={() => trimSilenceOnClip(singleSelectedId)}
                >
                  <Wand2 size={14} className="text-track-sfx" />
                  <span className="hidden lg:inline">Убрать паузы</span>
                </IconButton>
              )}
              <IconButton
                tip="Удалить выбранное (Del)"
                className="h-8 px-2 text-red-400 hover:bg-red-500/20"
                onClick={() => {
                  removeClips(selectedClipIds);
                  setSelection([]);
                }}
              >
                <Trash2 size={14} />
              </IconButton>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <IconButton
            tip="Отдалить таймлайн"
            className="h-7 w-7 px-0"
            onClick={() => setZoom(zoom * 0.8)}
          >
            <ZoomOut size={14} />
          </IconButton>
          <input
            type="range"
            className="bc-range w-24"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={2}
            value={zoom}
            title="Масштаб таймлайна (или Ctrl + колесо мыши)"
            onChange={(e) => setZoom(Number(e.target.value))}
          />
          <IconButton
            tip="Приблизить таймлайн"
            className="h-7 w-7 px-0"
            onClick={() => setZoom(zoom * 1.25)}
          >
            <ZoomIn size={14} />
          </IconButton>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="relative flex-1 overflow-auto"
      >
        <div style={{ width: HEADER_WIDTH + timelineWidth, minHeight: '100%' }} className="relative">
          <div className="sticky top-0 z-30 flex border-b border-line bg-panel" style={{ height: RULER_HEIGHT }}>
            <div
              style={{ width: HEADER_WIDTH }}
              className="sticky left-0 z-40 flex shrink-0 items-center justify-between border-r border-line bg-panel px-3 text-xs font-semibold text-mute"
            >
              <span>Дорожки ({project.tracks.length})</span>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setAddMenuOpen((v) => !v)}
                  title="Добавить новую дорожку"
                  className="flex items-center gap-1 rounded-md bg-panel2 px-2 py-1 text-xs font-semibold text-ink hover:bg-accent hover:text-white"
                >
                  <Plus size={13} />
                  <span>Добавить</span>
                </button>
                {addMenuOpen && (
                  <div className="absolute left-0 top-8 z-50 w-44 rounded-xl border border-line bg-panel2 p-1.5 shadow-clip">
                    {ADD_TRACK_TYPES.map((type) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => {
                          const id = addTrack(type);
                          setSelectedTrack(id);
                          setAddMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-ink hover:bg-line"
                      >
                        <TrackIcon type={type} size={14} />
                        <span>{TRACK_TYPE_META[type].label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div
              onPointerDown={startRulerDrag}
              onPointerMove={moveRulerDrag}
              onLostPointerCapture={() => { rulerDrag.current = null; }}
              title="Щёлкни для перемотки. Shift + перетаскивание задаёт петлю."
              style={{ width: timelineWidth }}
              className="relative cursor-pointer touch-none select-none bg-bg/60"
            >
              {loop.enabled && (
                <div
                  style={{
                    left: loop.startBeat * zoom,
                    width: Math.max(4, (loop.endBeat - loop.startBeat) * zoom),
                  }}
                  className="absolute top-0 z-10 h-2.5 bg-accent/75"
                >
                  {(['start', 'end'] as const).map((edge) => (
                    <button
                      type="button"
                      key={edge}
                      data-loop-edge={edge}
                      aria-label={edge === 'start' ? 'Начало петли' : 'Конец петли'}
                      title={edge === 'start' ? 'Потяни начало петли' : 'Потяни конец петли'}
                      onKeyDown={(event) => nudgeLoop(event, edge)}
                      className={`absolute top-0 h-3 w-3 cursor-ew-resize rounded-sm bg-accent ring-1 ring-white/60 hover:bg-white ${edge === 'start' ? 'left-0' : 'right-0'}`}
                    />
                  ))}
                </div>
              )}
              {Array.from({ length: totalBeats }, (_, beat) => {
                const isBar = beat % beatsPerBar === 0;
                return (
                  <div
                    key={beat}
                    style={{ left: beat * zoom }}
                    className={[
                      'pointer-events-none absolute bottom-0 border-l',
                      isBar ? 'h-full border-line' : 'h-2.5 border-line/50',
                    ].join(' ')}
                  >
                    {isBar && (
                      <span className="ml-1.5 font-mono text-[11px] font-semibold text-mute">
                        {rulerMode === 'time' ? (beat * 60 / project.bpm).toFixed(2) + ' с' : beat / beatsPerBar + 1}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {project.tracks.map((track, trackIdx) => {
            const meta = TRACK_TYPE_META[track.type];
            const isSelectedTrack = selectedTrackId === track.id;

            return (
              <div
                key={track.id}
                style={{ height: TRACK_HEIGHT }}
                className="flex border-b border-line/70"
              >
                <div
                  style={{ width: HEADER_WIDTH }}
                  onClick={() => setSelectedTrack(track.id)}
                  className={[
                    'sticky left-0 z-20 flex shrink-0 flex-col justify-between border-r border-line px-2.5 py-2 transition-colors',
                    isSelectedTrack ? 'bg-panel2' : 'bg-panel',
                  ].join(' ')}
                >
                  <div className="flex items-center gap-2">
                    <span
                      style={{ backgroundColor: meta.color }}
                      className="h-4 w-1 shrink-0 rounded-full"
                    />
                    <TrackIcon type={track.type} size={14} />
                    <input
                      type="text"
                      value={track.name}
                      onChange={(e) => updateTrack(track.id, { name: e.target.value })}
                      className="min-w-0 flex-1 truncate bg-transparent text-xs font-semibold text-ink outline-none focus:rounded focus:bg-bg focus:px-1"
                    />
                    {project.tracks.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeTrack(track.id);
                        }}
                        title="Удалить дорожку"
                        className="rounded p-1 text-mute hover:bg-red-500/20 hover:text-red-400"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      title="Заглушить дорожку (Mute)"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateTrack(track.id, { muted: !track.muted });
                      }}
                      className={[
                        'h-6 w-6 rounded text-[11px] font-bold',
                        track.muted ? 'bg-red-500 text-white' : 'bg-bg text-mute hover:text-ink',
                      ].join(' ')}
                    >
                      M
                    </button>
                    <button
                      type="button"
                      title="Слушать только эту дорожку (Solo)"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateTrack(track.id, { solo: !track.solo });
                      }}
                      className={[
                        'h-6 w-6 rounded text-[11px] font-bold',
                        track.solo ? 'bg-track-sfx text-bg' : 'bg-bg text-mute hover:text-ink',
                      ].join(' ')}
                    >
                      S
                    </button>
                    <button
                      type="button"
                      title="Открыть эффекты этой дорожки"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedTrack(track.id);
                        setLibraryTab('effects');
                      }}
                      className={[
                        'flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-semibold',
                        track.effects.some((fx) => fx.enabled)
                          ? 'bg-accent/25 text-accent'
                          : 'bg-bg text-mute hover:text-ink',
                      ].join(' ')}
                    >
                      <Sparkles size={11} />
                      <span>{track.effects.length > 0 ? track.effects.length : 'FX'}</span>
                    </button>
                    <input
                      type="range"
                      className="bc-range ml-auto w-20"
                      onPointerDown={(e) => useProjectStore.getState().beginEditGesture(e.pointerId)}
                      min={0}
                      max={1.5}
                      step={0.02}
                      value={track.volume}
                      title={`Громкость дорожки: ${Math.round(track.volume * 100)}%`}
                      onChange={(e) => updateTrack(track.id, { volume: Number(e.target.value) })}
                    />
                  </div>
                </div>

                <div
                  style={{ width: timelineWidth }}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes('application/x-bcut-asset')) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'copy';
                    }
                  }}
                  onDrop={(e) => handleTrackDrop(e, track)}
                  onPointerDown={() => {
                    setSelection([]);
                    setSelectedTrack(track.id);
                  }}
                  className={[
                    'relative',
                    trackIdx % 2 === 0 ? 'bg-bg' : 'bg-panel/25',
                    tool === 'scissors' ? 'cursor-crosshair' : 'cursor-default',
                  ].join(' ')}
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      backgroundImage: 'linear-gradient(to right, #2e2e3aaa 1px, transparent 1px), linear-gradient(to right, #2e2e3a33 1px, transparent 1px)',
                      backgroundSize: `${zoom * beatsPerBar}px 100%, ${zoom}px 100%`,
                    }}
                  />
                  {track.clips.map((clip) => (
                    <TimelineClip
                      key={clip.id}
                      clip={clip}
                      asset={assetsById.get(clip.assetId)}
                      trackIndex={trackIdx}
                      color={meta.color}
                      selected={selectedClipIds.includes(clip.id)}
                      showHandles={tool === 'select'}
                      zoom={zoom}
                      bpm={project.bpm}
                      height={TRACK_HEIGHT - 36}
                      onDrag={startClipDrag}
                    />
                  ))}
                </div>
              </div>
            );
          })}

          <TimelinePlayhead zoom={zoom} headerWidth={HEADER_WIDTH} />
        </div>
      </div>
    </div>
  );
}
