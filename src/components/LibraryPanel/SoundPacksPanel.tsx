import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Pause, Play, Plus, Star } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { loadRecordedBuffer, RECORDED_SOUNDS, SOUND_CATEGORIES, type RecordedSound } from '@audio/RecordedSounds';
import { toast, useUIStore } from '@store/useUIStore';
import { insertRecordedSound, RECORDED_SOUND_DRAG } from '../../services/recordedSoundService';

const FAVORITES_KEY = 'beatcut:recorded-sound-favorites';

function readFavorites(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

interface SoundPacksPanelProps {
  onChoose?: (sound: RecordedSound) => Promise<boolean>;
}

export function SoundPacksPanel({ onChoose }: SoundPacksPanelProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [favorites, setFavorites] = useState(readFavorites);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const request = useRef(0);
  const ownsPreview = useRef(false);

  useEffect(() => () => {
    request.current++;
    if (ownsPreview.current) AudioEngine.instance.stopPreview();
  }, []);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return RECORDED_SOUNDS.filter((sound) => {
      const categoryLabel = SOUND_CATEGORIES.find(([id]) => id === sound.category)?.[1] ?? '';
      return (category === 'all' || sound.category === category) && (!favoritesOnly || favorites.includes(sound.id)) &&
        `${sound.name} ${sound.author} ${categoryLabel} ${sound.loop?.bpm ?? ''} ${sound.loop?.key ?? ''}`.toLowerCase().includes(needle);
    });
  }, [search, category, favorites, favoritesOnly]);

  const toggleFavorite = (id: string): void => {
    const saved = readFavorites();
    const next = saved.includes(id) ? saved.filter((entry) => entry !== id) : [...saved, id];
    setFavorites(next);
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
  };

  const audition = async (sound: RecordedSound) => {
    const id = ++request.current;
    if (preview === sound.id) {
      if (ownsPreview.current) AudioEngine.instance.stopPreview();
      setPreview(null);
      return;
    }
    AudioEngine.instance.stopPreview();
    useUIStore.getState().setPreviewing(null);
    setPreview(sound.id);
    try {
      const buffer = await loadRecordedBuffer(sound.id);
      if (request.current !== id) return;
      ownsPreview.current = true;
      const playing = await AudioEngine.instance.previewAudio(buffer, () => {
        ownsPreview.current = false;
        if (request.current === id) setPreview(null);
      });
      if (!playing && request.current === id) {
        ownsPreview.current = false;
        setPreview(null);
      }
    } catch {
      if (request.current !== id) return;
      ownsPreview.current = false;
      setPreview(null);
      toast.error('Не удалось прослушать звук.');
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex min-w-0 gap-1.5">
        <input type="search" aria-label="Поиск по пакетам звуков" placeholder="Бочка, гитара, бас…"
          value={search} onChange={(event) => setSearch(event.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-line bg-bg px-2 py-1.5 text-xs" />
        <button type="button" aria-pressed={favoritesOnly} onClick={() => {
          setFavorites(readFavorites());
          setFavoritesOnly(!favoritesOnly);
        }} className={`flex shrink-0 items-center gap-1 rounded-lg px-2 text-xs ${favoritesOnly ? 'bg-accent/35' : 'bg-panel2 hover:bg-line'}`}>
          <Star size={13} fill={favoritesOnly ? 'currentColor' : 'none'} /> Избранное
        </button>
      </div>
      <label className="flex items-center justify-between gap-2 text-xs text-mute">
        <select value={category} aria-label="Категория звуков" onChange={(event) => setCategory(event.target.value)}
          className="min-w-0 rounded-lg border border-line bg-panel2 px-2 py-1.5 text-ink">
          <option value="all">Все звуки</option>
          {SOUND_CATEGORIES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <span>Звуков: {visible.length}</span>
      </label>
      <div className="scroll-smooth-area min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
        {visible.length === 0 && <p className="rounded-lg bg-bg p-3 text-xs text-mute">По этому фильтру звуков нет.</p>}
        {visible.map((sound) => (
          <article key={sound.id} draggable={!onChoose}
            onDragStart={(event) => {
              event.dataTransfer.setData(RECORDED_SOUND_DRAG, sound.id);
              event.dataTransfer.effectAllowed = 'copy';
            }}
            title={onChoose ? undefined : 'Перетащи звук на таймлайн'}
            className="rounded-xl border border-line bg-panel2 p-2">
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => void audition(sound)}
                aria-label={`${preview === sound.id ? 'Остановить' : 'Послушать'} ${sound.name}`}
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${preview === sound.id ? 'bg-accent text-white' : 'bg-bg text-accent hover:bg-line'}`}>
                {preview === sound.id ? <Pause size={14} /> : <Play size={14} />}
              </button>
              <div className="min-w-0 flex-1">
                <h3 className="break-words text-xs font-semibold">{sound.name}</h3>
                {sound.loop && <div className="mt-0.5 text-[11px] text-mute">
                  {sound.loop.bpm} BPM · {sound.loop.beats} долей{sound.loop.key ? ` · ${sound.loop.key}` : ''}
                </div>}
              </div>
              <button type="button" title="В избранное" aria-label={`Избранное: ${sound.name}`}
                aria-pressed={favorites.includes(sound.id)} onClick={() => toggleFavorite(sound.id)}
                className={`rounded-md p-1.5 hover:bg-line ${favorites.includes(sound.id) ? 'text-track-sfx' : 'text-mute'}`}>
                <Star size={13} fill={favorites.includes(sound.id) ? 'currentColor' : 'none'} />
              </button>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-1.5">
              <button type="button" title={`${sound.author} · ${sound.license}`}
                aria-label={`Открыть источник ${sound.name}`}
                onClick={() => void window.bcut.openRecordedSoundSource(sound.id).catch(() => toast.info('Не удалось открыть источник.'))}
                className="flex min-w-0 items-center gap-0.5 text-[10px] text-mute hover:text-ink">
                <span className="truncate">{sound.author} · CC0</span><ArrowUpRight className="shrink-0" size={10} />
              </button>
              <button type="button" disabled={adding !== null}
                onClick={async () => {
                  setAdding(sound.id);
                  try {
                    if (onChoose) await onChoose(sound);
                    else await insertRecordedSound(sound.id);
                  } finally {
                    setAdding(null);
                  }
                }}
                className="flex shrink-0 items-center gap-1 rounded-md bg-accent/25 px-1.5 py-1 text-[11px] font-semibold hover:bg-accent/50 disabled:opacity-50">
                <Plus size={12} /> {adding === sound.id ? 'Загрузка…' : onChoose ? 'На пэд' : 'Добавить'}
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
