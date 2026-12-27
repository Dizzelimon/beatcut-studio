import { zoomAt } from '../shared/videoMotion';
import {normalizedFX} from '../shared/nativeFX';
import {checkGame} from '../shared/gameAudio';
import {busNames,busPath} from '../shared/mixer';
import { parseVisualizerScene, type VisualizerScene } from '@shared/visualizer';
import { AudioEngine } from '@audio/AudioEngine';
import { createDefaultBeatPattern, isBeatPattern } from '@audio/BeatMakerEngine';
import { createDefaultJamPads } from '@audio/JamPadsEngine';
import { clearStretchedCacheForAssets } from '@audio/StretchedBufferCache';
import { useUIStore } from './useUIStore';
import { create } from 'zustand';
import {
  DEFAULT_TRACK_COMPRESSOR,
  DEFAULT_TRACK_EQ,
  MAX_BPM,
  MIN_BPM,
  TRACK_TYPE_META,
  clamp,
  createEmptyProject,
  createId,
  createTrack,
} from '@shared/defaults';
import { isInstrumentSequence } from '@shared/types/instrument';
import type {
  AudioClip,
  BeatPattern,
  JamPadSlot,
  MediaAsset,
  MusicalScale,
  Project,
  Track,
  TrackCompressorSettings,
  TrackEffect,
  AutomationParam,
  AutomationPoint,
  TrackEqSettings,
  TrackRoutingSettings,
  TrackType,
} from '@shared/types/project';

export type TrackPatch = Partial<Pick<Track, 'name' | 'volume' | 'pan' | 'muted' | 'solo' | 'locked' | 'color' | 'effects' | 'nativeFX' | 'programFX' | 'bypassProgramFX' | 'dsp' | 'eq' | 'compressor' | 'routing' | 'automation'>>;
export type ClipPatch = Partial<Omit<AudioClip, 'id' | 'assetId'>>;
export interface ClipMove {
  clipId: string;
  trackId: string;
  startBeat: number;
}

interface ProjectState {
  project: Project;
  filePath: string | null;
  dirty: boolean;
  session: number;
  past: Project[];
  future: Project[];
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  beginEditGesture: (pointerId: number) => void;
  endEditGesture: (pointerId?: number) => void;
  batchEdits: (edit: () => void) => void;

  commitDraft: (before: Project, after: Project) => void;
  newProject: () => void;
  insertArrangement: (addition: Project) => void;
  loadProject: (project: Project, filePath: string | null, recovered?: boolean) => void;
  markSaved: (filePath: string, snapshot: Project) => void;

  setVisualizer: (scene: VisualizerScene, field?: string) => void;
  setProjectName: (name: string) => void;
  setGameAudio: (value:Project['gameAudio'])=>void;
  setMixer: (mixer:NonNullable<Project['mixer']>)=>void;
  setMasterVolume: (volume: number) => void;
  setBpm: (bpm: number, adaptClips?: boolean) => void;
  setScale: (scale: MusicalScale) => void;

  addTrack: (type: TrackType, customName?: string) => string;
  removeTrack: (trackId: string) => void;
  moveTrack: (trackId: string, delta: number) => void;
  updateTrack: (trackId: string, patch: TrackPatch) => void;
  updateTrackEq: (trackId: string, patch: Partial<TrackEqSettings>) => void;
  updateTrackCompressor: (trackId: string, patch: Partial<TrackCompressorSettings>) => void;
  updateTrackRouting: (trackId: string, patch: Partial<TrackRoutingSettings>) => void;
  setTrackAutomation: (trackId: string, param: AutomationParam, points: AutomationPoint[], enabled?: boolean, links?: AutomationParam[]) => void;

  addTrackEffect: (trackId: string, presetId: string, intensity?: number) => string;
  updateTrackEffect: (
    trackId: string,
    effectId: string,
    patch: Partial<Pick<TrackEffect, 'enabled' | 'intensity'>>,
  ) => void;
  removeTrackEffect: (trackId: string, effectId: string) => void;

