import { useEffect, useRef, useState } from 'react';
import { AudioEngine } from '@audio/AudioEngine';
import { Scheduler } from '@audio/Scheduler';
import { assembleProjectFromSong, releaseComposerPreview } from '@audio/autocomposer/engine';
import { previewRange, type Region } from '@audio/autocomposer/edit';
import { measureBufferLufs } from '@audio/dsp/LufsMeter';
import { renderProjectToBuffer } from '@audio/WavExporter';
import { useProjectStore } from '@store/useProjectStore';
import { transportStop } from '../../services/audioRuntime';
import type { Project } from '@shared/types/project';
import type { Take } from './session';
type Player = { scheduler: Scheduler; project: Project; from: number };
export function usePreview(report: (msg: string) => void) {
  const current = useRef<Player>(),
    pending = useRef<AbortController>();
  const [state, set] = useState<'stopped' | 'loading' | 'playing'>('stopped'),
    [phone, setPhone] = useState(false);
  const engine = AudioEngine.instance;
  function stop() {
    pending.current?.abort();
    pending.current = undefined;
    const p = current.current;
    current.current = undefined;
    if (p) {
      p.scheduler.stop();
      p.scheduler.dispose();
      releaseComposerPreview(p.project);
    }
    set('stopped');
  }
  useEffect(() => {
    transportStop();
    return () => {
      stop();
      engine.setPhoneMonitor(false);
      engine.setMasterVolume(useProjectStore.getState().project.masterVolume ?? 0.82);
    };
  }, []);
  async function play(take: Take, region: Region, id?: string, align = false) {
    const active = current.current;
    const offset = align && active ? Math.max(0, active.scheduler.getCurrentBeat() - active.from) : 0;
    stop();
    set('loading');
    report('');
    const controller = new AbortController();
    pending.current = controller;
    let project: Project | undefined, scheduler: Scheduler | undefined;
    try {
      await engine.resume();
      controller.signal.throwIfAborted();
      project = await assembleProjectFromSong(take.song, take.files, controller.signal);
      controller.signal.throwIfAborted();
      engine.setMasterVolume(project.masterVolume ?? 0.82);
      const range = previewRange(take.song, region, id);
      const player = new Scheduler(engine, () => project!, {
        onEnded: () => {
          if (current.current?.scheduler === player) stop();
        },
      });
      scheduler = player;
      scheduler.setLoop(range);
      await scheduler.play(range.startBeat + (offset % (range.endBeat - range.startBeat)));
      controller.signal.throwIfAborted();
      current.current = { scheduler, project, from: range.startBeat };
      set('playing');
    } catch (e) {
      scheduler?.stop();
      scheduler?.dispose();
      if (project) releaseComposerPreview(project);
      if (!controller.signal.aborted) {
        set('stopped');
        report(e instanceof Error ? e.message : 'Не удалось запустить звук.');
      }
    }
  }
  return {
    state,
    play,
    stop,
    phone,
    toggle: () => {
      engine.setPhoneMonitor(!phone);
      setPhone(!phone);
    },
  };
}
export async function inspect(take: Take, region: Region, id: string, signal: AbortSignal) {
  const p = await assembleProjectFromSong(take.song, take.files, signal);
  try {
    const range = previewRange(take.song, region, id);
    range.endBeat = Math.min(range.endBeat, range.startBeat + 16);
    const b = await renderProjectToBuffer(p, { range, normalize: 'off', tailSeconds: 0 });
    signal.throwIfAborted();
    const { integratedLufs: lufs, truePeakDb: peak } = measureBufferLufs(b);
    const audio = b.getChannelData(0),
      a = 1 - Math.exp((-2 * Math.PI * 140) / b.sampleRate);
    let low = 0,
      sum = 0,
      part = 0;
    for (const x of audio) {
      low += a * (x - low);
      part += low * low;
      sum += x * x;
    }
    if (!Number.isFinite(lufs) || !sum) return 'Фрагмент слишком тихий. Проверь секцию с ударными.';
    const advice =
      peak > -0.35
        ? 'Пики близко к пределу. Снизь уровень перед экспортом.'
        : part / sum > 0.66
          ? 'Много низких частот. Попробуй ослабить бас.'
          : lufs < -20
            ? 'Тихий фрагмент. Проверь громкость в дропе.'
            : 'Явных перегрузок в отрывке нет.';
    return b.duration.toFixed(1) + ' с · ' + lufs.toFixed(1) + ' LUFS · пик ' + peak.toFixed(1) + ' дБ · ' + advice;
  } finally {
    releaseComposerPreview(p);
  }
}
