import { create } from 'zustand';
import { useUIStore, toast } from '@store/useUIStore';
import { useTransportStore } from '@store/useTransportStore';
import { useProjectStore } from '@store/useProjectStore';
import { planStems, soloStem } from '@audio/stems';
import { renderProjectToWav } from '@audio/WavExporter';
import type { Project } from '@shared/types/project';
import type { StemSetup } from '@shared/types/ipc';

export const stemUI = create<{
  open: boolean;
  job?: { label: string; index: number; total: number; stop: () => void };
}>(() => ({ open: false }));
export function openStems() {
  stemUI.setState({ open: true });
}
export async function exportStems(
  project: Project,
  mode: StemSetup['mode'],
  loopOnly = false,
  signal?: AbortSignal,
) {
  const ui = useUIStore.getState();
  if (ui.exporting) throw Error('Дождись завершения текущего экспорта.');
  if (project !== useProjectStore.getState().project) throw Error('Проект изменился. Открой экспорт снова.');
  const { setup, parts } = planStems(
    project,
    mode,
    ui.exportSampleRate,
    loopOnly ? useTransportStore.getState().loop : undefined,
  );
  signal?.throwIfAborted();
  const api = window.bcut.stems;
  ui.setExporting(true);
  const stop = new AbortController();
  let token: string | undefined;
  const cancel = () => {
    stop.abort();
    if (token) void api.cancel(token).catch(() => undefined);
  };
  signal?.addEventListener('abort', cancel, { once: true });
  const progress = (label: string, index: number) =>
    stemUI.setState({ open: true, job: { label, index, total: parts.length, stop: cancel } });
  const check = () => {
    stop.signal.throwIfAborted();
    if (useProjectStore.getState().project !== project) throw Error('Проект изменился. Повтори экспорт.');
  };
  try {
    progress('Выбери папку и имя ZIP', 0);
    const start = await api.start(setup);
    if (!start.ok) {
      if (start.error.code === 'CANCELLED') return false;
      throw Error(start.error.message);
    }
    token = start.data;
    const { startBeat, endBeat, sampleRate, tailSeconds } = setup;
    for (const [index, part] of parts.entries()) {
      check();
      progress(part.name, index);
      const wav = await renderProjectToWav(soloStem(project, part.ids), {
        sampleRate,
        tailSeconds,
        normalize: 'off',
        range: { startBeat, endBeat },
      });
      check();
      const written = await api.add(token, part.name, wav);
      if (!written.ok) throw Error(written.error.message);
    }
    check();
    progress('Упаковываю WAV', parts.length);
    const result = await api.finish(token);
    if (!result.ok) throw Error(result.error.message);
    token = undefined;
    toast.success('ZIP сохранён. Файлов WAV · ' + result.data);
    return true;
  } catch (e) {
    if (stop.signal.aborted) return false;
    throw e;
  } finally {
    signal?.removeEventListener('abort', cancel);
    if (token) await api.cancel(token).catch(() => undefined);
    ui.setExporting(false);
    stemUI.setState({ open: false, job: undefined });
  }
}
