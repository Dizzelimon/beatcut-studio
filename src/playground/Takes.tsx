import { useState, useRef, useEffect } from 'react';
import { useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { AudioEngine } from '@audio/AudioEngine';
import { room, audition, dropTake } from './session';
import { execute, revision } from './run';
import type { Project } from '@shared/types/project';
export function Takes() {
  const { takes, busy } = room();
  const current = useProjectStore((s) => s.project);
  const [selected, select] = useState(''),
    [msg, say] = useState(''),
    [ids, mark] = useState<string[]>([]);
  const abort = useRef(new AbortController());
  function stop() {
    abort.current.abort();
    AudioEngine.instance.stopPreview();
  }
  useEffect(
    () => () => {
      abort.current.abort();
    },
    [],
  );
  const take = takes.find((t) => t.id === selected) ?? takes[0];
  if (!take) return null;
  async function listen(p: Project, at?: number) {
    stop();
    abort.current = new AbortController();
    const ac = abort.current;
    const { loop } = useTransportStore.getState();
    try {
      say('Готовлю фрагмент…');
      const played = await audition(
        p,
        ac.signal,
        at ?? (loop.enabled ? loop.startBeat : 0),
        at == null && loop.enabled ? Math.min(32, loop.endBeat - loop.startBeat) : 12,
      );
      if (!ac.signal.aborted) say(played ? 'Можно переключить вариант' : 'В проекте пока нет клипов');
    } catch {
      if (!ac.signal.aborted) say('Не удалось прослушать фрагмент');
    }
  }
  async function apply(whole: boolean) {
    stop();
    try {
      await execute(
        {
          name: 'apply_take',
          client: 'Local',
          id: 'ui-' + Date.now(),
          mode: 'assist',
          args: { takeId: take.id, revision: revision(), ...(whole ? {} : { trackIds: ids }) },
        },
        new AbortController().signal,
      );
      say('Готово. Ctrl+Z отменит применение. Сохрани проект через Ctrl+S.');
    } catch (e) {
      say((e as Error).message);
    }
  }
  const peak = take.project.sections?.find((s) => /дроп|финал темы/i.test(s.label));
  return (
    <div className="space-y-2 bg-bg border border-line rounded-xl p-3">
      <strong className="text-sm">Сравнение вариантов</strong>
      <p>
        Выбери вариант агента. Слушай одну петлю или первые 12 долей. После перезапуска ищи черновики во вкладке
        «Версии». Примени понравившийся вариант и сохрани проект.
      </p>
      <div className="flex flex-wrap gap-1">
        {takes.map((t) => (
          <button
            key={t.id}
            className={'p-2 rounded-lg ' + (take.id === t.id ? 'bg-accent' : 'bg-panel2')}
            onClick={() => {
              stop();
              select(t.id);
              mark([]);
              say('');
            }}
          >
            {t.client} · {t.name}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <button className="bg-panel2 rounded-lg p-2" onClick={() => void listen(current)}>
          ▶ Проект
        </button>
        <button className="bg-panel2 rounded-lg p-2" onClick={() => void listen(take.project)}>
          ▶ Вариант · {take.project.bpm} BPM
        </button>
        {peak && (
          <button className="bg-panel2 rounded-lg p-2" onClick={() => void listen(take.project, peak.beat)}>
            ▶ {peak.label}
          </button>
        )}
        <button className="p-2" onClick={stop}>
          Стоп
        </button>
        <button
          className="text-rose-300 ml-auto"
          disabled={!!busy}
          onClick={() => {
            if (window.confirm('Убрать черновик «' + take.name + '» из сеанса? Копия останется в «Версиях».')) {
              stop();
              dropTake(take.id);
              mark([]);
              say('');
            }
          }}
        >
          Убрать
        </button>
      </div>
      {take.project.visualizer && (
        <p>
          Сцена · {take.project.visualizer.title} · {take.project.visualizer.aspect}. Переносится вместе с
          вариантом целиком.
        </p>
      )}
      <details>
        <summary className="cursor-pointer">Взять отдельные дорожки</summary>
        <p>Дорожки с тем же идентификатором будут заменены. Новые добавятся в конец.</p>
        <div className="grid grid-cols-2 gap-1 py-2">
          {take.project.tracks.map((t) => (
            <label key={t.id}>
              <input
                type="checkbox"
                checked={ids.includes(t.id)}
                onChange={(e) => mark(e.target.checked ? [...ids, t.id] : ids.filter((id) => id !== t.id))}
              />{' '}
              {t.name}
            </label>
          ))}
        </div>
        <button
          className="bg-panel2 p-2 rounded-lg"
          disabled={!!busy || !ids.length}
          onClick={() => void apply(false)}
        >
          Объединить выбранные · {ids.length}
        </button>
      </details>
      <button disabled={!!busy} className="rounded-lg p-2 bg-accent" onClick={() => void apply(true)}>
        Применить вариант целиком
      </button>
      <p role="status">{msg}</p>
    </div>
  );
}
