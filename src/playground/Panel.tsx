import { useState, useEffect } from 'react';
import { clients, type LinkState } from '../shared/playground';
import { History } from './Guard';
import { stopAll } from './session';
export function Playground() {
  const [state, set] = useState<LinkState>({ running: false, url: '', seen: {}, mode: 'observer' }),
    [note, say] = useState('');
  const studio = window.bcut.studio;
  useEffect(() => {
    const refresh = () => {
      void studio
        ?.state()
        .then(set)
        .catch(() => say('Не удалось проверить соединение'));
    };
    refresh();
    const id = setInterval(refresh, 2000);
    return () => clearInterval(id);
  }, [studio]);
  async function change(enabled: boolean, rotate = false, mode = state.mode) {
    try {
      const next = await studio.configure(enabled, mode, rotate);
      set(next);
      say(next.error ?? (rotate ? 'Ключи заменены. Обнови настройки клиентов.' : ''));
    } catch (e) {
      say(String(e));
    }
  }
  return (
    <section className="space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <strong className="text-base">AI Playground</strong>
        <button
          className={'rounded-lg px-4 py-2 font-bold text-white ' + (state.running ? 'bg-rose-600' : 'bg-accent')}
          onClick={() => void change(!state.running)}
        >
          {state.running ? 'Отключить всех' : 'Включить MCP'}
        </button>
      </div>
      <p className="text-mute">
        Дай агентам доступ к открытой студии на этом ПК. По умолчанию подключение выключено. Каждый клиент получит
        свой ключ.
      </p>
      {state.running && (
        <>
          <div className="flex gap-1">
            {(
              [
                ['observer', 'Наблюдатель'],
                ['assist', 'С подтверждением'],
                ['auto', 'Автономно'],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                className={'flex-1 py-2 rounded-lg ' + (state.mode === v ? 'bg-accent text-white' : 'bg-bg')}
                aria-pressed={state.mode === v}
                onClick={() => void change(true, false, v)}
              >
                {l}
              </button>
            ))}
          </div>
          <p>
            {state.mode === 'observer'
              ? 'Только чтение. После смены режима обнови список инструментов в клиенте.'
              : state.mode === 'assist'
                ? 'Перед правкой можно прослушать результат и принять или отклонить его.'
                : 'Оба клиента могут менять текущий проект. Доступ к экспорту требует подтверждения.'}
          </p>
          <button
            className="text-rose-300 font-bold"
            onClick={() => {
              stopAll();
              void change(false);
            }}
          >
            Остановить и отключить · Ctrl + Shift + F12
          </button>
          <p className="text-emerald-300">● {state.url}</p>
          <p>
            Подключение запишет настройки MCP в конфигурацию клиента. Прежний файл сохранится рядом с ним как .bak.
            Для ручной настройки нажми «Копировать».
          </p>
          {clients.map((c) => (
            <div key={c} className="flex gap-2 items-center bg-bg rounded-lg p-3">
              <strong className="flex-1">{c === 'Other' ? 'Другой клиент' : c}</strong>
              <span className="text-mute">
                {state.seen[c] ? 'Запрос в ' + new Date(state.seen[c]!).toLocaleTimeString() : 'Жду запроса'}
              </span>
              {c !== 'Other' && (
                <button
                  className="bg-panel2 rounded-lg py-2 px-3"
                  onClick={() =>
                    void studio
                      .config(c, true)
                      .then(say)
                      .catch((e) => say(String(e)))
                  }
                >
                  Подключить
                </button>
              )}
              <button
                className="bg-panel2 rounded-lg py-2 px-3"
                onClick={() =>
                  void studio
                    .config(c, false)
                    .then(say)
                    .catch((e) => say(String(e)))
                }
              >
                Копировать
              </button>
            </div>
          ))}
          <button className="text-mute underline" onClick={() => void change(true, true)}>
            Заменить все ключи
          </button>
        </>
      )}
      <History />
      <p role="status" className="break-words text-amber-200">
        {note}
      </p>
    </section>
  );
}
