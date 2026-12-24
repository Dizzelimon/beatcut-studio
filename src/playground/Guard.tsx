import { useEffect, useRef, useState } from 'react';
import { room, audition, stopAll } from './session';
import { useProjectStore } from '@store/useProjectStore';
import { AudioEngine } from '@audio/AudioEngine';
import { toast } from '@store/useUIStore';
import type { Project } from '@shared/types/project';
const btn = 'rounded-lg px-3 py-2 font-semibold bg-panel2 hover:bg-line';
export function Guard() {
  const pending = room((s) => s.pending),
    busy = room((s) => s.busy),
    dialog = useRef<HTMLDialogElement>(null);
  const latest = room((s) => s.takes[0]);
  useEffect(() => {
    if (latest) toast.info(latest.client + ' · «' + latest.name + '» готов. Сравнить — Ctrl+K → Агенты.');
  }, [latest]);
  const [error, setError] = useState('');
  useEffect(() => {
    const el = dialog.current;
    if (!el || !pending) return;
    setError('');
    el.showModal();
    return () => el.close();
  }, [pending]);
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.ctrlKey && e.shiftKey && e.code === 'F12') {
        e.preventDefault();
        stopAll();
        void window.bcut.studio?.configure(false, 'observer');
        toast.success('ИИ отключён');
      }
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  const listen = async (p: Project) => {
    const ac = new AbortController(),
      off = room.subscribe((s) => {
        if (s.pending !== pending) ac.abort();
      });
    try {
      const args = pending?.request.args;
      const start = typeof args?.beat === 'number' ? args.beat : undefined;
      if (!(await audition(p, ac.signal, start, Math.min(32, Number(args?.beats ?? 12)))))
        setError('В этом варианте пока нет звука');
    } catch {
      setError('Участок не удалось прослушать');
    } finally {
      off();
    }
  };
  if (!pending)
    return busy ? (
      <button
        className="fixed top-16 right-5 z-[90] text-xs rounded-xl bg-rose-700 px-4 py-2 text-white"
        onClick={stopAll}
      >
        {busy} · Остановить
      </button>
    ) : null;
  const { before, after, request, choose } = pending;
  const changed = after.tracks.filter((t) => !before.tracks.includes(t)).map((t) => t.name);
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        choose(false);
      }}
      className="w-[550px] rounded-2xl bg-panel border border-line p-5 text-ink backdrop:bg-black/70 text-sm"
    >
      <h2 className="text-lg font-bold mb-3">
        {request.client} · {request.name}
      </h2>
      <p>{changed.length ? 'Дорожки · ' + changed.join(', ') : 'Проверь действие перед подтверждением'}</p>
      {request.name === 'apply_take' && (
        <p className="text-amber-300">
          {request.args.trackIds
            ? 'Заменить или добавить выбранные дорожки'
            : 'Заменить текущую аранжировку целиком'}{' '}
          · {after.bpm} BPM · {after.tracks.length} дорожек
        </p>
      )}
      {['export_file', 'export_audio', 'export_stems', 'render_instrument', 'render_selection'].includes(request.name) && (
        <p className="text-amber-300">
          {request.args.format === 'stems' || request.name === 'export_stems'
            ? 'WAV в ZIP · ' +
              (request.args.groups ? 'по группам' : 'по дорожкам') +
              (request.args.loopOnly ? ' · только петля' : ' · весь трек')
            : 'Экспорт · ' + String(request.args.format).toUpperCase()}
        </p>
      )}
      {request.name==='export_game_audio'&&<p>Game Audio · ZIP · {String(request.args.formats??'WAV, FLAC, OGG')} · метаданные игровых движков</p>}
      {request.name==='load_reference'&&<p className="text-amber-300">Загрузить для анализа из разрешённой папки · {String(request.args.relativePath)}. Заменит текущий референс.</p>}
      {request.name==='audio_visual'&&<p className="text-amber-300">Агент получит график PNG · {request.args.reference?'референс':'проект'} · {Number(request.args.seconds??10)} с. Клиент может передать его облачной модели.</p>}
      {['audio_visual','audio_excerpt'].includes(request.name)&&!request.args.reference&&<p>{String(request.args.trackId??'Master')} · {String(request.args.takeId??'Project')} · {request.args.dry?'Dry':'FX'} · ♩ {Number(request.args.beat??0)}</p>}
      {request.name === 'audio_excerpt' && (
        <p className="text-amber-300">
          Агент получит до {request.args.seconds === undefined ? 6 : Number(request.args.seconds)} {request.args.seconds === undefined ? 'долей' : 'секунд'} звука в формате WAV. Клиент может отправить его своей облачной модели.
        </p>
      )}
      {request.name === 'authorize_audio_folder' && <p className="text-amber-300">Выбери папку с аудио для этого агента. Разрешение действует до смены проекта, отключения или режима наблюдения.</p>}
      {['new_project', 'open_project', 'restore_version'].includes(request.name) && <p className="text-amber-300">Будет открыт другой проект. MCP останется подключён с прежним режимом доступа. Несохранённые изменения потребуют подтверждения.</p>}
      {request.name === 'batch' && (
        <p>
          Действий в одной правке · {Array.isArray(request.args.steps) ? request.args.steps.length : 0}. Отмена
          через Ctrl+Z.
        </p>
      )}
      <details className="my-3">
        <summary className="cursor-pointer text-mute">Посмотреть параметры</summary>
        <pre className="max-h-40 overflow-auto rounded-lg p-2 text-xs bg-bg my-3 whitespace-pre-wrap break-all">
          {JSON.stringify(request.args, null, 2).slice(0, 3200)}
        </pre>
      </details>
      <p>{error}</p>
      <div className="flex gap-2 mt-4">
        {after !== before && (
          <>
            <button className={btn} onClick={() => void listen(before)}>
              До
            </button>
            <button className={btn} onClick={() => void listen(after)}>
              После
            </button>
          </>
        )}
        <span className="flex-1" />
        <button className={btn} onClick={() => choose(false)}>
          Отклонить
        </button>
        <button
          autoFocus={false}
          className="bg-accent text-white font-bold rounded-lg px-4 py-2"
          onClick={() => choose(true)}
        >
          Подтвердить
        </button>
      </div>
    </dialog>
  );
}
export function History() {
  const { history, board, log, locks } = room(),
    p = useProjectStore((s) => s.project);
  function restore(old: Project) {
    if (old.assets.some((a) => a.sourceKind === 'generated' && !AudioEngine.instance.getBuffer(a.id)))
      return toast.error('Сохранившиеся звуки не позволяют восстановить эту версию');
    useProjectStore.getState().commitDraft(p, old);
    toast.success('Версия восстановлена. Ctrl+Z отменит возврат.');
  }
  return (
    <div className="space-y-2">
      <h3 className="font-bold text-sm">Текущий сеанс</h3>
      {Object.entries(locks)
        .filter(([, l]) => l.until > Date.now())
        .map(([id, l]) => (
          <button
            key={id}
            className={btn}
            onClick={() => {
              const copy = { ...locks };
              delete copy[id];
              room.setState({ locks: copy });
            }}
          >
            {l.client} · {p.tracks.find((t) => t.id === id)?.name} · Освободить
          </button>
        ))}
      {board.map((i) => (
        <p className="break-all" key={i.id}>
          {i.done ? '✓ ' : ''}
          {i.client} · {i.text}
        </p>
      ))}
      {history.map((h, i) => (
        <div key={i} className="flex gap-1 items-center">
          <span className="flex-1">
            {h.client} · {h.name}
          </span>
          <button className={btn} onClick={() => void audition(h.after).catch(() => toast.error('Нет звука'))}>
            Слушать
          </button>
          <button className={btn} onClick={() => restore(h.before)}>
            До правки
          </button>
          <button className={btn} onClick={() => restore(h.after)}>
            После
          </button>
        </div>
      ))}
      <div className="max-h-28 overflow-auto text-mute">
        {log.length ? log.map((l, i) => <div key={i}>{l}</div>) : 'Действий пока нет'}
      </div>
    </div>
  );
}
