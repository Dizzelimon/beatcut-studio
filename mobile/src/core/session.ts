import { AudioEngine } from '@audio/AudioEngine';
import { makeCatalogPattern, type BeatPreset } from '@audio/BeatCatalog';
import { createDefaultBeatPattern, renderBeatPatternToBuffer, triggerLaneStep } from '@audio/BeatMakerEngine';
import { renderStarterSample, STARTER_SAMPLES, starterSampleKey, type StarterSample } from '@audio/BuiltInSamplePack';
import { createDefaultJamPads, JamPadsEngine, type PadRuntimeState } from '@audio/JamPadsEngine';
import { Scheduler } from '@audio/Scheduler';
import { encodeWav16, renderProjectToBuffer } from '@audio/WavExporter';
import { computePeaks } from '@audio/WaveformGenerator';
import { EFFECT_PRESETS, registerAllEffectPresets } from '@audio/dsp/EffectPresets';
import { clamp, createClipDefaults, createEmptyProject, createId, createTrack, MAX_BPM, MIN_BPM, MIN_CLIP_BEATS } from '@shared/defaults';
import type { AudioClip, BeatPattern, JamPadSlot, MediaAsset, MusicalScale, Project, Track, TrackType } from '@shared/types/project';
import { measureSilence } from '@audio/SilenceTrimmer';
import type { LoopRegion } from '@shared/types/audio';
import { endBeat, findClip, fitClip, MAX_TRACK_BEATS, nextClip } from './projectEdits';
import { MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS, MAX_PROJECT_BYTES, type ProjectBundle } from './projectArchive';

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
      project: newProject(),
      mode: null, pads: {}, recording: false, recordedCount: 0, unavailable: 0,
      canUndo: false, canRedo: false, soloPadId: null, previewId: null, cursor: 0,
      loop: NO_LOOP, metronome: false, beatLive: false,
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
        const sample = asset?.starterSample?.split(':')[2];
        return !!sample && Object.hasOwn(STARTER_SAMPLES, sample) &&
          STARTER_SAMPLES[sample as StarterSample].bars > 0;
      },
    );
    this.scheduler = new Scheduler(this.audio, () => this.audioProject(), {
      onEnded: () => this.publish({ mode: null }),
    });
    this.scheduler.setHooks({
      onBar: (bar, time) => {
        if (this.snapshot.mode === 'pads') this.jam.onBar(bar, time);
      },
      onScheduleWindow: ({ fromBeat, toBeat, beatToTime, ctx, destination }) => {
        if (this.snapshot.mode !== 'beat' && !(this.snapshot.mode === 'project' && this.snapshot.beatLive)) return;
        const pattern = this.pattern;
        const width = this.snapshot.project.timeSignature[0] / pattern.stepCount;
        const first = Math.ceil((fromBeat - 1e-6) / width);
        for (let i = first; i * width < toBeat - 1e-6; i++) {
          const step = i % pattern.stepCount;
          const when = beatToTime(i * width);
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
    return this.snapshot.project.beatPatterns[0];
  }

  private audioProject(): Project {
    const { project, mode } = this.snapshot;
    if (mode === 'project') return project;
    return { ...project, tracks: mode === 'jam' ? this.jamTracks() : EMPTY_TRACKS };
  }

  private setProject(project: Project): void {
    this.audio.setMasterVolume(project.masterVolume ?? 1);
    this.publish({ project, canUndo: this.past.length > 0, canRedo: this.future.length > 0,
      unavailable: project.assets.filter(({ id }) => !this.audio.hasBuffer(id)).length });
    if (this.snapshot.mode === 'project' && !project.tracks.some((track) => track.clips.length)) this.stop();
    else if (this.snapshot.mode) this.scheduler.syncProject();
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
    this.scheduler.setMetronomeEnabled(enabled);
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

  setTempo(bpm: number): boolean {
    if (!Number.isFinite(bpm)) return false;
    if (this.snapshot.recording) return false;
    const tempo = clamp(Math.round(bpm), MIN_BPM, MAX_BPM);
    if (tempo !== this.snapshot.project.bpm) {
      this.stop();
      this.change({ ...this.snapshot.project, bpm: tempo }, 'tempo');
    }
    return true;
  }

  usePreset(preset: BeatPreset): void {
    const { project, recording } = this.snapshot;
    if (recording) return;
    this.stop();
    this.change({ ...project, bpm: preset.bpm, beatPatterns: [makeCatalogPattern(preset, this.pattern), ...project.beatPatterns.slice(1)] });
  }

  private changePattern(pattern: BeatPattern): void {
    const { project } = this.snapshot;
    this.change({ ...project, beatPatterns: [pattern, ...project.beatPatterns.slice(1)] });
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
    const next = { ...current, lanes: current.lanes.map((lane) => lane.id === laneId ? { ...lane, ...patch } : lane) };
    this.change({ ...project, beatPatterns: [next, ...project.beatPatterns.slice(1)] }, 'gain' in patch ? laneId + 'gain' : undefined);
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

  updatePad(padId: string, patch: Partial<Pick<JamPadSlot, 'loopBars' | 'group' | 'label'>>): void {
    if (this.snapshot.recording) return;
    if (this.snapshot.mode === 'pads') this.stop();
    const { project } = this.snapshot;
    this.change({ ...project, jamPads: project.jamPads.map((pad) => pad.id === padId ? { ...pad, ...patch } : pad) });
  }

  private async currentAudioStart(mode: Mode): Promise<void> {
    const ticket = ++this.epoch;
    this.publish({ mode });
    try {
      await this.audio.resume();
      if (ticket !== this.epoch) return;
      this.audio.setMasterVolume(this.snapshot.project.masterVolume ?? 1);
      this.scheduler.setLoop(mode === 'project' ? this.snapshot.loop : NO_LOOP);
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
          gain: 0.9,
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

  private storeSound(name: string, buffer: AudioBuffer, starterSample?: string): MediaAsset {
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
      starterSample, ...computePeaks(buffer),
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

  async addBeatToProject(): Promise<void> {
    const project = this.snapshot.project;
    const rendered = await this.renderBeat();
    const asset = this.storeSound(`${this.pattern.name} (2 такта)`, rendered);
    try { this.addClip(asset, project.timeSignature[0] * 2, true, 'beat'); }
    catch (error) { this.rollbackStagedSounds(); throw error; }
  }

  addAssetClip(asset: MediaAsset, trackId?: string): void {
    this.addClip(asset, asset.durationSeconds * this.snapshot.project.bpm / 60, false, 'meme_sfx', trackId);
  }

  private addClip(asset: MediaAsset, durationBeats: number, loop: boolean, type: TrackType, trackId?: string): void {
    const project = this.snapshot.project;
    const track = project.tracks.find((item) => trackId ? item.id === trackId : item.type === type) ?? createTrack(type);
    const startBeat = endBeat(track);
    if (startBeat + durationBeats > MAX_TRACK_BEATS) throw new Error('На дорожке закончились свободные такты.');
    const clip: AudioClip = { ...createClipDefaults(asset.id, asset.name, startBeat, durationBeats), loop };
    const updated = { ...track, clips: [...track.clips, clip] };
    const tracks = project.tracks.some((item) => item.id === track.id)
      ? project.tracks.map((item) => item.id === track.id ? updated : item) : [...project.tracks, updated];
    const assets = project.assets.some((item) => item.id === asset.id) ? project.assets : [...project.assets, asset];
    this.change({ ...project, assets, tracks });
  }

  private jamTracks(): Track[] {
    const jam = [...this.snapshot.project.tracks].reverse().find((track) => track.type === 'jam' && track.clips.length > 0);
    return jam ? [{ ...jam, solo: false, muted: false }] : [];
  }

  async exportProject(format: AudioFormat = 'wav', jamOnly = false): Promise<Uint8Array> {
    const current = this.snapshot.project;
    const project = jamOnly ? { ...current, tracks: this.jamTracks() } : current;
    const beat = project.tracks.reduce((end, track) => Math.max(end, endBeat(track)), 0);
    if (beat * 60 / project.bpm > MAX_AUDIO_SECONDS) throw new Error('Для экспорта на телефоне проект должен быть не длиннее трёх минут.');
    return encode(await renderProjectToBuffer(project), format);
  }

  addTrack(type: TrackType): void {
    const { project } = this.snapshot;
    this.change({ ...project, tracks: [...project.tracks, createTrack(type)] });
  }

  removeTrack(id: string): void {
    const { project } = this.snapshot;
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
      clip.id === id ? fitClip({ ...clip, ...patch }) : clip) }, control && id + control);
  }

  removeClip(id: string): void {
    const found = findClip(this.snapshot.project, id);
    if (found) this.updateTrack(found.track.id, { clips: found.track.clips.filter((clip) => clip.id !== id) });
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
    const { project } = this.snapshot;
    const found = findClip(project, id);
    if (!found) return 0;
    const { clip, track } = found;
    const sourceDuration = this.audio.getBuffer(clip.assetId)?.duration ?? 0;
    const parts: AudioClip[] = [];
    let tail = clip;
    for (const beat of [...cuts].sort((a, b) => a - b)) {
      if (beat < tail.startBeat + MIN_CLIP_BEATS || beat > tail.startBeat + tail.durationBeats - MIN_CLIP_BEATS) continue;
      parts.push(fitClip({ ...tail, durationBeats: beat - tail.startBeat, fadeOutBeats: 0 }));
      tail = nextClip(clip, beat, project.bpm, sourceDuration);
    }
    if (parts.length === 0) throw new Error('Внутри клипа нет подходящей точки разреза.');
    parts.push(tail);
    this.updateTrack(track.id, { clips: track.clips.flatMap((item) => item.id === id ? parts : [item]) });
    return parts.length;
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
    if (result.isSilent || durationBeats < MIN_CLIP_BEATS) throw new Error('В клипе слишком мало звука.');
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

  saveProcessedClip(id: string, name: string, buffer: AudioBuffer, patch: Partial<AudioClip> = {}): void {
    const { project } = this.snapshot;
    const found = findClip(project, id);
    if (!found) throw new Error('Выбери клип заново.');
    const asset = this.storeSound(name, buffer);
    const replacement = fitClip({ ...found.clip, offsetSeconds: 0, ...patch, assetId: asset.id, name });
    this.change({ ...project, assets: [...project.assets, asset], tracks: project.tracks.map((track) => track !== found.track
      ? track : { ...track, clips: track.clips.map((clip) => clip.id === id ? replacement : clip) }) });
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
    this.setProject(bundle.project);
    return unavailable;
  }

  bundle(): ProjectBundle {
    return { project: this.snapshot.project, files: new Map(this.snapshot.project.assets.flatMap(({ id }) => {
      const bytes = this.files.get(id);
      return bytes ? [[id, bytes] as const] : [];
    })) };
  }
}
