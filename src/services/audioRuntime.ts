import { closeNative, controlNative, handOffToWeb, nativeActive, pauseNative, playNative, seekNative, wantsLiveInput } from './nativeTransport';
import {stopGame} from '@audio/gamePlayer';
import { AudioEngine } from '@audio/AudioEngine';
import { Scheduler } from '@audio/Scheduler';
import type { SchedulerHooks } from '@shared/types/audio';
import { useProjectStore } from '@store/useProjectStore';
import { useStage2Store } from '@store/useStage2Store';
import { useTransportStore } from '@store/useTransportStore';
import { useUIStore } from '@store/useUIStore';
import { initStage2 } from './stage2Service';

let scheduler: Scheduler | null = null;
let rafId: number | null = null;
let initialized = false;

const hookRegistry = new Map<string, SchedulerHooks>();

export function getScheduler(): Scheduler {
  if (!scheduler) {
    scheduler = new Scheduler(AudioEngine.instance, () => {
      const { project } = useProjectStore.getState();
      return useStage2Store.getState().jamOnly ? { ...project, tracks: [] } : project;
    }, {
      onStatusChange: (status) => {
        useTransportStore.getState().setStatus(status);
        if (status === 'playing') startPositionLoop();
        else stopPositionLoop();
      },
      keepPlaying: () => {
        const stage = useStage2Store.getState();
        return (!stage.jamOnly && stage.beatMakerLive) || stage.jamRecording || Object.values(stage.padStates).some((state) => state !== 'idle');
      },
      onEnded: () => {
        useTransportStore.getState().setPosition(0);
      },
    });

    scheduler.setHooks({
      onScheduleWindow: (win) => {
        for (const h of hookRegistry.values()) h.onScheduleWindow?.(win);
      },
      onBar: (barIndex, time) => {
        for (const h of hookRegistry.values()) h.onBar?.(barIndex, time);
      },
    });
  }
  return scheduler;
}

export function registerSchedulerHook(id: string, hooks: SchedulerHooks): () => void {
  hookRegistry.set(id, hooks);
  return () => {
    hookRegistry.delete(id);
  };
}

function startPositionLoop(): void {
  if (rafId !== null) return;
  const step = (): void => {
    const s = getScheduler();
    if (s.currentStatus !== 'playing') {
      rafId = null;
      return;
    }
    useTransportStore.getState().setPosition(s.getCurrentBeat());
    rafId = requestAnimationFrame(step);
  };
  rafId = requestAnimationFrame(step);
}

function stopPositionLoop(): void {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

export function initAudioRuntime(): void {
  if (initialized) return;
  initialized = true;

  const s = getScheduler();
  s.syncProject();
  AudioEngine.instance.setMasterVolume(useProjectStore.getState().project.masterVolume ?? 1);
  s.setLoop(useTransportStore.getState().loop);
  s.setMetronomeEnabled(useTransportStore.getState().metronomeEnabled);
  s.setMetronomeVolume(useUIStore.getState().metronomeVolume);

  useProjectStore.subscribe((state, prev) => {
    if (state.project.masterVolume !== prev.project.masterVolume) {
      AudioEngine.instance.setMasterVolume(state.project.masterVolume ?? 1);
      controlNative({op:'gain',value:state.project.masterVolume ?? 1});
    }
    if (state.project.mixer !== prev.project.mixer || state.project.tracks !== prev.project.tracks || state.project.bpm !== prev.project.bpm ||
        state.project.timeSignature !== prev.project.timeSignature) {
      getScheduler().syncProject();
      if (state.project.id !== prev.project.id) closeNative(true);
      else handOffToWeb();
    }
  });

  useUIStore.subscribe((state, prev) => {
    if (state.metronomeVolume !== prev.metronomeVolume) {
      getScheduler().setMetronomeVolume(state.metronomeVolume);
    }
  });

  useStage2Store.subscribe((state, prev) => {
    if (nativeActive() && wantsLiveInput()) handOffToWeb();
    if (state.jamOnly === prev.jamOnly) return;
    const { loop, metronomeEnabled } = useTransportStore.getState();
    s.setLoop(state.jamOnly ? { ...loop, enabled: false } : loop);
    s.setMetronomeEnabled(!state.jamOnly && metronomeEnabled);
    s.syncProject();
  });

  useTransportStore.subscribe((state, prev) => {
    if (useStage2Store.getState().jamOnly) return;
    const sched = getScheduler();
    if (state.loop !== prev.loop) sched.setLoop(state.loop);
    if (state.loop !== prev.loop || state.metronomeEnabled !== prev.metronomeEnabled) handOffToWeb();
    if (state.metronomeEnabled !== prev.metronomeEnabled) sched.setMetronomeEnabled(state.metronomeEnabled);
  });

  initStage2();
}

export async function transportPlay(): Promise<void> {
  stopGame();
  const pos = useTransportStore.getState().positionBeat;
  if (getScheduler().currentStatus === 'playing') return;
  if (!await playNative(pos,beat=>void getScheduler().play(beat))) await getScheduler().play(pos);
}

export function transportPause(): void {
  stopGame();
  if (nativeActive()) { pauseNative(); return; }
  const s = getScheduler();
  s.pause();
  useTransportStore.getState().setPosition(s.getCurrentBeat());
}

export async function transportToggle(): Promise<void> {
  const status = useTransportStore.getState().status;
  if (status === 'playing') transportPause();
  else await transportPlay();
}

export function transportStop(): void {
  stopGame();
  closeNative();
  getScheduler().stop();
  useTransportStore.getState().setPosition(0);
}

export function transportSeek(beat: number): void {
  const clamped = Math.max(0, beat);
  if (nativeActive()) seekNative(clamped);
  else getScheduler().seek(clamped);
  useTransportStore.getState().setPosition(clamped);
}
