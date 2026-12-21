import { useState } from 'react';
import { NOTE_NAMES } from '@audio/dsp/MusicTheory';
import { INTRO_PLANS, buildVariationConfig, type ProjectVariationPreset } from '@audio/autocomposer/engine';
import type { CompositionConfig, GenerationMode, GenreId } from '@audio/autocomposer/types';
import { GENRE_LIST, GENRE_PROFILES, MOOD_LIST, parseCompositionPrompt } from '@audio/autocomposer/profiles';
import { clamp } from '@shared/defaults';
import type { ScaleMode } from '@shared/types/project';
import { Sources, type SourceProps } from './Sources';
const SCALE_OPTIONS: Array<{ value: ScaleMode | 'auto'; label: string }> = [
  { value: 'auto', label: 'Авто (по жанру и настроению)' },
  { value: 'minor', label: 'Минор (Natural Minor)' },
  { value: 'major', label: 'Мажор (Major)' },
  { value: 'harmonic_minor', label: 'Гармонический минор' },
  { value: 'melodic_minor', label: 'Мелодический минор' },
  { value: 'phrygian', label: 'Фригийский (Phrygian)' },
  { value: 'dorian', label: 'Дорийский (Dorian)' },
  { value: 'lydian', label: 'Лидийский (Lydian)' },
  { value: 'mixolydian', label: 'Миксолидийский' },
  { value: 'locrian', label: 'Локрийский (мрачный)' },
  { value: 'pentatonic_minor', label: 'Пентатоника минор' },
  { value: 'blues', label: 'Блюзовая гамма' },
  { value: 'chromatic', label: 'Хроматическая' },
];

const MODE_OPTIONS: Array<{ value: GenerationMode; label: string; desc: string }> = [
  { value: 'fast', label: 'Быстрый', desc: '1 проход, мгновенно' },
  { value: 'balanced', label: 'Сбалансированный', desc: '2 кандидата' },
  { value: 'creative', label: 'Творческий', desc: 'Больше вариативности' },
  { value: 'pro', label: 'Профессиональный', desc: 'До 20 кандидатов → 3 разных варианта' },
  { value: 'experimental', label: 'Экспериментальный', desc: 'Смелые решения' },
];

const GENRE_CATEGORIES = [
  'Bass',
  'Phonk & Hip-Hop',
  'Club & Electronic',
  'Retro & Chill',
  'Cinematic & Exp',
] as const;

