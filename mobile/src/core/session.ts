import { changeVersions, readVersion } from './storage';
import { checkRevision, comparisonRange, prepareVersion } from './versions';
import { videoDuration, cutVideo } from './videoTimeline';
import { checkFreeze, frozenTracks, thawedTracks } from './mix';
import type { VisualizerScene } from '@shared/visualizer';
import { detectSampleRoot } from '@audio/SamplePitch';
import {
  ARRANGEMENT_LAYERS, ARRANGEMENT_SECTIONS, JAM_BANK_SLOTS, loadRecordedBuffer, renderArrangementLoop,
  type RecordedArrangement, type RecordedSound,
} from '@audio/RecordedSounds';
import { partId, renderArrangementPreview, type ArrangementPart } from '@audio/MobileArrangements';
import { stretchAudioBufferAsync } from '@audio/dsp/pitchWorkerClient';
import { AudioEngine } from '@audio/AudioEngine';
import { BEAT_PRESETS, makeCatalogPattern, type BeatGenre, type BeatPreset } from '@audio/BeatCatalog';
import { createDefaultBeatPattern, isBeatPattern, renderBeatPatternToBuffer, stepSwingOffsetBeats, triggerLaneStep } from '@audio/BeatMakerEngine';
import { renderStarterSample, STARTER_SAMPLES, starterSampleKey, type StarterSample } from '@audio/BuiltInSamplePack';
import { createDefaultJamPads, JamPadsEngine, type PadRuntimeState } from '@audio/JamPadsEngine';
import { INSTRUMENT_PRESETS, playLiveNote, renderInstrument, sampleVoice } from '@audio/InstrumentEngine';
import { scaleDegreeToMidi } from '@audio/dsp/MusicTheory';
import { Scheduler } from '@audio/Scheduler';
import { encodeWav16, renderProjectToBuffer } from '@audio/WavExporter';
import { computePeaks } from '@audio/WaveformGenerator';
import { EFFECT_PRESETS, registerAllEffectPresets } from '@audio/dsp/EffectPresets';
import { isolateStemBuffer, type StemMode } from '@audio/dsp/SmartStudioTools';
import { DEFAULT_VOCAL_SETTINGS, renderVocalStudioBuffer, VOCAL_STUDIO_PRESETS } from '@audio/dsp/VocalStudioEngine';
import { MOOD_PRESETS, clamp, createClipDefaults, createEmptyProject, createId, createTrack, DEFAULT_TRACK_COMPRESSOR, DEFAULT_TRACK_EQ, MAX_BPM, MIN_BPM } from '@shared/defaults';
import type { AudioClip, BeatPattern, JamPadSlot, MediaAsset, MusicalScale, Project, Track, TrackCompressorSettings, TrackEqSettings, TrackRoutingSettings, TrackType } from '@shared/types/project';
import { measureSilence } from '@audio/SilenceTrimmer';
import { isInstrumentSequence, type InstrumentPatch, type InstrumentSequence } from '@shared/types/instrument';
import type { ExportLoudnessMode, LoopRegion } from '@shared/types/audio';
import { endBeat, findClip, fitClip, MAX_TRACK_BEATS, minimumClipBeats, nextClip, offsetClip, resizeClip, type ClipGesture } from './projectEdits';
import { MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS, MAX_PROJECT_BYTES, type ProjectBundle } from './projectArchive';
import type { MobileTemplate } from './templates';

type Mode = 'beat' | 'pads' | 'project' | 'jam';
export type AudioFormat = 'wav' | 'mp3';

const NO_LOOP: LoopRegion = { enabled: false, startBeat: 0, endBeat: 4 };

function newProject(): Project {
  return { ...createEmptyProject(), jamPads: createDefaultJamPads(), beatPatterns: [createDefaultBeatPattern()] };
}

async function encode(buffer: AudioBuffer, format: AudioFormat): Promise<Uint8Array> {
  if (format === 'wav') return encodeWav16(buffer);
  const { encodeMp3 } = await import('@audio/Mp3Exporter');
  return encodeMp3(buffer);
}

export interface SessionSnapshot {
  revision: number;
  project: Project;
  mode: Mode | null;
  pads: Readonly<Record<string, PadRuntimeState>>;
  recording: boolean;
  recordedCount: number;
  unavailable: number;
  canUndo: boolean;
  canRedo: boolean;
  soloPadId: string | null;
  previewId: string | null;
  cursor: number;
  loop: LoopRegion;
  metronome: boolean;
  beatLive: boolean;
  jamIsolated: boolean;
  activePatternIndex: number;
}

const STARTER_PADS = [
  { sample: 'beat', index: 0 },
  { sample: 'bassLoop', index: 2 },
  { sample: 'chords', index: 4 },
  { sample: 'pluckLoop', index: 5 },
  { sample: 'cowbellLoop', index: 6 },
] as const;

const EMPTY_TRACKS: Track[] = [];

export class MobileSession {
  private snapshot: SessionSnapshot;
  private files = new Map<string, Uint8Array>();
  private listeners = new Set<() => void>();
  private audio = AudioEngine.instance;
  private scheduler: Scheduler;
  private jam: JamPadsEngine;
  private epoch = 0;
  private past: Project[] = [];
  private future: Project[] = [];
  private coalesce: { key: string; until: number } | null = null;
  private taps: number[] = [];

  constructor() {
    registerAllEffectPresets();
    this.snapshot = {
      revision: 0, project: newProject(),
      mode: null, pads: {}, recording: false, recordedCount: 0, unavailable: 0,
      canUndo: false, canRedo: false, soloPadId: null, previewId: null, cursor: 0,
      loop: NO_LOOP, metronome: false, beatLive: false, jamIsolated: true, activePatternIndex: 0,
    };
    this.jam = new JamPadsEngine(
      () => {
        const { soloPadId, project } = this.snapshot;
        return soloPadId ? project.jamPads.filter(({ id }) => id === soloPadId) : project.jamPads;
      },
      () => this.snapshot.project,
      (pads, recordedCount) => this.publish({ pads, recordedCount }),
      (pad) => {
        const asset = this.snapshot.project.assets.find(({ id }) => id === pad.assetId);
        if (asset?.starterSample?.startsWith('live-loop:') || asset?.starterSample?.startsWith('recorded-pad:')) return true;
        const sample = asset?.starterSample?.split(':')[2];
        return !!sample && Object.hasOwn(STARTER_SAMPLES, sample) &&
          STARTER_SAMPLES[sample as StarterSample].bars > 0;
      },
      () => this.scheduler.getTrackDestination('jam'),
    );
    this.scheduler = new Scheduler(this.audio, () => this.audioProject(), {
      onEnded: () => this.publish({ mode: null }),
      keepPlaying: () => this.snapshot.mode === 'pads',
    });
    this.scheduler.setHooks({
      onBar: (bar, time) => {
        if (this.snapshot.mode === 'pads') this.jam.onBar(bar, time);
      },
      onScheduleWindow: ({ fromBeat, toBeat, beatToTime, ctx, destination }) => {
        if (this.snapshot.mode !== 'beat' && !(this.snapshot.mode === 'project' && this.snapshot.beatLive)) return;
        const pattern = this.pattern;
        const width = (this.snapshot.project.timeSignature[0] || 4) / pattern.stepCount;
        const swing = pattern.swing ?? 0;
        const first = Math.ceil((fromBeat - 1e-6) / width);
        for (let i = first; i * width < toBeat - 1e-6; i++) {
          const step = ((i % pattern.stepCount) + pattern.stepCount) % pattern.stepCount;
          const when = beatToTime(i * width + stepSwingOffsetBeats(step, width, swing));
          pattern.lanes.forEach((lane, index) => {
            const value = lane.steps[step];
            if (!lane.muted && value?.active) triggerLaneStep(ctx, destination, lane, index, when, value.velocity);
          });
        }
      },
    });
  }

