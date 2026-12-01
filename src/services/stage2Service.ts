import { AudioEngine } from '@audio/AudioEngine';
import {
  renderBeatPatternToBuffer,
  stepSwingOffsetBeats,
  triggerLaneStep,
} from '@audio/BeatMakerEngine';
import { STARTER_SAMPLES, type StarterSample } from '@audio/BuiltInSamplePack';
import { registerAllEffectPresets } from '@audio/dsp/EffectPresets';
import { EnjoykinPitchEngine, type SyllablePitchPlan } from '@audio/dsp/EnjoykinPitchEngine';
import { setPitchEngine } from '@audio/dsp/PitchEngineInterface';
import { buildSyllablePlanAsync, renderSyllablePlanAsync } from '@audio/dsp/pitchWorkerClient';
import { JamPadsEngine } from '@audio/JamPadsEngine';
import type { AudioClip, BeatPattern } from '@shared/types/project';
import { createClipDefaults, MIN_CLIP_BEATS } from '@shared/defaults';
import { findClipInProject, useProjectStore } from '@store/useProjectStore';
import { useStage2Store } from '@store/useStage2Store';
import { useTransportStore } from '@store/useTransportStore';
import { toast, useUIStore } from '@store/useUIStore';
import { getScheduler, registerSchedulerHook, transportPlay, transportStop } from './audioRuntime';
import { registerGeneratedBuffer } from './mediaService';

const enjoykinEngine = new EnjoykinPitchEngine();
let jamEngine: JamPadsEngine | null = null;
let stage2Initialized = false;

export function getEnjoykinEngine(): EnjoykinPitchEngine {
  return enjoykinEngine;
}

export function extractClipAudioBuffer(source: AudioBuffer, clip: AudioClip, bpm: number): AudioBuffer {
  const start = Math.max(0, Math.floor(clip.offsetSeconds * source.sampleRate));
  const wanted = Math.round(clip.durationBeats * 60 / bpm * clip.playbackRate * source.sampleRate);
  const count = Math.min(source.length - start, wanted);
  if (count < source.sampleRate * 0.06) {
    throw new Error('Фраза слишком короткая для обработки.');
  }
  const out = new AudioBuffer({
    sampleRate: source.sampleRate,
    length: count,
    numberOfChannels: source.numberOfChannels,
  });
  for (let ch = 0; ch < out.numberOfChannels; ch++) {
    out.getChannelData(ch).set(source.getChannelData(ch).subarray(start, start + count));
  }
  return out;
}

function getJamEngine(): JamPadsEngine {
  if (!jamEngine) {
    jamEngine = new JamPadsEngine(
      () => {
        const soloId = useStage2Store.getState().soloPadId;
        const pads = useProjectStore.getState().project.jamPads;
        return soloId ? pads.filter((p) => p.id === soloId) : pads;
      },
      () => useProjectStore.getState().project,
      (snapshot, recordedCount) => {
        useStage2Store.getState().setPadSnapshot(snapshot, recordedCount);
      },
      (pad) => {
        const asset = useProjectStore.getState().project.assets.find((a) => a.id === pad.assetId);
        if (asset?.starterSample?.startsWith('live-loop:') || asset?.starterSample?.startsWith('recorded-pad:')) return true;
        const sample = asset?.starterSample?.split(':')[2];
        return Boolean(sample && Object.hasOwn(STARTER_SAMPLES, sample) &&
          STARTER_SAMPLES[sample as StarterSample].bars > 0);
      },
      () => getScheduler().getTrackDestination('jam'),
    );
  }
  return jamEngine;
}

