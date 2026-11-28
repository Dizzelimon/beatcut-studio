import { AudioEngine } from '@audio/AudioEngine';
import {
  renderBeatPatternToBuffer,
  triggerLaneStep,
} from '@audio/BeatMakerEngine';
import { registerAllEffectPresets } from '@audio/dsp/EffectPresets';
import { EnjoykinPitchEngine, type SyllablePitchPlan } from '@audio/dsp/EnjoykinPitchEngine';
import { setPitchEngine } from '@audio/dsp/PitchEngineInterface';
import { JamPadsEngine } from '@audio/JamPadsEngine';
import type { BeatPattern } from '@shared/types/project';
import { createClipDefaults, MIN_CLIP_BEATS } from '@shared/defaults';
import { findClipInProject, useProjectStore } from '@store/useProjectStore';
import { useStage2Store } from '@store/useStage2Store';
import { useTransportStore } from '@store/useTransportStore';
import { toast, useUIStore } from '@store/useUIStore';
import { registerSchedulerHook, transportPlay, transportStop } from './audioRuntime';
import { registerGeneratedBuffer } from './mediaService';

const enjoykinEngine = new EnjoykinPitchEngine();
let jamEngine: JamPadsEngine | null = null;
let stage2Initialized = false;

export function getEnjoykinEngine(): EnjoykinPitchEngine {
  return enjoykinEngine;
}

