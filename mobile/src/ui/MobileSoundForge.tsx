import { t } from './language';
import { PRO_BANK_LIBRARY } from '@pro/soundBanks';
import { useState } from 'react';
import { Dices, Download, Grid3X3, Play, Plus, Sparkles } from 'lucide-react';
import {
  mutateSoundForgeParams,
  renderSoundForgeBuffer,
  isTransitionKind,
  SOUND_FORGE_DEFAULTS,
  SOUND_FORGE_LABELS,
  SOUND_FORGE_LIBRARY,
  type SoundForgeKind,
  type SoundForgeParams,
} from '@audio/dsp/SoundForgeEngine';
import { encodeWav16 } from '@audio/WavExporter';
import type { MobileSession } from '../core/session';
import { safeName } from '../core/projectArchive';
import { saveFile } from '../core/storage';
import { Slider, type Operation } from './TimelineEditor';

const KINDS = Object.keys(SOUND_FORGE_LABELS) as SoundForgeKind[];
const LIBRARY = [...SOUND_FORGE_LIBRARY, ...PRO_BANK_LIBRARY];
const SOUND_FORGE_CATEGORIES = [...new Set(LIBRARY.map((item) => item.category))];

export function MobileSoundForge({ session, run }: { session: MobileSession; run: Operation }) {
  const [params, setParams] = useState<SoundForgeParams>(() => ({ ...SOUND_FORGE_DEFAULTS.kick }));
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>(SOUND_FORGE_CATEGORIES[0] ?? 'Бочки');

  const update = (patch: Partial<SoundForgeParams>) => setParams((prev) => ({ ...prev, ...patch }));

  const preview = async (p: SoundForgeParams = params) => {
    await run(async () => {
      const buf = await renderSoundForgeBuffer(p);
      await session.preview('sound-forge', buf);
    });
  };

  const sendTo = async (target: 'timeline' | 'pads' | 'library') => {
    await run(async () => {
      const buf = await renderSoundForgeBuffer(params);
      session.addSoundForgeAsset(params.name || SOUND_FORGE_LABELS[params.kind], buf, target);
      return target === 'timeline' ? 'Звук добавлен на дорожку!' : target === 'pads' ? 'Звук назначен на джампад!' : 'Звук сохранён в библиотеку!';
    });
  };

  const exportWav = async () => {
    await run(async () => {
      const buf = await renderSoundForgeBuffer(params);
      const wav = encodeWav16(buf);
      await saveFile(`${safeName(params.name || params.kind)}.wav`, 'audio/wav', wav);
      return 'WAV сохранён!';
    });
  };

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '.75rem', padding: '.5rem' }}>
      <header className="section-heading">
        <h1><Sparkles size={18} style={{ display: 'inline', verticalAlign: '-3px', marginRight: 6 }} />{t("Генератор звуков (Pro Sound Library)")}</h1>
      </header>

      {/* Выбор типа звука */}
      <div className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: '.35rem', padding: '.7rem' }}>
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            className={params.kind === k ? 'primary' : ''}
            onClick={() => {
              const next = { ...SOUND_FORGE_DEFAULTS[k] };
              setParams(next);
              void preview(next);
            }}
          >
            {SOUND_FORGE_LABELS[k]}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            const next = mutateSoundForgeParams(params.kind);
            setParams(next);
            void preview(next);
          }}
        >
          <Dices size={14} style={{ display: 'inline', marginRight: 4 }} />{t("Мутация")}
        </button>
      </div>

      {/* Ручки настройки */}
      <div className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '.5rem', padding: '.7rem' }}>
        <Slider label={`Частота (${Math.round(params.baseHz)} Гц)`} value={params.baseHz} min={28} max={1400} step={2} onValue={(baseHz) => update({ baseHz })} />
        <Slider label={`Длина (${Math.round(params.decayMs)} мс)`} value={params.decayMs} min={40} max={isTransitionKind(params.kind) ? 8000 : 2000} step={10} onValue={(decayMs) => update({ decayMs })} />
        <Slider label={`Удар / Панч (${Math.round(params.punch * 100)}%)`} value={params.punch} min={0} max={1} step={0.05} onValue={(punch) => update({ punch })} />
        <Slider label={`Драйв (${Math.round(params.drive * 100)}%)`} value={params.drive} min={0} max={1} step={0.05} onValue={(drive) => update({ drive })} />
        <Slider label={`Шум (${Math.round(params.noise * 100)}%)`} value={params.noise} min={0} max={1} step={0.05} onValue={(noise) => update({ noise })} />
        <Slider label={`FM Металл (${Math.round(params.fmAmount * 100)}%)`} value={params.fmAmount} min={0} max={1} step={0.05} onValue={(fmAmount) => update({ fmAmount })} />
        <Slider label={`Фильтр (${Math.round(params.cutoffHz)} Гц)`} value={params.cutoffHz} min={150} max={16000} step={50} onValue={(cutoffHz) => update({ cutoffHz })} />
        <Slider label={`Bitcrush (${Math.round(params.bitcrush * 100)}%)`} value={params.bitcrush} min={0} max={1} step={0.05} onValue={(bitcrush) => update({ bitcrush })} />
      </div>

      {/* Действия */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.4rem' }}>
        <button type="button" className="primary" onClick={() => void preview()}><Play size={14} /> {t("Слушать")}</button>
        <button type="button" onClick={() => void sendTo('timeline')}><Plus size={14} /> {t("В дорожку")}</button>
        <button type="button" onClick={() => void sendTo('pads')}><Grid3X3 size={14} /> {t("В джампады")}</button>
        <button type="button" onClick={() => void sendTo('library')}>{t("В библиотеку")}</button>
        <button type="button" onClick={() => void exportWav()}><Download size={14} /> WAV</button>
      </div>

      <input aria-label={t("Поиск пресета")} placeholder={t("Поиск пресета в банке")} value={query} onChange={(event) => setQuery(event.target.value)} />
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '.5rem', padding: '.7rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.3rem' }}>
          {SOUND_FORGE_CATEGORIES.map((cat) => (
            <button key={cat} type="button" className={category === cat ? 'primary' : ''} style={{ fontSize: '.75rem' }} onClick={() => setCategory(cat)}>
              {cat}
            </button>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(135px, 1fr))', gap: '.35rem' }}>
          {LIBRARY.filter((i) => i.category === category && i.params.name.toLowerCase().includes(query.toLowerCase())).map((item) => (
            <button
              key={item.id}
              type="button"
              style={{ textAlign: 'left', fontSize: '.78rem', padding: '.4rem .55rem' }}
              onClick={() => {
                setParams({ ...item.params });
                void preview(item.params);
              }}
            >
              {item.params.name}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