export function initStage2(): void {
  if (stage2Initialized) return;
  stage2Initialized = true;

  registerAllEffectPresets();
  setPitchEngine(enjoykinEngine);

  registerSchedulerHook('beatmaker', {
    onScheduleWindow: ({ fromBeat, toBeat, beatToTime, ctx, destination }) => {
      const { jamOnly, beatMakerLive } = useStage2Store.getState();
      if (jamOnly || !beatMakerLive) return;
      const project = useProjectStore.getState().project;
      const patternIdx = Math.min(useUIStore.getState().activeBeatPatternIndex, Math.max(0, project.beatPatterns.length - 1));
      const pattern = project.beatPatterns[patternIdx];
      if (!pattern) return;

      const beatsPerBar = project.timeSignature[0] || 4;
      const stepSize = beatsPerBar / pattern.stepCount;
      const swing = pattern.swing ?? 0;
      const firstIdx = Math.ceil((fromBeat - 1e-6) / stepSize);
      for (let k = firstIdx; k * stepSize < toBeat - 1e-6; k++) {
        const stepIdx = ((k % pattern.stepCount) + pattern.stepCount) % pattern.stepCount;
        const beat = k * stepSize + stepSwingOffsetBeats(stepIdx, stepSize, swing);
        const when = beatToTime(beat);

        const stepSec = (stepSize * 60) / project.bpm;
        pattern.lanes.forEach((lane, laneIndex) => {
          if (lane.muted) return;
          const step = lane.steps[stepIdx];
          if (step?.active) {
            const roll = step.roll && step.roll > 1 ? Math.min(4, Math.max(1, step.roll)) : 1;
            for (let r = 0; r < roll; r++) {
              const subWhen = when + (r / roll) * stepSec;
              const subVel = step.velocity * (roll === 1 ? 1 : 0.72 + (0.28 * (r + 1)) / roll);
              triggerLaneStep(ctx, destination, lane, laneIndex, subWhen, subVel);
            }
          }
        });
      }
    },
  });

  registerSchedulerHook('jampads', {
    onBar: (barIndex, time) => {
      getJamEngine().onBar(barIndex, time);
    },
  });

  useTransportStore.subscribe((state, prev) => {
    if (state.status !== 'playing') {
      if (prev.status === 'playing') {
        useStage2Store.getState().setActiveBeatStep(-1);
        useStage2Store.getState().setSoloPadId(null);
        getJamEngine().stopAll();
      }
      return;
    }
    const project = useProjectStore.getState().project;
    const beatsPerBar = project.timeSignature[0] || 4;
    const patternIdx = Math.min(useUIStore.getState().activeBeatPatternIndex, Math.max(0, project.beatPatterns.length - 1));
    const stepCount = project.beatPatterns[patternIdx]?.stepCount || 16;
    const step = Math.floor((state.positionBeat * stepCount) / beatsPerBar) % stepCount;
    if (useStage2Store.getState().activeBeatStep !== step) {
      useStage2Store.getState().setActiveBeatStep(step);
    }
  });

  useUIStore.subscribe((state, prev) => {
    if (prev.drawerTab === 'pads' && state.drawerTab !== 'pads') setJamIsolation(false);
  });

  useProjectStore.subscribe((state, prev) => {
    if (state.session !== prev.session) {
      getJamEngine().stopAll();
      getJamEngine().stopRecordingAndCollect();
      useStage2Store.getState().setSoloPadId(null);
      useStage2Store.getState().setJamRecording(false);
      useStage2Store.getState().setJamOnly(false);
      useStage2Store.getState().setJamClipIds([]);
      useStage2Store.getState().setBeatMakerLive(false);
    } else if (state.project.jamPads !== prev.project.jamPads) {
      const previous = prev.project.jamPads;
      if (state.project.jamPads.some((pad, i) => pad.assetId !== previous[i]?.assetId)
          || state.project.jamPads.length !== previous.length) {
        useStage2Store.getState().setSoloPadId(null);
        getJamEngine().stopAll();
      }
    }
  });
}

export async function bakeBeatPatternToTimeline(
  bars = 2,
  catalogPattern?: BeatPattern,
  replaceClipId?: string,
): Promise<string | null> {
  const store = useProjectStore.getState();
  const patternIdx = Math.min(useUIStore.getState().activeBeatPatternIndex, Math.max(0, store.project.beatPatterns.length - 1));
  const pattern = catalogPattern ?? store.project.beatPatterns[patternIdx];
  if (!pattern) return null;

  const beatsPerBar = store.project.timeSignature[0] || 4;

  try {
    const buffer = await renderBeatPatternToBuffer(pattern, store.project.bpm, bars, 44100, beatsPerBar);
    const current = useProjectStore.getState();
    if (current.session !== store.session) return null;
    if (current.project.bpm !== store.project.bpm) {
      toast.info('Темп изменился. Нажми ещё раз, чтобы собрать бит в новом темпе.');
      return null;
    }

    let resultClipId: string | null = null;
    store.batchEdits(() => {
      const asset = registerGeneratedBuffer(
        `${pattern.name} (${bars} такт.)`,
        buffer,
        undefined,
        undefined,
        structuredClone(pattern),
      );

      if (replaceClipId) {
        const existing = findClipInProject(useProjectStore.getState().project, replaceClipId);
        if (existing) {
          store.replaceClipAsset(existing.clip.id, asset.id, asset.name);
          resultClipId = existing.clip.id;
          return;
        }
      }

      const beatTrack = useProjectStore.getState().project.tracks.find((t) => t.type === 'beat');
      const trackId = beatTrack ? beatTrack.id : store.addTrack('beat');
      const startBeat = Math.floor(useTransportStore.getState().positionBeat);
      const clip = createClipDefaults(asset.id, asset.name, startBeat, bars * beatsPerBar);
      clip.loop = true;
      store.addClip(trackId, clip);
      resultClipId = clip.id;
      useUIStore.getState().setWelcomeOpen(false);
      useUIStore.getState().setSelection([clip.id]);
    });
    useStage2Store.getState().setBeatMakerLive(false);
    toast.success(
      replaceClipId
        ? 'Бит на таймлайне обновлён!'
        : 'Бит добавлен на таймлайн! Его можно тянуть за правый край или снова открыть в бит-машине.',
    );
    return resultClipId;
  } catch {
    toast.error('Не удалось собрать бит в клип.');
    return null;
  }
}

