import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, Drum, Pause, Play } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { BEAT_GENRES, BEAT_PRESETS, type BeatGenre, type BeatPreset } from '@audio/BeatCatalog';
import { toast } from '@store/useUIStore';
import { addBeatPresetToTimeline, loadBeatPack, loadBeatPreset, renderBeatPreview, stopAudioPreview } from '../../services/beatCatalogService';

import { ArrangementCatalog } from './ArrangementCatalog';

function PatternCatalog() {
  const [genre, setGenre] = useState<BeatGenre | 'all'>('all');
  const [usePresetTempo, setUsePresetTempo] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const request = useRef(0);

  useEffect(() => () => {
    request.current++;
    stopAudioPreview();
  }, []);

  const preview = async (preset: BeatPreset): Promise<void> => {
    const id = ++request.current;
    stopAudioPreview();
    if (active === preset.id) {
      setActive(null);
      return;
    }
    setActive(preset.id);
    try {
      const buffer = await renderBeatPreview(preset);
      if (request.current !== id) return;
      await AudioEngine.instance.previewAudio(buffer, () => {
        if (request.current === id) setActive(null);
      });
    } catch {
      if (request.current !== id) return;
      setActive(null);
      toast.error('Не получилось прослушать бит.');
    }
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3" aria-label="Готовые биты">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-ink">Готовые биты</h2>
        <select
          aria-label="Жанр бита"
          className="max-w-32 rounded-lg border border-line bg-bg px-2 py-1.5 text-xs text-ink"
          value={genre}
          onChange={(event) => setGenre(event.target.value as BeatGenre | 'all')}
        >
          <option value="all">Все жанры</option>
          {BEAT_GENRES.map((item) => <option key={item}>{item}</option>)}
        </select>
      </div>
      {genre !== 'all' && <button type="button" className="flex items-center justify-center gap-1 rounded-lg bg-accent/25 px-2 py-2 text-xs font-semibold hover:bg-accent/45"
        disabled={adding} onClick={async () => {
          setAdding(true);
          try { await loadBeatPack(genre); } finally { setAdding(false); }
        }}><ArrowDownToLine size={13} /> Загрузить пак «{genre}»</button>}
      <label className="flex items-center gap-2 text-[11px] text-mute">
        <input className="accent-accent" type="checkbox" checked={usePresetTempo} onChange={(e) => setUsePresetTempo(e.target.checked)} />
        Брать темп пресета для бит-машины
      </label>
      <div className="min-h-0 space-y-2 overflow-y-auto pr-1">
        {BEAT_PRESETS.filter((preset) => genre === 'all' || preset.genre === genre).map((preset) => (
          <article key={preset.id} className="rounded-xl border border-line bg-panel2 p-2.5">
            <div className="mb-2 flex items-center gap-2">
              <button
                type="button"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-bg text-accent hover:bg-accent hover:text-white"
                aria-label={`${active === preset.id ? 'Остановить' : 'Послушать'} «${preset.name}»`}
                onClick={() => void preview(preset)}
              >
                {active === preset.id ? <Pause size={15} /> : <Play size={15} />}
              </button>
              <div className="min-w-0">
                <h3 className="truncate text-xs font-bold">{preset.name}</h3>
                <p className="mt-0.5 text-[11px] text-mute">{preset.genre} · {preset.bpm} BPM</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[11px] font-semibold">
              <button
                type="button"
                className="inline-flex items-center justify-center gap-1 rounded-md bg-accent/25 px-1 py-1.5 hover:bg-accent/50"
                onClick={() => { request.current++; stopAudioPreview(); setActive(null); loadBeatPreset(preset, usePresetTempo); }}
              >
                <Drum size={12} /> В бит-машину
              </button>
              <button
                type="button"
                disabled={adding}
                className="inline-flex items-center justify-center gap-1 rounded-md bg-bg px-1 py-1.5 hover:bg-line disabled:opacity-50"
                onClick={() => {
                  request.current++;
                  stopAudioPreview();
                  setActive(null);
                  setAdding(true);
                  void addBeatPresetToTimeline(preset).finally(() => setAdding(false));
                }}
              >
                <ArrowDownToLine size={12} /> В трек
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}


export function BeatCatalogPanel() {
  const [view, setView] = useState<'patterns' | 'arrangements'>('patterns');
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
      <div className="grid shrink-0 grid-cols-2 gap-1">
        {([['patterns', 'Бит-паттерны'], ['arrangements', 'Аранжировки']] as const).map(([id, label]) => (
          <button type="button" key={id} aria-pressed={id === view} onClick={() => setView(id)}
            className={`rounded-lg py-2 text-xs font-semibold ${view === id ? 'bg-accent text-white' : 'bg-panel2 hover:bg-line'}`}>
            {label}
          </button>
        ))}
      </div>
      {view === 'patterns' ? <PatternCatalog /> : <ArrangementCatalog />}
    </div>
  );
}
