import { useState } from 'react';
import {
  type InstrumentPatch,
  type SampleZone,
  type Modulation,
  isInstrumentSequence,
} from '@shared/types/instrument';
import type { MediaAsset } from '@shared/types/project';
import { AudioEngine } from '@audio/AudioEngine';
import { detectSampleRoot } from '@audio/SamplePitch';
import { extractCycle } from '@audio/SampleLab';
import { midiToNoteName } from '@audio/dsp/MusicTheory';
import { toast } from '@store/useUIStore';

const storage = 'beatcut.instrument.personal.v1';
type Preset = { name: string; patch: InstrumentPatch };
function readPresets(): Preset[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(storage) ?? '[]');
    return Array.isArray(data)
      ? data
          .filter(
            (v) =>
              v &&
              typeof v.name === 'string' &&
              isInstrumentSequence({ name: v.name, patch: v.patch, notes: [], bars: 1 }),
          )
          .slice(0, 40)
      : [];
  } catch {
    return [];
  }
}
const input = 'min-w-0 w-full bg-bg border border-line rounded-lg px-2 py-1 text-[11px] text-ink';
const button = 'bg-panel2 hover:bg-line rounded-lg py-1.5 px-2 text-[11px] disabled:opacity-50';
export function InstrumentLab({
  patch: p,
  assets,
  change,
  keys,
}: {
  patch: InstrumentPatch;
  assets: MediaAsset[];
  change: (fields: Partial<InstrumentPatch>) => void;
  keys: () => void;
}) {
  const [id, choose] = useState(''),
    [position, seek] = useState(0.15),
    [name, title] = useState(''),
    [saved, refresh] = useState(readPresets);
  const zones = p.zones ?? [],
    routes = p.modulations ?? [];
  const current = assets.find((a) => a.id === (id || p.sampleAssetId));
  function store(v: Preset[]) {
    try {
      localStorage.setItem(storage, JSON.stringify(v));
      refresh(v);
    } catch {
      toast.error('Места для пресетов недостаточно');
    }
  }
  function apply(entry: Preset) {
    const patch = entry.patch;
    if (
      [patch.sampleAssetId, ...(patch.zones ?? []).map((z) => z.assetId)].some(
        (id) => id && !assets.some((a) => a.id === id),
      )
    )
      return toast.error('Этот пресет использует сэмплы из другого проекта');
    change({ quad: undefined, wavetable: undefined, zones: undefined, modulations: undefined, ...structuredClone(patch) });
  }
  function source() {
    const b = current && AudioEngine.instance.getBuffer(current.id);
    if (!b) toast.error('Выбери доступный звук из проекта');
    return b;
  }
  function wave() {
    const b = source();
    if (!b) return;
    try {
      change({
        wavetable: extractCycle(b, position),
        ...(p.quad?{quad:{...p.quad,osc1Wave:'table'}}:{}),
        sampleAssetId: null,
        zones: undefined,
        oscillators: [
          { wave: 'sine', level: 0.75, octave: 0, detune: 0 },
          { ...p.oscillators[1], wave: 'off' },
        ],
      });
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  function setZones(zones: SampleZone[]) {
    change({
      zones,
      wavetable: undefined,
      sampleLevel: 1,
      sampleAssetId: null,
      oscillators: zones.length
        ? [
            { ...p.oscillators[0], wave: 'off' },
            { ...p.oscillators[1], wave: 'off' },
          ]
        : [{ ...p.oscillators[0], wave: 'sine', level: 0.7 }, p.oscillators[1]],
    });
  }
  function add(kit: boolean) {
    const b = source();
    if (!b || !current) return;
    if (kit) {
      const first = assets.indexOf(current);
      const selected = assets
        .slice(first, first + 16)
        .filter((a, i) => a.durationSeconds <= 30 && assets.indexOf(a) === first + i);
      setZones(
        selected.map((a, i) => ({
          assetId: a.id,
          root: 60 + i,
          low: 60 + i,
          high: 60 + i,
          minVelocity: 0,
          maxVelocity: 1,
        })),
      );
      keys();
      return;
    }
    const root = Math.max(0, Math.min(127, Math.round(detectSampleRoot(b) ?? 60)));
    const all = [...zones, { assetId: current.id, root, minVelocity: 0, maxVelocity: 1, low: 0, high: 127 }];
    setZones(all.map((z, i) => ({ ...z, minVelocity: i / all.length, maxVelocity: (i + 1) / all.length })));
  }
  function update(i: number, field: Partial<SampleZone>) {
    const next = { ...zones[i], ...field };
    if (next.minVelocity > next.maxVelocity || next.low > next.high) return;
    change({ zones: zones.map((z, j) => (i === j ? next : z)) });
  }
  function mod(i: number, patch: Partial<Modulation>) {
    change({ modulations: routes.map((r, j) => (i === j ? { ...r, ...patch } : r)) });
  }
  return (
    <details className="text-xs space-y-2 bg-bg/50 border border-line rounded-xl p-2">
      <summary className="cursor-pointer text-accent font-bold">Свои тембры и слои</summary>
      <p className="text-mute">Выбери фрагмент для новой волны или назначь сэмплы на клавиши.</p>
      <select
        aria-label="Источник тембра"
        className={input}
        value={current?.id ?? ''}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="">Звук проекта до 30 с</option>
        {assets
          .filter((a) => a.durationSeconds <= 30)
          .map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
      </select>
      {p.wavetable && (
        <svg viewBox="0 0 160 42" className="w-full bg-bg rounded-lg">
          <polyline
            fill="none"
            stroke="#9984ff"
            strokeWidth="1.5"
            points={p.wavetable
              .map((x, i) => [(i * 160) / (p.wavetable!.length - 1), 21 - x * 19].join(','))
              .join(' ')}
          />
        </svg>
      )}
      <label className="grid gap-1">
        Фрагмент · {Math.round(position * 100)}%
        <input
          className="bc-range"
          type="range"
          min="0"
          max="1"
          step=".001"
          value={position}
          onChange={(e) => seek(+e.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-1">
        <button className={button} disabled={!current} onClick={wave}>
          Взять волну
        </button>
        {p.wavetable && (
          <button className={button} onClick={() => change({ wavetable: undefined })}>
            Сбросить волну
          </button>
        )}
        <button className={button} disabled={!current || zones.length >= 16} onClick={() => add(false)}>
          + Слой по силе нажатия
        </button>
        <button className={button} disabled={!current} onClick={() => add(true)}>
          От C4 · до 16 звуков подряд
        </button>
      </div>
      <p className="text-mute text-[10px]">
        Раскладка от C4 берёт выбранный звук и следующие по списку. Новый слой делит силу нажатия поровну.
      </p>
      {zones.map((z, i) => (
        <div key={i} className="space-y-1">
          <div className="flex items-center gap-1">
            <span className="truncate flex-1">
              {assets.find((a) => a.id === z.assetId)?.name || 'Звук недоступен'} · {midiToNoteName(z.root)}
            </span>
            <button
              aria-label="Удалить слой"
              className={button}
              onClick={() => setZones(zones.filter((_, j) => j !== i))}
            >
              ×
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(['root', 'low', 'high'] as const).map((field, j) => (
              <label key={field}>
                {['Нота', 'От', 'До'][j]}
                <select
                  className={input}
                  value={Math.round(z[field])}
                  onChange={(e) => update(i, { [field]: +e.target.value })}
                >
                  {Array.from({ length: 128 }, (_, n) => (
                    <option key={n} value={n}>
                      {midiToNoteName(n)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {(['minVelocity', 'maxVelocity'] as const).map((field, j) => (
            <label className="flex gap-2 text-[10px]" key={field}>
              Сила {j ? 'до' : 'от'} {Math.round(z[field] * 100)}%
              <input
                className="bc-range flex-1 min-w-0"
                type="range"
                min="0"
                max="1"
                step=".01"
                value={z[field]}
                onChange={(e) => update(i, { [field]: +e.target.value })}
              />
            </label>
          ))}
        </div>
      ))}
      <hr className="border-line" />
      {!p.quad && <>{routes.map((route, i) => (
        <div className="space-y-1" key={i}>
          <div className="flex gap-1">
            <select
              className={input}
              value={route.target}
              onChange={(e) => mod(i, { target: e.target.value as Modulation['target'] })}
            >
              <option value="pitch">Вибрато</option>
              <option value="volume">Тремоло</option>
              <option value="filter">Фильтр</option>
            </select>
            <button
              className={button}
              aria-label="Удалить LFO"
              onClick={() => change({ modulations: routes.filter((_, j) => j !== i) })}
            >
              ×
            </button>
          </div>
          <label className="flex gap-2">
            {route.rate} Гц
            <input
              className="bc-range flex-1 min-w-0"
              type="range"
              min=".05"
              max="16"
              step=".05"
              value={route.rate}
              onChange={(e) => mod(i, { rate: +e.target.value })}
            />
          </label>
          <label className="flex gap-2">
            Глубина {Math.round(route.depth * 100)}%
            <input
              className="bc-range flex-1 min-w-0"
              type="range"
              min="0"
              max="1"
              step=".01"
              value={route.depth}
              onChange={(e) => mod(i, { depth: +e.target.value })}
            />
          </label>
        </div>
      ))}
      <button
        className={button}
        disabled={routes.length >= 3}
        onClick={() => change({ modulations: [...routes, { target: 'pitch', rate: 4, depth: 0.12 }] })}
      >
        + Модуляция LFO
      </button></>}
      <hr className="border-line" />
      <div className="flex gap-1">
        <input
          className={input}
          maxLength={40}
          placeholder="Мой тембр"
          value={name}
          onChange={(e) => title(e.target.value)}
        />
        <button
          className={button}
          disabled={!name.trim() || saved.length >= 40 || saved.some((v) => v.name === name.trim())}
          onClick={() => {
            store([{ name: name.trim(), patch: structuredClone(p) }, ...saved]);
            title('');
          }}
        >
          Сохранить
        </button>
      </div>
      {saved.map((entry) => (
        <div key={entry.name} className="flex gap-1">
          <button className={button + ' truncate flex-1'} onClick={() => apply(entry)}>
            {entry.name}
          </button>
          <button
            className={button}
            aria-label="Удалить пресет"
            onClick={() => store(saved.filter((e) => e !== entry))}
          >
            ×
          </button>
        </div>
      ))}
      <p className="text-[10px] text-mute">
        Пресеты хранятся на этом ПК. Для слоёв нужны исходные сэмплы проекта.
      </p>
    </details>
  );
}