export async function toggleJamPad(padId: string): Promise<void> {
  const pad = useProjectStore.getState().project.jamPads.find((p) => p.id === padId);
  if (!pad) return;
  if (!pad.assetId) {
    toast.info(`Сначала выбери звук для плитки «${pad.label}»`);
    return;
  }

  AudioEngine.instance.stopPreview();
  if (useStage2Store.getState().soloPadId) {
    useStage2Store.getState().setSoloPadId(null);
    getJamEngine().stopAll();
  }
  getJamEngine().togglePad(padId);

  if (useTransportStore.getState().status !== 'playing') {
    await transportPlay();
  }
}

export async function soloJamPad(padId: string): Promise<void> {
  if (useStage2Store.getState().jamRecording) return;
  const pad = useProjectStore.getState().project.jamPads.find((p) => p.id === padId);
  if (!pad?.assetId) {
    toast.info('Сначала выбери звук для этого пэда.');
    return;
  }
  const currentSolo = useStage2Store.getState().soloPadId;
  getJamEngine().stopAll();
  if (currentSolo === padId) {
    useStage2Store.getState().setSoloPadId(null);
    return;
  }
  AudioEngine.instance.stopPreview();
  useStage2Store.getState().setSoloPadId(padId);
  getJamEngine().togglePad(padId);
  if (useTransportStore.getState().status !== 'playing') {
    await transportPlay();
  }
}

export function stopAllJamPads(): void {
  useStage2Store.getState().setSoloPadId(null);
  getJamEngine().stopAll();
}

export function setJamIsolation(enabled: boolean): void {
  const stage = useStage2Store.getState();
  if (stage.jamRecording || stage.jamOnly === enabled) return;
  transportStop();
  stopAllJamPads();
  AudioEngine.instance.stopPreview();
  stage.setJamOnly(enabled);
}

export async function previewJamPad(padId: string): Promise<void> {
  if (useStage2Store.getState().jamRecording) return;
  const pad = useProjectStore.getState().project.jamPads.find(({ id }) => id === padId);
  if (!pad?.assetId || !AudioEngine.instance.hasBuffer(pad.assetId)) {
    toast.info('Сначала выбери звук для этого пэда.');
    return;
  }
  transportStop();
  stopAllJamPads();
  await AudioEngine.instance.previewBuffer(pad.assetId);
}

export async function toggleJamRecording(): Promise<void> {
  const uiStage2 = useStage2Store.getState();
  const engine = getJamEngine();

  if (!uiStage2.jamRecording) {
    uiStage2.setSoloPadId(null);
    engine.startRecording();
    uiStage2.setJamRecording(true);
    toast.info('Запись джема пошла! Кликай по плиткам — всё запишется на дорожку.');
    if (useTransportStore.getState().status !== 'playing') {
      await transportPlay();
    }
    return;
  }

  const events = engine.stopRecordingAndCollect();
  uiStage2.setJamRecording(false);

  if (events.length === 0) {
    toast.info('Запись остановлена — ни одна плитка не успела сыграть.');
    return;
  }

  const store = useProjectStore.getState();
  const clipIds: string[] = [];
  store.batchEdits(() => {
    const jamTrack = store.project.tracks.find((t) => t.type === 'jam');
    const trackId = jamTrack ? jamTrack.id : store.addTrack('jam', 'Запись джема');
    const baseBeat = Math.min(...events.map((e) => e.startBeat));
    for (const ev of events) {
      if (!store.project.assets.some((asset) => asset.id === ev.assetId)) continue;
      const clip = createClipDefaults(ev.assetId, ev.label, ev.startBeat - baseBeat, ev.durationBeats);
      clip.playbackRate = ev.playbackRate;
      clip.gain = ev.gain;
      store.addClip(trackId, clip);
      clipIds.push(clip.id);
    }
  });

  useStage2Store.getState().setJamClipIds(clipIds);
  engine.stopAll();
  toast.success(`Джем записан на дорожку! Добавлено блоков: ${events.length}`);
}