  setJamPads: (pads: JamPadSlot[]) => void;
  updateJamPad: (padId: string, patch: Partial<Omit<JamPadSlot, 'id'>>) => void;
  setBeatPatterns: (patterns: BeatPattern[]) => void;
  updateBeatPattern: (patternId: string, updater: (pat: BeatPattern) => BeatPattern) => void;
  addBeatPattern: (copyFromId?: string) => string;
  removeBeatPattern: (patternId: string) => void;

  addStarterAssets: (assets: MediaAsset[], pads?: JamPadSlot[]) => void;
  addAsset: (asset: MediaAsset) => void;
  replaceAssets: (assets: MediaAsset[]) => void;
  removeAsset: (assetId: string) => void;

  addClip: (trackId: string, clip: AudioClip) => void;
  updateClip: (clipId: string, patch: ClipPatch) => void;
  replaceClipAsset: (clipId: string, newAssetId: string, newName?: string, resetOffset?: boolean) => void;
  moveClips: (moves: ClipMove[]) => void;
  removeClips: (clipIds: string[]) => void;
  duplicateClips: (clipIds: string[]) => string[];
  splitClip: (clipId: string, atBeat: number) => [string, string] | null;
  trimClipLeft: (clipId: string, newStartBeat: number) => void;
  trimClipRight: (clipId: string, newEndBeat: number) => void;
}

function mapClips(project: Project, fn: (clip: AudioClip, track: Track) => AudioClip | null): Project {
  let anyChanged = false;
  const tracks = project.tracks.map((track) => {
    let changed = false;
    const next: AudioClip[] = [];
    for (const clip of track.clips) {
      const result = fn(clip, track);
      if (result !== clip) changed = true;
      if (result) next.push(result);
    }
    if (!changed) return track;
    anyChanged = true;
    return { ...track, clips: next };
  });
  return anyChanged ? { ...project, tracks } : project;
}

function findClip(project: Project, clipId: string): { clip: AudioClip; track: Track } | null {
  for (const track of project.tracks) {
    const clip = track.clips.find((c) => c.id === clipId);
    if (clip) return { clip, track };
  }
  return null;
}

export function clipMinimumBeats(bpm: number): number {
  return bpm / 60_000;
}

function sanitizeClip(c: AudioClip, bpm: number): AudioClip {
  const durationBeats = Math.max(clipMinimumBeats(bpm), c.durationBeats);
  return {
    ...c,
    startBeat: Math.max(0, c.startBeat),
    durationBeats,
    offsetSeconds: Math.max(0, c.offsetSeconds),
    gain: clamp(c.gain, 0, 2),
    fadeInBeats: clamp(c.fadeInBeats, 0, durationBeats),
    fadeOutBeats: clamp(c.fadeOutBeats, 0, durationBeats),
    playbackRate: clamp(c.playbackRate, 0.25, 4),
    pitchSemitones: clamp(c.pitchSemitones, -24, 24),
  };
}

const HISTORY_LIMIT = 50;
const COALESCE_MS = 350;
const emptyHistory = { past: [], future: [], canUndo: false, canRedo: false };

const LEGACY_DEFAULT_NAMES = new Map([
  ['Мемы и звуки', 'Звуковые эффекты'],
  ['Клэп / Мем', 'Клэп / Эффект'],
  ['Мем / Крик', 'Звуковой акцент'],
  ['Мемный бас-дроп', 'Бас-дроп'],
]);

function updateDefaultName(name: string): string {
  return LEGACY_DEFAULT_NAMES.get(name) ?? name;
}

