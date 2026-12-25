import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioEngine } from '@audio/AudioEngine';
import { Scheduler } from '@audio/Scheduler';
import { assembleProjectFromSong, releaseComposerPreview } from '@audio/autocomposer/engine';
import { previewRange, type Region } from '@audio/autocomposer/edit';
import { measureBufferLufs } from '@audio/dsp/LufsMeter';
import { renderProjectToBuffer } from '@audio/WavExporter';
import { useProjectStore } from '@store/useProjectStore';
import { transportStop } from '../../services/audioRuntime';
import type { Take, Version } from './session';
import { PreviewBank } from './PreviewBank';

type Player = { scheduler: Scheduler; take: Take; from: number };
export function usePreview(report: (msg: string) => void, versions: Version[]) {
  const [bank] = useState(() => new PreviewBank());
  const current = useRef<Player>(),
    pending = useRef<AbortController>();
  const [state, set] = useState<'stopped' | 'loading' | 'playing'>('stopped'),
    [phone, setPhone] = useState(false);
  const engine = AudioEngine.instance;
  function detach() {
    const p = current.current;
    current.current = undefined;
    p?.scheduler.stop();
    p?.scheduler.dispose();
  }
  function stop() {
    pending.current?.abort();
    pending.current = undefined;
    detach();
    bank.retain([]);
    set('stopped');
  }

  useEffect(() => {
    if (state === 'stopped') return;
    const takes = versions.map((v) => v.now);
    bank.retain(current.current ? [...takes, current.current.take] : takes);
    // Warm alternatives one at a time after the selected take has started.
    if (state !== 'playing') return;
    let cancelled = false;
    async function warm() {
      for (const take of takes) {
        if (cancelled || !current.current || pending.current) return;
        // A failed preload is retried and reported only if the user picks it.
        await bank.prepare(take).catch(() => undefined);
      }
    }
    void warm();
    return () => { cancelled = true; };
  }, [bank, versions, state]);

  useEffect(() => {
    transportStop();
    return () => {
      stop();
      engine.setPhoneMonitor(false);
      engine.setMasterVolume(useProjectStore.getState().project.masterVolume ?? 0.82);
    };
  }, []);
  async function play(take: Take, region: Region, id?: string, align = false) {
    pending.current?.abort();
    if (!align) detach();
    set('loading');
    report('');
    const controller = new AbortController();
    pending.current = controller;
    let scheduler: Scheduler | undefined;
    try {
      await engine.resume();
      controller.signal.throwIfAborted();
      const project = await bank.prepare(take);
      controller.signal.throwIfAborted();
      // Keep the old take audible during assembly. Read its beat at the actual switch.
      const active = current.current;
      const offset = align && active ? Math.max(0, active.scheduler.getCurrentBeat() - active.from) : 0;
      detach();
      engine.setMasterVolume(project.masterVolume ?? 0.82);
      const range = previewRange(take.song, region, id);
      const player = new Scheduler(engine, () => project, {
        onEnded: () => {
          if (current.current?.scheduler !== player) return;
          if (pending.current) detach();
          else stop();
        },
      });
      scheduler = player;
      scheduler.setLoop(range);
      await scheduler.play(range.startBeat + (offset % (range.endBeat - range.startBeat)));
      controller.signal.throwIfAborted();
      current.current = { scheduler, take, from: range.startBeat };
      pending.current = undefined;
      set('playing');
    } catch (e) {
      scheduler?.stop();
      scheduler?.dispose();
      if (!controller.signal.aborted) {
        stop();
        report(e instanceof Error ? e.message : 'Не удалось запустить звук.');
      }
    }
  }
  const position = useCallback(() => current.current?.scheduler.getCurrentBeat(), []);
  return {
    position,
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
    return describePreview(b);
  } finally {
    releaseComposerPreview(p);
  }
}

export function describePreview(buffer: AudioBuffer) {
  const { integratedLufs: lufs, truePeakDb: peak } = measureBufferLufs(buffer);
  const a = 1 - Math.exp((-2 * Math.PI * 140) / buffer.sampleRate);
  let totalEnergy = 0, bassEnergy = 0;
  // Filter each channel separately. Summing samples first would cancel opposite-polarity bass.
  for (let channel = 0; channel < Math.min(2, buffer.numberOfChannels); channel++) {
    let low = 0;
    for (const x of buffer.getChannelData(channel)) {
      low += a * (x - low);
      bassEnergy += low * low;
      totalEnergy += x * x;
    }
  }
  if (!Number.isFinite(lufs) || !totalEnergy) return 'Фрагмент слишком тихий. Проверь секцию с ударными.';
  const advice =
    peak > -0.35
      ? 'Пики близко к пределу. Снизь уровень перед экспортом.'
      : bassEnergy / totalEnergy > 0.66
        ? 'Много низких частот. Попробуй ослабить бас.'
        : lufs < -20
          ? 'Тихий фрагмент. Проверь громкость в дропе.'
          : 'Явных перегрузок в отрывке нет.';
  return buffer.duration.toFixed(1) + ' с · ' + lufs.toFixed(1) + ' LUFS · пик ' + peak.toFixed(1) + ' dBTP · ' + advice;
}
