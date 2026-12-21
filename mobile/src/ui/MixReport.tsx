import { t as translate } from './language';
import { useState } from 'react';
import { measure } from '../../../src/audio/dsp/MixAnalysis';
import { renderProjectToBuffer } from '@audio/WavExporter';
import type { MobileSession } from '../core/session';
import type { Operation } from './TimelineEditor';

const labels = ['Саб', 'Бас', 'Середина', 'Присутствие', 'Верх'];

export function MixReport({ session, run, disabled }: { session: MobileSession; run: Operation; disabled: boolean }) {
  const [report, show] = useState<{ data: ReturnType<typeof measure>; revision: number; time: string }>();
  const { project, loop, revision } = session.getSnapshot();
  const startBeat = loop.enabled ? loop.startBeat : 0;
  const endBeat = loop.enabled ? loop.endBeat : Math.max(0, ...project.tracks.map(t =>
    t.clips.reduce((end, c) => Math.max(end, c.startBeat + c.durationBeats), 0)));
  const time = [startBeat, endBeat].map(b => (b * 60 / project.bpm).toFixed(2)).join(' – ');
  const data = report?.revision === revision && report.time === time ? report.data : undefined;
  return <details>
    <summary>{translate('Спектр и стерео')}</summary>
    <p className="muted">{translate("До 30 с ·")} {time} {translate('с')} {translate("· без нормализации")}</p>
    <button className="secondary" disabled={disabled} onClick={() => void run(async () => {
      if ((endBeat - startBeat) * 60 / project.bpm > 30) throw Error('Выбери петлю длиной до 30 секунд.');
      const buffer = await renderProjectToBuffer(project, { range: { startBeat, endBeat }, normalize: 'off', tailSeconds: 0 });
      show({ data: measure(buffer), revision, time });
    })}>{translate('Измерить микс')}</button>
    {data && <>
      <p>{data.lufs} LUFS · RMS {data.rmsDb} {translate("дБ · корреляция")} {data.correlation}</p>
      {Object.values(data.bands).map((power, i) => <label key={i}>{translate(labels[i])} · {Math.round(100 * power)}%
        <meter style={{ width: '100%' }} min={0} max={1} value={power} /></label>)}
      <p className="muted">{data.warnings.join(' · ')}</p>
    </>}
  </details>;
}