function withProjectDefaults(project: Project): Project {
  if(project.gameAudio!==undefined)checkGame(project.gameAudio);
  if(project.mixer)for(const id of busNames)busPath(project.mixer,id);
  const beatPatterns = project.beatPatterns?.length ? project.beatPatterns : [createDefaultBeatPattern()];
  const jamPads = project.jamPads?.length ? project.jamPads : createDefaultJamPads();
  return {
    ...project,
    visualizer: parseVisualizerScene(project.visualizer),
    tracks: project.tracks.map((track) => ({
      ...track,
      ...(track.nativeFX ? {nativeFX:normalizedFX(track.nativeFX)} : {}),
      name: updateDefaultName(track.name),
      eq: track.eq ?? { ...DEFAULT_TRACK_EQ },
      compressor: track.compressor ?? { ...DEFAULT_TRACK_COMPRESSOR },
      clips: track.clips.map((clip) => ({
        ...clip, name: updateDefaultName(clip.name),
        midiData: isInstrumentSequence(clip.midiData) ? clip.midiData : undefined,
      })),
    })),
    assets: project.assets.map((asset) => ({
      ...asset,
      name: updateDefaultName(asset.name),
      instrument: isInstrumentSequence(asset.instrument) ? asset.instrument : undefined,
      beatPattern: isBeatPattern(asset.beatPattern) ? asset.beatPattern : undefined,
    })),
    beatPatterns: beatPatterns.map((pattern) => ({
      ...pattern,
      swing: pattern.swing ?? 0,
      lanes: pattern.lanes.map((lane) => ({ ...lane, name: updateDefaultName(lane.name) })),
    })),
    jamPads: jamPads.map((pad) => ({ ...pad, label: updateDefaultName(pad.label), volume: pad.volume ?? 0.9 })),
  };
}

// Short-lived drafts may refer to buffers absent from the undo stack.
export const pinnedTakeBuffers = new Set<string>();
export function pruneBuffersFromState(project: Project, past: Project[], future: Project[]): void {
  const keep = new Set(pinnedTakeBuffers);
  for (const snapshot of [project, ...past, ...future]) {
    for (const asset of snapshot.assets) keep.add(asset.id);
  }
  AudioEngine.instance.pruneBuffers(keep);
  clearStretchedCacheForAssets(keep);
}