export async function sliceClipBySyllablesOnTimeline(clipId: string): Promise<void> {
  const store = useProjectStore.getState();
  const found = findClipInProject(store.project, clipId);
  if (!found) return;
  const { clip } = found;
  const buffer = AudioEngine.instance.getBuffer(clip.assetId);
  if (!buffer) {
    toast.error('Аудио клипа не найдено.');
    return;
  }

  useStage2Store.getState().setEnjoykinBusy(true);
  try {
    const spb = 60 / store.project.bpm;
    const sliced = extractClipAudioBuffer(buffer, clip, store.project.bpm);
    const segments = await enjoykinEngine.detectSyllables(sliced);
    const current = useProjectStore.getState();
    if (current.session !== store.session || findClipInProject(current.project, clipId)?.clip !== clip) return;

    const cutBeats: number[] = [];
    for (let i = 1; i < segments.length; i++) {
      const relSec = segments[i].startSeconds;
      if (relSec <= 0.06 || relSec >= sliced.duration - 0.06) continue;
      const beat = clip.startBeat + relSec / (spb * clip.playbackRate);
      cutBeats.push(beat);
    }

    if (cutBeats.length === 0) {
      toast.info('Не удалось найти отдельные слоги — фраза слишком короткая.');
      return;
    }

    let currentId = clipId;
    const createdIds: string[] = [clipId];
    store.batchEdits(() => {
      for (const beat of cutBeats) {
        const pair = store.splitClip(currentId, beat);
        if (pair) {
          currentId = pair[1];
          createdIds.push(currentId);
        }
      }
    });
    useUIStore.getState().setSelection(createdIds);
    toast.success(`Фраза нарезана на слоги: ${createdIds.length} шт.`);
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Не удалось нарезать клип на слоги.');
  } finally {
    useStage2Store.getState().setEnjoykinBusy(false);
  }
}

export async function applyEnjoykinPlanToClip(
  clipId: string,
  plan: SyllablePitchPlan[],
  strength: number,
  labelSuffix = 'Enjoykin',
  rhythmicQuantize = false,
  stepBeats = 0.5,
): Promise<void> {
  const store = useProjectStore.getState();
  const found = findClipInProject(store.project, clipId);
  if (!found) return;
  const { clip } = found;
  const buffer = AudioEngine.instance.getBuffer(clip.assetId);
  if (!buffer) {
    toast.error('Аудио клипа не найдено.');
    return;
  }

  useStage2Store.getState().setEnjoykinBusy(true);
  try {
    const sliced = extractClipAudioBuffer(buffer, clip, store.project.bpm);
    const processed = await renderSyllablePlanAsync(
      sliced,
      plan,
      strength,
      rhythmicQuantize ? store.project.bpm : undefined,
      stepBeats,
    );
    const current = useProjectStore.getState();
    if (current.session !== store.session || findClipInProject(current.project, clipId)?.clip !== clip) return;
    const cleanBaseName = clip.name.replace(/\s*\((Enjoykin|Автотюн).*?\)$/i, '');
    store.batchEdits(() => {
      const newAsset = registerGeneratedBuffer(`${cleanBaseName} (${labelSuffix})`, processed);
      const spb = 60 / current.project.bpm;
      const newDuration = Math.max(MIN_CLIP_BEATS, processed.duration / (spb * clip.playbackRate));
      store.replaceClipAsset(clipId, newAsset.id, newAsset.name, true);
      store.updateClip(clipId, {
        durationBeats: rhythmicQuantize ? newDuration : Math.min(clip.durationBeats, newDuration),
        enjoykinData: {
          autoTuneEnabled: true,
          pitchCurve: plan.map((p) => ({
            beatOffset: p.startSeconds / (spb * clip.playbackRate),
            semitone: p.targetMidi,
          })),
        },
      });
    });
    toast.success('Готово! Фраза теперь поёт в тональность трека.');
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Ошибка при обработке голоса в режиме Enjoykin.');
  } finally {
    useStage2Store.getState().setEnjoykinBusy(false);
  }
}

export async function quickAutoTuneClip(clipId: string, strength = 1.0): Promise<void> {
  const store = useProjectStore.getState();
  const found = findClipInProject(store.project, clipId);
  if (!found) return;
  const buffer = AudioEngine.instance.getBuffer(found.clip.assetId);
  if (!buffer) {
    toast.error('Аудио клипа не найдено.');
    return;
  }
  useStage2Store.getState().setEnjoykinBusy(true);
  try {
    const sliced = extractClipAudioBuffer(buffer, found.clip, store.project.bpm);
    const plan = await buildSyllablePlanAsync(sliced, store.project.musicalScale);
    const current = useProjectStore.getState();
    if (current.session !== store.session || findClipInProject(current.project, clipId)?.clip !== found.clip) return;
    await applyEnjoykinPlanToClip(clipId, plan, strength, 'Автотюн');
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Ошибка автотюна.');
    useStage2Store.getState().setEnjoykinBusy(false);
  }
}
