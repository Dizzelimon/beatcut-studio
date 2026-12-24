import { useEffect, useRef, useState } from 'react';
import { AudioLines, Bot, Command, Cpu, FolderOpen, History, Mic, Search, X } from 'lucide-react';
import { openStems } from '../services/stemService';
import { Sketch } from './Sketch';
import { Versions } from './Versions';
import { Samples } from './Samples';
import { Playground } from './Panel';
import { useUIStore, type DrawerTab } from '@store/useUIStore';
import { useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { openComposer } from '@store/composer';
import { createId } from '@shared/defaults';
import { execute, revision } from './run';
import { room, stopAll } from './session';
import { type measure } from './analysis';
import { tools } from '../shared/playground';
import { createWorkspace } from '@shared/workspaceLayout';
import {
  exportProjectAudio,
  bundleCurrentProject,
  openProjectFromDisk,
  saveCurrentProject,
} from '../services/projectService';
import { importFromDialog } from '../services/mediaService';
import './desk.css';
type Report = ReturnType<typeof measure>;
export function runLocal(
  name: string,
  args: Record<string, unknown>,
  mode: 'auto' | 'assist' = 'assist',
  signal = new AbortController().signal,
) {
  const edit = tools.some((t) => t.name === name && t.access === 'edit');
  return execute(
    { name, args: edit ? { revision: revision(), ...args } : args, mode, client: 'Local', id: createId('local') },
    signal,
  );
}
function Model() {
  const [host, setHost] = useState<'Ollama' | 'LM Studio'>('Ollama'),
    [models, list] = useState<string[]>([]),
    [model, pick] = useState(''),
    [prompt, ask] = useState(''),
    [note, say] = useState(''),
    [busy, wait] = useState(false);
  const stop = useRef(new AbortController());
  useEffect(() => () => stop.current.abort(), []);
  async function send(generate: boolean) {
    wait(true);
    say(generate ? 'Готовлю предложение…' : 'Ищу запущенные модели…');
    const v = revision(),
      p = useProjectStore.getState().project;
    try {
      const result = await window.bcut.studio.model({
        host,
        ...(generate
          ? {
              model,
              prompt,
              context: JSON.stringify({
                bpm: p.bpm,
                key: p.musicalScale,
                tracks: p.tracks
                  .slice(0, 30)
                  .map((t) => ({ name: t.name, id: t.id, clips: t.clips.slice(0, 3).map((c) => c.id) })),
              }).slice(0, 9600),
            }
          : {}),
      });
      if (stop.current.signal.aborted) return;
      if (result.models) {
        list(result.models);
        pick(result.models[0] ?? '');
        say(result.models.length ? 'Выбери модель и опиши правку' : 'Нет загруженных моделей');
      }
      if (result.name && result.args) {
        await runLocal(result.name, { ...result.args, revision: v }, 'assist', stop.current.signal);
        say('Правка применена. Ctrl+Z отменит её.');
      }
    } catch (e) {
      say('Проверь, что сервер запущен, модель доступна и поддерживает JSON. ' + (e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="space-y-3">
      <h2>Локальная модель</h2>
      <p>
        Запусти локальный сервер, затем найди модель. Ей передаются запрос, темп, тональность и перечень дорожек с
        идентификаторами. Аудиофайлы остаются в студии. Проверь режим выбранной модели у провайдера.
      </p>
      <div className="flex items-center flex-wrap gap-2">
        <select
          disabled={busy}
          value={host}
          onChange={(e) => {
            setHost(e.target.value as typeof host);
            list([]);
            pick('');
          }}
        >
          <option>Ollama</option>
          <option>LM Studio</option>
        </select>
        <button disabled={busy} onClick={() => void send(false)}>
          Найти модели
        </button>
        {!!models.length && (
          <select value={model} onChange={(e) => pick(e.target.value)}>
            {models.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        )}
      </div>
      <textarea
        rows={4}
        maxLength={800}
        className="w-full"
        placeholder="Например, напиши бас на четыре такта в стиле UK Drill"
        value={prompt}
        onChange={(e) => ask(e.target.value)}
      />
      <button className="main" disabled={!model || !prompt.trim() || busy} onClick={() => void send(true)}>
        Предложить правку
      </button>
      <p>{note}</p>
      <p>Модель предлагает одно действие за раз. Изменения попадут в проект только с твоего согласия.</p>
    </div>
  );
}
function Meter({ data }: { data: Report }) {
  return (
    <div className="bc-measure">
      <div className="flex flex-wrap gap-4 text-sm">
        <strong>{data.lufs} LUFS</strong>
        <span>Peak {data.samplePeakDb} dBFS · {data.truePeakDb} dBTP</span>
        <span>Стерео · {Math.round(data.sideFraction * 100)}%</span>
        <span>Фаза · {data.correlation}</span>
      </div>
      {data.spectrum && (
        <div className="flex my-3" aria-label="Спектрограмма">
          {data.spectrum.map((column, i) => (
            <div className="flex flex-col-reverse flex-1" key={i}>
              {column.map((value, k) => (
                <i
                  key={k}
                  title={Math.round(20 * 1000 ** (k / 32)) + ' Гц · ' + value + ' дБ'}
                  style={{
                    height: 3,
                    background:
                      'hsl(' +
                      (265 - 100 * Math.max(0, 1 + value / 58)) +
                      ' 85% ' +
                      Math.max(7, 78 + value) +
                      '%)',
                  }}
                />
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-5 gap-2 my-3">
        {Object.values(data.bands).map((v, i) => (
          <div key={i}>
            <p>{['Саб', 'Бас', 'Середина', 'Верх', 'Воздух'][i]}</p>
            <div className="h-1 rounded-full bg-bg my-2">
              <div className="h-1 bg-accent rounded-full" style={{ width: 100 * v + '%' }} />
            </div>
            {Math.round(v * 100)}%
          </div>
        ))}
      </div>
      <p>{data.warnings.join(' · ') || 'Нет предупреждений по уровню и фазе.'}</p>
    </div>
  );
}
function Sound() {
  const tracks = useProjectStore((s) => s.project.tracks),
    [trackId, setTrack] = useState(''),
    [report, set] = useState<Report>(),
    [message, say] = useState(''),
    [loading, busy] = useState(false),
    [strength, power] = useState(0.65);
  const selected = tracks.find((t) => t.id === trackId);
  const abort = useRef(new AbortController());
  useEffect(() => () => abort.current.abort(), []);
  async function go(action: string) {
    busy(true);
    say('Обрабатываю…');
    try {
      const { positionBeat, loop } = useTransportStore.getState();
      const start = loop.enabled ? loop.startBeat : Math.floor(positionBeat);
      const args = { beat: start, beats: loop.enabled ? Math.max(1, Math.min(loop.endBeat - start, 32)) : 12 };
      if (action === 'analyze') {
        const result = await runLocal(
          action,
          { ...args, spectrum: true, ...(trackId ? { trackId } : {}) },
          'assist',
          abort.current.signal,
        );
        set(result as Report);
        say('Измерение с доли ' + (start + 1));
      } else if (action === 'smart_mix') {
        const r = (await runLocal(action, { ...args, strength }, 'assist', abort.current.signal)) as {
          result: { before: Report; after: Report; changes: string[] };
        };
        set(r.result.after);
        say(r.result.before.lufs + ' → ' + r.result.after.lufs + ' LUFS · ' + r.result.changes.join(' · '));
      } else {
        const r = (await runLocal(action, { trackId }, 'assist', abort.current.signal)) as {
          result: { trackId: string };
        };
        setTrack(r.result.trackId);
        set(undefined);
        say('Готово');
      }
    } catch (e) {
      say((e as Error).message);
    } finally {
      busy(false);
    }
  }
  return (
    <div className="space-y-4">
      <h2>Как звучит трек</h2>
      <p>
        Выдели петлю или поставь курсор на интересный фрагмент. Студия измерит до 32 долей петли или 12 долей от
        курсора.
      </p>
      <div className="flex items-center gap-2 flex-wrap">
        <select
          className="max-w-56"
          value={trackId}
          onChange={(e) => {
            setTrack(e.target.value);
            set(undefined);
          }}
        >
          <option value="">Весь микс</option>
          {tracks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button className="main" disabled={loading} onClick={() => void go('analyze')}>
          Измерить
        </button>
        {selected && (
          <button disabled={loading} onClick={() => void go(selected.frozenSource ? 'thaw' : 'freeze')}>
            {selected.frozenSource ? 'Разморозить' : 'Заморозить в WAV'}
          </button>
        )}
      </div>
      {report && <Meter data={report} />}
      <p role="status">{message}</p>
      <hr className="border-line" />
      <h2>Улучшить звучание всего проекта</h2>
      <p>
        Сравни громкость и баланс до и после. Сведение учитывает названия дорожек, совпадения бочки и баса, запас
        по уровню и наличие вокала.
      </p>
      <div className="flex items-center gap-3">
        <input
          type="range"
          min="0.05"
          max="1"
          step=".05"
          value={strength}
          onChange={(e) => power(+e.target.value)}
        />
        {Math.round(100 * strength)}%
        <button disabled={loading} onClick={() => void go('smart_mix')}>
          Сравнить до и после
        </button>
      </div>
    </div>
  );
}
export function Desk() {
  const ref = useRef<HTMLDialogElement>(null),
    [tab, show] = useState(0),
    [filter, set] = useState(''),
    [open, visible] = useState(false);
  const busy = room((s) => s.busy);
  useEffect(() => {
    const start = (event?: Event) => {
      show(event instanceof CustomEvent ? Number(event.detail) || 0 : 0);
      set('');
      visible(true);
      ref.current?.showModal();
    };
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.code === 'KeyK' && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        start();
      }
    };
    window.addEventListener('keydown', key);
    window.addEventListener('beatcut:desk', start);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('beatcut:desk', start);
    };
  }, []);
  const ui = useUIStore.getState();
  const close = () => ref.current?.close();
  const tabTo = (id: DrawerTab) => {
    ui.setWelcomeOpen(false);
    ui.setDrawerTab(id);
    ui.setDrawerOpen(true);
  };
  const commands: [string, () => unknown][] = [
    ['Подключить Codex или Antigravity · MCP', () => show(1)],
    ['Спектрограмма, LUFS, сведение, заморозка', () => show(2)],
    ['Локальная модель · Ollama и LM Studio', () => show(3)],
    ['Папка звуков, нарезка и гранулярный синтез', () => show(4)],
    ['История версий и резервные копии', () => show(5)],
    ['Напеть мелодию или настучать бит', () => show(6)],
    ['Продюсер · чат и три варианта', () => window.dispatchEvent(new Event('beatcut:producer'))],
    ['Создать трек · AutoComposer', () => openComposer()],
    ['Музыка по примеру', () => openComposer({ kind: 'example' })],
    ['Синтезатор и Piano Roll', () => tabTo('instrument')],
    ['Микшер и EQ', () => tabTo('mixer')],
    ['Reference Studio', () => tabTo('reference')],
    ['Game Audio Studio', () => tabTo('game')],
    ['Редактор клипа', () => tabTo('clip')],
    ['Jam Pads', () => tabTo('pads')],
    ['Бит-машина', () => tabTo('beat')],
    ['Вокал и автотюн', () => tabTo('enjoykin')],
    ['Генератор звуков', () => tabTo('forge')],
    [
      'Простой режим',
      () => {
        ui.setBeginnerMode(true);
        ui.setWelcomeOpen(true);
      },
    ],
    [
      'Режим студии',
      () => {
        ui.setBeginnerMode(false);
        ui.setWelcomeOpen(false);
        ui.setWorkspace(() => createWorkspace());
      },
    ],
    ['Видео · монитор', () => ui.setVideoPanelOpen(true)],
    ['Импорт аудио и видео', () => importFromDialog()],
    ['Открыть проект', openProjectFromDisk],
    ['Сохранить проект', () => saveCurrentProject()],
    ['Упаковать проект в ZIP', bundleCurrentProject],
    ['Экспорт дорожек и групп · WAV в ZIP', openStems],
    ['Экспорт WAV', () => exportProjectAudio('wav')],
    ['Экспорт MP3', () => exportProjectAudio('mp3')],
    ['Настройки и оформление', () => ui.setSettingsOpen(true)],
  ];
  const items = commands.filter(([label]) => label.toLowerCase().includes(filter.toLowerCase()));
  function choose(command: (typeof commands)[number]) {
    if (commands.indexOf(command) > 5) close();
    void command[1]();
  }
  return (
    <dialog ref={ref} className="bc-desk" onClose={() => visible(false)}>
      <header className="flex items-center gap-2">
        <Bot size={22} className="text-accent" />
        <strong className="text-base">AI Playground</strong>
        <span className="flex-1" />
        {busy && <button onClick={stopAll}>Стоп</button>}
        <kbd>Ctrl + K</kbd>
        <button aria-label="Закрыть панель" onClick={close}>
          <X size={16} />
        </button>
      </header>
      <nav className="flex gap-1">
        {['Команды', 'Агенты', 'Звучание', 'Модели', 'Сэмплы', 'Версии', 'Напеть'].map((l, i) => (
          <button key={i} aria-pressed={tab === i} onClick={() => show(i)}>
            {i === 0 ? (
              <Command size={15} />
            ) : i === 1 ? (
              <Bot size={15} />
            ) : i === 2 ? (
              <AudioLines size={15} />
            ) : i === 3 ? (
              <Cpu size={15} />
            ) : i === 4 ? (
              <FolderOpen size={15} />
            ) : i === 5 ? (
              <History size={15} />
            ) : (
              <Mic size={15} />
            )}{' '}
            {l}
          </button>
        ))}
      </nav>
      <div key={tab} className="bc-desk-area">
        {open &&
          (tab === 6 ? (
            <Sketch close={close} compare={() => show(1)} />
          ) : tab === 5 ? (
            <Versions close={close} compare={() => show(1)} />
          ) : tab === 4 ? (
            <Samples />
          ) : tab === 1 ? (
            <Playground />
          ) : tab === 2 ? (
            <Sound />
          ) : tab === 3 ? (
            <Model />
          ) : (
            <>
              <label className="flex gap-2 items-center mb-3">
                <Search size={16} />
                <input
                  autoFocus
                  className="flex-1"
                  placeholder="Поиск действий, например «синтезатор»"
                  value={filter}
                  onChange={(e) => set(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && items.length) choose(items[0]);
                  }}
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                {items.map((cmd) => (
                  <button key={cmd[0]} onClick={() => choose(cmd)}>
                    {cmd[0]}
                  </button>
                ))}
              </div>
              {!items.length && <p>Попробуй другое название команды</p>}
            </>
          ))}
      </div>
    </dialog>
  );
}
