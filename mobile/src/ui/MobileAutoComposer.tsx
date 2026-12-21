import { t as translate } from './language';
import { ComposerInputs } from './ComposerInputs';
import { AudioEngine } from '@audio/AudioEngine';
import { renderProjectToBuffer } from '@audio/WavExporter';
import { ComposerSoundControls } from '@pro/ComposerSoundControls';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Dices, Loader2, Play, RefreshCw, Sparkles, Square, Wand2 } from 'lucide-react';
import { NOTE_NAMES } from '@audio/dsp/MusicTheory';
import {
  assembleProjectFromSong, INTRO_PLANS, releaseComposerPreview, type IntroId, type SoundOverrides,
  buildVariationConfig,
  composeSongAsync,
  regenerateSongPart,
  type ProjectVariationPreset,
} from '@audio/autocomposer/engine';
import { GENRE_LIST, MOOD_LIST, parseCompositionPrompt } from '@audio/autocomposer/profiles';
import {
  defaultCompositionConfig,
  type ComposedSong,
  type CompositionConfig,
  type GenerationMode,
  type GenerationProgress,
  type GenreId,
  type MoodId,
} from '@audio/autocomposer/types';
import type { NoteName, ScaleMode } from '@shared/types/project';
import type { MobileSession } from '../core/session';
import type { Operation } from './TimelineEditor';

const DURATIONS = [
  { label: '30с', sec: 30 },
  { label: '1м', sec: 60 },
  { label: '1:30', sec: 90 },
  { label: '2м', sec: 120 },
  { label: '3м', sec: 180 },
  { label: '4м', sec: 240 },
];

