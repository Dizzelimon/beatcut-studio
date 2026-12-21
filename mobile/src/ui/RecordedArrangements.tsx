import { t } from './language';
import { useState } from 'react';
import { ArrowDownToLine, Pause, Play } from 'lucide-react';
import { BEAT_GENRES, type BeatGenre } from '@audio/BeatCatalog';
import { LIVE_ARRANGEMENTS } from '@audio/RecordedSounds';
import type { MobileSession, SessionSnapshot } from '../core/session';
import type { Operation } from './TimelineEditor';

export function RecordedArrangements({ session, state, disabled, run, onAdded }: {
  session: MobileSession; state: SessionSnapshot; disabled: boolean; run: Operation; onAdded: (clip: string) => void;
}) {
  const [genre, setGenre] = useState<BeatGenre | 'all'>('all');

  return (
    <section className="panel project-panel" aria-label={t("Готовые аранжировки")}>
      <label>{t("Жанр аранжировки")}<select value={genre} onChange={(event) => setGenre(event.target.value as BeatGenre | 'all')}>
        <option value="all">{t("Все жанры")}</option>
        {BEAT_GENRES.map((value) => <option key={value}>{value}</option>)}
      </select></label>
      <p className="muted">{t("Вступление, основная часть и перебивка на пяти редактируемых дорожках.")}</p>
      {LIVE_ARRANGEMENTS.filter(({ preset }) => genre === 'all' || preset.genre === genre).map((kit) => {
        const playing = state.previewId === 'arrangement-preview:' + kit.id;
        return (
          <article className="arrangement-row" key={kit.id}>
            <div className="recorded-title"><strong>{kit.name}</strong><small>{kit.preset.genre} · {kit.preset.bpm} BPM · {kit.key}</small></div>
            <div className="recorded-commands">
              <button className="secondary" type="button" aria-label={`${playing ? 'Остановить' : 'Послушать'} ${kit.name}`}
                aria-pressed={playing} disabled={disabled} onClick={() => void run(() => session.previewArrangement(kit))}>
                {playing ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <button className="primary" type="button" disabled={disabled} onClick={() => void run(async () => {
                if (playing) session.stop();
                onAdded(await session.addRecordedArrangement(kit));
                return `«${kit.name}» добавлен на пять дорожек.`;
              })}><ArrowDownToLine size={16} /> {t("В дорожки")}</button>
            </div>
          </article>
        );
      })}
    </section>
  );
}
