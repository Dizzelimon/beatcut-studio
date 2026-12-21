import { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, Clock3, FolderOpen, Save, Trash2 } from 'lucide-react';
import { useProjectStore } from '@store/useProjectStore';
import { AudioEngine } from '@audio/AudioEngine';
import type { VersionInfo } from '@shared/types/ipc';
import { bundleCurrentProject, openVersionCopy, saveVersion } from '../services/projectService';
import { reloadProjectAssets } from '../services/mediaService';
import { room } from './session';
import { revision } from './run';

const labels = { manual: 'Вручную', auto: 'Авто', take: 'Вариант', before: 'Перед ИИ' };
export function Versions({ close, compare }: { close: () => void; compare: () => void }) {
  const projectId = useProjectStore((s) => s.project.id);
  const [items, set] = useState<VersionInfo[]>([]),
    [folder, path] = useState(''),
    [note, say] = useState(''),
    [name, title] = useState(''),
    [filter, select] = useState('current'),
    [busy, wait] = useState(false);
  const seq = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++seq.current;
    try {
      const r = await window.bcut.versions.list();
      if (request !== seq.current) return;
      path(r.folder);
      set(r.versions);
    } catch {
      say('Не удалось открыть хранилище. Проверь доступ к папке или верни стандартную.');
    }
  }, []);
  useEffect(() => {
    void refresh();
    window.addEventListener('beatcut:versions', refresh);
    return () => {
      seq.current++;
      window.removeEventListener('beatcut:versions', refresh);
    };
  }, [refresh]);
  async function run(task: () => Promise<void>) {
    wait(true);
    say('');
    try {
      await task();
      await refresh();
    } catch (e) {
      say((e as Error).message || 'Действие не выполнено');
    } finally {
      wait(false);
    }
  }
  async function loadTake(row: VersionInfo) {
    const current = useProjectStore.getState(),
      start = revision();
    const check = () => {
      if (
        room.getState().busy ||
        revision() !== start ||
        current.session !== useProjectStore.getState().session ||
        projectId !== row.projectId
      )
        throw Error('Проект изменился. Открой список версий заново.');
      if (room.getState().takes.length >= 6)
        throw Error('Для сравнения доступны шесть мест. Освободи одно во вкладке «Агенты».');
    };
    check();
    const entry = await window.bcut.versions.read(row.id);
    const p = entry.project;
    const pending = p.assets.filter((a) => !AudioEngine.instance.getBuffer(a.id));
    const buffers = await reloadProjectAssets({ ...p, assets: pending }, entry.generatedPaths);
    check();
    if (buffers.size !== pending.length) throw Error('Часть звуков недоступна. Можно открыть версию отдельно.');
    for (const [id, b] of buffers) AudioEngine.instance.registerBuffer(id, b);
    room.setState((s) => ({
      takes: [
        { id: row.id, name: row.name, client: row.author, project: p, sourceRevision: start },
        ...s.takes.filter((t) => t.id !== row.id),
      ],
    }));
    compare();
  }
  const rows = items.filter(
    (v) => filter === 'all' || (filter === 'current' ? v.projectId === projectId : v.kind === filter),
  );
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2>История проектов</h2>
        <button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              if (await bundleCurrentProject(true)) say('Архив с исходниками готов');
            })
          }
        >
          <Archive size={16} /> ZIP с аудио и видео
        </button>
      </div>
      <p>
        Автокопия каждые 30 секунд при изменениях. На проект остаётся 20 автокопий и 30 снимков перед правками ИИ.
        Варианты и ручные копии хранятся до удаления.
      </p>
      <div className="flex gap-2">
        <input
          maxLength={70}
          value={name}
          onChange={(e) => title(e.target.value)}
          className="flex-1"
          placeholder="Например, перед записью вокала"
        />
        <button
          className="main"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await saveVersion(useProjectStore.getState().project, 'manual', name.trim() || 'Моя копия');
              title('');
              select('current');
              say('Копия сохранена');
            })
          }
        >
          <Save size={16} /> Сохранить версию
        </button>
      </div>
      <details>
        <summary className="cursor-pointer">Папка и хранение исходников</summary>
        <p className="break-all my-2">{folder}</p>
        <p>
          При смене папки старые копии остаются на месте. Версии содержат созданные звуки. Для переноса
          импортированных файлов используй ZIP.
        </p>
        <div className="flex gap-2 mt-2">
          {[false, true].map((reset) => (
            <button
              disabled={busy}
              key={String(reset)}
              onClick={() => void run(() => window.bcut.versions.folder(reset))}
            >
              <FolderOpen size={15} />
              {reset ? 'Стандартная папка' : 'Выбрать папку'}
            </button>
          ))}
        </div>
      </details>
      <div className="flex gap-1 flex-wrap">
        {[
          ['current', 'Этот проект'],
          ['take', 'Варианты ИИ'],
          ['manual', 'Ручные'],
          ['all', 'Все проекты'],
        ].map(([key, l]) => (
          <button
            key={key}
            className={'rounded-lg py-2 px-3 ' + (filter === key ? 'bg-accent' : 'bg-bg')}
            aria-pressed={filter === key}
            onClick={() => select(key)}
          >
            {l}
          </button>
        ))}
      </div>
      {note && <p role="status">{note}</p>}
      {!rows.length && <p>Здесь пока пусто. Для поиска старого проекта нажми «Все проекты».</p>}
      {rows.map((v) => (
        <div key={v.id} className="bg-bg p-3 rounded-xl flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <span className="text-xs text-mute flex items-center gap-1">
              <Clock3 size={12} />
              {new Date(v.created).toLocaleString('ru-RU')} · {labels[v.kind]} ·{' '}
              {v.author === 'Local' ? 'Студия' : v.author}
            </span>
            <strong className="block truncate">{v.name}</strong>
            <p className="text-xs truncate">
              {v.projectName} · {v.bpm} BPM · Клипов {v.clips}
            </p>
          </div>
          {v.projectId === projectId && (
            <button disabled={busy} onClick={() => void run(() => loadTake(v))}>
              Сравнить
            </button>
          )}
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (await openVersionCopy(v.id)) close();
                else say('Копия не открыта');
              })
            }
          >
            Открыть копию
          </button>
          <button
            className="text-rose-300 p-2"
            aria-label={'Удалить версию ' + v.name}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (window.confirm('Удалить сохранённую версию «' + v.name + '»?'))
                  await window.bcut.versions.remove(v.id);
              })
            }
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}