export function MobileAutoComposer({
  session,
  onOpenProject,
  run,
}: {
  session: MobileSession;
  onOpenProject: () => void;
  run: Operation;
}) {
  const [config, setConfig] = useState<CompositionConfig>(() => defaultCompositionConfig({ mode: 'balanced' }));
  const [prompt, setPrompt] = useState('');
  const [showTheory, setShowTheory] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<GenerationProgress | null>(null);
  const [variants, setVariants] = useState<ComposedSong[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [previewing, setPreviewing] = useState(false);
  const [overrides, setOverrides] = useState<SoundOverrides>({});
  const [busy, setBusy] = useState(false);
  const [generationError, setGenerationError] = useState('');
  const renderRef = useRef<AbortController | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => {
    abortRef.current?.abort();
    renderRef.current?.abort();
    if (renderRef.current) AudioEngine.instance.stopPreview();
  }, [session]);
  const activeSong = variants[activeIdx] ?? null;
  const activeGenre = useMemo(() => GENRE_LIST.find((g) => g.id === config.genre) ?? GENRE_LIST[0], [config.genre]);

  const update = (patch: Partial<CompositionConfig>) => setConfig((prev) => ({ ...prev, ...patch }));

  const toggleMood = (id: MoodId) => {
    setConfig((prev) => {
      const has = prev.moods.includes(id);
      if (has && prev.moods.length === 1) return prev;
      return { ...prev, moods: has ? prev.moods.filter((m) => m !== id) : [...prev.moods.slice(0, 3), id] };
    });
  };

  const generate = async (cfg: CompositionConfig, append = false, compare = false) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setGenerating(true);
    setGenerationError('');
    setProgress({ percent: 5, stage: 'Запуск AutoComposer…' });
    try {
      const choices: ComposedSong[] = [];
      const song = await composeSongAsync(compare ? { ...cfg, mode: 'creative' } : cfg, setProgress, ctrl.signal,
        undefined, compare ? choices : undefined);
      ctrl.signal.throwIfAborted();
      setVariants((prev) => {
        if (append) {
          const next = [...prev.slice(-2), song];
          setActiveIdx(next.length - 1);
          return next;
        }
        setActiveIdx(0);
        return compare && choices.length ? choices : [song];
      });
    } catch (error) {
      if (!ctrl.signal.aborted) setGenerationError(error instanceof Error ? error.message : 'Генерация не удалась.');
    } finally {
      if (abortRef.current === ctrl) setGenerating(false);
    }
  };

  const openInEditor = async () => {
    if (!activeSong || busy) return;
    const current = session.getSnapshot();
    if (current.project.tracks.some((track) => track.clips.length) && !window.confirm('Открыть новый трек вместо текущего проекта? При необходимости сначала сохрани ZIP.')) return;
    const ctrl = new AbortController();
    renderRef.current = ctrl;
    setBusy(true);
    try {
      await run(async () => {
        const project = await assembleProjectFromSong(activeSong, overrides, ctrl.signal);
        if (session.getSnapshot().revision !== current.revision) {
          releaseComposerPreview(project);
          throw Error('Проект изменился во время подготовки. Открой вариант повторно.');
        }
        session.loadGeneratedProject(project);
        onOpenProject();
        return `Трек «${project.name}» открыт (${project.tracks.length} дорожек)!`;
      });
    } finally {
      setBusy(false);
    }
  };

  const togglePreview = async () => {
    if (!activeSong || busy) return;
    if (previewing) {
      session.stop();
      setPreviewing(false);
      return;
    }
    const ctrl = new AbortController();
    renderRef.current = ctrl;
    setBusy(true);
    try {
      await run(async () => {
        const project = await assembleProjectFromSong(activeSong, overrides, ctrl.signal);
        try {
          const audio = await renderProjectToBuffer(project, { range: { startBeat: 0,
            endBeat: Math.min(activeSong.totalBeats, project.bpm * 20 / 60) }, tailSeconds: 0, sampleRate: 44100 });
          ctrl.signal.throwIfAborted();
          session.stop();
          const started = await AudioEngine.instance.previewAudio(audio, () => setPreviewing(false));
          if (!ctrl.signal.aborted) setPreviewing(started);
          else AudioEngine.instance.stopPreview();
          return 'Предпрослушивание первых 20 секунд';
        } finally {
          releaseComposerPreview(project);
        }
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '.75rem', padding: '.5rem' }}>
      <header className="section-heading">
        <h1><Wand2 size={18} style={{ display: 'inline', verticalAlign: '-3px', marginRight: 6 }} />AutoComposer 5.0</h1>
      </header>

      {/* Локальный парсер текстового описания */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '.5rem', padding: '.75rem' }}>
        <strong style={{ fontSize: '.85rem' }}><Sparkles size={14} style={{ display: 'inline', marginRight: 4 }} />{translate("Опиши трек словами (офлайн)")}</strong>
        <div style={{ display: 'flex', gap: '.4rem' }}>
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={translate("Мрачный агрессивный Dubstep 145 BPM, 2 минуты…")}
            style={{ flex: 1 }}
          />
          <button
            type="button"
            onClick={() => {
              if (!prompt.trim()) return;
              const parsed = parseCompositionPrompt(prompt);
              update({ ...parsed, title: prompt.trim().slice(0, 36) });
            }}
          >
            {translate("Разобрать")}
          </button>
        </div>
      </div>

      <ComposerInputs session={session} config={config} update={update} run={run}
        disabled={generating || busy} onOpenProject={onOpenProject} />
      <div className="toolbar">
        {[8, 16, 32, 64].map(bars => <button key={bars} className="secondary" aria-pressed={config.targetBars === bars}
          onClick={() => update({ targetBars: bars })}>{bars} {translate("такт.")}</button>)}
      </div>
      <details className="panel project-panel">
        <summary>{translate("Диалог, пауза перед дропом и живые ударные")}</summary>
        {([['dialogue', 'Диалог'], ['breath', 'Пауза перед дропом'], ['memory', 'Повтор мотива']] as const).map(([field, label]) =>
          <label key={field}>{label} · {Math.round((config[field] ?? 0) * 100)}%
            <input type="range" min="0" max="1" step=".05" value={config[field] ?? 0}
              onChange={event => update({ [field]: event.currentTarget.valueAsNumber })} />
          </label>)}
        <label className="check-line"><input type="checkbox" checked={!!config.naturalKit}
          onChange={event => update({ naturalKit: event.currentTarget.checked })} />{translate("Записанные ударные с разной силой")}</label>
      </details>
      {/* Жанр, Темп, Длительность, Режим */}
      <div className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '.6rem', padding: '.75rem' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: '.78rem', opacity: .75 }}>{translate("Жанр (")}{GENRE_LIST.length})</span>
          <select value={config.genre} onChange={(e) => update({ genre: e.target.value as GenreId })}>
            {GENRE_LIST.map((g) => <option key={g.id} value={g.id}>{g.label} ({g.defaultBpm})</option>)}
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: '.78rem', opacity: .75 }}>{translate("Смешать с жанром")}</span>
          <select
            value={config.secondaryGenre ?? ''}
            onChange={(e) => update({ secondaryGenre: (e.target.value || undefined) as GenreId | undefined, genreBlend: e.target.value ? 0.4 : 0 })}
          >
            <option value="">{translate("Без смешивания")}</option>
            {GENRE_LIST.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: '.78rem', opacity: .75 }}>BPM ({activeGenre.bpmRange[0]}–{activeGenre.bpmRange[1]})</span>
          <div style={{ display: 'flex', gap: 4 }}>
            <button type="button" onClick={() => update({ bpm: config.bpm === 'auto' ? activeGenre.defaultBpm : 'auto' })}>
              {config.bpm === 'auto' ? translate('Авто') : translate('Ручн.')}
            </button>
            <input
              type="number"
              min={60}
              max={200}
              disabled={config.bpm === 'auto'}
              value={config.bpm === 'auto' ? activeGenre.defaultBpm : config.bpm}
              onChange={(e) => update({ bpm: Number(e.target.value) || activeGenre.defaultBpm })}
              style={{ width: '100%' }}
            />
          </div>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: '.78rem', opacity: .75 }}>{translate("Режим")}</span>
          <select value={config.mode} onChange={(e) => update({ mode: e.target.value as GenerationMode })}>
            <option value="fast">{translate("Быстрый")}</option>
            <option value="balanced">{translate("Сбалансированный")}</option>
            <option value="creative">{translate("Творческий")}</option>
            <option value="pro">{translate("Профессиональный")}</option>
            <option value="experimental">{translate("Экспериментальный")}</option>
          </select>
        </label>
      </div>

      {/* Длительность и Настроения */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '.5rem', padding: '.75rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.35rem', alignItems: 'center' }}>
          <span style={{ fontSize: '.78rem', opacity: .75, marginRight: 4 }}>{translate("Длительность:")}</span>
          {DURATIONS.map((d) => (
            <button
              key={d.sec}
              type="button"
              className={!config.targetBars && config.durationSeconds === d.sec ? 'primary' : ''}
              onClick={() => update({ durationSeconds: d.sec, targetBars: undefined })}
            >
              {d.label}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.3rem' }}>
          {MOOD_LIST.map((m) => (
            <button
              key={m.id}
              type="button"
              className={config.moods.includes(m.id) ? 'primary' : ''}
              style={{ fontSize: '.76rem', padding: '.25rem .5rem' }}
              onClick={() => toggleMood(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setShowTheory((v) => !v)} style={{ alignSelf: 'flex-start', fontSize: '.78rem' }}>
          {showTheory ? translate('Скрыть теорию и Seed') : translate('Теория музыки и Seed ▾')}
        </button>
        {showTheory && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '.5rem' }}>
            <label>{translate("Вступление")} <select value={config.intro ?? ''} onChange={(event) => update({ intro: (event.target.value || undefined) as IntroId | undefined })}>
              <option value="">{translate("Авто")}</option>
              {Object.entries(INTRO_PLANS).map(([id, plan]) => <option key={id} value={id}>{plan.label}</option>)}
            </select></label>
            <select value={config.rootNote} onChange={(e) => update({ rootNote: e.target.value as NoteName | 'auto' })}>
              <option value="auto">{translate("Тоника: Авто")}</option>
              {NOTE_NAMES.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <select value={config.scaleMode} onChange={(e) => update({ scaleMode: e.target.value as ScaleMode | 'auto' })}>
              <option value="auto">{translate("Лад: Авто")}</option>
              <option value="minor">{translate("Минор")}</option>
              <option value="major">{translate("Мажор")}</option>
              <option value="phrygian">{translate("Фригийский")}</option>
              <option value="harmonic_minor">{translate("Гарм. минор")}</option>
              <option value="dorian">{translate("Дорийский")}</option>
              <option value="lydian">{translate("Лидийский")}</option>
            </select>
            <div style={{ display: 'flex', gap: 4 }}>
              <input value={config.seed} onChange={(e) => update({ seed: e.target.value })} style={{ width: '100%' }} />
              <button type="button" onClick={() => update({ seed: `bc-${Math.random().toString(36).slice(2, 8)}` })} title={translate("Новый Seed")}>
                <Dices size={14} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Кнопка запуска */}
      <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
        <button type="button" className="primary" disabled={generating || busy} onClick={() => void generate(config)} style={{ flex: 1 }}>
          {generating ? <Loader2 size={15} /> : <Wand2 size={15} />}
          {generating ? ` ${progress?.stage ?? 'Генерация…'} (${progress?.percent ?? 0}%)` : translate(' Сгенерировать трек')}
        </button>
        {!generating && <button type="button" className="secondary" disabled={busy}
          onClick={() => void generate(config, false, true)}>{translate('Сравнить три варианта')}</button>}
        {generating && (
          <button type="button" onClick={() => abortRef.current?.abort()}>{translate("Отмена")}</button>
        )}
      </div>

      {generationError && <p role="alert">{generationError}</p>}

      {/* Результат: Варианты A/B/C, Энергетическая кривая, Частичная регенерация */}
      {activeSong && !generating && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '.6rem', padding: '.75rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.4rem', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: '.3rem' }}>
              {variants.map((v, i) => (
                <button key={v.id} type="button" className={i === activeIdx ? 'primary' : ''} disabled={busy} onClick={() => { if (previewing) { session.stop(); setPreviewing(false); } setActiveIdx(i); }}>
                  {translate("Вар.")} {String.fromCharCode(65 + i)} ({v.evaluation.overall})
                </button>
              ))}
              {variants.length < 3 && (
                <button type="button" onClick={() => void generate({ ...config, seed: `bc-${Math.random().toString(36).slice(2, 8)}` }, true)}>
                  {translate("+ Вар.")}
                </button>
              )}
            </div>
            <span style={{ fontSize: '.8rem', opacity: .85 }}>
              {activeSong.resolvedBpm} BPM · {activeSong.resolvedRoot} {activeSong.resolvedScale} · {activeSong.totalBars} {translate("такт.")}
            </span>
          </div>

          <button type="button" disabled={busy} onClick={() => setVariants((items) => items.map((item, index) =>
            index === activeIdx ? regenerateSongPart(item, 'intro') : item))}>{translate("Другое вступление")}</button>
          <ComposerSoundControls song={activeSong} overrides={overrides} onOverrides={setOverrides} />
          {/* Визуальная энергетическая кривая */}
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 64 }}>
            {activeSong.sections.map((sec, idx) => (
              <button
                key={sec.id}
                type="button"
                style={{
                  flex: Math.max(1, sec.bars),
                  height: `${Math.max(22, Math.round(sec.energy * 100))}%`,
                  fontSize: '.65rem',
                  padding: 2,
                  background: sec.type === 'drop' || sec.type === 'second_drop' ? '#ff4f5e' : '#7c5cff',
                  color: '#fff',
                  overflow: 'hidden',
                }}
                onClick={() => {
                  const curve = activeSong.sections.map((s, i) => (i === idx ? (s.energy > 0.75 ? 0.35 : 0.95) : s.energy));
                  const next = { ...config, customEnergyCurve: curve };
                  setConfig(next);
                  void generate(next);
                }}
              >
                {sec.label}
              </button>
            ))}
          </div>

          {/* Частичная регенерация и вариации */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.3rem' }}>
            {([
              ['drums', '↻ Ударные'],
              ['bass', '↻ Бас'],
              ['melody', '↻ Мелодия'],
              ['chords', '↻ Аккорды'],
              ['sound_design', '↻ Тембры'],
            ] as const).map(([part, lbl]) => (
              <button
                key={part}
                type="button"
                style={{ fontSize: '.76rem' }}
                onClick={() => {
                  const updated = regenerateSongPart(activeSong, part);
                  setVariants((prev) => prev.map((s, i) => (i === activeIdx ? updated : s)));
                }}
              >
                <RefreshCw size={11} style={{ display: 'inline', marginRight: 3 }} />{lbl}
              </button>
            ))}
            {([
              ['aggressive', 'Агрессивнее'],
              ['calm', 'Спокойнее'],
              ['melodic', 'Мелодичнее'],
              ['loop', 'Loop 8 т.'],
            ] as Array<[ProjectVariationPreset, string]>).map(([preset, lbl]) => (
              <button
                key={preset}
                type="button"
                style={{ fontSize: '.76rem' }}
                onClick={() => {
                  const next = buildVariationConfig(config, preset);
                  setConfig(next);
                  void generate(next, true);
                }}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: '.5rem' }}>
            <button type="button" disabled={busy} onClick={() => void togglePreview()} style={{ flex: 1 }}>
              {previewing ? <Square size={14} /> : <Play size={14} />} {previewing ? translate('Стоп') : translate('Слушать')}
            </button>
            <button type="button" className="primary" disabled={busy} onClick={() => void openInEditor()} style={{ flex: 1 }}>
              <Check size={14} /> {translate('Открыть в редакторе')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
