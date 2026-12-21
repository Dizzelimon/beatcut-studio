import { t as translate } from './language';
import { useEffect, useRef, useState } from 'react';
import { AudioEngine } from '@audio/AudioEngine';
import { matching, scanSamples, type Sample } from '../core/sampleFolder';
import type { MobileSession } from '../core/session';
import type { Operation } from './TimelineEditor';

export function SampleFolder({ session, run, disabled, added }: {
  session: MobileSession; run: Operation; disabled: boolean; added: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const scan = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');
  const [files, setFiles] = useState<Sample[]>([]);
  const [query, filter] = useState('');
  const [type, select] = useState('');
  const [reference, like] = useState<Sample>();
  useEffect(() => {
    if (!window.BeatCutAndroid) input.current?.setAttribute('webkitdirectory', '');
    return () => { scan.current?.abort(); };
  }, []);
  const hits = matching(files, query, type, reference);
  return <details className="panel">
    <summary>{translate('Папка сэмплов')}</summary>
    <p className="muted">{translate('Локальный анализ до 100 файлов в 32 папках, всего до 96 МБ. Один файл до 12 МБ и 90 с. В проект попадут только выбранные звуки.')}</p>
    <input hidden multiple type="file" ref={input} accept={window.BeatCutAndroid ? "application/x-beatcut-folder" : undefined} onChange={async event => {
      const list = Array.from(event.target.files ?? []);
      event.target.value = '';
      if (!list.length) return;
      const controller = new AbortController();
      scan.current = controller;
      setBusy(true);
      like(undefined);
      select('');
      filter('');
      try { setFiles(await scanSamples(list, controller.signal, setInfo)); }
      catch { setInfo('Анализ остановлен.'); }
      finally { setBusy(false); }
    }} />
    <button className="secondary" disabled={disabled || busy} onClick={() => input.current?.click()}>{translate('Выбрать папку')}</button>
    {busy && <button className="secondary" onClick={() => scan.current?.abort()}>{translate('Остановить анализ')}</button>}
    <p className="muted" role="status">{info}</p>
    {files.length > 0 && <fieldset disabled={disabled || busy}>
      <label>{translate('Имя, BPM или нота')}<input value={query} onChange={e => filter(e.target.value)} /></label>
      <label>{translate('Тип по длине')}<select value={type} onChange={e => select(e.target.value)}>
        <option value="">{translate("Все")}</option><option>{translate("Удар")}</option><option>{translate("Фраза")}</option><option>{translate("Запись")}</option>
      </select></label>
      {reference && <button className="secondary" onClick={() => like(undefined)}>{translate('Сбросить сходство')} · {reference.file.name}</button>}
      {hits.map(s => <div key={s.hash}>
        <strong style={{ overflowWrap: 'anywhere' }}>{s.file.name}</strong>
        <p className="muted">{s.type} · {s.duration.toFixed(2)} {translate("с ·")} {s.key} {s.bpm ? Math.round(s.bpm) + ' BPM' : ''}</p>
        <div className="toolbar">
          <button className="secondary" onClick={() => void run(async () => {
            const id = 'folder-' + s.hash;
            if (session.getSnapshot().previewId === id) return session.stop();
            await session.preview(id, await AudioEngine.instance.decode(new Uint8Array(await s.file.arrayBuffer())));
          })}>{translate('Слушать')}</button>
          <button className="secondary" onClick={() => { like(s); filter(''); select(''); }}>{translate('Похожие')}</button>
          <button className="secondary" onClick={() => void run(async () => {
            await session.importSound(s.file);
            added();
            return 'Копия добавлена в звуки проекта.';
          })}>{translate('В библиотеку')}</button>
        </div>
      </div>)}
    </fieldset>}
  </details>;
}
