import { t as translate } from './language';
import { useState } from 'react';
import { extractCycle, transformSound } from '@audio/SampleLab';
import { AudioEngine } from '@audio/AudioEngine';
import type { InstrumentPatch, Modulation } from '@shared/types/instrument';
import type { MobileSession } from '../core/session';
import { NumberField, Slider, type Operation } from './TimelineEditor';

export function SampleEditor({ patch, update, session, run }: {
  patch: InstrumentPatch; update: (patch: Partial<InstrumentPatch>) => void; session: MobileSession; run: Operation;
}) {
  const [count, setCount] = useState(4);
  const [grid, setGrid] = useState(true);
  const [grain, setGrain] = useState(80);
  const [position, setPosition] = useState(.25);
  const zones = patch.zones ?? [];
  const mods = patch.modulations ?? [];
  const id = patch.sampleAssetId;
  const { project } = session.getSnapshot();
  const process = (action: 'slice' | 'grains' | 'wave', pads = false) => void run(async () => {
    const buffer = id && AudioEngine.instance.getBuffer(id);
    if (!buffer || buffer.length < 2) throw Error('Выбери доступный сэмпл.');
    if (action === 'wave') {
      const [first, second] = patch.oscillators;
      update({ wavetable: extractCycle(buffer, position, patch.sampleRootMidi),
        oscillators: [{ ...first, wave: 'sine', level: .85 }, second], sampleLevel: 0 });
      return 'Волна загружена в первый осциллятор. Громкость исходного слоя можно вернуть ползунком.';
    }
    const parts = await transformSound(buffer, { action, count, position, grid, grainMs: grain });
    if (project !== session.getSnapshot().project) throw Error('Проект изменился. Повтори обработку.');
    session.addSampleCopies(action === 'slice' ? 'Фрагмент' : 'Гранулы', parts, pads);
    return `Копий в библиотеке: ${parts.length}.`;
  });
  return <>
    {id && <details>
      <summary>{translate('Своя волна, гранулы и нарезка')}</summary>
      <Slider label={translate("Позиция в сэмпле")} value={position} onValue={setPosition} />
      <Slider label={translate("Зерно · мс")} min={15} max={200} step={1} value={grain} onValue={setGrain} />
      <div className="toolbar">
        <button type="button" onClick={() => process('wave')}>{translate('Извлечь волну')}</button>
        <button type="button" onClick={() => process('grains')}>{translate('Гранулы в библиотеку')}</button>
      </div>
      <NumberField label={translate("Фрагменты")} value={count} min={2} max={16} step={1} onValue={v => setCount(Math.round(v))} />
      <label className="check-line"><input type="checkbox" checked={grid} onChange={e => setGrid(e.target.checked)} />{translate('Ровная сетка')}</label>
      <div className="toolbar">
        <button onClick={() => process('slice')}>{translate('Нарезать в копии')}</button>
        <button onClick={() => process('slice', true)}>{translate('На свободные пэды')}</button>
      </div>
    </details>}
    {patch.wavetable && <button onClick={() => update({ wavetable: undefined, sampleLevel: 1 })}>{translate('Убрать свою волну')}</button>}
    <details>
      <summary>{translate('Слои по силе нажатия')} · {zones.length}</summary>
      <p className="muted">{translate("Звучит первый подходящий слой. Вне диапазона играет основной тембр.")}</p>
      {zones.map((zone, i) => {
        const edit = (changes: Partial<typeof zone>) => update({ zones: zones.map((z, j) => j === i ? { ...z, ...changes } : z) });
        return <fieldset key={i}>
          <label>{translate('Сэмпл')}<select value={zone.assetId} onChange={e => edit({ assetId: e.target.value, root: session.tuneSample(e.target.value) ?? 60 })}>
            {project.assets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select></label>
          <NumberField label={translate("Основная нота")} min={0} max={127} step={1} value={zone.root} onValue={root => edit({ root })} />
          <div className="fields">
            <NumberField label={translate("От MIDI")} min={0} max={zone.high} step={1} value={zone.low} onValue={low => edit({ low })} />
            <NumberField label={translate("До MIDI")} min={zone.low} max={127} step={1} value={zone.high} onValue={high => edit({ high })} />
            <NumberField label={translate("Сила от")} min={0} max={zone.maxVelocity} step={.01} value={zone.minVelocity} onValue={minVelocity => edit({ minVelocity })} />
            <NumberField label={translate("Сила до")} min={zone.minVelocity} max={1} step={.01} value={zone.maxVelocity} onValue={maxVelocity => edit({ maxVelocity })} />
          </div>
          <button onClick={() => update({ zones: zones.filter((_, j) => i !== j) })}>{translate('Удалить слой')}</button>
        </fieldset>;
      })}
      <button disabled={!id || zones.length >= 16} onClick={() => id && update({ zones: [...zones, {
        assetId: id, root: Math.min(127, Math.max(0, patch.sampleRootMidi)), low: 0, high: 127, minVelocity: 0, maxVelocity: .6,
      }] })}>{translate('Добавить выбранный сэмпл')}</button>
    </details>
    <details>
      <summary>{translate('Модуляция LFO')} · {mods.length}</summary>
      {mods.map((mod, i) => {
        const edit = (changes: Partial<Modulation>) => update({ modulations: mods.map((m, j) => j === i ? { ...m, ...changes } : m) });
        return <fieldset key={i}>
          <label>{translate('Цель')}<select value={mod.target} onChange={e => edit({ target: e.target.value as Modulation['target'] })}>
            <option value="filter">{translate("Фильтр")}</option><option value="pitch">{translate("Тон")}</option><option value="volume">{translate("Громкость")}</option>
          </select></label>
          <NumberField label={translate("Частота · Гц")} min={.05} max={16} value={mod.rate} onValue={rate => edit({ rate })} />
          <Slider label={translate("Глубина")} value={mod.depth} onValue={depth => edit({ depth })} />
          <button onClick={() => update({ modulations: mods.filter((_, j) => i !== j) })}>{translate('Убрать LFO')}</button>
        </fieldset>;
      })}
      <button disabled={mods.length >= 3} onClick={() => update({ modulations: [...mods, { target: 'filter', rate: 3, depth: .3 }] })}>{translate('Добавить LFO')}</button>
    </details>
  </>;
}
