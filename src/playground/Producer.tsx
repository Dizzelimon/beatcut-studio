import { useState, useEffect, useRef } from 'react';
import { Bot, Clipboard, Send, ShieldCheck, X } from 'lucide-react';
import { useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { useUIStore } from '@store/useUIStore';
import type { Client } from '../shared/playground';
import { execute, revision } from './run';
import { room, stopAll } from './session';
import { sendTask, inbox, replyTask, type TaskState } from './messages';
import { createId } from '@shared/defaults';
import './producer.css';

const status: Record<TaskState, string> = {
  pending: 'В очереди',
  working: 'В работе',
  done: 'Готово',
  declined: 'Отклонено',
  cancelled: 'Остановлено',
};
const guide =
  'Вызови через beatcut producer_inbox с waitSeconds 20. Работай с моей задачей из ответа. Прочитай project, учти выделение и защиту дорожек. Сделай правки в отдельном takeName, проверь через measure_take. Напиши результат через producer_reply. Не применяй вариант самостоятельно.';
const preferences = 'beatcut.producer.style';
const author = (name: Client) => (name === 'Local' ? 'BeatCut' : name);
const openDesk = (tab: number) => window.dispatchEvent(new CustomEvent('beatcut:desk', { detail: tab }));

export function Producer() {
  const [open, show] = useState(false);
  const session = useProjectStore((s) => s.session);
  useEffect(() => {
    function toggle() {
      show((v) => !v);
    }
    function hotkey(e: KeyboardEvent) {
      if (e.ctrlKey && e.shiftKey && e.code === 'KeyP' && !e.repeat && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        toggle();
      }
    }
    window.addEventListener('beatcut:producer', toggle);
    window.addEventListener('keydown', hotkey);
    return () => {
      window.removeEventListener('beatcut:producer', toggle);
      window.removeEventListener('keydown', hotkey);
    };
  }, []);
  return open ? <Chat key={session} close={() => show(false)} /> : null;
}
function Chat({ close }: { close: () => void }) {
  const [client, set] = useState<Client>('Local'),
    [query, ask] = useState(''),
    [note, say] = useState(''),
    [count, number] = useState(1),
    [bars, length] = useState(16);
  const [style, prefer] = useState(() => {
    try {
      return localStorage.getItem(preferences) ?? '';
    } catch {
      return '';
    }
  });
  const [balance, balanceOn] = useState(false),
    [aspect, visual] = useState(''),
    [title, titleTo] = useState('');
  const existingScene = useProjectStore((s) => !!s.project.visualizer);
  const [action, choose] = useState('compose'),
    [working, wait] = useState(false);
  const clips = useUIStore((s) => s.selectedClipIds),
    track = useUIStore((s) => s.selectedTrackId);
  const selected = useProjectStore((s) => s.project.tracks.find((t) => t.id === track));
  const loop = useTransportStore((s) => s.loop);
  const tasks = inbox((s) => s.tasks);
  const { busy, takes } = room();
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [tasks]);
  async function send() {
    if (working || busy) return;
    wait(true);
    say('');
    const q = query.trim(),
      session = useProjectStore.getState().session,
      rev = revision();
    const range = loop.enabled ? { from: loop.startBeat, to: loop.endBeat } : undefined;
    const labels: Record<string, string> = {
      compose: 'Создай трек',
      smart_mix: 'Улучши баланс',
      quieter: 'Тише на 3 дБ',
      louder: 'Громче на 3 дБ',
      mute: 'Убери звук',
      pitch: 'Выше на октаву',
    };
    let job = '';
    try {
      if (client !== 'Local') {
        if (!q) throw Error('Напиши задачу агенту');
        const connection = await window.bcut.studio.state();
        if (!connection.running || connection.mode === 'observer')
          throw Error('Включи MCP с подтверждением во вкладке «Агенты»');
        if (session !== useProjectStore.getState().session || rev !== revision())
          throw Error('Проект изменился. Отправь запрос заново.');
      }
      const task = sendTask({
        client,
        query: client === 'Local' ? labels[action] + (action === 'compose' && q ? ' · ' + q : '') : q,
        style,
        revision: rev,
        clipIds: clips,
        trackId: track ?? undefined,
        range,
      });
      job = task.id;
      if (client !== 'Local') {
        ask('');
        say('Задача в очереди. Попроси клиента вызвать producer_inbox.');
        return;
      }
      const n = action === 'compose' ? count : 1;
      if (takes.length + n > 6)
        throw Error('Освободи места для вариантов во вкладке «Агенты». Копии останутся в «Версиях».');
      replyTask(job, client, 'working', 'Готовлю отдельный вариант…');
      const summaries: string[] = [];
      for (let i = 0; i < n; i++) {
        if (session !== useProjectStore.getState().session || rev !== revision())
          throw Error('Проект изменился. Запусти ещё раз.');
        const takeName = (
          labels[action] +
          ' · ' +
          String.fromCharCode(65 + i) +
          ' · ' +
          new Date().toLocaleTimeString('ru-RU')
        ).slice(0, 48);
        const section = {
          beat: range?.from ?? Math.floor(useTransportStore.getState().positionBeat),
          beats: range ? Math.min(32, Math.max(1, range.to - range.from)) : 12,
        };
        let name = action,
          args: Record<string, unknown> = {};
        if (action === 'compose')
          args = {
            mode: 'pro',
            bars,
            autoMix: balance,
            ...(aspect && !existingScene ? { sceneAspect: aspect, sceneTitle: title } : {}),
            prompt: (q + ' ' + style).trim().slice(0, 800) || 'Lo-fi hip-hop',
            seed: createId('song'),
          };
        else if (action === 'smart_mix') args = { ...section, strength: 0.72 };
        else {
          if (!range || !(track || clips.length)) throw Error('Выдели петлю и нажми на дорожку или клип.');
          name = 'range_edit';
          args = {
            ...range,
            ...(clips.length ? { clipIds: clips } : { trackId: track }),
            operation: action === 'mute' ? 'mute' : action === 'pitch' ? 'pitch' : 'gain',
            amount: action === 'quieter' ? -3 : action === 'pitch' ? 12 : 3,
          };
        }
        const result = (await execute(
          { client: 'Local', id: job, name, args: { ...args, takeName, revision: rev }, mode: 'assist' },
          new AbortController().signal,
        )) as {
          takeId: string;
          result?: {
            scene?: string;
            bpm?: number;
            balance?: { afterLufs: number; warnings: string[] };
            focus?: { beat: number };
          };
        };
        if (!result.takeId) throw Error('Вариант не создан');
        const details = result.result;
        if (action === 'compose' && details?.bpm) {
          const mix = details.balance;
          summaries.push(
            [
              String.fromCharCode(65 + i),
              details.bpm + ' BPM',
              mix ? mix.afterLufs + ' LUFS в яркой части' : '',
              details.scene ? 'Сцена ' + details.scene : '',
              mix?.warnings[0] ?? '',
            ]
              .filter(Boolean)
              .join(' · '),
          );
        }
      }
      replyTask(
        job,
        client,
        'done',
        (n === 1
          ? 'Вариант готов. Сравни его с исходником.'
          : 'Готово вариантов · ' + n + '. Выбери лучший в «Агентах».') +
          (summaries.length ? '\n' + summaries.join('\n') : ''),
      );
      ask('');
    } catch (e) {
      const reason = (e as Error).message;
      say(reason);
      if (job && inbox.getState().tasks.some((t) => t.id === job && t.status === 'working'))
        replyTask(job, client, 'declined', reason);
      else if (job && client === 'Local' && inbox.getState().tasks.some((t) => t.id === job))
        replyTask(job, client, 'declined', reason);
    } finally {
      wait(false);
    }
  }
  return (
    <aside aria-label="Продюсер" className="bc-producer">
      <header className="flex items-center gap-2">
        <Bot className="text-accent" size={20} />
        <strong className="text-base flex-1">Продюсер</strong>
        <button title="Закрыть" onClick={close}>
          <X size={15} />
        </button>
      </header>
      <div className="flex gap-1">
        {(['Local', 'Codex', 'Antigravity'] as const).map((c) => (
          <button
            key={c}
            className="flex-1"
            aria-pressed={client === c}
            onClick={() => {
              set(c);
              say('');
            }}
          >
            {author(c)}
          </button>
        ))}
      </div>
      {client === 'Local' ? (
        <div className="flex gap-1">
          <select value={action} aria-label="Действие" onChange={(e) => choose(e.target.value)}>
            <option value="compose">Создать трек</option>
            <option value="smart_mix">Улучшить баланс</option>
            <optgroup label="Внутри петли">
              <option value="quieter">Тише на 3 дБ</option>
              <option value="louder">Громче на 3 дБ</option>
              <option value="mute">Убрать звук</option>
              <option value="pitch">На октаву выше</option>
            </optgroup>
          </select>
          {action === 'compose' && (
            <>
              <select value={bars} aria-label="Длина" onChange={(e) => length(+e.target.value)}>
                {[8, 16, 32, 64].map((b) => (
                  <option key={b} value={b}>
                    {b} тактов
                  </option>
                ))}
              </select>
              <select value={count} aria-label="Варианты" onChange={(e) => number(+e.target.value)}>
                {[1, 2, 3].map((n) => (
                  <option key={n} value={n}>
                    {n}×
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      ) : (
        <>
          <p>Агент получает очередь при вызове MCP. Скопируй команду в его чат для следующей задачи.</p>
          <div className="flex gap-2">
            <button onClick={() => openDesk(1)}>Подключить</button>
            <button
              onClick={() =>
                void navigator.clipboard
                  .writeText(guide)
                  .then(() => say('Команда скопирована'))
                  .catch(() => say(guide))
              }
            >
              <Clipboard size={13} /> Команда для агента
            </button>
          </div>
        </>
      )}
      {client === 'Local' && action === 'compose' && (
        <details className="bc-production">
          <summary>
            Сведение и видео{balance ? ' · Баланс' : ''}
            {aspect && !existingScene ? ' · ' + aspect : ''}
          </summary>
          <div className="space-y-2 pt-2">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="accent-accent"
                checked={balance}
                onChange={(e) => balanceOn(e.target.checked)}
              />
              Проверить и настроить баланс
            </label>
            {existingScene ? (
              <p>Твоя сцена сохранится в варианте.</p>
            ) : (
              <>
                <select
                  aria-label="Визуализация"
                  className="w-full"
                  value={aspect}
                  onChange={(e) => visual(e.target.value)}
                >
                  <option value="">Только музыка</option>
                  <option value="9:16">Вертикальное видео · 9:16</option>
                  <option value="16:9">Горизонтальное видео · 16:9</option>
                  <option value="1:1">Квадратное видео · 1:1</option>
                </select>
                {aspect && (
                  <>
                    <input
                      aria-label="Заголовок видео"
                      className="w-full"
                      placeholder="Название трека на экране"
                      value={title}
                      maxLength={40}
                      onChange={(e) => titleTo(e.target.value)}
                    />
                    <p>Примени вариант целиком, затем открой «Визуализация звука» для просмотра и экспорта MP4.</p>
                  </>
                )}
              </>
            )}
          </div>
        </details>
      )}
      <div className="bc-thread" ref={list}>
        {!tasks.length && (
          <div className="my-auto p-3">
            <ShieldCheck size={24} className="text-accent mb-2" />
            <strong>Начни с черновика</strong>
            <p>BeatCut может собрать до трёх вариантов по жанру и настроению, даже без внешних моделей.</p>
            {['Ночной дрифт фонк 140 BPM', 'Спокойный лофи с пианино', 'Энергичный хаус 124 BPM'].map((q) => (
              <button
                className="mt-2 text-left"
                key={q}
                onClick={() => {
                  ask(q);
                  choose('compose');
                }}
              >
                {q}
              </button>
            ))}
          </div>
        )}
        {tasks
          .slice()
          .reverse()
          .map((t) => (
            <article key={t.id}>
              <div className="text-right">
                <small>Ты → {author(t.client)}</small>
                <p className="bg-accent/20">{t.query}</p>
              </div>
              {t.replies.map((s, i) => (
                <p key={i} className="bg-panel2">
                  {s}
                </p>
              ))}
              <div className="flex items-center justify-between">
                <small>{status[t.status]}</small>
                {t.client !== 'Local' && ['working', 'pending'].includes(t.status) && (
                  <button onClick={() => replyTask(t.id, t.client, 'cancelled', 'Снято из очереди')}>
                    Снять из очереди
                  </button>
                )}
              </div>
            </article>
          ))}
      </div>
      <div className="flex gap-2">
        <button onClick={() => openDesk(1)}>Сравнить · {takes.length}</button>
        <button onClick={() => openDesk(5)}>Версии</button>
        <button onClick={() => openDesk(3)}>Модели</button>
      </div>
      <details>
        <summary>Мой стиль</summary>
        <input
          className="w-full mt-1"
          maxLength={160}
          value={style}
          onChange={(e) => {
            prefer(e.target.value);
            try {
              localStorage.setItem(preferences, e.target.value);
            } catch {
              say('Не удалось запомнить стиль');
            }
          }}
          placeholder="Предпочтения по жанру и настроению"
        />
        <p>Сохраняется на ПК. Передаётся выбранному агенту с задачей.</p>
      </details>
      <div className="flex gap-1 items-center">
        <span className="flex-1 truncate">
          {clips.length ? 'Клипов · ' + clips.length : (selected?.name ?? 'Весь проект')}
          {rangeText(loop)}
        </span>
        {selected && (
          <button
            onClick={() => useProjectStore.getState().updateTrack(selected.id, { locked: !selected.locked })}
          >
            {selected.locked ? 'Разблокировать' : 'Защитить'}
          </button>
        )}
      </div>
      {(client !== 'Local' || action === 'compose') && (
        <textarea
          value={query}
          rows={3}
          maxLength={600}
          onChange={(e) => ask(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.ctrlKey) void send();
          }}
          placeholder={client === 'Local' ? 'Жанр, настроение, BPM…' : 'Опиши задачу. Ctrl + Enter для отправки'}
        />
      )}
      {note && <p role="status">{note}</p>}
      <button aria-pressed="true" disabled={!!working && !busy} onClick={() => (busy ? stopAll() : void send())}>
        {busy ? (
          'Остановить'
        ) : (
          <>
            <Send size={14} />
            {client === 'Local' ? 'Создать вариант' : 'В очередь · ' + author(client)}
          </>
        )}
      </button>
    </aside>
  );
}
function rangeText(loop: { enabled: boolean; startBeat: number; endBeat: number }) {
  return loop.enabled ? ' · Петля ' + (loop.endBeat - loop.startBeat).toFixed(1) + ' дол.' : '';
}
