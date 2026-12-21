import { useEffect, useRef, useState } from 'react';
import { FolderOpen, Play, Square, Plus } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { detectSampleRoot } from '@audio/SamplePitch';
import { detectBpmFromBuffer, detectKeyFromBuffer } from '@audio/dsp/AudioAnalyzer';
import { midiToNoteName } from '@audio/dsp/MusicTheory';
import { transformSound, type LabOptions } from '@audio/SampleLab';
import { useProjectStore } from '@store/useProjectStore';
import { importFiles } from '../services/mediaService';
import { spectrum } from './analysis';
import { execute, revision } from './run';

type Entry = { file: File; hash: string; duration: number; key: string; bpm: number | null; bands: number[] };
let cache: Entry[] = [];
const engine = () => AudioEngine.instance;
const read = async (f: File) => engine().decode(new Uint8Array(await f.arrayBuffer()));
function distance(a: Entry, b: Entry) {
  const tempo = a.bpm && b.bpm ? Math.abs(a.bpm - b.bpm) / 140 : 0;
  return (
    Math.abs(Math.log((a.duration + 0.12) / (b.duration + 0.12))) * 0.21 +
    tempo +
    a.bands.reduce((n, x, i) => n + Math.abs(x - b.bands[i]), 0)
  );
}
export function Samples() {
  const folder = useRef<HTMLInputElement>(null),
    task = useRef(0),
    preview = useRef(0);
  const [pool, show] = useState(cache),
    [busy, wait] = useState(false),
    [info, status] = useState(''),
    [query, filter] = useState(''),
    [similar, like] = useState<Entry>(),
    [selected, pick] = useState(''),
    [loading, setLoading] = useState(false);
  const assets = useProjectStore((s) => s.project.assets);
  const [o, settings] = useState<LabOptions>({
    action: 'slice',
    count: 8,
    grid: true,
    grainMs: 85,
    position: 0.3,
    spread: 0.25,
    pitch: 0,
    ratio: 1,
    seconds: 2,
  });
  const [pads, send] = useState(false);
  function stop() {
    preview.current++;
    engine().stopPreview();
  }
  useEffect(() => {
    folder.current?.setAttribute('webkitdirectory', '');
    return () => {
      task.current++;
      stop();
    };
  }, []);
  async function scan(list: FileList) {
    const id = ++task.current;
    stop();
    show([]);
    cache = [];
    wait(true);
    filter('');
    like(undefined);
    const all = Array.from(list).filter((f) => /\.(wav|mp3|flac|ogg|opus|m4a|aac|webm)$/i.test(f.name));
    const files = all.slice(0, 500),
      seen = new Set<string>();
    let same = 0,
      skip = 0;
    for (const [i, f] of files.entries()) {
      if (task.current !== id) return;
      status('Читаю ' + (i + 1) + ' из ' + files.length);
      if (f.size > 24 * 1024 * 1024) {
        skip++;
        continue;
      }
      try {
        const raw = await f.arrayBuffer();
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', raw)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        if (seen.has(hash)) {
          same++;
          continue;
        }
        const b = await engine().decode(new Uint8Array(raw));
        if (task.current !== id) return;
        if (b.duration > 90 || b.duration < 0.01) {
          skip++;
          continue;
        }
        const root = b.duration < 1.6 ? detectSampleRoot(b) : null;
        const key =
          root !== null
            ? midiToNoteName(Math.round(root))
            : b.duration >= 1.6
              ? (detectKeyFromBuffer(b)?.label ?? '')
              : '';
        const bpm = detectBpmFromBuffer(b);
        const bands = Object.values(spectrum(b.getChannelData(0), b.sampleRate, 8).bands);
        cache.push({ file: f, hash, duration: b.duration, key, bpm, bands });
        seen.add(hash);
        if (i % 4 === 0) show([...cache]);
      } catch {
        skip++;
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (task.current !== id) return;
    show([...cache]);
    wait(false);
    status(
      'Звуков ' + cache.length + ' · повторов ' + same + ' · пропущено ' + (skip + all.length - files.length),
    );
  }
  async function listen(get: () => Promise<AudioBuffer>) {
    stop();
    const n = preview.current;
    try {
      const b = await get();
      if (n === preview.current)
        await engine().previewAudio(b, undefined, { offset: 0, duration: Math.min(b.duration, 10) });
    } catch {
      status('Не получилось воспроизвести. Проверь файл.');
    }
  }
  async function add(entry: Entry) {
    setLoading(true);
    stop();
    try {
      const [a] = await importFiles([entry.file]);
      if (a) {
        pick(a.id);
        status('В проект добавлен ' + a.name);
      } else status('Не удалось импортировать. Проверь доступ к папке.');
    } catch {
      status('Не удалось добавить файл');
    } finally {
      setLoading(false);
    }
  }
  async function commit() {
    stop();
    setLoading(true);
    try {
      const result = (await execute(
        {
          client: 'Local',
          id: 'sample-' + Date.now(),
          mode: 'auto',
          name: 'sampler',
          args: { ...o, pads, assetId: selected, revision: revision() },
        },
        new AbortController().signal,
      )) as { result: { assetId: string }[] };
      status('Добавлено в проект · ' + result.result.length + (pads ? ' и на пэды' : '') + '. Отмена — Ctrl+Z.');
    } catch (e) {
      status((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  const matches = pool.filter((x) =>
    query
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .every((word) => (x.file.name + ' ' + x.key + ' ' + (x.bpm ?? '')).toLowerCase().includes(word)),
  );
  if (similar) matches.sort((a, b) => distance(a, similar) - distance(b, similar));
  const slider = (
    key: 'position' | 'spread' | 'grainMs' | 'pitch' | 'ratio' | 'count' | 'seconds',
    title: string,
    min: number,
    max: number,
    step: number,
  ) => (
    <label className="grid gap-1">
      {title} · {o[key]}
      <input
        className="bc-range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={o[key]}
        onChange={(e) => settings({ ...o, [key]: +e.target.value })}
      />
    </label>
  );
  const source = assets.find((a) => a.id === selected);
  return (
    <div className="space-y-3">
      <div className="flex gap-2 items-center">
        <input
          hidden
          type="file"
          multiple
          ref={folder}
          onChange={(e) => {
            if (e.target.files?.length) void scan(e.target.files);
            e.target.value = '';
          }}
        />
        <button className="main gap-2" onClick={() => folder.current?.click()} disabled={busy || loading}>
          <FolderOpen size={15} />
          Моя папка
        </button>
        <input
          className="min-w-0 flex-1"
          placeholder="Название, нота или BPM"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
        {busy ? (
          <button
            onClick={() => {
              task.current++;
              wait(false);
              show([...cache]);
              status('Поиск остановлен');
            }}
          >
            Прервать
          </button>
        ) : (
          <button aria-label="Остановить звук" onClick={stop}>
            <Square size={14} />
          </button>
        )}
      </div>
      <p>
        Локальный поиск до 500 файлов по 24 МБ и 90 с. Темп и тональность приблизительные. В проект попадут только
        выбранные звуки.
      </p>
      {similar && <button onClick={() => like(undefined)}>Похожие на {similar.file.name} · сбросить ×</button>}
      {!!pool.length && (
        <div className="max-h-44 overflow-auto rounded-lg bg-bg p-2 space-y-1">
          {matches.length === 0 && <p>Совпадений нет</p>}
          {matches.slice(0, 500).map((e) => (
            <div key={e.hash} className="flex gap-2 items-center">
              <button aria-label={'Слушать ' + e.file.name} onClick={() => void listen(() => read(e.file))}>
                <Play size={13} />
              </button>
              <span className="truncate flex-1" title={e.file.webkitRelativePath}>
                {e.file.name}
              </span>
              <span className="text-xs text-mute">
                {e.duration.toFixed(2)} с · {e.key} {e.bpm ? e.bpm + ' BPM' : ''}
              </span>
              <button onClick={() => like(e)}>Похожие</button>
              <button disabled={loading} onClick={() => void add(e)} aria-label={'Добавить ' + e.file.name}>
                <Plus size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      <p role="status">{info}</p>
      <hr className="border-line" />
      <h2>Сэмплер</h2>
      <div className="flex gap-2">
        <select
          aria-label="Звук проекта"
          className="min-w-0 flex-1"
          value={selected}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">Выбери звук из проекта до 30 с</option>
          {assets
            .filter((a) => a.durationSeconds <= 30)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
        </select>
        <select
          aria-label="Обработка"
          value={o.action}
          onChange={(e) => settings({ ...o, action: e.target.value as LabOptions['action'] })}
        >
          <option value="slice">Нарезка</option>
          <option value="grains">Гранулярный синтез</option>
          <option value="stretch">Длина и высота</option>
          <option value="reverse">Задом наперёд</option>
        </select>
      </div>
      <div className="grid grid-cols-2 gap-3 text-xs">
        {o.action === 'slice' && (
          <>
            {slider('count', o.grid ? 'Частей' : 'Не больше частей', 2, 16, 1)}
            <label>
              <input
                type="checkbox"
                checked={o.grid}
                onChange={(e) => settings({ ...o, grid: e.target.checked })}
              />{' '}
              Ровная сетка вместо поиска ударов
            </label>
          </>
        )}
        {o.action === 'grains' && (
          <>
            {slider('position', 'Позиция', 0, 1, 0.01)}
            {slider('spread', 'Разброс', 0, 1, 0.01)}
            {slider('grainMs', 'Зерно, мс', 12, 400, 1)}
            {slider('seconds', 'Длина, с', 0.2, 12, 0.1)}
          </>
        )}
        {o.action === 'stretch' && slider('ratio', 'Множитель длины', 0.25, 4, 0.05)}
        {['stretch', 'grains'].includes(o.action) && slider('pitch', 'Полутоны', -12, 12, 1)}
      </div>
      <div className="flex items-center gap-3">
        <button
          disabled={!source || loading}
          onClick={() =>
            void listen(async () => {
              const b = engine().getBuffer(selected);
              if (!b) throw Error();
              return (await transformSound(b, o))[0];
            })
          }
        >
          {o.action === 'slice' ? 'Слушать первую часть' : 'Послушать'}
        </button>
        <label className="flex-1">
          <input type="checkbox" checked={pads} onChange={(e) => send(e.target.checked)} /> На свободные пэды
        </label>
        <button className="main" disabled={!source || loading} onClick={() => void commit()}>
          Создать копии
        </button>
      </div>
    </div>
  );
}