  getSnapshot = (): SessionSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(patch: Partial<SessionSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  private get pattern(): BeatPattern {
    const list = this.snapshot.project.beatPatterns;
    const idx = clamp(this.snapshot.activePatternIndex, 0, Math.max(0, list.length - 1));
    return list[idx] ?? list[0];
  }

  private audioProject(): Project {
    const { project, mode } = this.snapshot;
    if (mode === 'project' || (mode === 'pads' && !this.snapshot.jamIsolated && !this.snapshot.soloPadId)) return project;
    return { ...project, tracks: mode === 'jam' ? this.jamTracks() : EMPTY_TRACKS };
  }

  private setProject(project: Project): void {
    const previous = this.snapshot.project;
    this.audio.setMasterVolume(project.masterVolume ?? 1);
    const activePatternIndex = clamp(this.snapshot.activePatternIndex, 0, Math.max(0, project.beatPatterns.length - 1));
    this.publish({ project, revision: this.snapshot.revision + 1, activePatternIndex, canUndo: this.past.length > 0, canRedo: this.future.length > 0,
      unavailable: project.assets.filter(({ id }) => !this.audio.hasBuffer(id)).length });
    if (this.snapshot.mode === 'project' && !project.tracks.some((track) => track.clips.length)) this.stop();
    else if (this.snapshot.mode && (project.tracks !== previous.tracks || project.bpm !== previous.bpm ||
      project.timeSignature !== previous.timeSignature || project.beatPatterns !== previous.beatPatterns)) this.scheduler.syncProject();
    const retained = new Set<string>();
    for (const snapshot of [project, ...this.past, ...this.future]) {
      for (const asset of snapshot.assets) retained.add(asset.id);
    }
    for (const id of this.files.keys()) {
      if (retained.has(id)) continue;
      this.files.delete(id);
      this.audio.removeBuffer(id);
    }
  }

  private change(project: Project, key?: string): void {
    const now = performance.now();
    if (!key || this.coalesce?.key !== key || this.coalesce.until < now) {
      this.past = [...this.past.slice(-49), this.snapshot.project];
    }
    this.coalesce = key ? { key, until: now + 350 } : null;
    this.future = [];
    this.setProject(project);
  }

  undo(): void {
    if (this.snapshot.recording) return;
    const previous = this.past.pop();
    if (!previous) return;
    this.stop();
    this.future.push(this.snapshot.project);
    this.coalesce = null;
    this.setProject(previous);
  }

  redo(): void {
    if (this.snapshot.recording) return;
    const next = this.future.pop();
    if (!next) return;
    this.stop();
    this.past.push(this.snapshot.project);
    this.coalesce = null;
    this.setProject(next);
  }

  rename(name: string): void {
    this.change({ ...this.snapshot.project, name: name.slice(0, 80) }, 'name');
  }

  setScale(musicalScale: MusicalScale): void {
    this.change({ ...this.snapshot.project, musicalScale });
  }

  setMasterVolume(volume: number): void {
    this.change({ ...this.snapshot.project, masterVolume: clamp(volume, 0, 1.5) }, 'master');
  }

  tapTempo(): void {
    const now = performance.now();
    if (this.taps.length && now - this.taps.at(-1)! > 1500) this.taps = [];
    this.taps = [...this.taps.slice(-4), now];
    if (this.taps.length >= 2) this.setTempo(60_000 * (this.taps.length - 1) / (now - this.taps[0]));
  }

  setMetronome(enabled: boolean): void {
    this.scheduler.setMetronomeEnabled(enabled && this.snapshot.mode !== 'jam'
      && !(this.snapshot.mode === 'pads' && (this.snapshot.jamIsolated || this.snapshot.soloPadId)));
    this.publish({ metronome: enabled });
  }

  setLoop(next: LoopRegion): void {
    const startBeat = clamp(Math.min(next.startBeat, next.endBeat), 0, MAX_TRACK_BEATS - 0.5);
    const loop = { ...next, startBeat, endBeat: clamp(Math.max(next.endBeat, next.startBeat), startBeat + 0.5, MAX_TRACK_BEATS) };
    if (this.snapshot.mode === 'project') this.scheduler.setLoop(loop);
    this.publish({ loop });
  }

  getPosition(): number {
    return this.snapshot.mode === 'project' ? this.scheduler.getCurrentBeat() : this.snapshot.cursor;
  }

  seek(beat: number): void {
    const cursor = clamp(beat, 0, MAX_TRACK_BEATS);
    if (this.snapshot.mode === 'project') this.scheduler.seek(cursor);
    this.publish({ cursor });
  }

  async reset(): Promise<void> {
    await this.load({ project: newProject(), files: new Map() });
  }

  setTempo(bpm: number, adaptClips = false): boolean {
    if (!Number.isFinite(bpm)) return false;
    if (this.snapshot.recording) return false;
    const { project } = this.snapshot;
    const tempo = clamp(Math.round(bpm), MIN_BPM, MAX_BPM);
    if (tempo !== project.bpm) {
      this.stop();
      if (!adaptClips) {
        this.change({ ...project, bpm: tempo }, 'tempo');
      } else {
        const ratio = tempo / project.bpm;
        this.change({
          ...project,
          bpm: tempo,
          tracks: project.tracks.map((track) => ({
            ...track,
            clips: track.clips.map((clip) => fitClip({
              ...clip,
              startBeat: clip.startBeat * ratio,
              durationBeats: clip.loop ? clip.durationBeats : clip.durationBeats * ratio,
            }, tempo)),
          })),
        }, 'tempo');
      }
    }
    return true;
  }

  usePreset(preset: BeatPreset): void {
    const { project, recording } = this.snapshot;
    if (recording) return;
    this.stop();
    const idx = clamp(this.snapshot.activePatternIndex, 0, Math.max(0, project.beatPatterns.length - 1));
    const updated = makeCatalogPattern(preset, this.pattern);
    this.change({
      ...project,
      bpm: preset.bpm,
      beatPatterns: project.beatPatterns.map((pat, i) => (i === idx ? updated : pat)),
    });
  }

  private changePattern(pattern: BeatPattern): void {
    const { project } = this.snapshot;
    const idx = clamp(this.snapshot.activePatternIndex, 0, Math.max(0, project.beatPatterns.length - 1));
    this.change({
      ...project,
      beatPatterns: project.beatPatterns.map((pat, i) => (i === idx ? pattern : pat)),
    });
  }

  selectPattern(index: number): void {
    const maxIdx = Math.max(0, this.snapshot.project.beatPatterns.length - 1);
    this.publish({ activePatternIndex: clamp(Math.floor(index), 0, maxIdx) });
  }

  addSketchBeat(pattern: BeatPattern): void {
    const { project } = this.snapshot;
    if (project.beatPatterns.length >= 16) throw Error('В проекте уже 16 паттернов.');
    this.change({ ...project, beatPatterns: [...project.beatPatterns, { ...structuredClone(pattern), id: createId('pat') }] });
    this.selectPattern(project.beatPatterns.length);
  }

  addBeatPattern(): void {
    const { project } = this.snapshot;
    if (project.beatPatterns.length >= 16) return;
    const base = this.pattern;
    const copy: BeatPattern = {
      ...structuredClone(base),
      id: createId('pat'),
      name: `Паттерн ${project.beatPatterns.length + 1}`,
      lanes: base.lanes.map((lane) => ({ ...structuredClone(lane), id: createId('ln') })),
    };
    const nextIdx = project.beatPatterns.length;
    this.change({ ...project, beatPatterns: [...project.beatPatterns, copy] });
    this.publish({ activePatternIndex: nextIdx });
  }

  removeBeatPattern(): void {
    const { project } = this.snapshot;
    if (project.beatPatterns.length <= 1) return;
    const idx = clamp(this.snapshot.activePatternIndex, 0, project.beatPatterns.length - 1);
    const nextPatterns = project.beatPatterns.filter((_, i) => i !== idx);
    this.change({ ...project, beatPatterns: nextPatterns });
    this.publish({ activePatternIndex: clamp(idx - 1, 0, nextPatterns.length - 1) });
  }

  fillBeatLaneInterval(laneId: string, interval: number): void {
    const current = this.pattern;
    this.changePattern({
      ...current,
      lanes: current.lanes.map((lane) => lane.id !== laneId ? lane : {
        ...lane,
        steps: lane.steps.map((_, idx) => ({
          active: idx % interval === 0,
          velocity: idx % 4 === 0 ? 1 : 0.78,
        })),
      }),
    });
  }

  cycleStepVelocity(laneId: string, index: number): void {
    const current = this.pattern;
    this.changePattern({
      ...current,
      lanes: current.lanes.map((lane) => lane.id !== laneId ? lane : {
        ...lane,
        steps: lane.steps.map((st, idx) => {
          if (idx !== index) return st;
          if (!st.active) return { active: true, velocity: 1 };
          const nextVel = st.velocity > 0.85 ? 0.65 : st.velocity > 0.45 ? 0.35 : 1;
          return { ...st, velocity: nextVel };
        }),
      }),
    });
  }

  loadBeatPatternFromClip(clipId: string): boolean {
    const found = findClip(this.snapshot.project, clipId);
    const asset = found && this.snapshot.project.assets.find((item) => item.id === found.clip.assetId);
    if (!found || !isBeatPattern(asset?.beatPattern)) return false;
    const cloned = structuredClone(asset.beatPattern);
    this.changePattern({ ...cloned, id: this.pattern.id });
    return true;
  }

  toggleStep(laneId: string, index: number): void {
    const current = this.pattern;
    this.changePattern({
      ...current, lanes: current.lanes.map((lane) => lane.id !== laneId ? lane : {
        ...lane, steps: lane.steps.map((step, i) => i === index ? { ...step, active: !step.active } : step),
      }),
    });
  }

  setBeatLive(beatLive: boolean): void {
    this.publish({ beatLive });
  }

  clearSteps(): void {
    const { lanes, ...pattern } = this.pattern;
    this.changePattern({ ...pattern, lanes: lanes.map((lane) => ({
      ...lane, steps: lane.steps.map((step) => ({ ...step, active: false })),
    })) });
  }

  addBeatLane(): void {
    const { lanes, stepCount, ...pattern } = this.pattern;
    if (lanes.length >= 32) return;
    this.changePattern({ ...pattern, stepCount, lanes: [...lanes, {
      id: createId('ln'), name: `Звук ${lanes.length + 1}`, assetId: null, gain: 0.9, muted: false,
      steps: Array.from({ length: stepCount }, () => ({ active: false, velocity: 0.9 })),
    }] });
  }

  removeBeatLane(laneId: string): void {
    const current = this.pattern;
    this.changePattern({ ...current, lanes: current.lanes.filter(({ id }) => id !== laneId) });
  }

  updateBeatLane(laneId: string, patch: Partial<Pick<BeatPattern['lanes'][number], 'gain' | 'muted' | 'name'>>): void {
    const current = this.pattern;
    const { project } = this.snapshot;
    const idx = clamp(this.snapshot.activePatternIndex, 0, Math.max(0, project.beatPatterns.length - 1));
    const next = { ...current, lanes: current.lanes.map((lane) => lane.id === laneId ? { ...lane, ...patch } : lane) };
    this.change({
      ...project,
      beatPatterns: project.beatPatterns.map((pat, i) => (i === idx ? next : pat)),
    }, 'gain' in patch ? laneId + 'gain' : undefined);
  }

  setPatternSwing(swing: number): void {
    const current = this.pattern;
    const { project } = this.snapshot;
    const idx = clamp(this.snapshot.activePatternIndex, 0, Math.max(0, project.beatPatterns.length - 1));
    const next = { ...current, swing: clamp(swing, 0, 0.6) };
    this.change({
      ...project,
      beatPatterns: project.beatPatterns.map((pat, i) => (i === idx ? next : pat)),
    }, 'swing');
  }

  async previewBeatLane(index: number): Promise<void> {
    const lane = this.pattern.lanes[index];
    if (!lane || this.snapshot.recording) return;
    await this.audio.resume();
    triggerLaneStep(this.audio.context, this.audio.masterInput, lane, index, this.audio.context.currentTime + 0.01, 1);
  }

  async previewPreset(preset: BeatPreset): Promise<void> {
    const id = 'beat-preset-' + preset.id;
    if (this.snapshot.previewId === id) { this.stop(); return; }
    await this.audio.resume();
    const pattern = makeCatalogPattern(preset, this.pattern);
    const buffer = await renderBeatPatternToBuffer(pattern, preset.bpm, 2, 44100);
    await this.preview(id, buffer);
  }

  assignLane(laneId: string, assetId: string | null): void {
    const current = this.pattern;
    this.changePattern({ ...current, lanes: current.lanes.map((lane) => lane.id === laneId ? { ...lane, assetId } : lane) });
  }

  assignPad(padId: string, assetId: string | null): void {
    if (this.snapshot.recording) return;
    if (this.snapshot.mode === 'pads') this.stop();
    const { project } = this.snapshot;
    const asset = project.assets.find(({ id }) => id === assetId);
    this.change({ ...project, jamPads: project.jamPads.map((pad) => pad.id === padId
      ? { ...pad, assetId, label: asset?.name ?? `Пэд ${project.jamPads.indexOf(pad) + 1}` } : pad) });
  }

  updatePad(padId: string, patch: Partial<Pick<JamPadSlot, 'loopBars' | 'group' | 'label' | 'volume'>>): void {
    if (this.snapshot.recording) return;
    const volumeOnly = Object.keys(patch).length === 1 && 'volume' in patch;
    if (this.snapshot.mode === 'pads' && !volumeOnly) this.stop();
    const { project } = this.snapshot;
    this.change({
      ...project,
      jamPads: project.jamPads.map((pad) => pad.id === padId ? { ...pad, ...patch } : pad),
    }, volumeOnly ? padId + 'volume' : undefined);
  }

  private async currentAudioStart(mode: Mode): Promise<void> {
    const ticket = ++this.epoch;
    this.publish({ mode });
    try {
      await this.audio.resume();
      if (ticket !== this.epoch) return;
      this.audio.setMasterVolume(this.snapshot.project.masterVolume ?? 1);
      this.scheduler.setLoop(mode === 'project' ? this.snapshot.loop : NO_LOOP);
      this.scheduler.setMetronomeEnabled(this.snapshot.metronome && mode !== 'jam'
        && !(mode === 'pads' && (this.snapshot.jamIsolated || this.snapshot.soloPadId)));
      await this.scheduler.play(mode === 'project' ? this.snapshot.cursor : 0);
      if (ticket !== this.epoch && !this.snapshot.mode) this.scheduler.stop();
    } catch {
      if (ticket === this.epoch) this.stop();
      throw new Error('Не удалось запустить звуковой движок.');
    }
  }

  async togglePlayback(mode: 'beat' | 'project' | 'jam'): Promise<void> {
    if (this.snapshot.recording) throw new Error('Сначала останови запись джема.');
    if (this.snapshot.mode === mode) { this.stop(); return; }
    if (mode === 'jam' && !this.jamTracks().length) throw new Error('Сначала запиши джем.');
    if (mode === 'project' && !this.snapshot.project.tracks.some((track) => track.clips.some((clip) => this.audio.hasBuffer(clip.assetId)))) {
      throw new Error('В проекте пока нет доступных клипов.');
    }
    this.stop();
    await this.currentAudioStart(mode);
  }

  setJamIsolation(enabled: boolean): void {
    if (this.snapshot.recording || this.snapshot.jamIsolated === enabled) return;
    this.stop();
    this.publish({ jamIsolated: enabled });
  }

  async listenToPads(): Promise<void> {
    if (this.snapshot.recording) throw new Error('Сначала останови запись джема.');
    if (this.snapshot.mode === 'pads' && this.snapshot.jamIsolated && !this.snapshot.soloPadId) {
      this.stop();
      return;
    }
    this.stop();
    this.publish({ jamIsolated: true });
    await this.currentAudioStart('pads');
  }

  async togglePad(pad: JamPadSlot): Promise<void> {
    if (!pad.assetId || !this.audio.hasBuffer(pad.assetId)) throw new Error('Сначала назначь звук на пэд.');
    const start = this.snapshot.mode !== 'pads' || !!this.snapshot.soloPadId;
    if (start) this.stop();
    this.jam.togglePad(pad.id);
    if (start) await this.currentAudioStart('pads');
  }

  async soloPad(pad: JamPadSlot): Promise<void> {
    if (this.snapshot.recording) throw new Error('Сначала останови запись джема.');
    if (!pad.assetId || !this.audio.hasBuffer(pad.assetId)) throw new Error('Сначала назначь звук на пэд.');
    const wasSolo = this.snapshot.soloPadId === pad.id;
    this.stop();
    if (wasSolo) return;
    this.publish({ soloPadId: pad.id });
    this.jam.togglePad(pad.id);
    await this.currentAudioStart('pads');
  }

  async preview(id: string, buffer?: AudioBuffer): Promise<void> {
    if (this.snapshot.recording) throw new Error('Сначала останови запись джема.');
    const wasPlaying = this.snapshot.previewId === id;
    this.stop();
    if (wasPlaying) return;
    const source = buffer ?? this.audio.getBuffer(id);
    if (!source) throw new Error('Звук недоступен на этом устройстве.');
    this.publish({ previewId: id });
    try {
      await this.audio.previewAudio(source, () => this.publish({ previewId: null }));
    } catch {
      if (this.snapshot.previewId === id) this.publish({ previewId: null });
      throw new Error('Не удалось запустить прослушивание.');
    }
  }

  stop = (): void => {
    this.epoch++;
    this.scheduler.stop();
    this.audio.stopPreview();
    if (this.snapshot.mode === 'pads' || this.snapshot.recording) this.jam.stopAll();
    this.publish({ mode: null, soloPadId: null, previewId: null });
  };

  async toggleJamRecording(): Promise<number | null> {
    if (this.snapshot.recording) {
      const end = this.scheduler.getCurrentBeat();
      const events = this.jam.stopRecordingAndCollect()
        .filter(({ startBeat }) => startBeat < end)
        .map((event) => ({ ...event, durationBeats: Math.min(event.durationBeats, end - event.startBeat) }));
      this.stop();
      this.publish({ recording: false });
      if (events.length) {
        const firstBeat = Math.min(...events.map(({ startBeat }) => startBeat));
        const track = createTrack('jam', 'Запись джема');
        track.clips = events.map((event) => ({
          ...createClipDefaults(event.assetId, event.label, event.startBeat - firstBeat, event.durationBeats),
          playbackRate: event.playbackRate,
          gain: event.gain,
          fadeInBeats: 0.012,
          fadeOutBeats: 0.025,
        }));
        const { project } = this.snapshot;
        this.change({ ...project, tracks: [...project.tracks, track] });
      }
      return events.length;
    }

    const start = this.snapshot.mode !== 'pads' || !!this.snapshot.soloPadId;
    if (start) this.stop();
    this.jam.startRecording();
    this.publish({ recording: true });
    try {
      if (start) await this.currentAudioStart('pads');
    } catch (error) {
      this.jam.stopRecordingAndCollect();
      this.publish({ recording: false });
      throw error;
    }
    return null;
  }

  getStep(): number {
    return this.snapshot.mode === 'beat'
      ? Math.floor(this.scheduler.getCurrentBeat() * this.pattern.stepCount / this.snapshot.project.timeSignature[0]) % this.pattern.stepCount
      : -1;
  }

  async previewRecordedSound(sound: RecordedSound): Promise<void> {
    await this.audio.resume();
    const id = 'recording-preview:' + sound.id;
    await this.preview(id, this.snapshot.previewId === id ? undefined : await loadRecordedBuffer(sound.id));
  }

  async previewArrangement(arrangement: RecordedArrangement): Promise<void> {
    await this.audio.resume();
    const id = 'arrangement-preview:' + arrangement.id;
    const buffer = this.snapshot.previewId === id ? undefined : await renderArrangementPreview(arrangement);
    await this.preview(id, buffer);
  }

  async previewJamLoop(arrangement: RecordedArrangement, part: ArrangementPart): Promise<void> {
    await this.audio.resume();
    const { bpm, timeSignature } = this.snapshot.project;
    const id = this.jamLoopPreviewId(arrangement, part);
    const buffer = this.snapshot.previewId === id
      ? undefined : await renderArrangementLoop(arrangement, part.layer, part.variation, bpm, timeSignature[0]);
    await this.preview(id, buffer);
  }

  jamLoopPreviewId(arrangement: RecordedArrangement, part: ArrangementPart): string {
    return `jam-loop-preview:${arrangement.id}:${partId(part)}`;
  }

  async addRecordedSound(sound: RecordedSound, padId?: string): Promise<void> {
    const project = this.snapshot.project;
    const pad = padId ? project.jamPads.find(({ id }) => id === padId) : undefined;
    if (padId && !pad) throw new Error('Пэд больше недоступен.');
    const { bpm, timeSignature } = project;
    const beatsPerBar = timeSignature[0];
    const loop = sound.loop;
    const bars = loop ? clamp(Math.round(loop.beats / beatsPerBar), 1, 4) : sound.category === 'loops' ? 4 : 1;
    const key = pad && loop ? `recorded-pad:1:${sound.id}:${bpm}:${beatsPerBar}` : `recording:1:${sound.id}`;
    const existing = this.cachedPackAsset(project, key);
    let buffer = existing ? this.audio.getBuffer(existing.id)! : await loadRecordedBuffer(sound.id);
    if (pad && loop && !existing) {
      const nativeSeconds = bars * beatsPerBar * 60 / loop.bpm;
      if (loop.beats > bars * beatsPerBar) {
        const frames = Math.min(buffer.length, Math.round(nativeSeconds * buffer.sampleRate));
        const cropped = this.audio.context.createBuffer(buffer.numberOfChannels, frames, buffer.sampleRate);
        for (let ch = 0; ch < buffer.numberOfChannels; ch++) cropped.getChannelData(ch).set(buffer.getChannelData(ch).subarray(0, frames));
        buffer = cropped;
      }
      const rate = clamp(buffer.duration / (bars * beatsPerBar * 60 / bpm), 0.25, 4);
      if (Math.abs(rate - 1) > 0.01) buffer = await stretchAudioBufferAsync(buffer, rate, 0, true);
    }
    this.verifyPackTarget(project);
    if (!existing && project.assets.length >= 512) throw new Error('В проекте достигнут предел звуков.');
    try {
      const asset = existing ?? this.storeSound(sound.name, buffer, key);
      const assets = existing ? project.assets : [...project.assets, asset];
      if (pad) {
        this.stop();
        const jamPads = project.jamPads.map((slot) => slot.id === pad.id
          ? { ...slot, assetId: asset.id, loopBars: bars, label: asset.name } : slot);
        this.change({ ...project, assets, jamPads });
        return;
      }
      const track = project.tracks.find(({ type }) => type === 'meme_sfx') ?? createTrack('meme_sfx');
      const naturalBeats = buffer.duration * bpm / 60;
      const rate = loop ? clamp(naturalBeats / loop.beats, 0.25, 4) : 1;
      const start = endBeat(track);
      const duration = naturalBeats / rate;
      if (start + duration > MAX_TRACK_BEATS) throw new Error('На дорожке закончились свободные такты.');
      const clip = {
        ...createClipDefaults(asset.id, asset.name, start, duration),
        playbackRate: rate, preservePitch: !!loop,
      };
      const updated = { ...track, clips: [...track.clips, clip] };
      const tracks = project.tracks.includes(track)
        ? project.tracks.map((entry) => entry === track ? updated : entry) : [...project.tracks, updated];
      this.change({ ...project, assets, tracks });
    } catch (error) {
      this.rollbackStagedSounds();
      throw error;
    }
  }

  async loadRecordedJamBank(kit: RecordedArrangement, replace: boolean): Promise<void> {
    const project = this.snapshot.project;
    if (!replace && project.jamPads.slice(0, JAM_BANK_SLOTS.length).some(({ assetId }) => assetId)) {
      throw new Error('Подтверди замену звуков на пэдах.');
    }
    const loops = await this.preparePackLoops(project, kit, JAM_BANK_SLOTS);
    this.verifyPackTarget(project);
    try {
      const { ids, assets } = this.commitPackLoops(loops);
      const pads: JamPadSlot[] = JAM_BANK_SLOTS.map((slot, index) => ({
        id: project.jamPads[index]?.id ?? createId('pad'),
        label: slot.label, color: slot.color, group: slot.group,
        loopBars: 2, volume: 0.75, assetId: ids.get(partId(slot))!,
      }));
      this.stop();
      this.change({ ...project, assets, jamPads: [...pads, ...project.jamPads.slice(pads.length)] });
    } catch (error) {
      this.rollbackStagedSounds();
      throw error;
    }
  }

  async assignRecordedJamLoop(padId: string, kit: RecordedArrangement, slot: (typeof JAM_BANK_SLOTS)[number]): Promise<void> {
    const project = this.snapshot.project;
    if (!project.jamPads.some(({ id }) => id === padId)) throw new Error('Пэд больше недоступен.');
    const loops = await this.preparePackLoops(project, kit, [slot]);
    this.verifyPackTarget(project);
    try {
      const { ids, assets } = this.commitPackLoops(loops);
      const jamPads = project.jamPads.map((pad) => pad.id === padId
        ? { ...pad, label: `${slot.label} · ${kit.name}`, assetId: ids.get(partId(slot))!, loopBars: 2 } : pad);
      this.stop();
      this.change({ ...project, assets, jamPads });
    } catch (error) {
      this.rollbackStagedSounds();
      throw error;
    }
  }

  async addRecordedArrangement(kit: RecordedArrangement): Promise<string> {
    const project = this.snapshot.project;
    const bar = project.timeSignature[0];
    const length = bar * 2;
    const end = Math.max(0, ...project.tracks.map(endBeat));
    let start = Math.ceil(end / bar) * bar;
    const span = ARRANGEMENT_SECTIONS.reduce((sum, section) => sum + section.repeats * length, 0);
    if (start + span > MAX_TRACK_BEATS) throw new Error('Для аранжировки нужно ещё 16 свободных тактов.');
    if (project.tracks.length + ARRANGEMENT_LAYERS.length > 128) throw new Error('В проекте достигнут предел дорожек.');
    const loops = await this.preparePackLoops(project, kit, ARRANGEMENT_SECTIONS.flatMap(({ parts }) => parts));
    this.verifyPackTarget(project);
    try {
      const { ids, assets } = this.commitPackLoops(loops);
      const tracks = new Map(ARRANGEMENT_LAYERS.map((layer) => [
        layer, createTrack(layer === 'Барабаны' || layer === 'Перкуссия' ? 'beat' : 'melody', `${kit.name} · ${layer}`),
      ]));
      let first = '';
      for (const section of ARRANGEMENT_SECTIONS) {
        for (let repeat = 0; repeat < section.repeats; repeat++) {
          for (const part of section.parts) {
            const clip = createClipDefaults(ids.get(partId(part))!, `${section.name} · ${part.layer}`, start, length);
            clip.gain = 0.75;
            first ||= clip.id;
            tracks.get(part.layer)!.clips.push(clip);
          }
          start += length;
        }
      }
      this.change({ ...project, assets, tracks: [...project.tracks, ...tracks.values()] });
      return first;
    } catch (error) {
      this.rollbackStagedSounds();
      throw error;
    }
  }

  private verifyPackTarget(project: Project): void {
    if (this.snapshot.recording) throw new Error('Сначала останови запись джема.');
    if (this.snapshot.project !== project) throw new Error('Проект изменился. Повтори действие.');
  }

  private cachedPackAsset(project: Project, key: string): MediaAsset | undefined {
    return project.assets.find((item) => item.starterSample === key && this.audio.hasBuffer(item.id));
  }

  private async preparePackLoops(project: Project, kit: RecordedArrangement, parts: readonly ArrangementPart[]) {
    const { bpm, timeSignature } = project;
    const loops: Array<{ id: string; asset: MediaAsset } | { id: string; key: string; buffer: AudioBuffer; name: string }> = [];
    for (const [id, part] of new Map(parts.map((entry) => [partId(entry), entry]))) {
      const key = `live-loop:1:${kit.id}:${id}:${bpm}:${timeSignature[0]}`;
      const asset = this.cachedPackAsset(project, key);
      if (asset) loops.push({ id, asset });
      else {
        const suffix = part.variation === 'alt' ? ' · вариант' : part.variation === 'fill' ? ' · сбивка' : '';
        const buffer = await renderArrangementLoop(kit, part.layer, part.variation, bpm, timeSignature[0]);
        loops.push({ id, key, buffer, name: `${kit.name} · ${part.layer}${suffix}` });
      }
    }
    return loops;
  }

  private commitPackLoops(loops: Awaited<ReturnType<MobileSession['preparePackLoops']>>) {
    const assets = [...this.snapshot.project.assets];
    const ids = new Map<string, string>();
    for (const loop of loops) {
      const asset = 'asset' in loop ? loop.asset : this.storeSound(loop.name, loop.buffer, loop.key);
      if (!('asset' in loop)) assets.push(asset);
      ids.set(loop.id, asset.id);
    }
    if (assets.length > 512) throw new Error('В проекте достигнут предел звуков.');
    return { ids, assets };
  }

  private storeSound(
    name: string,
    buffer: AudioBuffer,
    starterSample?: string,
    instrument?: InstrumentSequence,
    beatPattern?: BeatPattern,
  ): MediaAsset {
    const wav = encodeWav16(buffer, false);
    if (wav.byteLength > MAX_AUDIO_BYTES) throw new Error('Один звук после декодирования занимает больше 48 МБ.');
    let total = wav.byteLength;
    const retained = new Set(this.snapshot.project.assets.map(({ id }) => id));
    for (const [id, bytes] of this.files) {
      if (retained.has(id) || !this.past.some((item) => item.assets.some((asset) => asset.id === id))
        && !this.future.some((item) => item.assets.some((asset) => asset.id === id))) total += bytes.byteLength;
    }
    if (total > MAX_PROJECT_BYTES) throw new Error('В проекте слишком много звуков для мобильной памяти.');
    const id = createId('ast');
    const asset: MediaAsset = {
      id, name, path: `generated://${id}`, originalPath: '', sourceKind: 'generated',
      durationSeconds: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels,
      starterSample, instrument, beatPattern, ...computePeaks(buffer),
    };
    this.files.set(id, wav);
    this.audio.registerBuffer(id, buffer);
    return asset;
  }

  private rollbackStagedSounds(): void {
    const retained = this.bundle().files;
    for (const id of this.files.keys()) {
      if (retained.has(id) || [...this.past, ...this.future].some((project) => project.assets.some((asset) => asset.id === id))) continue;
      this.files.delete(id);
      this.audio.removeBuffer(id);
    }
  }

  async fillStarterPads(): Promise<number> {
    if (this.snapshot.recording) throw new Error('Сначала останови запись джема.');
    const { project } = this.snapshot;
    const empty = project.jamPads.filter((pad) => !pad.assetId);
    if (!empty.length) return 0;
    const keys = new Set(project.assets.map((asset) => asset.starterSample));
    const jobs: Array<{ index: number; sample: StarterSample; key: string }> = [];
    const reserved = new Set<number>();
    for (const entry of STARTER_PADS) {
      const key = starterSampleKey(entry.sample, project);
      const suitable = project.jamPads[entry.index];
      const pad = suitable && !suitable.assetId && !reserved.has(entry.index)
        ? suitable : empty.find((candidate) => !reserved.has(project.jamPads.indexOf(candidate)));
      if (!pad) break;
      const index = project.jamPads.indexOf(pad);
      if (project.jamPads.some((item) => project.assets.find((asset) => asset.id === item.assetId)?.starterSample === key)) continue;
      jobs.push({ index, sample: entry.sample, key });
      reserved.add(index);
    }
    const additions: Array<{ index: number; asset: MediaAsset; bars: number }> = [];
    try { for (const job of jobs) {
      let asset = keys.has(job.key) ? project.assets.find((item) => item.starterSample === job.key && this.audio.hasBuffer(item.id)) : undefined;
      if (!asset) {
        const buffer = await renderStarterSample(job.sample, project);
        asset = this.storeSound(STARTER_SAMPLES[job.sample].name, buffer, job.key);
      }
      additions.push({ index: job.index, asset, bars: STARTER_SAMPLES[job.sample].bars });
    } } catch (error) { this.rollbackStagedSounds(); throw error; }
    const assets = [...project.assets, ...additions.map(({ asset }) => asset).filter(({ id }) => !project.assets.some((item) => item.id === id))];
    const byIndex = new Map(additions.map((item) => [item.index, item]));
    const jamPads = project.jamPads.map((pad, index) => {
      const entry = byIndex.get(index);
      return entry ? { ...pad, label: entry.asset.name, assetId: entry.asset.id, loopBars: entry.bars, group: null } : pad;
    });
    if (additions.length) this.change({ ...project, assets, jamPads });
    return additions.length;
  }

  trackAnalyser = (id: string) => this.scheduler.trackAnalyser(id);

  async importVideo(file: File, step: number, scene: VisualizerScene) {
    const { project } = this.snapshot;
    const ext = file.name.toLowerCase().match(/[.](mp4|mov|webm|m4v|mkv)$/)?.[1];
    if (!ext || file.size > MAX_AUDIO_BYTES) throw Error('Нужно видео MP4, MOV, WebM, M4V или MKV до 48 МБ.');
    if ([...this.bundle().files.values()].reduce((n, b) => n + b.length, file.size) > MAX_PROJECT_BYTES - 1024 * 1024)
      throw Error('Не хватает места в проекте для оригинала видео.');
    const durationSeconds = await videoDuration(file);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const decoded = await this.audio.decode(bytes).catch(() => undefined);
    const buffer = decoded && decoded.numberOfChannels <= 2 && decoded.duration <= MAX_AUDIO_SECONDS ? decoded : undefined;
    if (this.snapshot.project !== project || this.snapshot.recording) throw Error('Проект изменился. Повтори импорт.');
    const id = createId('ast');
    const asset: MediaAsset = {
      id, name: file.name.slice(0, 80), path: '', originalPath: '', sourceKind: 'video', bundledFile: id + '.' + ext,
      durationSeconds, sampleRate: buffer?.sampleRate ?? 44100, channels: buffer?.numberOfChannels ?? 2,
      ...(buffer ? computePeaks(buffer) : { peaks: [], peaksPerSecond: 1 }),
    };
    const track = createTrack('video', asset.name);
    track.clips = cutVideo(asset, project.bpm, step, !buffer);
    if (buffer) this.audio.registerBuffer(id, buffer);
    this.files.set(id, bytes);
    this.change({ ...project, assets: [...project.assets, asset], tracks: [track, ...project.tracks],
      visualizer: { ...scene, backgroundMode: 'timeline' } });
    return track.clips.length + ' фрагм. на таймлайне' + (buffer ? '' : ' · звук видео недоступен, используй отдельную аудиодорожку');
  }

  async importSound(file: File, voice = false): Promise<MediaAsset> {
    if (file.size > MAX_AUDIO_BYTES) throw new Error('Аудиофайл превышает 48 МБ.');
    const buffer = await this.audio.decode(new Uint8Array(await file.arrayBuffer())).catch(() => {
      throw new Error('Этот звук не прочитался. Выбери WAV, MP3, OGG или другой поддерживаемый аудиофайл.');
    });
    if (buffer.duration > MAX_AUDIO_SECONDS || buffer.numberOfChannels > 2) {
      throw new Error('Выбери моно- или стереозапись длиной до трёх минут.');
    }
    const asset = this.storeSound(file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'Мой звук', buffer);
    const project = this.snapshot.project;
    if (voice) {
      try { this.addClip(asset, asset.durationSeconds * project.bpm / 60, false, 'vocal_enjoykin'); }
      catch (error) { this.rollbackStagedSounds(); throw error; }
    }
    else this.change({ ...project, assets: [...project.assets, asset] });
    return asset;
  }

  private renderBeat(): Promise<AudioBuffer> {
    const { project } = this.snapshot;
    if (!this.pattern.lanes.some((lane) => !lane.muted && lane.steps.some((step) => step.active))) {
      throw new Error('Включи хотя бы один шаг бит-машины.');
    }
    return renderBeatPatternToBuffer(this.pattern, project.bpm, 2, 44100, project.timeSignature[0]);
  }

  async exportBeat(format: AudioFormat = 'wav'): Promise<Uint8Array> {
    return encode(await this.renderBeat(), format);
  }

  async addBeatToProject(replaceClipId?: string): Promise<string> {
    const project = this.snapshot.project;
    const rendered = await this.renderBeat();
    const beatsPerBar = project.timeSignature[0] || 4;
    const patternSnapshot = structuredClone(this.pattern);
    if (replaceClipId && findClip(project, replaceClipId)) {
      this.saveProcessedClip(replaceClipId, `${this.pattern.name} (2 такта)`, rendered, {
        durationBeats: beatsPerBar * 2,
        playbackRate: 1,
        pitchSemitones: 0,
      }, undefined, patternSnapshot);
      return replaceClipId;
    }
    const asset = this.storeSound(`${this.pattern.name} (2 такта)`, rendered, undefined, undefined, patternSnapshot);
    try { return this.addClip(asset, beatsPerBar * 2, true, 'beat'); }
    catch (error) { this.rollbackStagedSounds(); throw error; }
  }

  async applyTemplate(template: MobileTemplate): Promise<void> {
    if (this.snapshot.recording) throw new Error('Сначала останови запись джема.');
    this.stop();
    const scale = MOOD_PRESETS[template.scaleIndex] ?? MOOD_PRESETS[0];
    const preset = BEAT_PRESETS.find((p) => p.id === template.presetId) ?? BEAT_PRESETS[0];
    const pattern = makeCatalogPattern(preset);
    const beatBuf = await renderBeatPatternToBuffer(pattern, template.bpm, 2, 44100, 4);
    const instPreset = INSTRUMENT_PRESETS[template.synthPresetIndex] ?? INSTRUMENT_PRESETS[0];
    const octave = template.synthPresetIndex === 0 ? 4 : 2;
    const sequence: InstrumentSequence = {
      name: instPreset.name,
      patch: structuredClone(instPreset.patch),
      bars: 2,
      notes: template.bassDegrees.flatMap((deg, barIdx) => [
        { midi: scaleDegreeToMidi(scale, deg, octave), startStep: barIdx * 8, lengthSteps: 6, velocity: 0.85 },
        { midi: scaleDegreeToMidi(scale, deg + 2, octave), startStep: barIdx * 8 + 6, lengthSteps: 2, velocity: 0.7 },
      ]),
    };
    const synthBuf = await renderInstrument(sequence, template.bpm, 4);

    await this.reset();
    try {
      const beatAsset = this.storeSound(`${preset.name} (2 такт.)`, beatBuf, undefined, undefined, structuredClone(pattern));
      const synthAsset = this.storeSound(sequence.name, synthBuf, undefined, structuredClone(sequence));
      const base = this.snapshot.project;
      const beatTrack = base.tracks.find((t) => t.type === 'beat') ?? createTrack('beat');
      const melodyTrack = base.tracks.find((t) => t.type === 'melody') ?? createTrack('melody');
      const vocalTrack = base.tracks.find((t) => t.type === 'vocal_enjoykin') ?? createTrack('vocal_enjoykin', 'Голос / Видео');
      const effectPreset = template.addEffectId ? EFFECT_PRESETS.find((e) => e.id === template.addEffectId) : undefined;
      const updatedBeatTrack: Track = {
        ...beatTrack,
        effects: effectPreset
          ? [...beatTrack.effects, { id: createId('fx'), presetId: effectPreset.id, enabled: true, intensity: 0.45 }]
          : beatTrack.effects,
        clips: [{ ...createClipDefaults(beatAsset.id, beatAsset.name, 0, 8), loop: true }],
      };
      const updatedMelodyTrack: Track = {
        ...melodyTrack,
        clips: [{ ...createClipDefaults(synthAsset.id, synthAsset.name, 0, 8), loop: true }],
      };
      const trackIds = new Set([updatedBeatTrack.id, updatedMelodyTrack.id, vocalTrack.id]);
      const tracks = [
        updatedBeatTrack,
        updatedMelodyTrack,
        vocalTrack,
        ...base.tracks.filter((t) => !trackIds.has(t.id)),
      ];
      this.change({
        ...base,
        name: template.title,
        bpm: template.bpm,
        musicalScale: scale,
        beatPatterns: [pattern],
        assets: [beatAsset, synthAsset],
        tracks,
      });
    } catch (error) {
      this.rollbackStagedSounds();
      throw error;
    }
  }

  addAssetClip(asset: MediaAsset, trackId?: string): void {
    this.addClip(asset, asset.durationSeconds * this.snapshot.project.bpm / 60, false, 'meme_sfx', trackId);
  }

  private addClip(asset: MediaAsset, durationBeats: number, loop: boolean, type: TrackType, trackId?: string, cursor?: number): string {
    const project = this.snapshot.project;
    const track = project.tracks.find((item) => trackId ? item.id === trackId : item.type === type) ?? createTrack(type);
    const startBeat = cursor ?? endBeat(track);
    if (startBeat + durationBeats > MAX_TRACK_BEATS) throw new Error('На дорожке закончились свободные такты.');
    const clip: AudioClip = { ...createClipDefaults(asset.id, asset.name, startBeat, durationBeats), loop };
    const updated = { ...track, clips: [...track.clips, clip] };
    const tracks = project.tracks.some((item) => item.id === track.id)
      ? project.tracks.map((item) => item.id === track.id ? updated : item) : [...project.tracks, updated];
    const assets = project.assets.some((item) => item.id === asset.id) ? project.assets : [...project.assets, asset];
    this.change({ ...project, assets, tracks });
    return clip.id;
  }

  private jamTracks(): Track[] {
    const jam = [...this.snapshot.project.tracks].reverse().find((track) => track.type === 'jam' && track.clips.length > 0);
    return jam ? [{ ...jam, solo: false, muted: false }] : [];
  }

  async exportProject(format: AudioFormat = 'wav', jamOnly = false, normalize: ExportLoudnessMode = 'peak', loopOnly = false): Promise<Uint8Array> {
    const current = this.snapshot.project;
    const project = jamOnly ? { ...current, tracks: this.jamTracks() } : current;
    const range = loopOnly && !jamOnly ? this.snapshot.loop : undefined;
    if (range && !range.enabled) throw Error('Включи петлю для экспорта участка.');
    const length = range ? range.endBeat - range.startBeat :
      project.tracks.reduce((end, track) => Math.max(end, endBeat(track)), 0);
    if (length * 60 / project.bpm > MAX_AUDIO_SECONDS) throw new Error('Для экспорта выбери участок до трёх минут.');
    return encode(await renderProjectToBuffer(project, { normalize, range, tailSeconds: range ? 0 : 1.5 }), format);
  }

  addTrack(type: TrackType): void {
    const { project } = this.snapshot;
    this.change({ ...project, tracks: [...project.tracks, createTrack(type)] });
  }

  async freeze(track: Track): Promise<void> {
    const { project } = this.snapshot;
    if (!project.tracks.includes(track)) throw Error('Дорожка изменилась.');
    if (track.frozenSource) {
      this.change({ ...project, tracks: thawedTracks(project, track) });
      return;
    }
    checkFreeze(project, track);
    const buffer = await renderProjectToBuffer({ ...project, masterVolume: 1, tracks: [{ ...track, solo: false }] },
      { normalize: 'off', tailSeconds: 1.5 });
    if (this.snapshot.project !== project || this.snapshot.recording) throw Error('Проект изменился. Повтори заморозку.');
    try {
      const asset = this.storeSound(('❄ ' + track.name).slice(0, 80), buffer);
      this.change({ ...project, assets: [...project.assets, asset], tracks: frozenTracks(project, track, asset.id, buffer.duration) });
    } catch (error) {
      this.rollbackStagedSounds();
      throw error;
    }
  }

  removeTrack(id: string): void {
    const { project } = this.snapshot;
    if (project.tracks.some(t => t.frozenSource?.id === id || (t.id === id && (t.frozenSource || t.locked)))) return;
    this.change({ ...project, tracks: project.tracks.filter((track) => track.id !== id) });
  }

  updateTrack(id: string, patch: Partial<Track>, control?: string): void {
    const { project } = this.snapshot;
    this.change({ ...project, tracks: project.tracks.map((track) => track.id === id ? { ...track, ...patch } : track) }, control && id + control);
  }

  toggleEffect(track: Track, presetId: string): void {
    const preset = EFFECT_PRESETS.find(({ id }) => id === presetId);
    if (!preset) return;
    const effect = track.effects.find((item) => item.presetId === presetId);
    const effects = effect
      ? track.effects.map((item) => item === effect ? { ...item, enabled: !item.enabled } : item)
      : [...track.effects, { id: createId('fx'), presetId, enabled: true, intensity: preset.defaultIntensity }];
    this.updateTrack(track.id, { effects });
  }

  updateClip(id: string, patch: Partial<AudioClip>, control?: string): void {
    const found = findClip(this.snapshot.project, id);
    if (!found) return;
    this.updateTrack(found.track.id, { clips: found.track.clips.map((clip) =>
      clip.id === id ? fitClip({ ...clip, ...patch }, this.snapshot.project.bpm) : clip) }, control && id + control);
  }

  removeClip(id: string): void {
    const found = findClip(this.snapshot.project, id);
    if (found) this.updateTrack(found.track.id, { clips: found.track.clips.filter((clip) => clip.id !== id) });
  }

  removeClips(ids: string[]): void {
    if (!ids.length) return;
    const idSet = new Set(ids);
    const { project } = this.snapshot;
    this.change({
      ...project,
      tracks: project.tracks.map((track) => ({ ...track, clips: track.clips.filter((clip) => !idSet.has(clip.id)) })),
    });
  }

  duplicateClips(ids: string[]): string[] {
    if (!ids.length) return [];
    const idSet = new Set(ids);
    const { project } = this.snapshot;
    const picked: AudioClip[] = [];
    for (const track of project.tracks) {
      for (const clip of track.clips) if (idSet.has(clip.id)) picked.push(clip);
    }
    if (!picked.length) return [];
    const minStart = Math.min(...picked.map((c) => c.startBeat));
    const maxEnd = Math.max(...picked.map((c) => c.startBeat + c.durationBeats));
    const span = maxEnd - minStart;
    if (maxEnd + span > MAX_TRACK_BEATS) throw new Error('Копии не помещаются на таймлайне.');
    const created: string[] = [];
    this.change({
      ...project,
      tracks: project.tracks.map((track) => {
        const copies = track.clips.filter((c) => idSet.has(c.id)).map((c) => {
          const copy = { ...c, id: createId('clp'), startBeat: c.startBeat + span };
          created.push(copy.id);
          return copy;
        });
        return copies.length ? { ...track, clips: [...track.clips, ...copies] } : track;
      }),
    });
    return created;
  }

  moveClipsByDelta(ids: string[], deltaBeats: number, key?: string): void {
    if (!ids.length || Math.abs(deltaBeats) < 1e-6) return;
    const idSet = new Set(ids);
    const { project } = this.snapshot;
    const selected: AudioClip[] = [];
    for (const track of project.tracks) {
      for (const clip of track.clips) if (idSet.has(clip.id)) selected.push(clip);
    }
    if (!selected.length) return;
    const minStart = Math.min(...selected.map((c) => c.startBeat));
    const maxEnd = Math.max(...selected.map((c) => c.startBeat + c.durationBeats));
    const clampedDelta = clamp(deltaBeats, -minStart, MAX_TRACK_BEATS - maxEnd);
    if (Math.abs(clampedDelta) < 1e-6) return;
    this.change({
      ...project,
      tracks: project.tracks.map((track) =>
        track.clips.some((c) => idSet.has(c.id))
          ? { ...track, clips: track.clips.map((c) => (idSet.has(c.id) ? { ...c, startBeat: c.startBeat + clampedDelta } : c)) }
          : track,
      ),
    }, key);
  }

  updateTrackEq(id: string, patch: Partial<TrackEqSettings>): void {
    const found = this.snapshot.project.tracks.find((t) => t.id === id);
    if (!found) return;
    this.updateTrack(id, { eq: { ...(found.eq ?? DEFAULT_TRACK_EQ), ...patch } }, 'eq');
  }

  updateTrackCompressor(id: string, patch: Partial<TrackCompressorSettings>): void {
    const found = this.snapshot.project.tracks.find((t) => t.id === id);
    if (!found) return;
    this.updateTrack(id, { compressor: { ...(found.compressor ?? DEFAULT_TRACK_COMPRESSOR), ...patch } }, 'comp');
  }

  duplicateClip(id: string): void {
    const found = findClip(this.snapshot.project, id);
    if (!found) return;
    const { clip, track } = found;
    const startBeat = clip.startBeat + clip.durationBeats;
    if (startBeat + clip.durationBeats > MAX_TRACK_BEATS) throw new Error('Копия не помещается на таймлайне.');
    this.updateTrack(track.id, { clips: [...track.clips, { ...clip, startBeat, id: createId('clp') }] });
  }

  moveClipToTrack(id: string, trackId: string): void {
    const { project } = this.snapshot;
    const found = findClip(project, id);
    if (!found || found.track.id === trackId || !project.tracks.some((track) => track.id === trackId)) return;
    this.change({ ...project, tracks: project.tracks.map((track) => {
      if (track.id === trackId) return { ...track, clips: [...track.clips, found.clip] };
      if (track.id === found.track.id) return { ...track, clips: track.clips.filter((clip) => clip.id !== id) };
      return track;
    }) });
  }

  splitClip(id: string, cuts = [this.snapshot.cursor]): number {
    if (!findClip(this.snapshot.project, id)) return 0;
    const count = this.splitClips([id], cuts);
    return count ? count + 1 : 0;
  }

  splitClips(ids: readonly string[], cuts = [this.snapshot.cursor]): number {
    const { project } = this.snapshot;
    const selection = new Set(ids);
    const points = [...cuts].filter(Number.isFinite).sort((a, b) => a - b);
    const minimum = minimumClipBeats(project.bpm);
    let count = 0;
    const tracks = project.tracks.map((track) => {
      if (!track.clips.some(({ id }) => selection.has(id))) return track;
      const clips = track.clips.flatMap((clip) => {
        if (!selection.has(clip.id)) return [clip];
        const duration = this.audio.getBuffer(clip.assetId)?.duration ?? project.assets.find((asset) => asset.id === clip.assetId)?.durationSeconds ?? 0;
        const pieces: AudioClip[] = [];
        let tail = clip;
        for (const beat of points) {
          if (beat < tail.startBeat + minimum || beat > tail.startBeat + tail.durationBeats - minimum) continue;
          pieces.push(fitClip({ ...tail, durationBeats: beat - tail.startBeat, fadeOutBeats: 0 }, project.bpm));
          tail = nextClip(clip, beat, project.bpm, duration);
        }
        count += pieces.length;
        return [...pieces, tail];
      });
      return { ...track, clips };
    });
    if (!count) throw new Error('Поставь курсор внутрь выделенного клипа.');
    this.change({ ...project, tracks });
    return count;
  }

  trimSilence(id: string): void {
    const { project } = this.snapshot;
    const found = findClip(project, id);
    const buffer = found && this.audio.getBuffer(found.clip.assetId);
    if (!found || !buffer) throw new Error('Звук клипа недоступен.');
    const { clip } = found;
    const secondsPerBeat = 60 / project.bpm * clip.playbackRate;
    const clipEnd = clip.offsetSeconds + clip.durationBeats * secondsPerBeat;
    const end = Math.min(clipEnd, buffer.duration);
    const result = measureSilence(buffer, clip.offsetSeconds, end);
    const durationBeats = (end - clip.offsetSeconds - result.startSeconds - result.endSeconds) / secondsPerBeat;
    if (result.isSilent || durationBeats < minimumClipBeats(project.bpm)) throw new Error('В клипе слишком мало звука.');
    this.updateClip(id, { offsetSeconds: clip.offsetSeconds + result.startSeconds, durationBeats, loop: false });
  }

  async loadStarterSounds(): Promise<number> {
    const { project } = this.snapshot;
    const assets = [...project.assets];
    try { for (const sample of Object.keys(STARTER_SAMPLES) as StarterSample[]) {
      const key = starterSampleKey(sample, project);
      if (assets.some((asset) => asset.starterSample === key && this.audio.hasBuffer(asset.id))) continue;
      const buffer = await renderStarterSample(sample, project);
      assets.push(this.storeSound(STARTER_SAMPLES[sample].name, buffer, key));
    } } catch (error) { this.rollbackStagedSounds(); throw error; }
    if (assets.length > project.assets.length) this.change({ ...project, assets });
    return assets.length - project.assets.length;
  }

  saveProcessedClip(
    id: string,
    name: string,
    buffer: AudioBuffer,
    patch: Partial<AudioClip> = {},
    instrument?: InstrumentSequence,
    beatPattern?: BeatPattern,
  ): void {
    const { project } = this.snapshot;
    const found = findClip(project, id);
    if (!found) throw new Error('Выбери клип заново.');
    const asset = this.storeSound(name, buffer, undefined, instrument, beatPattern);
    const replacement = fitClip({ ...found.clip, offsetSeconds: 0, ...patch, assetId: asset.id, name }, project.bpm);
    this.change({ ...project, assets: [...project.assets, asset], tracks: project.tracks.map((track) => track !== found.track
      ? track : { ...track, clips: track.clips.map((clip) => clip.id === id ? replacement : clip) }) });
  }

  resizeClip(id: string, gesture: ClipGesture, beat: number): void {
    const { project } = this.snapshot;
    const found = findClip(project, id);
    if (!found) return;
    const { clip } = found;
    const asset = project.assets.find((item) => item.id === clip.assetId);
    const next = resizeClip(clip, gesture, beat, project.bpm, asset);
    if (next.startBeat === clip.startBeat && next.durationBeats === clip.durationBeats && next.offsetSeconds === clip.offsetSeconds) return;
    this.updateClip(id, { startBeat: next.startBeat, durationBeats: next.durationBeats, offsetSeconds: next.offsetSeconds });
  }

  editClipMilliseconds(id: string, field: 'start' | 'length' | 'offset', milliseconds: number): void {
    if (!Number.isFinite(milliseconds) || milliseconds < 0) return;
    const { project } = this.snapshot;
    const found = findClip(project, id);
    if (!found) return;
    const { clip } = found;
    const seconds = Math.round(milliseconds) / 1000;
    const beat = seconds * project.bpm / 60;
    if (field === 'start') { this.resizeClip(id, 'move', beat); return; }
    if (field === 'length') { this.resizeClip(id, 'trimRight', clip.startBeat + beat); return; }
    const next = offsetClip(clip, seconds, project.bpm, project.assets.find(({ id }) => id === clip.assetId));
    this.updateClip(clip.id, { offsetSeconds: next.offsetSeconds, durationBeats: next.durationBeats });
  }

  reverseClip(id: string): void {
    const { project } = this.snapshot;
    const clip = findClip(project, id)?.clip;
    const buffer = clip && this.audio.getBuffer(clip.assetId);
    if (!buffer || !clip) throw new Error('Звук клипа недоступен.');
    const available = buffer.duration - clip.offsetSeconds;
    if (available <= 0) throw new Error('В выбранном фрагменте нет звука.');
    const frames = clip.loop ? Math.round(available * buffer.sampleRate) : buffer.length;
    const reversed = new AudioBuffer({ length: Math.max(1, frames),
      sampleRate: buffer.sampleRate, numberOfChannels: buffer.numberOfChannels });
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const source = buffer.getChannelData(channel);
      const target = reversed.getChannelData(channel);
      for (let index = 0; index < target.length; index++) target[index] = source[source.length - index - 1];
    }
    const suffix = ' · реверс';
    const name = clip.name.endsWith(suffix) ? clip.name.slice(0, -suffix.length) : clip.name + suffix;
    const length = Math.min(available, clip.durationBeats * 60 / project.bpm * clip.playbackRate);
    this.saveProcessedClip(id, name, reversed, {
      offsetSeconds: clip.loop ? 0 : Math.max(0, available - length),
      fadeInBeats: clip.fadeOutBeats, fadeOutBeats: clip.fadeInBeats, enjoykinData: undefined,
    });
  }

