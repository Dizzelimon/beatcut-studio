import { t as translate } from './language';
import { useEffect, useRef, useState } from 'react';
import { exportStems } from '../core/stemExport';
import type { MobileSession } from '../core/session';
import type { Operation } from './TimelineEditor';

export function StemExport({ session, run, disabled }: {session: MobileSession; run: Operation; disabled: boolean}) {
  const [progress, setProgress] = useState('');
  const cancel = useRef(false);
  useEffect(() => () => { cancel.current = true; }, []);
  const start = (mode: 'tracks' | 'groups') => run(async () => {
    const { project, loop } = session.getSnapshot();
    cancel.current = false;
    try {
      return await exportStems(project, mode, loop, () => {
        if (cancel.current) throw Error('Экспорт отменён.');
        if (session.getSnapshot().project !== project) throw Error('Проект изменился. Повтори экспорт.');
      }, setProgress);
    } finally { setProgress(''); }
  });
  return <>
    <p className="muted">{translate("WAV stems · 44,1 кГц ·")} {session.getSnapshot().loop.enabled ? translate('только петля, без хвоста') : translate('весь проект + хвост 1,5 с')}</p>
    <div className="toolbar">
      <button className="secondary" disabled={disabled} onClick={() => void start('tracks')}>{translate('Дорожки ZIP')}</button>
      <button className="secondary" disabled={disabled} onClick={() => void start('groups')}>{translate('Группы ZIP')}</button>
      {progress && <button className="danger" onClick={() => { cancel.current = true; }}>{translate("Отмена ·")} {progress}</button>}
    </div>
  </>;
}
