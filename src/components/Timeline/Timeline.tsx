import { insertRecordedSound, RECORDED_SOUND_DRAG } from '../../services/recordedSoundService';
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  CheckSquare,
  Copy,
  Magnet,
  Mic,
  MousePointer2,
  Plus,
  RotateCcw,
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
import { MAX_ZOOM, MIN_ZOOM, toast, useUIStore } from '@store/useUIStore';
import { transportSeek } from '../../services/audioRuntime';
import { reverseClip, normalizeClip } from '../../services/clipEditingService';
import { addAssetToTimeline, trimSilenceOnClip } from '../../services/mediaService';
import { IconButton } from '../common/IconButton';
import { TrackIcon } from '../common/TrackIcon';
import { TimelineClip, type ClipDragMode, type ClipVisualOverride } from './TimelineClip';
import { TimelinePlayhead } from './TimelinePlayhead';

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

interface MarqueeBox {
  startX: number;
  startY: number;
  curX: number;
  curY: number;
}

interface ContextMenuState {
  x: number;
  y: number;
  clip: AudioClip;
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
  const trackHeight = useUIStore((s) => s.trackHeight);
  const waveformStyle = useUIStore((s) => s.waveformStyle);
  const followPlayhead = useUIStore((s) => s.followPlayhead);
  const confirmDelete = useUIStore((s) => s.confirmDelete);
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
  const tracksAreaRef = useRef<HTMLDivElement | null>(null);
  const cancelDrag = useRef<(() => void) | null>(null);
  const rulerDrag = useRef<{ id: number; mode: 'seek' | 'start' | 'end' | 'range'; anchor: number; limit: number } | null>(null);