function getJamEngine(): JamPadsEngine {
  if (!jamEngine) {
    jamEngine = new JamPadsEngine(
      () => useProjectStore.getState().project.jamPads,
      () => useProjectStore.getState().project,
      (snapshot, recordedCount) => {
        useStage2Store.getState().setPadSnapshot(snapshot, recordedCount);
      },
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
      const pattern = useProjectStore.getState().project.beatPatterns[0];
      if (!pattern) return;

      const stepSize = 0.25;
      const firstIdx = Math.ceil((fromBeat - 1e-6) / stepSize);
      for (let k = firstIdx; k * stepSize < toBeat - 1e-6; k++) {
        const beat = k * stepSize;
        const stepIdx = ((k % pattern.stepCount) + pattern.stepCount) % pattern.stepCount;
        const when = beatToTime(beat);

        pattern.lanes.forEach((lane, laneIndex) => {
          if (lane.muted) return;
          const step = lane.steps[stepIdx];
          if (step?.active) {
            triggerLaneStep(ctx, destination, lane, laneIndex, when, step.velocity);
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
        getJamEngine().stopAll();
      }
      return;
    }
    const step = Math.floor(state.positionBeat * 4) % 16;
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
      useStage2Store.getState().setJamRecording(false);
      useStage2Store.getState().setJamOnly(false);
      useStage2Store.getState().setJamClipIds([]);
      useStage2Store.getState().setBeatMakerLive(false);
    } else if (state.project.jamPads !== prev.project.jamPads) {
      const previous = prev.project.jamPads;
      if (state.project.jamPads.some((pad, i) => pad.assetId !== previous[i]?.assetId)
          || state.project.jamPads.length !== previous.length) getJamEngine().stopAll();
    }
  });
}

export async function bakeBeatPatternToTimeline(bars = 2, catalogPattern?: BeatPattern): Promise<void> {
  const store = useProjectStore.getState();
  const pattern = catalogPattern ?? store.project.beatPatterns[0];
  if (!pattern) return;

  try {
    const buffer = await renderBeatPatternToBuffer(pattern, store.project.bpm, bars);
    const current = useProjectStore.getState();
    if (current.session !== store.session) return;
    if (current.project.bpm !== store.project.bpm) {
      toast.info('Темп изменился. Нажми ещё раз, чтобы собрать бит в новом темпе.');
      return;
    }
    store.batchEdits(() => {
      const asset = registerGeneratedBuffer(`${pattern.name} (${bars} такт.)`, buffer);
      const beatTrack = useProjectStore.getState().project.tracks.find((t) => t.type === 'beat');
      const trackId = beatTrack ? beatTrack.id : store.addTrack('beat');
      const startBeat = Math.floor(useTransportStore.getState().positionBeat);
      const clip = createClipDefaults(asset.id, asset.name, startBeat, bars * 4);
      clip.loop = true;
      store.addClip(trackId, clip);
      useUIStore.getState().setWelcomeOpen(false);
      useUIStore.getState().setSelection([clip.id]);
    });
    useStage2Store.getState().setBeatMakerLive(false);
    toast.success('Бит добавлен на таймлайн! Можешь тянуть его за правый край — он зациклен.');
  } catch {
    toast.error('Не удалось собрать бит в клип.');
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
  getJamEngine().togglePad(padId);

  if (useTransportStore.getState().status !== 'playing') {
    await transportPlay();
  }
}

export function stopAllJamPads(): void {
  getJamEngine().stopAll();
}

export function setJamIsolation(enabled: boolean): void {
  const stage = useStage2Store.getState();
  if (stage.jamRecording || stage.jamOnly === enabled) return;
  transportStop();
  getJamEngine().stopAll();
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
  getJamEngine().stopAll();
  await AudioEngine.instance.previewBuffer(pad.assetId);
}

export async function toggleJamRecording(): Promise<void> {
  const uiStage2 = useStage2Store.getState();
  const engine = getJamEngine();

  if (!uiStage2.jamRecording) {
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
    const segments = await enjoykinEngine.detectSyllables(buffer);
    const current = useProjectStore.getState();
    if (current.session !== store.session || findClipInProject(current.project, clipId)?.clip !== clip) return;
    const clipEndSec = clip.offsetSeconds + clip.durationBeats * spb * clip.playbackRate;

    const cutBeats: number[] = [];
    for (let i = 1; i < segments.length; i++) {
      const cutSec = segments[i].startSeconds;
      if (cutSec <= clip.offsetSeconds + 0.06 || cutSec >= clipEndSec - 0.06) continue;
      const beat = clip.startBeat + (cutSec - clip.offsetSeconds) / (spb * clip.playbackRate);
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
  } finally {
    useStage2Store.getState().setEnjoykinBusy(false);
  }
}

export async function applyEnjoykinPlanToClip(
  clipId: string,
  plan: SyllablePitchPlan[],
  strength: number,
  labelSuffix = 'Enjoykin',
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
    const processed = await enjoykinEngine.renderSyllablePlan(buffer, plan, strength);
    const current = useProjectStore.getState();
    if (current.session !== store.session || findClipInProject(current.project, clipId)?.clip !== clip) return;
    const cleanBaseName = clip.name.replace(/\s*\(Enjoykin.*\)$/i, '');
    store.batchEdits(() => {
      const newAsset = registerGeneratedBuffer(`${cleanBaseName} (${labelSuffix})`, processed);
      const spb = 60 / current.project.bpm;
      const newDuration = Math.max(MIN_CLIP_BEATS, (processed.duration - clip.offsetSeconds) / (spb * clip.playbackRate));
      store.replaceClipAsset(clipId, newAsset.id, newAsset.name, false);
      store.updateClip(clipId, {
        durationBeats: Math.min(clip.durationBeats, newDuration),
        enjoykinData: {
          autoTuneEnabled: true,
          pitchCurve: plan.map((p) => ({
            beatOffset: p.startSeconds / spb,
            semitone: p.targetMidi,
          })),
        },
      });
    });
    toast.success('Готово! Фраза теперь поёт в тональность трека.');
  } catch {
    toast.error('Ошибка при обработке голоса в режиме Enjoykin.');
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
  const plan = await enjoykinEngine.buildSyllablePlan(buffer, store.project.musicalScale);
  const current = useProjectStore.getState();
  if (current.session !== store.session || findClipInProject(current.project, clipId)?.clip !== found.clip) return;
  await applyEnjoykinPlanToClip(clipId, plan, strength, 'Автотюн');
}
