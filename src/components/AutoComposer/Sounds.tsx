import { useState } from 'react';
import { AudioEngine } from '@audio/AudioEngine';
import { explainSong, type SoundOverrides } from '@shared/sound/composer/engine';
import type { ComposedSong } from '@audio/autocomposer/types';

const preferenceKey = 'beatcut.composer.explanations';
const fileLimit = 48 * 1024 * 1024;
type Props = {
  song: ComposedSong;
  overrides: SoundOverrides;
  onOverrides: (value: SoundOverrides) => void;
};

export function ComposerSoundControls({ song, overrides, onOverrides }: Props) {
  const [show, setShow] = useState(() => localStorage.getItem(preferenceKey) !== '0');
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [target, setTarget] = useState('');
  const [rootMidi, setRootMidi] = useState(60);
  const decisions = explainSong(song, overrides).filter((d) => d.id !== 'intro' || song.sections[0]?.type === 'intro');
  for (const decision of decisions) {
    if (
      song.config.naturalKit &&
      !overrides[decision.id] &&
      ['drum:kick', 'drum:snare', 'drum:hat_closed'].includes(decision.id)
    )
      decision.source = 'Библиотека CC0 · ' + decision.label + ' · две записи по силе удара';
  }
  const sounds = decisions.filter((decision) => decision.id !== 'intro');
  const selected = sounds.find((decision) => decision.id === target) ?? sounds[0];
  const custom = selected ? overrides[selected.id] : undefined;

  const replace = async (file: File, id: string) => {
    if (file.size > fileLimit) {
      setError('Выбери аудиофайл до 48 МБ.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const buffer = await AudioEngine.instance.decode(new Uint8Array(await file.arrayBuffer()));
      if (buffer.duration > 30 || buffer.numberOfChannels > 2)
        throw Error('Для одного звука нужен файл до 30 секунд с одним или двумя каналами.');
      onOverrides({ ...overrides, [id]: { name: file.name, buffer, rootMidi } });
    } catch (cause) {
      setError(cause instanceof Error ? `Звук не загружен. ${cause.message}` : 'Не удалось прочитать аудиофайл.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={{ display: 'grid', gap: '.45rem', padding: '.55rem 0' }}>
      <label>
        <input
          type="checkbox"
          checked={show}
          onChange={(event) => {
            setShow(event.target.checked);
            localStorage.setItem(preferenceKey, event.target.checked ? '1' : '0');
          }}
        />{' '}
        Показывать объяснения
      </label>
      {show && (
        <details>
          <summary>Почему звучит так</summary>
          <ul style={{ display: 'grid', gap: '.45rem', maxHeight: 280, overflowY: 'auto', fontSize: '.82rem' }}>
            {decisions.map((decision) => (
              <li key={decision.id}>
                <strong>{decision.label}</strong> · {decision.source}
                <br />
                {decision.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
      {sounds.length > 0 && (
        <button type="button" style={{ justifySelf: 'start' }} onClick={() => setEdit(!edit)}>
          {edit ? 'Закрыть замену звука' : 'Заменить звук…'}
        </button>
      )}
      {edit && selected && (
        <div style={{ display: 'flex', gap: '.45rem', flexWrap: 'wrap' }}>
          <select
            aria-label="Какой звук заменить"
            value={selected.id}
            onChange={(event) => setTarget(event.target.value)}
          >
            {sounds.map((decision) => (
              <option key={decision.id} value={decision.id}>
                {decision.label}
              </option>
            ))}
          </select>
          {selected.id.startsWith('midi:') && (
            <label>
              Нота сэмпла (MIDI)
              <input
                type="number"
                min={0}
                max={127}
                value={custom?.rootMidi ?? rootMidi}
                onChange={(event) => {
                  const value = Math.max(0, Math.min(127, Number(event.target.value)));
                  setRootMidi(value);
                  if (custom) onOverrides({ ...overrides, [selected.id]: { ...custom, rootMidi: value } });
                }}
              />
            </label>
          )}
          <input
            type="file"
            aria-label="Файл для замены звука"
            accept="audio/*,.wav,.mp3,.flac,.ogg,.m4a"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void replace(file, selected.id);
              event.target.value = '';
            }}
          />
          {custom && (
            <>
              <button
                type="button"
                onClick={() =>
                  void AudioEngine.instance
                    .previewAudio(custom.buffer)
                    .catch(() => setError('Не удалось прослушать звук.'))
                }
              >
                {custom.name} ▶
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = { ...overrides };
                  delete next[selected.id];
                  onOverrides(next);
                }}
              >
                Вернуть исходный
              </button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </section>
  );
}
