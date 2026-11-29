import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, Pause, Play } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { BEAT_GENRES, type BeatGenre } from '@audio/BeatCatalog';
import { LIVE_ARRANGEMENTS, type RecordedArrangement } from '@audio/RecordedArrangements';
import { toast } from '@store/useUIStore';
import { addRecordedArrangement, previewRecordedArrangement } from '../../services/recordedArrangementService';

export function ArrangementCatalog() {
  const [genre, setGenre] = useState<BeatGenre | 'all'>('all');
  const [preview, setPreview] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const request = useRef(0);
  const ownsPreview = useRef(false);

  useEffect(() => () => {
    request.current++;
    if (ownsPreview.current) AudioEngine.instance.stopPreview();
  }, []);

  const stop = (): void => {
    request.current++;
    if (ownsPreview.current) AudioEngine.instance.stopPreview();
    setPreview(null);
  };

  const audition = async (arrangement: RecordedArrangement): Promise<void> => {
    stop();
    if (preview === arrangement.id) return;
    const id = ++request.current;
    setPreview(arrangement.id);
    try {
      const buffer = await previewRecordedArrangement(arrangement);
      if (id !== request.current) return;
      ownsPreview.current = true;
      const started = await AudioEngine.instance.previewAudio(buffer, () => {
        ownsPreview.current = false;
        if (id === request.current) setPreview(null);
      });
      if (!started && id === request.current) {
        ownsPreview.current = false;
        setPreview(null);
      }
    } catch {
      if (id !== request.current) return;
      ownsPreview.current = false;
      setPreview(null);
      toast.error('Не удалось прослушать аранжировку.');
    }
  };

  return (
    <section aria-label="Готовые аранжировки" className="flex min-h-0 flex-1 flex-col gap-2">
      <label className="flex items-center justify-between gap-1.5 text-xs text-mute">
        Жанр
        <select value={genre} onChange={(event) => setGenre(event.target.value as BeatGenre | 'all')}
          className="rounded-lg border border-line bg-panel2 px-2 py-1.5 text-ink">
          <option value="all">Все жанры</option>
          {BEAT_GENRES.map((value) => <option key={value}>{value}</option>)}
        </select>
      </label>
      <p className="text-[11px] text-mute">Вступление, основная часть и перебивка. В проекте каждый инструмент будет на своей дорожке.</p>
      <div className="min-h-0 space-y-2 overflow-y-auto pr-1">
        {LIVE_ARRANGEMENTS.filter(({ preset }) => genre === 'all' || preset.genre === genre).map((arrangement) => (
          <article key={arrangement.id} className="rounded-xl border border-line bg-panel2 p-2.5">
            <h3 className="text-xs font-semibold">{arrangement.name}</h3>
            <p className="mb-2 mt-0.5 text-[11px] text-mute">
              {arrangement.preset.genre} · {arrangement.preset.bpm} BPM · {arrangement.key}
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => void audition(arrangement)}
                className="flex items-center justify-center gap-1 rounded-lg bg-bg px-1 py-1.5 text-[11px] font-semibold hover:bg-line">
                {preview === arrangement.id ? <Pause size={13} /> : <Play size={13} />}
                {preview === arrangement.id ? 'Стоп' : 'Послушать'}
              </button>
              <button type="button" disabled={adding} onClick={async () => {
                stop();
                setAdding(true);
                try { await addRecordedArrangement(arrangement); } finally { setAdding(false); }
              }}
                className="flex items-center justify-center gap-1 rounded-lg bg-accent/25 px-1 py-1.5 text-[11px] font-semibold hover:bg-accent/45 disabled:opacity-50">
                <ArrowDownToLine size={13} /> В дорожки
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
