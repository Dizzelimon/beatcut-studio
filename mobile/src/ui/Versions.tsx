import { t as translate } from './language';
import { useEffect, useState } from 'react';
import { changeVersions, listVersions, type VersionInfo } from '../core/storage';
import type { MobileSession, SessionSnapshot } from '../core/session';
import type { Operation } from './TimelineEditor';

export function Versions({ session, state, run, disabled }: {
  session: MobileSession; state: SessionSnapshot; run: Operation; disabled: boolean;
}) {
  const pid = state.project.id;
  const [name, setName] = useState('');
  const [items, setItems] = useState<VersionInfo[]>([]);
  const [chosen, select] = useState('');
  const [ids, chooseTracks] = useState<string[]>([]);
  const [base, setBase] = useState(state.revision);
  const [failure, setFailure] = useState('');
  const [refresh, reload] = useState(0);
  useEffect(() => {
    let alive = true;
    listVersions(pid).then(list => {
      if (alive) { setItems(list); setFailure(''); }
    }).catch(() => { if (alive) setFailure('Хранилище версий недоступно.'); });
    return () => { alive = false; };
  }, [pid, refresh]);
  const version = items.find(v => v.id === chosen);
  const pick = (id: string) => { select(id); chooseTracks([]); setBase(session.getSnapshot().revision); };
  const stale = state.revision !== base;
  const action = (mode: 'current' | 'compare' | 'apply') => run(async () => {
    await session.useVersion(chosen, base, mode, ids.length ? ids : undefined);
    if (mode === 'apply') {
      pick('');
      reload(n => n + 1);
      return 'Версия применена. Одна отмена вернёт прежний проект.';
    }
  });
  return <details>
    <summary>{translate('Версии проекта')}</summary>
    <fieldset disabled={disabled}>
      <p className="muted">{translate('До 5 именованных версий и один снимок перед применением · до 288 МБ на проект.')}</p>
      {failure && <p role="alert">{failure}</p>}
      <label>{translate('Название версии')}<input value={name} maxLength={60} onChange={e => setName(e.target.value)} /></label>
      <button className="secondary" disabled={!name.trim()} onClick={() => void run(async () => {
        await session.saveVersion(name.trim());
        setName('');
        reload(n => n + 1);
        return 'Версия сохранена на устройстве.';
      })}>{translate('Сохранить версию')}</button>
      <label>{translate('Версия для сравнения')}<select value={chosen} onChange={e => pick(e.target.value)}>
        <option value="">{translate('Выбери вариант')}</option>
        {items.map(item => <option key={item.id} value={item.id}>{item.name} · {new Date(item.saved).toLocaleString()}</option>)}
      </select></label>
      {version && <>
        <p className="muted">{translate('Без отметок применяется весь проект. Отметь дорожки для частичного переноса.')}</p>
        {version.tracks.map(track => <label key={track.id} className="check-line">
          <input type="checkbox" checked={ids.includes(track.id)} onChange={e =>
            chooseTracks(e.target.checked ? [...ids, track.id] : ids.filter(id => id !== track.id))} />{track.name}</label>)}
        {stale && <button className="secondary" onClick={() => setBase(state.revision)}>{translate('Проект изменился · пересчитать')}</button>}
        <p className="muted">{state.loop.enabled ? translate('Текущая петля до 30 с') : translate('Первые 4 доли')}</p>
        <div className="toolbar">
          <button className="secondary" disabled={stale} onClick={() => void action('current')}>{translate('A · проект')}</button>
          <button className="secondary" disabled={stale} onClick={() => void action('compare')}>{translate('B · версия')}</button>
          <button className="primary" disabled={stale} onClick={() => void action('apply')}>{ids.length ? translate('Применить дорожки') : translate('Применить версию')}</button>
          <button className="danger" onClick={() => {
            if (window.confirm('Удалить версию «' + version.name + '»?')) void run(async () => {
              await changeVersions(pid, { remove: chosen }); pick(''); reload(n => n + 1);
            });
          }}>{translate('Удалить версию')}</button>
        </div>
      </>}
    </fieldset>
  </details>;
}