  const [viewport, setViewport] = useState({ left: 0, right: 1024 });
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [dragOverrides, setDragOverrides] = useState<Record<string, ClipVisualOverride>>({});
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const onWheel = (event: WheelEvent): void => {
      if (event.ctrlKey) {
        event.preventDefault();
        const ui = useUIStore.getState();
        ui.setZoom(ui.zoom * (event.deltaY < 0 ? 1.15 : 0.87));
      } else if (event.shiftKey && event.deltaY !== 0) {
        event.preventDefault();
        scroll.scrollLeft += event.deltaY;
      }
    };
    scroll.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      scroll.removeEventListener('wheel', onWheel);
      cancelDrag.current?.();
    };
  }, []);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const measure = () => {
      const block = 256;
      const left = Math.max(0, Math.floor(scroll.scrollLeft / block) * block - block);
      const right = Math.ceil((scroll.scrollLeft + Math.max(0, scroll.clientWidth - HEADER_WIDTH)) / block) * block + block;
      setViewport((current) => current.left === left && current.right === right ? current : { left, right });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroll);
    scroll.addEventListener('scroll', measure, { passive: true });
    return () => { observer.disconnect(); scroll.removeEventListener('scroll', measure); };
  }, []);

  useEffect(() => {
    if (!followPlayhead) return;
    return useTransportStore.subscribe(({ status, positionBeat }) => {
      const scroll = scrollRef.current;
      if (status !== 'playing' || !scroll) return;
      const playheadX = positionBeat * zoom;
      const width = scroll.clientWidth - HEADER_WIDTH;
      if (width <= 0) return;
      if (playheadX > scroll.scrollLeft + width * .88) scroll.scrollLeft = Math.max(0, playheadX - width * .15);
      else if (playheadX < scroll.scrollLeft) scroll.scrollLeft = Math.max(0, playheadX - 32);
    });
  }, [followPlayhead, zoom]);

  // Закрытие контекстного меню по клику вне
  useEffect(() => {
    if (!contextMenu) return;
    const close = (): void => setContextMenu(null);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [contextMenu]);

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

  const selectAllClips = useCallback((): void => {
    const all = useProjectStore.getState().project.tracks.flatMap((t) => t.clips.map((c) => c.id));
    setSelection(all);
    if (all.length > 0) toast.info(`Выделено клипов: ${all.length}`);
  }, [setSelection]);

  const handleDeleteClips = useCallback((ids: string[]): void => {
    if (ids.length === 0) return;
    if (confirmDelete && !window.confirm(`Удалить выбранные клипы (${ids.length} шт.)?`)) return;
    removeClips(ids);
    setSelection([]);
  }, [confirmDelete, removeClips, setSelection]);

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

  // Выделение рамкой (Marquee) мышкой по пустому пространству дорожек
  const startMarquee = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || !event.isPrimary) return;
    const container = tracksAreaRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const startX = Math.max(0, event.clientX - rect.left);
    const startY = Math.max(0, event.clientY - rect.top);
    const additive = event.shiftKey || event.ctrlKey || event.metaKey;
    const initialSelection = additive ? [...useUIStore.getState().selectedClipIds] : [];
    if (!additive) setSelection([]);

    const pointerId = event.pointerId;
    let active = false;

    const computeHits = (box: MarqueeBox): string[] => {
      const minX = Math.min(box.startX, box.curX);
      const maxX = Math.max(box.startX, box.curX);
      const minY = Math.min(box.startY, box.curY);
      const maxY = Math.max(box.startY, box.curY);
      const curZoom = useUIStore.getState().zoom;
      const curTrackH = useUIStore.getState().trackHeight;
      const minBeat = minX / curZoom;
      const maxBeat = maxX / curZoom;
      const tracks = useProjectStore.getState().project.tracks;
      const hitSet = new Set<string>(initialSelection);

      tracks.forEach((track, tIdx) => {
        const y0 = tIdx * curTrackH;
        const y1 = y0 + curTrackH;
        if (y1 < minY || y0 > maxY) return;
        for (const c of track.clips) {
          const cEnd = c.startBeat + c.durationBeats;
          if (cEnd >= minBeat && c.startBeat <= maxBeat) {
            hitSet.add(c.id);
          }
        }
      });
      return Array.from(hitSet);
    };

    const onMove = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointerId) return;
      const curX = Math.max(0, ev.clientX - rect.left);
      const curY = Math.max(0, ev.clientY - rect.top);
      if (!active && Math.hypot(curX - startX, curY - startY) < 5) return;
      active = true;
      const box = { startX, startY, curX, curY };
      setMarquee(box);
      setSelection(computeHits(box));
    };

    const cleanup = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      setMarquee(null);
    };

    const onEnd = (ev: PointerEvent): void => {
      if (ev.pointerId === pointerId) cleanup();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  };

  // Оптимизированный драг клипа: во время pointermove меняем только dragOverrides (без дергания Zustand/Scheduler!), коммит на pointerup
  const startClipDrag = useCallback((
    e: React.PointerEvent, clip: AudioClip, trackIndex: number, mode: ClipDragMode,
  ): void => {
    e.stopPropagation();
    if (e.button !== 0 || !e.isPrimary) return;
    setContextMenu(null);

    const ui = useUIStore.getState();
    const store = useProjectStore.getState();
    const { tracks, timeSignature } = store.project;
    const { tool: activeTool, snapMode: activeSnap, zoom: activeZoom } = ui;

    if (activeTool === 'scissors' && mode === 'move') {
      const cutBeat = snapBeat(clientXToBeat(e.clientX), activeSnap, timeSignature[0]);
      const res = store.splitClip(clip.id, cutBeat);
      if (res) ui.setSelection([res[1]]);
      return;
    }

    cancelDrag.current?.();

    const toggleMulti = e.shiftKey || e.ctrlKey || e.metaKey;
    let groupIds: string[];
    if (toggleMulti && mode === 'move') {
      const exists = ui.selectedClipIds.includes(clip.id);
      groupIds = exists
        ? ui.selectedClipIds.filter((id) => id !== clip.id)
        : [...ui.selectedClipIds, clip.id];
      ui.setSelection(groupIds);
      if (!exists) ui.setSelectedTrack(tracks[trackIndex]?.id ?? null);
      if (groupIds.length === 0) return;
    } else if (ui.selectedClipIds.includes(clip.id) && mode === 'move' && ui.selectedClipIds.length > 1) {
      groupIds = [...ui.selectedClipIds];
    } else {
      groupIds = [clip.id];
      ui.setSelection(groupIds);
    }

    ui.setSelectedTrack(tracks[trackIndex]?.id ?? null);
    const { clientX: startX, clientY: startY, pointerId } = e;
    const origStart = clip.startBeat;
    const origEnd = clip.startBeat + clip.durationBeats;
    const groupClips: Array<{ clip: AudioClip; trackIndex: number }> = [];
    for (let t = 0; t < tracks.length; t++) {
      for (const c of tracks[t].clips) {
        if (groupIds.includes(c.id)) groupClips.push({ clip: c, trackIndex: t });
      }
    }

    const edgeTargets = tracks.flatMap((track) => track.clips.flatMap((part) =>
      groupIds.includes(part.id) ? [] : [part.startBeat, part.startBeat + part.durationBeats]));
    edgeTargets.push(useTransportStore.getState().positionBeat);
    const EDGE_PIXELS = 8;
    const currentTrackH = ui.trackHeight;
    let hasMoved = false;
    let lastProposal: {
      moves?: Array<{ clipId: string; trackId: string; startBeat: number }>;
      trimLeftBeat?: number;
      trimRightBeat?: number;
      targetTrackId?: string;
    } = {};

    const onMove = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointerId) return;
      if (!hasMoved && Math.abs(ev.clientX - startX) < 3 && Math.abs(ev.clientY - startY) < 3) return;
      hasMoved = true;

      const deltaBeats = (ev.clientX - startX) / activeZoom;
      const curSnap = ev.altKey ? 'off' : activeSnap;
      const snap = (beat: number, width = 0): number => {
        const grid = snapBeat(beat, curSnap, timeSignature[0]);
        if (!ui.edgeSnap || curSnap === 'off') return grid;
        let bestDistance = EDGE_PIXELS / activeZoom;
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

      const nextOverrides: Record<string, ClipVisualOverride> = {};

      if (mode === 'move') {
        const snappedLead = snap(origStart + deltaBeats, clip.durationBeats);
        const minGroupStart = Math.min(...groupClips.map((item) => item.clip.startBeat));
        const clampedDeltaBeat = Math.max(-minGroupStart, snappedLead - origStart);

        const rawTrackDelta = Math.round((ev.clientY - startY) / currentTrackH);
        const minTrack = Math.min(...groupClips.map((item) => item.trackIndex));
        const maxTrack = Math.max(...groupClips.map((item) => item.trackIndex));
        const trackDelta = clamp(rawTrackDelta, -minTrack, tracks.length - 1 - maxTrack);

        const moves: Array<{ clipId: string; trackId: string; startBeat: number }> = [];
        for (const item of groupClips) {
          const targetIdx = item.trackIndex + trackDelta;
          const targetTrack = tracks[targetIdx];
          const nextStart = Math.max(0, item.clip.startBeat + clampedDeltaBeat);
          nextOverrides[item.clip.id] = {
            startBeat: nextStart,
            durationBeats: item.clip.durationBeats,
            trackOffset: trackDelta * currentTrackH,
          };
          if (targetTrack) {
            moves.push({ clipId: item.clip.id, trackId: targetTrack.id, startBeat: nextStart });
          }
        }
        lastProposal = {
          moves,
          targetTrackId: tracks[clamp(trackIndex + trackDelta, 0, tracks.length - 1)]?.id,
        };
      } else if (mode === 'trimLeft') {
        const spb = 60 / store.project.bpm;
        const secPerBeat = spb * clip.playbackRate;
        const minStart = Math.max(0, origStart - clip.offsetSeconds / secPerBeat);
        const nextStart = clamp(snap(origStart + deltaBeats), minStart, Math.max(minStart, origEnd - 0.05));
        nextOverrides[clip.id] = { startBeat: nextStart, durationBeats: origEnd - nextStart };
        lastProposal = { trimLeftBeat: nextStart };
      } else {
        const nextEnd = Math.max(origStart + 0.05, snap(origEnd + deltaBeats));
        nextOverrides[clip.id] = { startBeat: origStart, durationBeats: nextEnd - origStart };
        lastProposal = { trimRightBeat: nextEnd };
      }

      setDragOverrides(nextOverrides);
    };

    const cleanup = (commit: boolean): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      window.removeEventListener('blur', onBlurCancel);
      setDragOverrides({});
      cancelDrag.current = null;

      if (commit && hasMoved) {
        if (lastProposal.moves && lastProposal.moves.length > 0) {
          store.moveClips(lastProposal.moves);
          if (lastProposal.targetTrackId) ui.setSelectedTrack(lastProposal.targetTrackId);
        } else if (lastProposal.trimLeftBeat !== undefined) {
          store.trimClipLeft(clip.id, lastProposal.trimLeftBeat);
        } else if (lastProposal.trimRightBeat !== undefined) {
          store.trimClipRight(clip.id, lastProposal.trimRightBeat);
        }
      }
    };

    const onEnd = (event: PointerEvent): void => {
      if (event.pointerId === pointerId) cleanup(true);
    };
    const onBlurCancel = (): void => cleanup(false);

    cancelDrag.current = () => cleanup(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    window.addEventListener('blur', onBlurCancel);
  }, [clientXToBeat]);

  const handleClipContextMenu = useCallback((e: MouseEvent, clip: AudioClip): void => {
    e.preventDefault();
    e.stopPropagation();
    const ui = useUIStore.getState();
    if (!ui.selectedClipIds.includes(clip.id)) {
      ui.setSelection([clip.id]);
    }
    setContextMenu({ x: e.clientX, y: e.clientY, clip });
  }, []);

  const handleTrackDrop = (e: React.DragEvent, track: Track): void => {
    const assetId = e.dataTransfer.getData('application/x-bcut-asset');
    const recordingId = e.dataTransfer.getData(RECORDED_SOUND_DRAG);
    if (!assetId && !recordingId) return;
    e.preventDefault();
    e.stopPropagation();
    const dropBeat = snapBeat(clientXToBeat(e.clientX), snapMode, beatsPerBar);
    if (recordingId) void insertRecordedSound(recordingId, track.id, dropBeat);
    else addAssetToTimeline(assetId, track.id, dropBeat);
    setSelectedTrack(track.id);
  };

  const singleSelectedId = selectedClipIds.length === 1 ? selectedClipIds[0] : null;
  const totalClipsCount = project.tracks.reduce((sum, t) => sum + t.clips.length, 0);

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

          {totalClipsCount > 0 && (
            <IconButton
              tip="Выделить все клипы (Ctrl+A) или обведи рамкой мышкой"
              active={selectedClipIds.length === totalClipsCount && totalClipsCount > 0}
              className="h-8 px-2 text-xs"
              onClick={selectAllClips}
            >
              <CheckSquare size={14} />
              <span className="hidden md:inline">Выделить всё</span>
            </IconButton>
          )}

          <div className="mx-1 h-5 w-px bg-line" />

          <button
            type="button"
            aria-label="Магнит"
            aria-pressed={snapMode !== 'off'}
            title="Магнит · Alt временно отключает привязку"
            onClick={() => setSnapMode(snapMode === 'off' ? 'sixteenth' : 'off')}
            className={`rounded-lg px-2 py-1.5 ${snapMode === 'off' ? 'bg-panel2 text-mute' : 'bg-accent/30 text-accent'}`}
          >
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
              <span className="hidden rounded bg-accent/20 px-1.5 py-0.5 text-[11px] font-semibold text-accent xl:inline">
                Выбрано: {selectedClipIds.length}
              </span>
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
                onClick={() => handleDeleteClips(selectedClipIds)}
              >
                <Trash2 size={14} />
              </IconButton>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <IconButton tip="Отдалить таймлайн" className="h-7 w-7 px-0" onClick={() => setZoom(zoom * 0.8)}>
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
          <IconButton tip="Приблизить таймлайн" className="h-7 w-7 px-0" onClick={() => setZoom(zoom * 1.25)}>
            <ZoomIn size={14} />
          </IconButton>
        </div>
      </div>

      <div ref={scrollRef} className="relative flex-1 overflow-auto">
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

          <div className="relative flex">
            {/* Левые заголовки дорожек */}
            <div style={{ width: HEADER_WIDTH }} className="sticky left-0 z-20 shrink-0 bg-panel">
              {project.tracks.map((track) => {
                const meta = TRACK_TYPE_META[track.type];
                const isSelectedTrack = selectedTrackId === track.id;
                return (
                  <div
                    key={track.id}
                    style={{ height: trackHeight }}
                    onClick={() => setSelectedTrack(track.id)}
                    className={[
                      'flex flex-col justify-between border-b border-r border-line px-2.5 py-2 transition-colors',
                      isSelectedTrack ? 'bg-panel2' : 'bg-panel',
                    ].join(' ')}
                  >
                    <div className="flex items-center gap-2">
                      <span style={{ backgroundColor: meta.color }} className="h-4 w-1 shrink-0 rounded-full" />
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
                          track.solo ? 'bg-track-sfx text-[#121216]' : 'bg-bg text-mute hover:text-ink',
                        ].join(' ')}
                      >
                        S
                      </button>
                      <button
                        type="button"
                        title="Эффекты и эквалайзер дорожки"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedTrack(track.id);
                          setLibraryTab('effects');
                        }}
                        className={[
                          'flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-semibold',
                          track.effects.some((fx) => fx.enabled) || track.eq?.enabled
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
                );
              })}
            </div>

            {/* Область дорожек и клипов с поддержкой Marquee-выделения рамкой */}
            <div
              ref={tracksAreaRef}
              style={{ width: timelineWidth }}
              onPointerDown={startMarquee}
              className="relative isolate z-0 select-none"
            >
              {project.tracks.map((track, trackIdx) => {
                const meta = TRACK_TYPE_META[track.type];
                return (
                  <div
                    key={track.id}
                    style={{ height: trackHeight }}
                    onDragOver={(e) => {
                      if (e.dataTransfer.types.includes('application/x-bcut-asset') || e.dataTransfer.types.includes(RECORDED_SOUND_DRAG)) {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'copy';
                      }
                    }}
                    onDrop={(e) => handleTrackDrop(e, track)}
                    onPointerDown={() => setSelectedTrack(track.id)}
                    className={[
                      'relative border-b border-line/70',
                      trackIdx % 2 === 0 ? 'bg-bg' : 'bg-panel/25',
                      tool === 'scissors' ? 'cursor-crosshair' : 'cursor-default',
                    ].join(' ')}
                  >
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        backgroundImage:
                          'linear-gradient(to right, rgb(var(--bc-line) / 0.65) 1px, transparent 1px), linear-gradient(to right, rgb(var(--bc-line) / 0.25) 1px, transparent 1px)',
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
                        height={trackHeight - 36}
                        waveformStyle={waveformStyle}
                        viewport={viewport}
                        override={dragOverrides[clip.id]}
                        onDrag={startClipDrag}
                        onContextMenu={handleClipContextMenu}
                      />
                    ))}
                  </div>
                );
              })}

              {marquee && (
                <div
                  aria-hidden="true"
                  style={{
                    left: Math.min(marquee.startX, marquee.curX),
                    top: Math.min(marquee.startY, marquee.curY),
                    width: Math.abs(marquee.curX - marquee.startX),
                    height: Math.abs(marquee.curY - marquee.startY),
                  }}
                  className="pointer-events-none absolute z-30 rounded border border-accent bg-accent/20"
                />
              )}
            </div>
          </div>

          <TimelinePlayhead zoom={zoom} headerWidth={HEADER_WIDTH} />
        </div>
      </div>

      {/* Контекстное меню клипа в стиле CapCut / FL Studio */}
      {contextMenu && (
        <div
          style={{ left: Math.min(contextMenu.x, window.innerWidth - 220), top: Math.min(contextMenu.y, window.innerHeight - 280) }}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed z-[95] grid w-52 gap-0.5 rounded-xl border border-line bg-panel2 p-1.5 text-xs shadow-clip"
        >
          <button
            type="button"
            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-line"
            onClick={() => {
              const parts = useProjectStore.getState().splitClip(contextMenu.clip.id, useTransportStore.getState().positionBeat);
              if (parts) setSelection([parts[1]]);
              else toast.info('Поставь курсор внутри клипа, чтобы разрезать.');
              setContextMenu(null);
            }}
          >
            <Scissors size={13} /> Разрезать по курсору (S)
          </button>
          <button
            type="button"
            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-line"
            onClick={() => {
              const created = duplicateClips(selectedClipIds.length ? selectedClipIds : [contextMenu.clip.id]);
              if (created.length) setSelection(created);
              setContextMenu(null);
            }}
          >
            <Copy size={13} /> Дублировать (Ctrl+D)
          </button>
          <button
            type="button"
            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-line"
            onClick={() => {
              reverseClip(contextMenu.clip.id);
              setContextMenu(null);
            }}
          >
            <RotateCcw size={13} /> Развернуть звук
          </button>
          <button
            type="button"
            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-line"
            onClick={() => {
              normalizeClip(contextMenu.clip.id);
              setContextMenu(null);
            }}
          >
            <Wand2 size={13} /> Выровнять громкость
          </button>
          <button
            type="button"
            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-track-vocal hover:bg-line"
            onClick={() => {
              setSelection([contextMenu.clip.id]);
              useUIStore.getState().setDrawerTab('enjoykin');
              useUIStore.getState().setDrawerOpen(true);
              setContextMenu(null);
            }}
          >
            <Mic size={13} /> Спеть фразу (Enjoykin)
          </button>
          <button
            type="button"
            className="flex items-center gap-2 rounded-lg border-t border-line px-2.5 py-1.5 text-left text-red-400 hover:bg-red-500/20"
            onClick={() => {
              handleDeleteClips(selectedClipIds.length ? selectedClipIds : [contextMenu.clip.id]);
              setContextMenu(null);
            }}
          >
            <Trash2 size={13} /> Удалить ({selectedClipIds.length || 1})
          </button>
        </div>
      )}
    </div>
  );
}