  normalizeClip(id: string): void {
    const { project } = this.snapshot;
    const clip = findClip(project, id)?.clip;
    const buffer = clip && this.audio.getBuffer(clip.assetId);
    if (!buffer || !clip) throw new Error('Звук клипа недоступен.');
    const first = Math.min(buffer.length, Math.round(clip.offsetSeconds * buffer.sampleRate));
    const length = Math.round(clip.durationBeats * 60 / project.bpm * clip.playbackRate * buffer.sampleRate);
    let peak = 0;
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const source = buffer.getChannelData(channel);
      for (let i = first; i < Math.min(buffer.length, first + length); i++) peak = Math.max(peak, Math.abs(source[i]));
    }
    if (peak < 0.0001) throw new Error('В выбранном фрагменте тишина.');
    this.updateClip(id, { gain: clamp(0.9 / peak, 0, 2) });
  }

  async loadBeatPack(genre: BeatGenre): Promise<number> {
    const { project } = this.snapshot;
    const assets = [...project.assets];
    try {
      for (const preset of BEAT_PRESETS.filter((item) => item.genre === genre)) {
        const key = `beatpack:1:${preset.id}:${project.bpm}:${project.timeSignature[0]}`;
        if (assets.some((asset) => asset.starterSample === key && this.audio.hasBuffer(asset.id))) continue;
        const pattern = makeCatalogPattern(preset);
        const buffer = await renderBeatPatternToBuffer(pattern, project.bpm, 2, 44100, project.timeSignature[0]);
        assets.push(this.storeSound(`${preset.name} · ${project.bpm} BPM`, buffer, key));
      }
    } catch (error) { this.rollbackStagedSounds(); throw error; }
    if (assets.length > project.assets.length) this.change({ ...project, assets });
    return assets.length - project.assets.length;
  }

  private renderSequence(sequence: InstrumentSequence): Promise<AudioBuffer> {
    if (!isInstrumentSequence(sequence) || !sequence.notes.length) throw new Error('Добавь ноты в сетку синтезатора.');
    const { project } = this.snapshot;
    const sample = sequence.patch.sampleAssetId ? this.audio.getBuffer(sequence.patch.sampleAssetId) : undefined;
    if (sequence.patch.sampleAssetId && !sample) throw new Error('Сэмпл инструмента не найден. Выбери другой звук или импортируй исходный.');
    return renderInstrument(sequence, project.bpm, (sequence.stepBeats ?? .25) * 16, sample, id => this.audio.getBuffer(id));
  }

  setVisualizer(visualizer: VisualizerScene, changeKey?: string): void {
    const { project } = this.snapshot;
    if (project.visualizer !== visualizer) this.change({ ...project, visualizer }, changeKey && `visualizer-${changeKey}`);
  }

  tuneSample(id: string): number | null {
    const buffer = this.audio.getBuffer(id);
    return buffer ? detectSampleRoot(buffer) : null;
  }

  async playLiveSynth(midi: number, patch: InstrumentPatch, velocity = .8, seconds = .24): Promise<() => void> {
    if (this.snapshot.recording) return () => undefined;
    if (this.audio.context.state !== 'running') await this.audio.resume();
    const sample = patch.sampleAssetId ? this.audio.getBuffer(patch.sampleAssetId) : undefined;
    const voice = sampleVoice(patch, { midi, velocity }, sample, id => this.audio.getBuffer(id));
    return playLiveNote(this.audio.context, this.audio.masterInput, midi, velocity, voice.patch, seconds, voice.sample);
  }

  async previewInstrument(sequence: InstrumentSequence, midi?: number): Promise<void> {
    const id = midi === undefined ? 'instrument' : 'instrument-key';
    if (midi === undefined && this.snapshot.previewId === id) { this.stop(); return; }
    this.stop();
    await this.audio.resume();
    const audition = midi === undefined ? sequence : {
      ...sequence, bars: 1, notes: [{ midi, startStep: 0, lengthSteps: 3, velocity: .8 }],
    };
    const buffer = await this.renderSequence(audition);
    await this.preview(id, buffer);
  }

  async exportInstrument(sequence: InstrumentSequence, format: AudioFormat): Promise<Uint8Array> {
    return encode(await this.renderSequence(sequence), format);
  }

  async addInstrument(sequence: InstrumentSequence, replace?: string): Promise<string> {
    const { project, cursor } = this.snapshot;
    const editing = replace ? findClip(project, replace) : undefined;
    if (editing?.track.locked || editing?.track.frozenSource || (editing && project.tracks.some(t => t.frozenSource?.id === editing.track.id)))
      throw Error('Дорожка заблокирована или заморожена.');
    const target = editing?.clip;
    if (replace && !target) throw new Error('Клип изменился. Выбери его заново.');
    if (target?.midiData) {
      if (!isInstrumentSequence(sequence) || !sequence.notes.length) throw new Error('Проверь ноты MIDI.');
      const original = target.midiData;
      const fullLength = original.bars * 16 * (original.stepBeats ?? .25) / target.playbackRate;
      const full = !target.offsetSeconds && Math.abs(target.durationBeats - fullLength) < .001;
      this.updateClip(target.id, {
        name: sequence.name, midiData: structuredClone(sequence),
        durationBeats: full ? sequence.bars * 16 * (sequence.stepBeats ?? .25) / target.playbackRate : target.durationBeats,
      });
      return target.id;
    }
    const rendered = await this.renderSequence(sequence);
    const latest = this.snapshot.project;
    if (latest.id !== project.id || latest.bpm !== project.bpm) throw new Error('Проект или темп изменился. Повтори действие.');
    const name = sequence.name.trim().slice(0, 80) || 'Синтезатор';
    const metadata = structuredClone({ ...sequence, name });
    const length = rendered.duration * latest.bpm / 60;
    if (target) {
      const original = latest.assets.find(({ id }) => id === target.assetId);
      if (!original?.instrument || findClip(latest, target.id)?.clip !== target) throw new Error('Выбери инструментальный клип заново.');
      const offsetSeconds = Math.min(Math.max(0, rendered.duration - 0.001), target.offsetSeconds);
      const rate = 60 / latest.bpm * target.playbackRate;
      const fullSource = offsetSeconds === 0 && Math.abs(target.durationBeats - original.durationSeconds / rate) < .01;
      const available = (rendered.duration - offsetSeconds) / rate;
      this.saveProcessedClip(target.id, name, rendered, {
        offsetSeconds, durationBeats: target.loop ? target.durationBeats : fullSource ? available : Math.min(available, target.durationBeats),
        enjoykinData: undefined,
      }, metadata);
      return target.id;
    }
    const generated = this.storeSound(name, rendered, undefined, metadata);
    try { return this.addClip(generated, length, false, 'melody', undefined, cursor); }
    catch (error) { this.rollbackStagedSounds(); throw error; }
  }

  async load(bundle: ProjectBundle): Promise<number> {
    if (this.snapshot.recording) throw new Error('Сначала останови запись джема.');
    this.stop();
    const decoded = new Map<string, AudioBuffer>();
    let sampleBytes = 0;
    for (const asset of bundle.project.assets) {
      const bytes = bundle.files.get(asset.id);
      if (!bytes || bytes.byteLength > MAX_AUDIO_BYTES || asset.durationSeconds > MAX_AUDIO_SECONDS) continue;
      try {
        const buffer = await this.audio.decode(bytes);
        const size = buffer.length * buffer.numberOfChannels * 4;
        if (buffer.duration > MAX_AUDIO_SECONDS || buffer.numberOfChannels > 2 || sampleBytes + size > 128 * 1024 * 1024) continue;
        decoded.set(asset.id, buffer);
        sampleBytes += size;
      } catch {
        // Keep original bytes for the Windows round trip even when this device cannot preview them.
      }
    }
    this.audio.clearBuffers();
    for (const [id, buffer] of decoded) this.audio.registerBuffer(id, buffer);
    this.files = new Map(bundle.files);
    const unavailable = bundle.project.assets.length - decoded.size;
    this.past = [];
    this.future = [];
    this.coalesce = null;
    this.publish({ pads: {}, recordedCount: 0, cursor: 0, loop: NO_LOOP, beatLive: false });
    const defaults = new Map([
      ['Мемы и звуки', 'Звуковые эффекты'], ['Клэп / Мем', 'Клэп / Эффект'],
      ['Мем / Крик', 'Звуковой акцент'], ['Мемный бас-дроп', 'Бас-дроп'],
    ]);
    const name = (label: string) => defaults.get(label) ?? label;
    const { project } = bundle;
    this.setProject({ ...project,
      tracks: project.tracks.map((track) => ({
        ...track, name: name(track.name), clips: track.clips.map((clip) => ({ ...clip, name: name(clip.name) })),
      })),
      assets: project.assets.map((asset) => ({
        ...asset,
        name: name(asset.name),
        instrument: isInstrumentSequence(asset.instrument) ? asset.instrument : undefined,
        beatPattern: isBeatPattern(asset.beatPattern) ? asset.beatPattern : undefined,
      })),
      jamPads: project.jamPads.map((pad) => ({ ...pad, label: name(pad.label) })),
      beatPatterns: project.beatPatterns.map((pattern) => ({
        ...pattern, lanes: pattern.lanes.map((lane) => ({ ...lane, name: name(lane.name) })),
      })),
    });
    return unavailable;
  }


  async saveVersion(name: string, before = false) {
    const { project, revision } = this.snapshot;
    await changeVersions(project.id, { bundle: this.bundle(), name, before, current: () => revision === this.snapshot.revision });
    checkRevision(revision, this.snapshot.revision);
  }

  private versionBusy = false;
  async useVersion(id: string, revision: number, action: 'current' | 'compare' | 'apply', ids?: string[]) {
    const { project, loop } = this.snapshot;
    const check = () => {
      checkRevision(revision, this.snapshot.revision);
      if (this.snapshot.recording) throw Error('Сначала останови запись.');
    };
    check();
    if (this.versionBusy) throw Error('Идёт другая операция с версией. Пересчитай после завершения.');
    this.versionBusy = true;
    const staged = new Map<string, { bytes: Uint8Array; buffer?: AudioBuffer }>();
    try {
      const copy = action === 'current' ? this.bundle() : await readVersion(id);
      check();
      const next = action === 'current' ? project : prepareVersion(project, copy, ids);
      let total = 0, decoded = 0;
      for (const asset of next.assets) {
        const existing = this.files.get(asset.id);
        const saved = copy.files.get(asset.id);
        if (existing && saved && saved !== existing &&
          (saved.length !== existing.length || saved.some((b, i) => b !== existing[i])))
          throw Error('Разные файлы с одним ID. Открой исходный ZIP как отдельный проект.');
        const bytes = existing ?? saved;
        if (!bytes) continue;
        total += bytes.length;
        if (total > MAX_PROJECT_BYTES) throw Error('Объединённый проект превышает 96 МБ.');
        let buffer = this.audio.getBuffer(asset.id);
        if (!existing) {
          buffer = await this.audio.decode(bytes).catch(() => undefined);
          check();
          if (!buffer && asset.sourceKind !== 'video') throw Error('Не удалось восстановить звук ' + asset.name);
          staged.set(asset.id, { bytes, buffer });
        }
        if (buffer) decoded += buffer.length * buffer.numberOfChannels * 4;
        if (decoded > 128 * 1024 * 1024) throw Error('Декодированные звуки превышают 128 МБ.');
      }
      if (action === 'apply') {
        await this.saveVersion('До применения', true);
        check();
      }
      for (const [assetId, { bytes, buffer }] of staged) {
        this.files.set(assetId, bytes);
        if (buffer) this.audio.registerBuffer(assetId, buffer);
      }
      if (action === 'apply') {
        this.stop();
        this.change(next);
        return;
      }
      const range = comparisonRange(next, loop.enabled ? loop.startBeat : 0, loop.enabled ? loop.endBeat : 4);
      const rendered = await renderProjectToBuffer(next, { range, tailSeconds: 0, normalize: 'off' });
      check();
      await this.preview('version-' + action + id, rendered);
    } finally {
      if (staged.size) this.rollbackStagedSounds();
      this.versionBusy = false;
    }
  }

  loadGeneratedProject(project: Project): void {
    if (!project.beatPatterns.length) project = { ...project, beatPatterns: [createDefaultBeatPattern()] };
    if (!project.jamPads.length) project = { ...project, jamPads: createDefaultJamPads() };
    this.stop();
    for (const asset of project.assets) {
      const buf = this.audio.getBuffer(asset.id);
      if (buf && !this.files.has(asset.id)) {
        try { this.files.set(asset.id, encodeWav16(buf, false)); } catch { /* ignore */ }
      }
    }
    this.publish({ pads: {}, recordedCount: 0, cursor: 0, loop: NO_LOOP, beatLive: false, unavailable: 0 });
    this.change(project);
  }

  addSampleCopies(name: string, buffers: AudioBuffer[], pads: boolean): MediaAsset[] {
    const { project } = this.snapshot;
    const free = project.jamPads.filter(pad => !pad.assetId);
    if (!buffers.length || buffers.length + project.assets.length > 512) throw Error('Проверь число звуков в проекте.');
    if (pads && buffers.length > free.length) throw Error(`Свободных пэдов: ${free.length}. Уменьши число фрагментов.`);
    try {
      const additions = buffers.map((buffer, i) => this.storeSound(
        buffers.length === 1 ? name : `${name} · ${i + 1}`, buffer));
      const jamPads = pads ? project.jamPads.map(pad => {
        const asset = additions[free.indexOf(pad)];
        return asset ? { ...pad, assetId: asset.id, label: asset.name.slice(0, 30) } : pad;
      }) : project.jamPads;
      this.change({ ...project, assets: [...project.assets, ...additions], jamPads });
      return additions;
    } catch (error) {
      this.rollbackStagedSounds();
      throw error;
    }
  }

  addSoundForgeAsset(name: string, buffer: AudioBuffer, target: 'timeline' | 'pads' | 'library'): string {
    if (target !== 'timeline') return this.addSampleCopies(name, [buffer], target === 'pads')[0].id;
    const asset = this.storeSound(name, buffer);
    try {
      const beats = Math.max(0.5, (buffer.duration * this.snapshot.project.bpm) / 60);
      this.addClip(asset, beats, false, 'beat', undefined, this.snapshot.cursor);
      return asset.id;
    } catch (error) {
      this.rollbackStagedSounds();
      throw error;
    }
  }

  async applyVocalStudioPreset(clipId: string, presetId: string): Promise<string> {
    const found = findClip(this.snapshot.project, clipId);
    if (!found) throw new Error('Клип не найден.');
    const buf = this.audio.getBuffer(found.clip.assetId);
    if (!buf) throw new Error('Звук клипа недоступен.');
    const preset = VOCAL_STUDIO_PRESETS.find((p) => p.id === presetId) ?? VOCAL_STUDIO_PRESETS[0];
    const processed = await renderVocalStudioBuffer(buf, { ...DEFAULT_VOCAL_SETTINGS, ...preset.settings });
    const asset = this.storeSound(`${found.clip.name} · ${preset.name}`, processed);
    const p = this.snapshot.project;
    const beats = Math.max(0.5, (processed.duration * p.bpm) / 60);
    this.change({
      ...p,
      tracks: p.tracks.map((t) => (t.id !== found.track.id ? t : {
        ...t,
        clips: t.clips.map((c) => (c.id !== clipId ? c : {
          ...c,
          assetId: asset.id,
          name: asset.name,
          offsetSeconds: 0,
          durationBeats: Math.max(c.durationBeats, beats),
        })),
      })),
    });
    return `Применён пресет «${preset.name}»`;
  }

  async splitClipToStem(clipId: string, mode: StemMode): Promise<string> {
    const found = findClip(this.snapshot.project, clipId);
    if (!found) throw new Error('Клип не найден.');
    const buf = this.audio.getBuffer(found.clip.assetId);
    if (!buf) throw new Error('Звук клипа недоступен.');
    const labels: Record<StemMode, string> = { instrumental: 'Минус', vocal: 'Вокал', drums: 'Ударные', bass: 'Бас' };
    const stemBuf = await isolateStemBuffer(buf, mode);
    const asset = this.storeSound(`${found.clip.name} · ${labels[mode]}`, stemBuf);
    const trType: TrackType = mode === 'vocal' ? 'vocal_enjoykin' : (mode === 'bass' || mode === 'drums') ? 'beat' : 'melody';
    const newTrack = createTrack(trType, `${labels[mode]} · ${found.clip.name.slice(0, 14)}`);
    const newClip = createClipDefaults(asset.id, asset.name, found.clip.startBeat, found.clip.durationBeats);
    newClip.offsetSeconds = found.clip.offsetSeconds;
    newClip.playbackRate = found.clip.playbackRate;
    newTrack.clips.push(newClip);
    const p = this.snapshot.project;
    this.change({ ...p, tracks: [...p.tracks, newTrack] });
    return `Дорожка «${labels[mode]}» создана!`;
  }

  updateTrackRouting(trackId: string, patch: Partial<TrackRoutingSettings>): void {
    const p = this.snapshot.project;
    this.change({
      ...p,
      tracks: p.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const cur: TrackRoutingSettings = t.routing ?? { busGroup: 'master', reverbSend: 0, delaySend: 0, filterCutoffHz: 20000 };
        return { ...t, routing: { ...cur, ...patch } };
      }),
    }, `routing-${trackId}`);
  }

  patchClipProperties(clipId: string, patch: Partial<AudioClip>): void {
    const p = this.snapshot.project;
    this.change({
      ...p,
      tracks: p.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
      })),
    }, `clip-props-${clipId}`);
  }

  insertLiveMidiClip(sequence: InstrumentSequence): string {
    const p = this.snapshot.project;
    if (!isInstrumentSequence(sequence) || !sequence.notes.length) throw new Error('Проверь ноты MIDI.');
    const durationBeats = sequence.bars * 16 * (sequence.stepBeats ?? .25);
    if (this.snapshot.cursor + durationBeats > MAX_TRACK_BEATS) throw new Error('Клип выходит за пределы проекта.');
    const clip = createClipDefaults('midi-virtual', sequence.name || 'MIDI Паттерн', this.snapshot.cursor, durationBeats);
    clip.midiData = structuredClone(sequence);
    const existing = p.tracks.find(t => t.type === 'melody' && !t.locked && !t.frozenSource &&
      !p.tracks.some(copy => copy.frozenSource?.id === t.id));
    if (existing) {
      this.change({
        ...p,
        tracks: p.tracks.map((t) => (t.id === existing.id ? { ...t, clips: [...t.clips, clip] } : t)),
      });
    } else {
      const tr = createTrack('melody', 'MIDI Синтезатор');
      tr.clips.push(clip);
      this.change({ ...p, tracks: [...p.tracks, tr] });
    }
    return clip.id;
  }

  bundle(): ProjectBundle {
    return { project: this.snapshot.project, files: new Map(this.snapshot.project.assets.flatMap(({ id }) => {
      const bytes = this.files.get(id);
      return bytes ? [[id, bytes] as const] : [];
    })) };
  }
}
