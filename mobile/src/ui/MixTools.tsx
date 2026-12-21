import { t as translate } from './language';
import { useState } from 'react';
import { renderProjectToBuffer } from '@audio/WavExporter';
import type { AutomationParam, Track } from '@shared/types/project';
import { matchLevels } from '../core/mix';
import type { MobileSession } from '../core/session';
import type { Operation } from './TimelineEditor';

const params = { volume: 'Громкость', pan: 'Панорама', filterCutoff: 'Фильтр', reverbSend: 'Посыл Reverb' };

export function MixTools({ track, session, run }: {track: Track; session: MobileSession; run: Operation}) {
  const [param, setParam] = useState<AutomationParam>('volume');
  const [value, setValue] = useState(.5);
  const [levels, setLevels] = useState('');
  const lanes = track.automation ?? [];
  const lane = lanes.find(l => l.param === param);
  const points = lane?.points ?? [];
  function edit(remove?: number) {
    const beat = remove ?? Math.round(session.getPosition() * 1000) / 1000;
    const next = points.filter(p => p.beat !== beat);
    if (remove === undefined) next.push({ beat, value });
    const automation = lanes.filter(l => l.param !== param);
    if (next.length) automation.push({ param, enabled: true, points: next.sort((a, b) => a.beat - b.beat) });
    session.updateTrack(track.id, { automation });
  }
  async function compare(index: number) {
    const { project, loop } = session.getSnapshot();
    const id = 'mix-' + track.id + index;
    if (session.getSnapshot().previewId === id) return session.stop();
    const startBeat = loop.enabled ? loop.startBeat : session.getPosition();
    const endBeat = Math.min(loop.enabled ? loop.endBeat : Infinity, startBeat + project.bpm * 8 / 60);
    const render = (dry: boolean) => renderProjectToBuffer({ ...project, tracks: project.tracks.map(t =>
      t.id !== track.id ? { ...t, solo: false } : { ...t, solo: true, muted: false, ...(dry ? {
        effects: [], eq: undefined, compressor: undefined, routing: undefined, automation: undefined,
      } : {}) }) }, { range: { startBeat, endBeat }, normalize: 'off', tailSeconds: 0 });
    const takes = matchLevels(await render(true), await render(false));
    if (session.getSnapshot().project !== project) throw Error('Проект изменился. Повтори сравнение.');
    setLevels(takes.map(({ db }, i) => (i ? 'B ' : 'A ') + db.join(' / ')).join(' · '));
    await session.preview(id, takes[index].buffer);
  }
  return <details>
    <summary>{translate('Автоматизация и A/B')}</summary>
    <fieldset disabled={track.locked}>
      <label>{translate('Параметр')}<select value={param} onChange={e => { setParam(e.target.value as AutomationParam); setValue(.5); }}>
        {Object.entries(params).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>{translate("Значение ·")} {value}<input type="range" min={param === 'pan' ? -1 : 0} max={param === 'volume' ? 1.5 : 1}
        step=".01" value={value} onChange={e => setValue(+e.target.value)} /></label>
      <button className="secondary" disabled={points.length >= 8192} onClick={() => edit()}>{translate('Точка у курсора')}</button>
      {lane && <button className="secondary" aria-pressed={lane.enabled} onClick={() =>
        session.updateTrack(track.id, { automation: lanes.map(l => l === lane ? { ...l, enabled: !l.enabled } : l) })}>{translate('Включить кривую')}</button>}
      {points.length > 0 && <label>{translate('Удалить точку')}<select value="" onChange={e => edit(+e.target.value)}>
        <option value="">{translate('Выбери долю')}</option>{points.map(p => <option key={p.beat} value={p.beat}>{p.beat} · {p.value}</option>)}
      </select></label>}
    </fieldset>
    <p className="muted">{translate('До 8 с от курсора или начала петли · выравнивание по RMS')}</p>
    <div className="toolbar">{[translate('A · без обработки'), translate('B · с обработкой')].map((title, i) =>
      <button key={i} className="secondary" aria-pressed={session.getSnapshot().previewId === 'mix-' + track.id + i}
        onClick={() => void run(() => compare(i))}>{title}</button>)}</div>
    {levels && <p className="muted">{translate("Исходный RMS L/R, дБFS ·")} {levels}</p>}
  </details>;
}