export const createProjectStore = (isolated = false) => create<ProjectState>((set, get) => {
  const initial = withProjectDefaults(createEmptyProject());
  let saved: Project | undefined = initial;
  let pointerId: number | undefined;
  let batchKey: string | undefined;
  let lastEdit: { key: string; at: number } | undefined;

  const endGesture = (id?: number): void => {
    if (id !== undefined && id !== pointerId) return;
    pointerId = undefined;
    lastEdit = undefined;
  };

  const reset = (project: Project, filePath: string | null, recovered = false): void => {
    endGesture();
    const next = withProjectDefaults(project);
    saved = recovered ? undefined : next;
    set((s) => ({ ...emptyHistory, session: s.session + 1, project: next, filePath, dirty: recovered }));
    if (!isolated) useUIStore.getState().setActiveBeatPatternIndex(0);
  };

  const mutate = (fn: (p: Project) => Project, key?: string): void => {
    let evicted = false;
    set((s) => {
      const next = fn(s.project);
      if (next === s.project) return s;
      const now = performance.now();
      const editKey = batchKey ?? key;
      const merge = editKey && lastEdit?.key === editKey && !s.canRedo &&
        (batchKey !== undefined || pointerId !== undefined || now - lastEdit.at <= COALESCE_MS);
      lastEdit = editKey ? { key: editKey, at: now } : undefined;
      const rawPast = merge ? s.past : [...s.past, s.project];
      if (rawPast.length > HISTORY_LIMIT) evicted = true;
      const past = rawPast.slice(-HISTORY_LIMIT);
      if (next.assets !== s.project.assets) evicted = true;
      return { project: next, dirty: next !== saved, past, future: [], canUndo: true, canRedo: false };
    });
    if (evicted && !isolated) {
      const state = get();
      pruneBuffersFromState(state.project, state.past, state.future);
    }
  };

  const restore = (direction: 'undo' | 'redo'): void => {
    endGesture();
    const { project, past, future } = get();
    const undo = direction === 'undo';
    const next = (undo ? past : future).at(-1);
    if (!next) return;
    const newPast = undo ? past.slice(0, -1) : [...past, project];
    const newFuture = undo ? [...future, project] : future.slice(0, -1);
    set({
      project: next, dirty: next !== saved, past: newPast, future: newFuture,
      canUndo: newPast.length > 0, canRedo: newFuture.length > 0,
    });
    const ui = useUIStore.getState();
    const clipIds = new Set(next.tracks.flatMap((track) => track.clips.map((clip) => clip.id)));
    ui.setSelection(ui.selectedClipIds.filter((id) => clipIds.has(id)));
    if (!next.tracks.some((track) => track.id === ui.selectedTrackId)) ui.setSelectedTrack(null);
    if (ui.activeBeatPatternIndex >= next.beatPatterns.length) {
      ui.setActiveBeatPatternIndex(Math.max(0, next.beatPatterns.length - 1));
    }
  };

  return {
    ...emptyHistory,
    project: initial,
    filePath: null,
    dirty: false,
    session: 0,

    commitDraft: (before, after) => {
      if (before !== get().project) throw Error('Проект уже изменился. Запроси свежую версию.');
      endGesture();
      mutate(() => after);
    },
    newProject: () => reset(createEmptyProject(), null),
    loadProject: reset,
    insertArrangement: (addition) => mutate(project => ({
      ...project, tracks: [...project.tracks, ...addition.tracks], assets: [...project.assets, ...addition.assets],
      ...(!project.sections?.length ? { sections: addition.sections, autoComposer: addition.autoComposer } : {}),
      ...(!project.tracks.some(t => t.clips.length) ? { bpm: addition.bpm, musicalScale: addition.musicalScale, timeSignature: addition.timeSignature } : {}),
    })),
    markSaved: (filePath, snapshot) => {
      lastEdit = undefined;
      saved = snapshot;
      set((s) => ({ filePath, dirty: s.project !== snapshot }));
    },
    undo: () => restore('undo'),
    redo: () => restore('redo'),
    beginEditGesture: (id) => {
      endGesture();
      pointerId = id;
    },
    endEditGesture: endGesture,
    batchEdits: (edit) => {
      if (batchKey) {
        edit();
        return;
      }
      endGesture();
      batchKey = createId('history');
      try {
        edit();
      } finally {
        batchKey = undefined;
        lastEdit = undefined;
      }
    },

    setVisualizer: (visualizer, field) => mutate((p) => p.visualizer === visualizer ? p : { ...p, visualizer }, field && `visualizer-${field}`),
    setProjectName: (name) => mutate((p) => (p.name === name ? p : { ...p, name }), 'project-name'),
    setGameAudio: (gameAudio)=>mutate(p=>({...p,gameAudio}),'game-audio'),
    setMixer: (mixer)=>mutate(p=>({...p,mixer}),'mixer'),
    setMasterVolume: (volume) => {
      const value = clamp(volume, 0, 1.5);
      mutate((p) => (value === (p.masterVolume ?? 1) ? p : { ...p, masterVolume: value }), 'master-volume');
    },
    setBpm: (bpm, adaptClips = false) => {
      const value = clamp(Math.round(bpm), MIN_BPM, MAX_BPM);
      mutate((p) => {
        if (p.bpm === value) return p;
        const ratio = value / p.bpm;
        if (!adaptClips) return { ...p, bpm: value, tracks:p.tracks.map(t=>t.clips.some(c=>c.midiData&&c.offsetSeconds)
          ?{...t,clips:t.clips.map(c=>c.midiData?{...c,offsetSeconds:c.offsetSeconds/ratio}:c)}:t) };
        const tracks = p.tracks.map((track) => ({
          ...track,
          clips: track.clips.map((clip) => sanitizeClip({
            ...clip,
            startBeat: clip.startBeat * ratio,
            durationBeats: clip.loop ? clip.durationBeats : clip.durationBeats * ratio,
          }, value)),
        }));
        return { ...p, bpm: value, tracks };
      }, 'bpm');
    },
    setScale: (scale) => mutate((p) => ({ ...p, musicalScale: scale })),

    addTrack: (type, customName) => {
      const existing = get().project.tracks.filter((t) => t.type === type).length;
      const base = TRACK_TYPE_META[type].label;
      const track = createTrack(type, customName ?? (existing > 0 ? `${base} ${existing + 1}` : base));
      mutate((p) => ({ ...p, tracks: [...p.tracks, track] }));
      return track.id;
    },
    removeTrack: (trackId) =>
      mutate((p) => (p.tracks.length <= 1 ? p : { ...p, tracks: p.tracks.filter((t) => t.id !== trackId) })),
    moveTrack: (trackId, delta) =>
      mutate((p) => {
        const idx = p.tracks.findIndex((t) => t.id === trackId);
        const target = idx + delta;
        if (idx < 0 || target < 0 || target >= p.tracks.length) return p;
        const tracks = [...p.tracks];
        [tracks[idx], tracks[target]] = [tracks[target], tracks[idx]];
        return { ...p, tracks };
      }),
    updateTrack: (trackId, patch) =>
      mutate((p) => ({
        ...p,
        tracks: p.tracks.map((t) =>
          t.id === trackId
            ? {
                ...t,
                ...patch,
                ...(patch.volume !== undefined ? { volume: clamp(patch.volume, 0, 1.5) } : {}),
                ...(patch.pan !== undefined ? { pan: clamp(patch.pan, -1, 1) } : {}),
              }
            : t,
        ),
      }), patch.programFX !== undefined ? `program-fx:${trackId}` :
        patch.dsp !== undefined ? `track-dsp:${trackId}` :
        patch.volume !== undefined ? `track-volume:${trackId}` :
        patch.pan !== undefined ? `track-pan:${trackId}` :
          patch.name !== undefined ? `track-name:${trackId}` : undefined),

    updateTrackEq: (trackId, patch) =>
      mutate((p) => ({
        ...p,
        tracks: p.tracks.map((t) =>
          t.id === trackId
            ? { ...t, eq: { ...(t.eq ?? DEFAULT_TRACK_EQ), ...patch } }
            : t,
        ),
      }), `track-eq:${trackId}`),

    updateTrackCompressor: (trackId, patch) =>
      mutate((p) => ({
        ...p,
        tracks: p.tracks.map((t) =>
          t.id === trackId
            ? { ...t, compressor: { ...(t.compressor ?? DEFAULT_TRACK_COMPRESSOR), ...patch } }
            : t,
        ),
      }), `track-comp:${trackId}`),

        updateTrackRouting: (trackId, patch) =>
      mutate(
        (p) => ({
          ...p,
          tracks: p.tracks.map((t) => {
            if (t.id !== trackId) return t;
            const cur: TrackRoutingSettings = t.routing ?? { busGroup: 'master', reverbSend: 0, delaySend: 0, filterCutoffHz: 20000 };
            return { ...t, routing: { ...cur, ...patch } };
          }),
        }),
        `track-routing-${trackId}`,
      ),

    setTrackAutomation: (trackId, param, points, enabled = true, links) =>
      mutate(
        (p) => ({
          ...p,
          tracks: p.tracks.map((t) => {
            if (t.id !== trackId) return t;
            const sorted = [...points].sort((a, b) => a.beat - b.beat);
            const lanes = [...(t.automation ?? [])];
            const idx = lanes.findIndex((l) => l.param === param);
            const nextLane = { param, enabled, points: sorted,links:links??lanes[idx]?.links };
            if (idx >= 0) lanes[idx] = nextLane;
            else lanes.push(nextLane);
            return { ...t, automation: lanes };
          }),
        }),
        `track-auto-${trackId}-${param}`,
      ),

    addTrackEffect: (trackId, presetId, intensity = 0.65) => {
      const id = createId('fx');
      const fx: TrackEffect = { id, presetId, enabled: true, intensity: clamp(intensity, 0, 1) };
      mutate((p) => ({
        ...p,
        tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, effects: [...t.effects, fx] } : t)),
      }));
      return id;
    },

    updateTrackEffect: (trackId, effectId, patch) =>
      mutate((p) => ({
        ...p,
        tracks: p.tracks.map((t) =>
          t.id === trackId
            ? {
                ...t,
                effects: t.effects.map((fx) =>
                  fx.id === effectId
                    ? {
                        ...fx,
                        ...patch,
                        ...(patch.intensity !== undefined ? { intensity: clamp(patch.intensity, 0, 1) } : {}),
                      }
                    : fx,
                ),
              }
            : t,
        ),
      }), patch.intensity !== undefined ? `effect-intensity:${effectId}` : undefined),

    removeTrackEffect: (trackId, effectId) =>
      mutate((p) => ({
        ...p,
        tracks: p.tracks.map((t) =>
          t.id === trackId ? { ...t, effects: t.effects.filter((fx) => fx.id !== effectId) } : t,
        ),
      })),

    setJamPads: (jamPads) => mutate((p) => ({ ...p, jamPads })),
    updateJamPad: (padId, patch) =>
      mutate((p) => ({
        ...p,
        jamPads: p.jamPads.map((pad) => (pad.id === padId ? { ...pad, ...patch } : pad)),
      }), 'volume' in patch ? `pad-vol:${padId}` : undefined),

    setBeatPatterns: (beatPatterns) => mutate((p) => ({ ...p, beatPatterns })),
    updateBeatPattern: (patternId, updater) =>
      mutate((p) => ({
        ...p,
        beatPatterns: p.beatPatterns.map((pat) => (pat.id === patternId ? updater(pat) : pat)),
      }), `pat:${patternId}`),

    addBeatPattern: (copyFromId) => {
      const base = copyFromId ? get().project.beatPatterns.find((p) => p.id === copyFromId) : undefined;
      const nextIndex = get().project.beatPatterns.length + 1;
      const created: BeatPattern = base
        ? {
            ...structuredClone(base),
            id: createId('pat'),
            name: `Паттерн ${nextIndex}`,
            lanes: base.lanes.map((l) => ({ ...structuredClone(l), id: createId('ln') })),
          }
        : { ...createDefaultBeatPattern(), name: `Паттерн ${nextIndex}` };
      mutate((p) => ({ ...p, beatPatterns: [...p.beatPatterns, created] }));
      return created.id;
    },

    removeBeatPattern: (patternId) =>
      mutate((p) => (p.beatPatterns.length <= 1 ? p : {
        ...p,
        beatPatterns: p.beatPatterns.filter((pat) => pat.id !== patternId),
      })),

    addStarterAssets: (assets, jamPads) => mutate((p) =>
      assets.length || jamPads ? { ...p, assets: [...p.assets, ...assets], jamPads: jamPads ?? p.jamPads } : p,
    ),
    addAsset: (asset) => mutate((p) => ({ ...p, assets: [...p.assets, asset] })),
    replaceAssets: (assets) => mutate((p) => ({ ...p, assets })),
    removeAsset: (assetId) =>
      mutate((p) => {
        const cleaned = mapClips(p, (c) => (c.assetId === assetId ? null : c));
        return {
          ...cleaned,
          assets: cleaned.assets.filter((a) => a.id !== assetId),
          jamPads: cleaned.jamPads.map((pad) => pad.assetId === assetId ? { ...pad, assetId: null } : pad),
          beatPatterns: cleaned.beatPatterns.map((pattern) => ({
            ...pattern,
            lanes: pattern.lanes.map((lane) => lane.assetId === assetId ? { ...lane, assetId: null } : lane),
          })),
        };
      }),

    addClip: (trackId, clip) =>
      mutate((p) => ({
        ...p,
        tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, clips: [...t.clips, sanitizeClip(clip, p.bpm)] } : t)),
      })),

    updateClip: (clipId, patch) =>
      mutate((p) => mapClips(p, (c) => (c.id === clipId ? sanitizeClip({ ...c, ...patch }, p.bpm) : c)),
        patch.loop === undefined && patch.enjoykinData === undefined && (patch.video === undefined || pointerId !== undefined)
          ? `clip-property:${clipId}:${Object.keys(patch).sort().join(',')}` : undefined),

    replaceClipAsset: (clipId, newAssetId, newName, resetOffset = true) =>
      mutate((p) =>
        mapClips(p, (c) =>
          c.id === clipId
            ? sanitizeClip({
                ...c,
                assetId: newAssetId,
                name: newName ?? c.name,
                offsetSeconds: resetOffset ? 0 : c.offsetSeconds,
              }, p.bpm)
            : c,
        ),
      ),

    moveClips: (moves) =>
      mutate((p) => {
        if (moves.length === 0) return p;
        const byClip = new Map(moves.map((m) => [m.clipId, m]));
        const tracks = p.tracks.map((track) => {
          let changed = false;
          const kept: AudioClip[] = [];
          for (const clip of track.clips) {
            const m = byClip.get(clip.id);
            if (!m) {
              kept.push(clip);
              continue;
            }
            const startBeat = Math.max(0, m.startBeat);
            if (m.trackId === track.id && startBeat === clip.startBeat) {
              kept.push(clip);
              continue;
            }
            changed = true;
            if (m.trackId === track.id) kept.push({ ...clip, startBeat });
          }
          for (const m of moves) {
            if (m.trackId !== track.id || track.clips.some((c) => c.id === m.clipId)) continue;
            const origin = findClip(p, m.clipId);
            if (origin) {
              kept.push({ ...origin.clip, startBeat: Math.max(0, m.startBeat) });
              changed = true;
            }
          }
          return changed ? { ...track, clips: kept } : track;
        });
        return tracks.some((track, i) => track !== p.tracks[i]) ? { ...p, tracks } : p;
      }, `move:${moves.map((move) => move.clipId).join(',')}`),

    removeClips: (clipIds) => {
      const ids = new Set(clipIds);
      mutate((p) => mapClips(p, (c) => (ids.has(c.id) ? null : c)));
    },

    duplicateClips: (clipIds) => {
      const ids = new Set(clipIds);
      const newIds: string[] = [];
      mutate((p) => {
        const selected: AudioClip[] = [];
        for (const t of p.tracks) for (const c of t.clips) if (ids.has(c.id)) selected.push(c);
        if (selected.length === 0) return p;
        const minStart = Math.min(...selected.map((c) => c.startBeat));
        const maxEnd = Math.max(...selected.map((c) => c.startBeat + c.durationBeats));
        const span = maxEnd - minStart;
        return {
          ...p,
          tracks: p.tracks.map((t) => {
            const copies = t.clips
              .filter((c) => ids.has(c.id))
              .map((c) => {
                const copy = { ...c, id: createId('clp'), startBeat: c.startBeat + span };
                newIds.push(copy.id);
                return copy;
              });
            return copies.length > 0 ? { ...t, clips: [...t.clips, ...copies] } : t;
          }),
        };
      });
      return newIds;
    },

    splitClip: (clipId, atBeat) => {
      const project = get().project;
      const found = findClip(project, clipId);
      if (!found) return null;
      const { clip } = found;
      const end = clip.startBeat + clip.durationBeats;
      const minimum = clipMinimumBeats(project.bpm);
      if (atBeat < clip.startBeat + minimum || atBeat > end - minimum) return null;

      const spb = 60 / project.bpm;
      const elapsedBeats = atBeat - clip.startBeat;
      const consumedSec = elapsedBeats * spb * clip.playbackRate;
      let rightOffset = clip.offsetSeconds + consumedSec;
      if (clip.loop) {
        const asset = project.assets.find((a) => a.id === clip.assetId);
        const unit = asset ? asset.durationSeconds - clip.offsetSeconds : 0;
        if (unit > 0.001) rightOffset = clip.offsetSeconds + (consumedSec % unit);
      }

      const midZoom = zoomAt(clip.video, elapsedBeats / clip.durationBeats);
      const left: AudioClip = {
        ...clip,
        ...(clip.video?.endZoom != null && { video: { ...clip.video, endZoom: midZoom } }),
        durationBeats: elapsedBeats,
        fadeInBeats: Math.min(clip.fadeInBeats, elapsedBeats),
        fadeOutBeats: 0,
      };
      const rightDur = end - atBeat;
      const right: AudioClip = {
        ...clip,
        id: createId('clp'),
        startBeat: atBeat,
        ...(clip.video?.endZoom != null && { video: { ...clip.video, zoom: midZoom } }),
        durationBeats: rightDur,
        offsetSeconds: rightOffset,
        fadeInBeats: Math.max(0, clip.fadeInBeats - elapsedBeats),
        fadeOutBeats: Math.min(clip.fadeOutBeats, rightDur),
      };
      mutate((p) => ({
        ...p,
        tracks: p.tracks.map((t) =>
          t.clips.some((c) => c.id === clipId)
            ? { ...t, clips: t.clips.flatMap((c) => (c.id === clipId ? [left, right] : [c])) }
            : t,
        ),
      }));
      return [left.id, right.id];
    },

    trimClipLeft: (clipId, newStartBeat) => {
      const project = get().project;
      const found = findClip(project, clipId);
      if (!found) return;
      const { clip } = found;
      const spb = 60 / project.bpm;
      const secPerBeat = spb * clip.playbackRate;
      const end = clip.startBeat + clip.durationBeats;
      const minStart = Math.max(0, clip.startBeat - clip.offsetSeconds / secPerBeat);
      const start = clamp(newStartBeat, minStart, Math.max(minStart, end - clipMinimumBeats(project.bpm)));
      const delta = start - clip.startBeat;
      if (Math.abs(delta) < 1e-8) return;
      let offset = clip.offsetSeconds + delta * secPerBeat;
      if (clip.loop && delta > 0) {
        const asset = project.assets.find((a) => a.id === clip.assetId);
        const unit = asset ? asset.durationSeconds - clip.offsetSeconds : 0;
        if (unit > 0.001) offset = clip.offsetSeconds + ((delta * secPerBeat) % unit);
      }
      mutate((p) =>
        mapClips(p, (c) =>
          c.id === clipId
            ? sanitizeClip({ ...c, startBeat: start, durationBeats: end - start, offsetSeconds: offset }, p.bpm)
            : c,
        ),
        `trim-left:${clipId}`,
      );
    },

    trimClipRight: (clipId, newEndBeat) => {
      const project = get().project;
      const found = findClip(project, clipId);
      if (!found) return;
      const { clip } = found;
      const spb = 60 / project.bpm;
      let maxDuration = Infinity;
      if (!clip.loop) {
        const asset = project.assets.find((a) => a.id === clip.assetId);
        if (asset) maxDuration = (asset.durationSeconds - clip.offsetSeconds) / (spb * clip.playbackRate);
      }
      const minimum = clipMinimumBeats(project.bpm);
      const duration = clamp(newEndBeat - clip.startBeat, minimum, Math.max(minimum, maxDuration));
      if (Math.abs(duration - clip.durationBeats) < 1e-8) return;
      mutate((p) => mapClips(p, (c) => (c.id === clipId ? sanitizeClip({ ...c, durationBeats: duration }, p.bpm) : c)),
        `trim-right:${clipId}`);
    },
  };
});

export const useProjectStore = createProjectStore();

export function findClipInProject(project: Project, clipId: string): { clip: AudioClip; track: Track } | null {
  return findClip(project, clipId);
}
