import { AudioEngine } from '@audio/AudioEngine';
import { renderProjectToBuffer } from '@audio/WavExporter';
import { ComposerSoundControls } from '@shared/sound/ComposerSoundControls';
import { confirmLeaving } from '../../services/projectService';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Dices,
  History,
  Loader2,
  Music,
  Play,
  RefreshCw,
  Sliders,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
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
import { useProjectStore } from '@store/useProjectStore';
import { toast, useUIStore } from '@store/useUIStore';
import { transportStop } from '../../services/audioRuntime';

const HISTORY_KEY = 'beatcut.autocomposer.history.v1';

const DURATION_PRESETS = [
  { label: '15с', sec: 15 },
  { label: '30с', sec: 30 },
  { label: '1м', sec: 60 },
  { label: '1:30', sec: 90 },
  { label: '2м', sec: 120 },
  { label: '3м', sec: 180 },
  { label: '4м', sec: 240 },
  { label: '5м', sec: 300 },
  { label: '10м', sec: 600 },
];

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
  { value: 'pro', label: 'Профессиональный', desc: '4 кандидата + оценка' },
  { value: 'experimental', label: 'Экспериментальный', desc: 'Смелые решения' },
];

const GENRE_CATEGORIES = ['Bass', 'Phonk & Hip-Hop', 'Club & Electronic', 'Retro & Chill', 'Cinematic & Exp'] as const;

interface HistoryItem {
  id: string;
  title: string;
  genre: GenreId;
  seed: string;
  bpm: number;
  score: number;
  config: CompositionConfig;
  at: number;
}

function readHistory(): HistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 16) : [];
  } catch {
    return [];
  }
}

function saveHistoryItem(song: ComposedSong): HistoryItem[] {
  const prev = readHistory().filter((h) => h.seed !== song.config.seed);
  const next: HistoryItem[] = [
    {
      id: song.id,
      title: song.config.title,
      genre: song.config.genre,
      seed: song.config.seed,
      bpm: song.resolvedBpm,
      score: song.evaluation.overall,
      config: song.config,
      at: Date.now(),
    },
    ...prev,
  ].slice(0, 16);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    /* ignore quota */
  }
  return next;
}

interface Props {
  open: boolean;
  initialQuick?: boolean;
  onClose: () => void;
}

