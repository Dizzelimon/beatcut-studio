import { useEffect, useRef, useState } from 'react';
import { FolderArchive, Layers3, AudioLines } from 'lucide-react';
import { stemUI, exportStems } from '../../services/stemService';
import { useTransportStore } from '@store/useTransportStore';
import { useProjectStore } from '@store/useProjectStore';
import { useUIStore, toast } from '@store/useUIStore';
import { planStems } from '@audio/stems';

export function StemDialog() {
  const { open, job } = stemUI();
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, choose] = useState<'tracks' | 'groups'>('tracks'),
    [loopOnly, select] = useState(false);
  const project = useProjectStore((s) => s.project);
  const loop = useTransportStore((s) => s.loop);
  const rate = useUIStore((s) => s.exportSampleRate);
  const close = () => (job ? job.stop() : stemUI.setState({ open: false }));
  useEffect(() => {
    const el = ref.current;
    if (!el || !open) return;
    el.showModal();
    return () => el.close();
  }, [open]);
  if (!open) return null;
  const useLoop = loopOnly && loop.enabled;
  let plan,
    error = '';
  try {
    plan = planStems(project, mode, rate, useLoop ? loop : undefined);
  } catch (e) {
    error = (e as Error).message;
  }
  const button = 'rounded-xl p-3 font-semibold bg-panel2 hover:bg-line disabled:opacity-50';
  return (
    <dialog
      ref={ref}
      aria-label="Дорожки WAV"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className="w-[460px] rounded-2xl bg-panel border border-line p-6 text-ink backdrop:bg-black/70 text-sm"
    >
      <header className="flex items-center gap-3 mb-4">
        <FolderArchive className="text-accent" size={23} />
        <h2 className="text-lg font-bold">Дорожки WAV в одном ZIP</h2>
      </header>
      {job ? (
        <div aria-live="polite">
          <div className="flex items-center justify-between gap-2">
            <strong className="truncate">{job.label}</strong>
            <span className="shrink-0">
              {job.index} / {job.total}
            </span>
          </div>
          <progress className="w-full accent-accent mt-3" value={job.index} max={job.total} />
          <p className="text-mute mt-2">Оставь окно открытым до завершения экспорта.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            {(['tracks', 'groups'] as const).map((m) => (
              <button
                key={m}
                className={
                  button + ' flex justify-center items-center gap-2 aria-pressed:bg-accent aria-pressed:text-white'
                }
                aria-pressed={mode === m}
                onClick={() => choose(m)}
              >
                {m === 'tracks' ? (
                  <>
                    <AudioLines size={17} />
                    По дорожкам
                  </>
                ) : (
                  <>
                    <Layers3 size={17} />
                    По группам
                  </>
                )}
              </button>
            ))}
          </div>
          <p className="my-3 text-mute">
            {mode === 'tracks'
              ? 'Каждая звучащая дорожка станет отдельным файлом.'
              : 'Дорожки одной шины объединятся. Прямой выход на мастер попадёт в «Без группы».'}{' '}
            Учитываются Mute и Solo.
          </p>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="accent-accent"
              checked={useLoop}
              disabled={!loop.enabled}
              onChange={(e) => select(e.target.checked)}
            />
            {loop.enabled ? 'Только петля, без хвоста' : 'Для фрагмента включи петлю на таймлайне'}
          </label>
          {plan ? (
            <div className="my-4 bg-bg p-3 rounded-xl">
              <strong>
                Файлов · {plan.parts.length}　≈ {Math.ceil((plan.bytes * plan.parts.length) / 1048576)} МБ
              </strong>
              <p className="text-mute text-xs mt-1 truncate">{plan.parts.map((t) => t.name).join(' · ')}</p>
            </div>
          ) : (
            <p className="my-3 text-amber-300">{error}</p>
          )}
          <p className="text-xs text-mute">
            Стерео · {rate / 1000} кГц · 16 бит. Начало и длина совпадают. Эффекты включены, громкость отдельных
            файлов не выравнивается.
          </p>
        </>
      )}
      <footer className="flex items-center justify-end gap-2 mt-5">
        <button className={button} onClick={close}>
          Отмена
        </button>
        {!job && (
          <button
            className="rounded-xl bg-accent px-4 py-3 font-bold text-white disabled:opacity-50"
            disabled={!plan}
            onClick={() =>
              void exportStems(project, mode, useLoop).catch((e) => toast.error((e as Error).message))
            }
          >
            Сохранить ZIP
          </button>
        )}
      </footer>
    </dialog>
  );
}
