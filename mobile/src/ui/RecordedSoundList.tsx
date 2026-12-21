import { t } from './language';
import { useMemo, useState } from 'react';
import { ArrowUpRight, Pause, Play, Plus, Star } from 'lucide-react';
import { RECORDED_SOUNDS, SOUND_CATEGORIES, type RecordedSound } from '@audio/RecordedSounds';
import type { MobileSession, SessionSnapshot } from '../core/session';
import type { Operation } from './TimelineEditor';

const FAVORITES_KEY = 'beatcut:recorded-sound-favorites';
const PAGE_SIZE = 24;

function readFavorites(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

interface RecordedSoundListProps {
  session: MobileSession;
  state: SessionSnapshot;
  disabled: boolean;
  run: Operation;
  addLabel: string;
  onAdd: (sound: RecordedSound) => Promise<string>;
}

export function RecordedSoundList({ session, state, disabled, run, addLabel, onAdd }: RecordedSoundListProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [favorites, setFavorites] = useState(readFavorites);
  const [starred, setStarred] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const visible = useMemo(() => {
    const search = query.trim().toLocaleLowerCase('ru');
    return RECORDED_SOUNDS.filter((sound) => {
      const categoryName = SOUND_CATEGORIES.find(([id]) => id === sound.category)?.[1] ?? '';
      return (category === 'all' || category === sound.category) && (!starred || favorites.includes(sound.id))
        && `${sound.name} ${sound.author} ${categoryName} ${sound.loop?.bpm ?? ''} ${sound.loop?.key ?? ''}`.toLocaleLowerCase('ru').includes(search);
    });
  }, [query, category, starred, favorites]);

  const favorite = (id: string) => {
    const next = favorites.includes(id) ? favorites.filter((value) => value !== id) : [...favorites, id];
    setFavorites(next);
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
  };

  return (
    <section className="panel project-panel sound-pack" aria-label={t("Пакеты звуков")}>
      <label>{t("Поиск по пакетам")}<input type="search" value={query} placeholder={t("Бочка, гитара, 808…")}
        onChange={(event) => { setQuery(event.target.value); setLimit(PAGE_SIZE); }} /></label>
      <div className="pack-filters">
        <select aria-label={t("Категория пакета")} value={category} onChange={(event) => {
          setCategory(event.target.value); setLimit(PAGE_SIZE);
        }}>
          <option value="all">{t("Все звуки")}</option>
          {SOUND_CATEGORIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <button type="button" className="secondary" aria-pressed={starred} onClick={() => {
          setStarred(!starred); setLimit(PAGE_SIZE);
        }}><Star size={16} fill={starred ? 'currentColor' : 'none'} /> {t("Избранное")}</button>
      </div>
      <p className="muted">{visible.length ? `Звуков: ${visible.length}` : t('По этому фильтру звуков нет.')}</p>
      {visible.slice(0, limit).map((sound) => {
        const playing = state.previewId === 'recording-preview:' + sound.id;
        return (
          <article className="recorded-row" key={sound.id}>
            <div className="recorded-title">
              <strong>{sound.name}</strong>
              {sound.loop && <small>{sound.loop.bpm} BPM · {sound.loop.beats} {t("долей")}{sound.loop.key ? ` · ${sound.loop.key}` : ''}</small>}
            </div>
            <button type="button" className="secondary" aria-label={`Избранное: ${sound.name}`}
              aria-pressed={favorites.includes(sound.id)} onClick={() => favorite(sound.id)}>
              <Star size={16} fill={favorites.includes(sound.id) ? 'currentColor' : 'none'} />
            </button>
            <a className="recorded-source" href={sound.source} aria-label={`Источник и лицензия: ${sound.name}`}>
              {sound.author} · CC0 <ArrowUpRight size={13} />
            </a>
            <div className="recorded-commands">
              <button type="button" className="secondary" disabled={disabled} aria-label={`${playing ? 'Остановить' : 'Послушать'} ${sound.name}`}
                aria-pressed={playing} onClick={() => void run(() => session.previewRecordedSound(sound))}>
                {playing ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <button type="button" className="primary" disabled={disabled}
                onClick={() => void run(() => onAdd(sound))}><Plus size={16} /> {addLabel}</button>
            </div>
          </article>
        );
      })}
      {limit < visible.length && <button type="button" className="secondary fill" onClick={() => setLimit(limit + PAGE_SIZE)}>{t("Показать ещё")}</button>}
    </section>
  );
}