const params = {
  memory: 'Возврат темы',
  dialogue: 'Ответы инструментов',
  breath: 'Пауза перед дропом',
  intensity: 'Энергия',
  humanization: 'Живой ритм',
  complexity: 'Сложность',
  syncopation: 'Смещение акцентов',
  melodyDensity: 'Плотность мелодии',
  variation: 'Развитие фразы',
  creativity: 'Свобода выбора',
  aggression: 'Напор',
  atmosphere: 'Атмосфера',
  harmonicComplexity: 'Краски аккордов',
  dissonance: 'Напряжение',
  fxAmount: 'Эффекты',
  transitionIntensity: 'Переходы',
};
export function Settings(
  props: SourceProps & { pin: boolean; setPin: (value: boolean) => void; reset: () => void },
) {
  const { c, patch, pin, setPin } = props;
  const [prompt, setPrompt] = useState(''),
    [msg, setMsg] = useState('');
  function apply() {
    const p = parseCompositionPrompt(prompt);
    if (!Object.keys(p).length) {
      setMsg('Укажи жанр, BPM или длину. Например, «хаус 124 BPM, 32 такта».');
      return;
    }
    if (p.durationSeconds && !p.targetBars) p.targetBars = undefined;
    if ((p.durationSeconds || p.targetBars) && !p.loop) p.loop = false;
    patch(p);
    setMsg(
      [
        GENRE_PROFILES[p.genre ?? c.genre].label,
        p.bpm ? p.bpm + ' BPM' : '',
        p.targetBars ? p.targetBars + ' такт.' : p.durationSeconds ? p.durationSeconds + ' с' : '',
        'Настройки применены',
      ]
        .filter(Boolean)
        .join(' · '),
    );
  }
  const options = GENRE_CATEGORIES.map((k) => (
    <optgroup label={k} key={k}>
      {GENRE_LIST.filter((g) => g.category === k).map((g) => (
        <option key={g.id} value={g.id}>
          {g.label}
        </option>
      ))}
    </optgroup>
  ));
  const slider = (k: keyof typeof params) => (
    <label key={k} className="slider">
      <span>{params[k]}</span>
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round((c[k] ?? 0) * 100)}
        onChange={(e) => patch({ [k]: Number(e.target.value) / 100 })}
      />
      <output>{Math.round((c[k] ?? 0) * 100)}</output>
    </label>
  );
  const toggle = (k: 'skipIntro' | 'noBass' | 'noLead' | 'noDrums' | 'naturalKit', label: string) => (
    <label className="toggle">
      <input type="checkbox" checked={!!c[k]} onChange={() => patch({ [k]: !c[k] })} />
      {label}
    </label>
  );
  return (
    <>
      <Sources {...props} />
      <div className="prompt">
        <textarea
          aria-label="Описание музыки"
          placeholder="Например, дрифт-фонк, 148 BPM, 2 дропа, без вступления"
          value={prompt}
          onChange={(e) => {
            setPrompt(e.target.value);
            setMsg('');
          }}
          rows={2}
        />
        <button disabled={!prompt.trim()} onClick={apply}>
          Применить
        </button>
      </div>
      {msg && <p>{msg}</p>}
      <div className="pair main-fields">
        <label>
          Жанр
          <select value={c.genre} onChange={(e) => patch({ genre: e.target.value as GenreId })}>
            {options}
          </select>
        </label>
        <label>
          Темп · BPM
          <input
            type="number"
            placeholder={'Авто · ' + GENRE_PROFILES[c.genre].defaultBpm}
            min={60}
            max={200}
            value={c.bpm === 'auto' ? '' : c.bpm}
            onChange={(e) => patch({ bpm: e.target.value ? +e.target.value : 'auto' })}
            onBlur={() => {
              if (c.bpm !== 'auto') patch({ bpm: clamp(Math.round(c.bpm), 60, 200) });
            }}
          />
        </label>
      </div>
      <div className="row chips">
        {[30, 60, 120, 180].map((n) => (
          <button
            key={n}
            aria-pressed={!c.targetBars && c.durationSeconds === n}
            onClick={() => patch({ targetBars: undefined, loop: false, durationSeconds: n })}
          >
            {n < 60 ? '30 с' : n / 60 + ' мин'}
          </button>
        ))}
        <button
          aria-pressed={!!c.loop}
          onClick={() => patch({ loop: !c.loop, targetBars: c.loop ? undefined : 8 })}
        >
          Луп
        </button>
      </div>
      <div className="row">
        <label className="bar-count">
          Тактов{' '}
          <input
            type="number"
            min={4}
            max={256}
            placeholder="Авто"
            value={c.targetBars ?? ''}
            onChange={(e) => patch({ targetBars: e.target.value ? +e.target.value : undefined })}
            onBlur={() =>
              patch({ targetBars: c.targetBars ? clamp(Math.round(c.targetBars), 4, 256) : undefined })
            }
          />
        </label>
        <select
          aria-label="Добавить настроение"
          value=""
          onChange={(e) => {
            const m = MOOD_LIST.find((m) => m.id === e.target.value);
            if (m) patch({ moods: [...c.moods.slice(-3), m.id] });
          }}
        >
          <option value="">+ Настроение</option>
          {MOOD_LIST.filter((m) => !c.moods.includes(m.id)).map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </div>
      <div className="row chips">
        {c.moods.map((m) => (
          <button key={m} aria-pressed onClick={() => patch({ moods: c.moods.filter((k) => k !== m) })}>
            {MOOD_LIST.find((o) => o.id === m)?.label} ×
          </button>
        ))}
      </div>
      <label>
        Манера исполнения
        <select
          value={c.player ?? 'auto'}
          onChange={(e) => patch({ player: e.target.value as CompositionConfig['player'] })}
        >
          <option value="auto">По жанру</option>
          <option value="electronic">Электронная</option>
          <option value="keys">Клавиши · две руки</option>
          <option value="guitar">Гитара · бой</option>
          <option value="wind">Духовые · дыхание</option>
          <option value="strings">Струнные · легато</option>
        </select>
      </label>
      {slider('memory')}
      {slider('dialogue')}
      {!c.loop && slider('breath')}
      {slider('intensity')}
      {slider('humanization')}
      {toggle('naturalKit', 'Живые ударные · записи CC0')}
      <details>
        <summary>Тональность и форма</summary>
        <div className="pair">
          <label>
            Нота
            <select
              value={c.rootNote}
              onChange={(e) => patch({ rootNote: e.target.value as CompositionConfig['rootNote'] })}
            >
              <option value="auto">Авто</option>
              {NOTE_NAMES.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            Лад
            <select
              value={c.scaleMode}
              onChange={(e) => patch({ scaleMode: e.target.value as CompositionConfig['scaleMode'] })}
            >
              {SCALE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Аккордов
            <input
              type="number"
              min={2}
              max={8}
              value={c.chordCount}
              onChange={(e) => patch({ chordCount: clamp(Math.round(+e.target.value), 2, 8) })}
            />
          </label>
          <label>
            Смена аккордов
            <select value={c.chordBars ?? ''} onChange={(e) => patch({ chordBars: +e.target.value || undefined })}>
              <option value="">Авто</option>
              {[1, 2, 4].map((n) => (
                <option key={n} value={n}>
                  {n} такт.
                </option>
              ))}
            </select>
          </label>
          <label>
            Размер
            <select
              value={c.timeSignature.join('/')}
              onChange={(e) => patch({ timeSignature: e.target.value.split('/').map(Number) as [number, number] })}
            >
              {['4/4', '3/4', '6/8', '5/4', '7/8'].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            Дропы
            <select
              value={c.drops ?? ''}
              onChange={(e) => patch({ drops: e.target.value === '' ? undefined : +e.target.value })}
            >
              <option value="">Авто</option>
              {[0, 1, 2].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
        {toggle('skipIntro', 'Без вступления')}
        {!c.skipIntro && !c.loop && !c.guide && !c.sourceBeat && (
          <label>
            Вступление
            <select
              value={c.intro ?? ''}
              onChange={(e) => patch({ intro: (e.target.value || undefined) as CompositionConfig['intro'] })}
            >
              <option value="">Авто</option>
              {Object.entries(INTRO_PLANS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {toggle('noLead', 'Без солирующей мелодии')}
        {toggle('noBass', 'Без баса')}
        {toggle('noDrums', 'Без ударных')}
      </details>
      <details>
        <summary>Стиль и характер</summary>
        <label>
          Быстрые настройки
          <select
            value=""
            onChange={(event) => {
              const k = event.target.value as ProjectVariationPreset;
              if (k) patch(buildVariationConfig(c, k));
            }}
          >
            <option value="">Выбери вариант</option>
            {Object.entries({
              aggressive: 'Жёстче',
              calm: 'Спокойнее',
              melodic: 'Мелодичнее',
              atmospheric: 'Атмосфернее',
              simpler: 'Проще',
              extended: 'Длиннее',
              short: 'Короче',
              loop: 'Петля в 8 тактов',
              alt_drop: 'Вариативный дроп',
              alt_intro: 'Воздушное начало',
              alt_outro: 'Яркие переходы',
            }).map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          Второй жанр
          <select
            value={c.secondaryGenre ?? ''}
            onChange={(e) =>
              patch({ secondaryGenre: (e.target.value || undefined) as GenreId | undefined, genreBlend: 0.38 })
            }
          >
            <option value="">Без смешивания</option>
            {options}
          </select>
        </label>
        {c.secondaryGenre && (
          <label className="slider">
            Доля второго
            <input
              type="range"
              min={0}
              max={100}
              value={100 * c.genreBlend}
              onChange={(e) => patch({ genreBlend: +e.target.value / 100 })}
            />
            <output>{Math.round(c.genreBlend * 100)}</output>
          </label>
        )}
        {(Object.keys(params) as (keyof typeof params)[]).slice(5).map(slider)}
      </details>
      <details>
        <summary>Генерация и повтор</summary>
        <label>
          Название
          <input value={c.title} onChange={(e) => patch({ title: e.target.value })} maxLength={70} />
        </label>
        <label>
          Режим
          <select value={c.mode} onChange={(e) => patch({ mode: e.target.value as GenerationMode })}>
            {MODE_OPTIONS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label} · {m.desc}
              </option>
            ))}
          </select>
        </label>
        <label className="toggle">
          <input type="checkbox" checked={pin} onChange={() => setPin(!pin)} />
          Закрепить код генерации
        </label>
        <input
          aria-label="Код генерации"
          value={c.seed}
          onChange={(e) => {
            setPin(true);
            patch({ seed: e.target.value });
          }}
        />
      </details>
      <button
        className="wide subtle"
        onClick={() => {
          setPrompt('');
          setMsg('');
          props.reset();
        }}
      >
        Сбросить настройки
      </button>
    </>
  );
}