export function AutoComposerModal({ open, initialQuick = false, onClose }: Props) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [config, setConfig] = useState<CompositionConfig>(() => defaultCompositionConfig());
  const [promptText, setPromptText] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>(() => readHistory());

  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<GenerationProgress | null>(null);
  const [variants, setVariants] = useState<ComposedSong[]>([]);
  const [activeVarIdx, setActiveVarIdx] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [overrides, setOverrides] = useState<SoundOverrides>({});
  const [busy, setBusy] = useState(false);
  const renderRef = useRef<AbortController | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const activeSong = variants[activeVarIdx] ?? null;

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      renderRef.current?.abort();
      if (previewPlaying) {
        AudioEngine.instance.stopPreview();
        setPreviewPlaying(false);
      }
    }
  }, [open, previewPlaying]);

  useEffect(() => {
    if (open && initialQuick && variants.length === 0 && !generating) {
      void runGenerate(config);
    }
  }, [open, initialQuick]);

  const activeGenre = useMemo(
    () => GENRE_LIST.find((g) => g.id === config.genre) ?? GENRE_LIST[0],
    [config.genre],
  );

  if (!open) return null;

  const updateCfg = (patch: Partial<CompositionConfig>): void => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const toggleMood = (id: MoodId): void => {
    setConfig((prev) => {
      const has = prev.moods.includes(id);
      if (has && prev.moods.length === 1) return prev;
      return { ...prev, moods: has ? prev.moods.filter((m) => m !== id) : [...prev.moods.slice(0, 3), id] };
    });
  };

  const applyPrompt = (): void => {
    if (!promptText.trim()) return;
    const parsed = parseCompositionPrompt(promptText);
    updateCfg({ ...parsed, title: promptText.trim().slice(0, 40) });
    toast.success('Параметры извлечены из описания! Проверь настройки или жми «Сгенерировать».');
  };

  const runGenerate = async (cfg: CompositionConfig, appendAsVariant = false): Promise<void> => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setGenerating(true);
    setStep(3);
    setProgress({ percent: 5, stage: 'Запуск BeatCut AutoComposer…' });
    try {
      const song = await composeSongAsync(cfg, setProgress, ctrl.signal);
      setHistory(saveHistoryItem(song));
      setVariants((prev) => {
        if (appendAsVariant) {
          const next = [...prev.slice(-2), song];
          setActiveVarIdx(next.length - 1);
          return next;
        }
        setActiveVarIdx(0);
        return [song];
      });
      toast.success(`Композиция готова! Оценка качества: ${song.evaluation.overall}/100`);
    } catch (err) {
      if (!ctrl.signal.aborted) {
        toast.error(err instanceof Error ? err.message : 'Не удалось сгенерировать композицию.');
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleRegeneratePart = (part: 'drums' | 'bass' | 'melody' | 'chords' | 'transitions' | 'sound_design' | 'intro'): void => {
    if (!activeSong) return;
    const updated = regenerateSongPart(activeSong, part);
    setVariants((prev) => prev.map((s, idx) => (idx === activeVarIdx ? updated : s)));
    toast.success(`Перегенерирован блок: ${part}`);
  };

  const handleVariationPreset = (preset: ProjectVariationPreset): void => {
    const nextCfg = buildVariationConfig(config, preset);
    setConfig(nextCfg);
    void runGenerate(nextCfg, true);
  };

  const handlePreviewToggle = async (): Promise<void> => {
    if (!activeSong || busy) return;
    if (previewPlaying) {
      AudioEngine.instance.stopPreview();
      setPreviewPlaying(false);
      return;
    }
    const controller = new AbortController();
    renderRef.current = controller;
    setBusy(true);
    try {
      const project = await assembleProjectFromSong(activeSong, overrides, controller.signal);
      try {
        const buffer = await renderProjectToBuffer(project, { range: { startBeat: 0,
          endBeat: Math.min(activeSong.totalBeats, project.bpm * 20 / 60) }, tailSeconds: 0, sampleRate: 44100 });
        controller.signal.throwIfAborted();
        transportStop();
        const started = await AudioEngine.instance.previewAudio(buffer, () => setPreviewPlaying(false));
        if (!controller.signal.aborted) setPreviewPlaying(started);
        else AudioEngine.instance.stopPreview();
      } finally {
        releaseComposerPreview(project);
      }
    } catch {
      if (!controller.signal.aborted) toast.error('Не удалось запустить предпрослушивание.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenInEditor = async (): Promise<void> => {
    if (!activeSong || busy) return;
    setBusy(true);
    try {
      if (!(await confirmLeaving())) return;
      renderRef.current?.abort();
      const controller = new AbortController();
      renderRef.current = controller;
      transportStop();
      setPreviewPlaying(false);
      const proj = await assembleProjectFromSong(activeSong, overrides, controller.signal);
      useProjectStore.getState().loadProject(proj, null, true);
      const ui = useUIStore.getState();
      ui.setWelcomeOpen(false);
      ui.setDrawerTab('mixer');
      ui.setDrawerOpen(true);
      toast.success(`Трек «${proj.name}» открыт в редакторе (${proj.tracks.length} дорожек)!`);
      onClose();
    } catch {
      toast.error('Не удалось собрать проект.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-accent/40 bg-panel shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line bg-panel2/80 px-5 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/20 text-accent">
              <Wand2 size={19} />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-ink">BeatCut AutoComposer 2.0</h2>
              <p className="text-[11px] text-mute">
                Локальный алгоритмический композитор · 41 жанр · 22 настроения · полностью редактируемый проект
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className="flex items-center gap-1 rounded-lg bg-bg px-2.5 py-1.5 text-xs font-semibold text-mute hover:text-ink"
            >
              <History size={14} /> История ({history.length})
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-bg p-1.5 text-mute hover:text-ink"
              title="Закрыть"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Stepper Tabs */}
        <div className="flex items-center gap-2 border-b border-line bg-bg/50 px-5 py-2 text-xs">
          {([
            [1, '1. Жанр, темп и описание'],
            [2, '2. Настроение, теория и творчество'],
            [3, '3. Результат, варианты A/B/C и микс'],
          ] as const).map(([num, label]) => (
            <button
              key={num}
              type="button"
              onClick={() => setStep(num)}
              className={[
                'rounded-lg px-3 py-1.5 font-bold transition-colors',
                step === num ? 'bg-accent text-white' : 'bg-panel text-mute hover:text-ink',
              ].join(' ')}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {showHistory && (
            <div className="mb-4 rounded-xl border border-line bg-bg p-3">
              <div className="mb-2 flex items-center justify-between text-xs font-bold text-ink">
                <span>История генераций (клик — загрузить параметры и Seed)</span>
                <button type="button" onClick={() => setShowHistory(false)} className="text-mute hover:text-ink">Скрыть</button>
              </div>
              {history.length === 0 ? (
                <p className="text-xs text-mute">Пока нет сохранённых генераций.</p>
              ) : (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                  {history.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => {
                        setConfig(h.config);
                        setShowHistory(false);
                        toast.info(`Загружены параметры «${h.title}» (Seed: ${h.seed})`);
                      }}
                      className="flex flex-col rounded-lg border border-line bg-panel px-2.5 py-1.5 text-left hover:border-accent"
                    >
                      <span className="truncate text-xs font-bold text-ink">{h.title}</span>
                      <span className="text-[10px] text-mute">{h.genre} · {h.bpm} BPM · Оценка {h.score}/100 · {h.seed}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {step === 1 && (
            <div className="flex flex-col gap-4">
              {/* Text Prompt Parser */}
              <div className="rounded-xl border border-accent/30 bg-accent/5 p-3">
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-accent">
                  <Sparkles size={13} /> Генерация по текстовому описанию (локальный анализатор)
                </label>
                <div className="flex gap-2">
                  <input
                    value={promptText}
                    onChange={(e) => setPromptText(e.target.value)}
                    placeholder="Например: Создай мрачный агрессивный Dubstep на 145 BPM, 3 минуты, с двумя Drop и мелодичной второй частью"
                    className="flex-1 rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={applyPrompt}
                    className="rounded-lg bg-accent px-3 py-2 text-xs font-bold text-white hover:brightness-110"
                  >
                    Разобрать текст
                  </button>
                </div>
              </div>

              {/* Title + Duration + BPM + Mode */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-mute">Название трека</label>
                  <input
                    value={config.title}
                    onChange={(e) => updateCfg({ title: e.target.value })}
                    className="w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-mute">
                    Темп (BPM) · жанр: {activeGenre.bpmRange[0]}–{activeGenre.bpmRange[1]}
                  </label>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateCfg({ bpm: config.bpm === 'auto' ? activeGenre.defaultBpm : 'auto' })}
                      className={`rounded-lg px-2 py-1.5 text-[11px] font-bold ${config.bpm === 'auto' ? 'bg-accent text-white' : 'bg-bg text-mute'}`}
                    >
                      Авто
                    </button>
                    <input
                      type="number"
                      min={60}
                      max={200}
                      disabled={config.bpm === 'auto'}
                      value={config.bpm === 'auto' ? activeGenre.defaultBpm : config.bpm}
                      onChange={(e) => updateCfg({ bpm: Number(e.target.value) || activeGenre.defaultBpm })}
                      className="w-full rounded-lg border border-line bg-bg px-2 py-1.5 text-xs text-ink disabled:opacity-50"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-mute">Режим генерации</label>
                  <select
                    value={config.mode}
                    onChange={(e) => updateCfg({ mode: e.target.value as GenerationMode })}
                    className="w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink"
                  >
                    {MODE_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>{m.label} — {m.desc}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-mute">Длительность ({Math.floor(config.durationSeconds / 60)}:{String(config.durationSeconds % 60).padStart(2, '0')})</label>
                  <div className="flex flex-wrap gap-1">
                    {DURATION_PRESETS.map((d) => (
                      <button
                        key={d.sec}
                        type="button"
                        onClick={() => updateCfg({ durationSeconds: d.sec, targetBars: undefined })}
                        className={`rounded px-1.5 py-1 text-[10px] font-bold ${config.durationSeconds === d.sec && !config.targetBars ? 'bg-accent text-white' : 'bg-bg text-mute hover:text-ink'}`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 41 Genres grouped by category */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-bold text-ink">Выбери основной жанр ({GENRE_LIST.length} профилей)</span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="text-mute">Смешать со 2-м жанром:</span>
                    <select
                      value={config.secondaryGenre ?? ''}
                      onChange={(e) => updateCfg({
                        secondaryGenre: (e.target.value || undefined) as GenreId | undefined,
                        genreBlend: e.target.value ? (config.genreBlend || 0.4) : 0,
                      })}
                      className="rounded-lg border border-line bg-bg px-2 py-1 text-[11px] text-ink"
                    >
                      <option value="">Без смешивания</option>
                      {GENRE_LIST.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
                    </select>
                    {config.secondaryGenre && (
                      <input
                        type="range"
                        min={0.1}
                        max={0.8}
                        step={0.05}
                        value={config.genreBlend}
                        onChange={(e) => updateCfg({ genreBlend: Number(e.target.value) })}
                        className="w-20 accent-accent"
                        title={`Влияние 2-го жанра: ${Math.round(config.genreBlend * 100)}%`}
                      />
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
                  {GENRE_CATEGORIES.map((cat) => (
                    <div key={cat} className="rounded-xl border border-line bg-bg/70 p-2.5">
                      <div className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-mute">{cat}</div>
                      <div className="flex flex-wrap gap-1">
                        {GENRE_LIST.filter((g) => g.category === cat).map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => updateCfg({ genre: g.id })}
                            className={[
                              'rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors',
                              config.genre === g.id ? 'bg-accent text-white' : 'bg-panel text-mute hover:text-ink',
                            ].join(' ')}
                          >
                            {g.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="flex flex-col gap-4">
              {/* 22 Moods Multi-Select */}
              <div>
                <div className="mb-1.5 text-xs font-bold text-ink">
                  Настроения (можно выбрать до 4 одновременно: «Мрачное + Агрессивное + Футуристическое»)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {MOOD_LIST.map((m) => {
                    const active = config.moods.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => toggleMood(m.id)}
                        className={[
                          'rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors',
                          active ? 'border-accent bg-accent/20 text-accent' : 'border-line bg-bg text-mute hover:text-ink',
                        ].join(' ')}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Core Creative Sliders */}
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-line bg-bg p-3 md:grid-cols-4">
                {([
                  ['intensity', 'Интенсивность', config.intensity],
                  ['creativity', 'Креативность', config.creativity],
                  ['complexity', 'Сложность', config.complexity],
                  ['aggression', 'Агрессивность', config.aggression],
                  ['melodyDensity', 'Плотность мелодии', config.melodyDensity],
                  ['atmosphere', 'Атмосферность', config.atmosphere],
                  ['transitionIntensity', 'Переходы и FX', config.transitionIntensity],
                  ['humanization', 'Живость (Humanize)', config.humanization],
                ] as const).map(([key, label, val]) => (
                  <label key={key} className="flex flex-col gap-1 text-[11px]">
                    <span className="flex justify-between font-semibold text-mute">
                      <span>{label}</span>
                      <span className="text-ink">{Math.round(val * 100)}%</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={val}
                      onChange={(e) => updateCfg({ [key]: Number(e.target.value) })}
                      className="accent-accent"
                    />
                  </label>
                ))}
              </div>

              {/* Collapsible Music Theory & Seed Section */}
              <div className="rounded-xl border border-line bg-bg p-3">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-bold text-ink"
                >
                  <span className="flex items-center gap-1.5"><Sliders size={13} /> Расширенная теория музыки и Seed</span>
                  <span className="text-[11px] text-accent">{showAdvanced ? 'Свернуть' : 'Развернуть'}</span>
                </button>
                {showAdvanced && <label className="text-xs">Вступление
                <select value={config.intro ?? ''} onChange={(event) => updateCfg({ intro: (event.target.value || undefined) as IntroId | undefined })}>
                  <option value="">Авто</option>
                  {Object.entries(INTRO_PLANS).map(([id, plan]) => <option key={id} value={id}>{plan.label}</option>)}
                </select>
              </label>}
              {showAdvanced && (
                  <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[11px] text-mute">Тоника</label>
                      <select
                        value={config.rootNote}
                        onChange={(e) => updateCfg({ rootNote: e.target.value as NoteName | 'auto' })}
                        className="w-full rounded-lg border border-line bg-panel px-2 py-1.5 text-xs text-ink"
                      >
                        <option value="auto">Авто</option>
                        {NOTE_NAMES.map((n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-mute">Лад / Гамма</label>
                      <select
                        value={config.scaleMode}
                        onChange={(e) => updateCfg({ scaleMode: e.target.value as ScaleMode | 'auto' })}
                        className="w-full rounded-lg border border-line bg-panel px-2 py-1.5 text-xs text-ink"
                      >
                        {SCALE_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-mute">Seed (воспроизводимость)</label>
                      <div className="flex gap-1">
                        <input
                          value={config.seed}
                          onChange={(e) => updateCfg({ seed: e.target.value })}
                          className="w-full rounded-lg border border-line bg-panel px-2 py-1.5 font-mono text-xs text-ink"
                        />
                        <button
                          type="button"
                          title="Новый случайный Seed"
                          onClick={() => updateCfg({ seed: `bc-${Math.random().toString(36).slice(2, 8)}` })}
                          className="rounded-lg bg-panel px-2 text-mute hover:text-ink"
                        >
                          <Dices size={14} />
                        </button>
                        <button
                          type="button"
                          title="Скопировать Seed"
                          onClick={() => { void navigator.clipboard?.writeText(config.seed); toast.info('Seed скопирован'); }}
                          className="rounded-lg bg-panel px-2 text-mute hover:text-ink"
                        >
                          <Copy size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="flex flex-col gap-4">
              {generating && progress && (
                <div className="rounded-xl border border-accent/40 bg-bg p-5 text-center">
                  <Loader2 size={28} className="mx-auto mb-2 animate-spin text-accent" />
                  <div className="text-sm font-bold text-ink">{progress.stage}</div>
                  <div className="mx-auto mt-3 h-2.5 w-full max-w-md overflow-hidden rounded-full bg-panel2">
                    <div className="h-full bg-accent transition-all" style={{ width: `${progress.percent}%` }} />
                  </div>
                  <div className="mt-2 flex items-center justify-center gap-3 text-xs text-mute">
                    <span>{progress.percent}%</span>
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="rounded-lg bg-red-500/20 px-2.5 py-1 font-bold text-red-300 hover:bg-red-500/30"
                    >
                      Отменить
                    </button>
                  </div>
                </div>
              )}

              {!generating && !activeSong && (
                <div className="rounded-xl border border-dashed border-line bg-bg p-8 text-center text-sm text-mute">
                  Нажми «Сгенерировать трек» внизу, чтобы создать композицию.
                </div>
              )}

              {!generating && activeSong && (
                <>
                  {/* Variant Switcher A/B/C + Summary */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-bg p-3">
                    <div className="flex items-center gap-2">
                      {variants.map((v, i) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setActiveVarIdx(i)}
                          className={`rounded-lg px-3 py-1 text-xs font-bold ${i === activeVarIdx ? 'bg-accent text-white' : 'bg-panel text-mute hover:text-ink'}`}
                        >
                          Вариант {String.fromCharCode(65 + i)} ({v.evaluation.overall})
                        </button>
                      ))}
                      {variants.length < 3 && (
                        <button
                          type="button"
                          onClick={() => void runGenerate({ ...config, seed: `bc-${Math.random().toString(36).slice(2, 8)}` }, true)}
                          className="rounded-lg border border-dashed border-accent/50 px-2.5 py-1 text-xs font-semibold text-accent hover:bg-accent/10"
                        >
                          + Добавить вариант
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded bg-panel px-2 py-1 font-bold text-ink">{activeSong.resolvedBpm} BPM</span>
                      <span className="rounded bg-panel px-2 py-1 font-bold text-accent">{activeSong.resolvedRoot} {activeSong.resolvedScale}</span>
                      <span className="rounded bg-panel px-2 py-1 text-mute">{activeSong.totalBars} такт. ({Math.round(activeSong.durationSeconds)}с)</span>
                      <span className="rounded bg-emerald-500/20 px-2 py-1 font-bold text-emerald-300">Качество: {activeSong.evaluation.overall}/100</span>
                      <button type="button" className="rounded bg-panel px-2 py-1" disabled={busy} onClick={() => handleRegeneratePart('intro')}>Другое вступление</button>
                    </div>
                  </div>

                  {/* Visual Energy Curve & Arrangement Sections */}
                  <div className="rounded-xl border border-line bg-bg p-3">
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="font-bold text-ink">Структура и энергетическая кривая (клик по столбику меняет энергию секции)</span>
                      <span className="text-[11px] text-mute">{activeSong.midiTracks.length + 1} дорожек · {activeSong.transitions.length} переходов</span>
                      <ComposerSoundControls song={activeSong} overrides={overrides} onOverrides={setOverrides} />
                    </div>
                    <div className="flex h-24 items-end gap-1.5">
                      {activeSong.sections.map((sec, idx) => (
                        <button
                          key={sec.id}
                          type="button"
                          style={{ flexGrow: Math.max(1, sec.bars) }}
                          title={`${sec.label} (${sec.bars} такт., энергия ${Math.round(sec.energy * 100)}%) — клик чтобы изменить энергию`}
                          onClick={() => {
                            const curve = activeSong.sections.map((s, i) => (i === idx ? (s.energy > 0.75 ? 0.35 : 0.95) : s.energy));
                            const nextCfg = { ...config, customEnergyCurve: curve };
                            setConfig(nextCfg);
                            void runGenerate(nextCfg);
                          }}
                          className="group relative flex h-full flex-col justify-end rounded-lg bg-panel p-1 hover:bg-panel2"
                        >
                          <div
                            className="w-full rounded transition-all"
                            style={{
                              height: `${Math.round(sec.energy * 100)}%`,
                              backgroundColor: sec.type === 'drop' || sec.type === 'second_drop' ? '#FF4F5E' : sec.type === 'build_up' ? '#F59E0B' : '#7C5CFF',
                            }}
                          />
                          <span className="mt-1 truncate text-[9px] font-bold text-mute group-hover:text-ink">{sec.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Partial Regeneration & Smart Project Variations */}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="rounded-xl border border-line bg-bg p-3">
                      <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-ink">
                        <RefreshCw size={13} className="text-accent" /> Частичная регенерация (не трогая остальное)
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {([
                          ['drums', 'Ударные'],
                          ['bass', 'Бас'],
                          ['melody', 'Мелодию'],
                          ['chords', 'Аккорды и пэды'],
                          ['transitions', 'Переходы'],
                          ['sound_design', 'Тембры синтов'],
                        ] as const).map(([part, label]) => (
                          <button
                            key={part}
                            type="button"
                            onClick={() => handleRegeneratePart(part)}
                            className="rounded-lg bg-panel px-2.5 py-1 text-xs font-semibold text-ink hover:bg-accent/20 hover:text-accent"
                          >
                            ↻ {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl border border-line bg-bg p-3">
                      <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-ink">
                        <Music size={13} className="text-emerald-400" /> Интеллектуальные вариации проекта
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {([
                          ['aggressive', 'Агрессивнее'],
                          ['calm', 'Спокойнее'],
                          ['melodic', 'Мелодичнее'],
                          ['atmospheric', 'Атмосфернее'],
                          ['simpler', 'Проще'],
                          ['extended', 'Длиннее'],
                          ['short', 'Короче'],
                          ['loop', 'Loop 8 такт.'],
                        ] as const).map(([preset, label]) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => handleVariationPreset(preset)}
                            className="rounded-lg bg-panel px-2.5 py-1 text-xs font-semibold text-mute hover:bg-emerald-500/20 hover:text-emerald-300"
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-panel2/80 px-5 py-3">
          <div className="flex items-center gap-2">
            {activeSong && !generating && (
              <button
                type="button"
                disabled={busy} onClick={() => void handlePreviewToggle()}
                className="flex items-center gap-1.5 rounded-xl bg-panel px-3.5 py-2 text-xs font-bold text-ink hover:bg-line"
              >
                {previewPlaying ? <Square size={14} /> : <Play size={14} />}
                {previewPlaying ? 'Стоп превью' : 'Прослушать трек'}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={generating}
              onClick={() => void runGenerate(config)}
              className="flex items-center gap-1.5 rounded-xl bg-accent/20 px-4 py-2 text-xs font-bold text-accent hover:bg-accent/30 disabled:opacity-50"
            >
              <Wand2 size={14} /> {activeSong ? 'Сгенерировать новый' : 'Сгенерировать трек'}
            </button>
            {activeSong && !generating && (
              <button
                type="button"
                disabled={busy} onClick={() => void handleOpenInEditor()}
                className="flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-extrabold text-white hover:brightness-110"
              >
                <Check size={14} /> Открыть в редакторе
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
