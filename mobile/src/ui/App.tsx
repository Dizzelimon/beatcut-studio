import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { AudioLines, Circle, Download, Drum, FolderOpen, Grid3X3, Headphones, HelpCircle, Library, Music2, PanelLeft, Piano, Play, Plus, Redo2, Save, Settings, Sparkles, Square, Undo2, Upload, Wand2 } from 'lucide-react';
import { BEAT_GENRES, BEAT_PRESETS, type BeatGenre } from '@audio/BeatCatalog';
import { AudioEngine } from '@audio/AudioEngine';
import { NOTE_NAMES } from '@audio/dsp/MusicTheory';
import { MAX_BPM, MIN_BPM, MOOD_PRESETS } from '@shared/defaults';
import type { ExportLoudnessMode } from '@shared/types/audio';
import type { MediaAsset, NoteName, Project, ScaleMode } from '@shared/types/project';
import { EDITOR_DEFAULTS, readPreferences, savePreferences, type EditorPreferences, type DockMode, type MobileTheme, type SnapGrid, type WorkspaceTool } from '../core/editorPreferences';
import { MAX_PROJECT_BYTES, readBundle, safeName, writeBundle } from '../core/projectArchive';
import { MobileSession, type AudioFormat } from '../core/session';
import { MOBILE_TEMPLATES } from '../core/templates';
import { Slider, TimelineEditor } from './TimelineEditor';
import { InstrumentPanel } from './InstrumentPanel';
import { JamSoundPicker, RecordedJamBank } from './RecordedJamPads';
import { AndroidUpdateBanner, mobileVersion, useAndroidUpdate } from './AndroidUpdateBanner';
import { RecordedArrangements } from './RecordedArrangements';
import { SoundLibrary } from './SoundLibrary';
import { MobileAutoComposer } from './MobileAutoComposer';
import { MobileSoundForge } from './MobileSoundForge';
import { readLocal, saveFile, saveLocal } from '../core/storage';

const session = new MobileSession();
const Visualizer = lazy(() => import('./MobileVisualizer').then(({ MobileVisualizer }) => ({ default: MobileVisualizer })));

type Page = WorkspaceTool | 'project';
type Operation = () => Promise<string | void>;

const PAD_STATUS = {
  idle: 'Нажми для запуска',
  queued_on: 'Старт со следующего такта',
  playing: 'Играет',
  queued_off: 'Стоп со следующего такта',
};

const PAGES = [
  { id: 'composer', label: 'AI Трек', icon: Wand2 },
  { id: 'beat', label: 'Биты', icon: Drum },
  { id: 'instrument', label: 'Синт', icon: Piano },
  { id: 'forge', label: 'Звуки+', icon: Sparkles },
  { id: 'pads', label: 'Пэды', icon: Grid3X3 },
  { id: 'project', label: 'Проект', icon: FolderOpen },
  { id: 'sounds', label: 'База', icon: Library },
  { id: 'visualizer', label: 'Визуал', icon: AudioLines },
] as const;

function PeakMeter() {
  const ref = useRef<HTMLSpanElement>(null);
  const limRef = useRef<HTMLSpanElement>(null);
  const lufsRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    let tick = 0;
    let level = 0;
    const draw = () => {
      level = Math.max(level * 0.92, AudioEngine.instance.readMasterPeak());
      if (ref.current) ref.current.style.transform = `scaleX(${Math.min(1, level)})`;
      if (limRef.current) {
        const hot = AudioEngine.instance.readLimiterReduction() < -3;
        limRef.current.className = `lim-badge ${hot ? 'hot' : ''}`;
      }
      if (++tick % 4 === 0 && lufsRef.current) {
        const r = AudioEngine.instance.readMasterLufs();
        lufsRef.current.textContent = r.shortTerm > -65 ? `${r.shortTerm.toFixed(1)} LUFS` : '-- LUFS';
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <div style={{ display: 'flex', alignItems: 'center', gap: '.45rem' }}>
    <div className="meter" style={{ flex: 1 }} aria-hidden="true"><span ref={ref} /></div>
    <span ref={lufsRef} style={{ fontSize: '.7rem', opacity: .75, fontVariantNumeric: 'tabular-nums' }}>-- LUFS</span>
    <span ref={limRef} className="lim-badge" title="Лимитер мастер-шины защищает от клиппинга">LIM</span>
  </div>;
}

const SCALES: Record<ScaleMode, string> = {
  major: 'Мажор',
  minor: 'Минор',
  harmonic_minor: 'Гарм. минор',
  melodic_minor: 'Мелод. минор',
  dorian: 'Дорийский',
  phrygian: 'Фригийский',
  lydian: 'Лидийский',
  mixolydian: 'Миксолидийский',
  locrian: 'Локрийский',
  pentatonic_minor: 'Пентатоника',
  blues: 'Блюз',
  chromatic: 'Хроматическая',
};

function SoundPicker({ value, assets, label, onChange, disabled }: {
  value: string | null;
  assets: MediaAsset[];
  label: string;
  onChange: (id: string | null) => void;
  disabled?: boolean;
}) {
  return (
    <select aria-label={label} value={value ?? ''} disabled={disabled} onChange={(event) => onChange(event.target.value || null)}>
      <option value="">{label}</option>
      {assets.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select>
  );
}

function SectionHeading({ title, children }: { title: string; children?: ReactNode }) {
  return <header className="section-heading"><h1>{title}</h1>{children}</header>;
}

const THEME_VARS: Record<MobileTheme, Record<string, string>> = {
  studio: {
    colorScheme: 'dark',
    '--bg': '#111116',
    '--bg-topbar': '#17171f',
    '--bg-input': '#13131b',
    '--ink': '#f1eff7',
    '--panel': '#1b1b23',
    '--panel-raised': '#23232f',
    '--line': '#343344',
    '--muted': '#a8a5ba',
  },
  midnight: {
    colorScheme: 'dark',
    '--bg': '#07080d',
    '--bg-topbar': '#0c0e17',
    '--bg-input': '#0a0b12',
    '--ink': '#edf2ff',
    '--panel': '#10121c',
    '--panel-raised': '#171a29',
    '--line': '#272c42',
    '--muted': '#9099b8',
  },
  light: {
    colorScheme: 'light',
    '--bg': '#f4f4fa',
    '--bg-topbar': '#ffffff',
    '--bg-input': '#ffffff',
    '--ink': '#181826',
    '--panel': '#ffffff',
    '--panel-raised': '#eceaf6',
    '--line': '#d4d0e6',
    '--muted': '#5b5675',
  },
};

const ACCENT_OPTIONS = [
  { id: '#8a70ff', label: 'Индиго' },
  { id: '#3d9bff', label: 'Синий' },
  { id: '#3ddc97', label: 'Мята' },
  { id: '#ff7a3d', label: 'Оранж' },
  { id: '#ff4fa3', label: 'Неон' },
];

export function App() {
  const update = useAndroidUpdate();
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const { project, mode, pads, recording } = state;
  const activePatternIdx = Math.min(state.activePatternIndex, Math.max(0, project.beatPatterns.length - 1));
  const pattern = project.beatPatterns[activePatternIdx] ?? project.beatPatterns[0];
  const [page, setPage] = useState<Page>('beat');
  const [beatView, setBeatView] = useState<'patterns' | 'arrangements'>('patterns');
  const [padPickerId, setPadPickerId] = useState<string | null>(null);
  const pickerPad = project.jamPads.find(({ id }) => id === padPickerId);
  const [genre, setGenre] = useState<BeatGenre | 'all'>('all');
  const [presetId, setPresetId] = useState('');
  const [step, setStep] = useState(-1);
  const [selected, setSelected] = useState('');
  const [editingBeatId, setEditingBeatId] = useState<string | null>(null);
  const [stepVelMode, setStepVelMode] = useState(false);
  const [adaptTempo, setAdaptTempo] = useState(false);
  const [preferences, setPreferences] = useState(readPreferences);
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 820px)').matches);
  const [floatingOpen, setFloatingOpen] = useState(false);
  const [dockPreview, setDockPreview] = useState<number | null>(null);
  const dockRoot = useRef<HTMLDivElement>(null);
  const dockDrag = useRef<{ pointer: number; width: number } | null>(null);
  const effectiveLayout = page !== 'project' ? 'single'
    : preferences.workspaceMode === 'floating' && floatingOpen ? 'floating'
      : wide && (preferences.workspaceMode === 'right' || preferences.workspaceMode === 'left') ? preferences.workspaceMode : 'single';
  const isDocked = effectiveLayout === 'left' || effectiveLayout === 'right';
  const toolPage = page === 'project' && effectiveLayout !== 'single' ? preferences.workspaceTool : page;
  useEffect(() => {
    const media = window.matchMedia('(min-width: 820px)');
    const change = () => setWide(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  const format = preferences.format;
  const [instrumentRequest, setInstrumentRequest] = useState<{ id: string } | null>(null);
  const [instrumentSample, setInstrumentSample] = useState<string | null>(null);
  const importTarget = useRef<'library' | 'instrument'>('library');
  const [details, setDetails] = useState(false);
  const [help, setHelp] = useState(() => preferences.startupGuide || !localStorage.getItem('beatcut-tutorial'));
  const [wasSaved, setWasSaved] = useState<Project | null>(project);
  const [working, setBusy] = useState(true);
  const [videoProcessing, setVideoProcessing] = useState(false);
  const busy = working || videoProcessing;
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const busyRef = useRef(true);
  const audioFile = useRef<HTMLInputElement>(null);
  const projectFile = useRef<HTMLInputElement>(null);
  const pendingSave = useRef(false);
  const updatePreferences = (patch: Partial<EditorPreferences>) => setPreferences((current) => ({ ...current, ...patch }));
  const openAudioPicker = (target: 'library' | 'instrument' = 'library') => {
    importTarget.current = target;
    audioFile.current?.click();
  };
  const afterImport = (asset: MediaAsset) => {
    const isInstrument = importTarget.current === 'instrument';
    importTarget.current = 'library';
    if (isInstrument) setInstrumentSample(asset.id);
    return isInstrument ? `«${asset.name}» подключён к синтезатору.`
      : `«${asset.name}» добавлен в звуки.`;
  };
  useEffect(() => {
    savePreferences(preferences);
    const root = document.documentElement;
    const vars = THEME_VARS[preferences.theme] ?? THEME_VARS.studio;
    root.style.colorScheme = vars.colorScheme;
    for (const [key, val] of Object.entries(vars)) {
      if (key.startsWith('--')) root.style.setProperty(key, val);
    }
    root.style.setProperty('--accent', preferences.accent);
    const toRgb = (hex: string) => {
      const n = Number.parseInt(hex.slice(1), 16);
      return `${n >> 16 & 255} ${n >> 8 & 255} ${n & 255}`;
    };
    for (const [key, value] of Object.entries({
      bg: vars['--bg'], panel: vars['--panel'], panel2: vars['--panel-raised'], ink: vars['--ink'],
      mute: vars['--muted'], line: vars['--line'], accent: preferences.accent,
    })) root.style.setProperty(`--bc-${key}`, toRgb(value));
  }, [preferences]);
  useEffect(() => {
    setInstrumentRequest(null);
    setInstrumentSample(null);
    setEditingBeatId(null);
  }, [project.id]);

  const report = async (action: Operation): Promise<void> => {
    try {
      setFailure('');
      const message = await action();
      if (message) setNotice(message);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Действие не удалось.');
    }
  };

  const run = async (action: Operation): Promise<void> => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNotice('');
    try { await report(action); }
    finally { busyRef.current = false; setBusy(false); }
  };

  useEffect(() => {
    let mounted = true;
    const initialize = async () => {
      try {
        const bytes = await readLocal();
        if (!mounted || !bytes) return;
        const missing = await session.load(bytes instanceof Uint8Array ? readBundle(bytes, true) : bytes);
        if (mounted) setWasSaved(session.getSnapshot().project);
        if (mounted) setNotice(missing ? `Локальный проект открыт. Недоступных звуков: ${missing}.` : 'Локальный проект открыт.');
      } catch {
        if (mounted) setFailure('Локальную копию прочитать не удалось. Можно открыть ZIP проекта.');
      } finally {
        if (mounted) { busyRef.current = false; setBusy(false); }
      }
    };
    void initialize();
    const background = () => {
      const persist = () => {
        if (!pendingSave.current) return;
        const copy = session.bundle();
        void saveLocal(copy).then(() => {
          if (!mounted || session.getSnapshot().project !== copy.project) return;
          pendingSave.current = false;
          setWasSaved(copy.project);
        }).catch(() => {});
      };
      if (session.getSnapshot().recording) {
        void session.toggleJamRecording().catch(() => session.stop()).finally(persist);
      } else {
        session.stop();
        persist();
      }
    };
    const visibility = () => { if (document.hidden) background(); };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!pendingSave.current) return;
      event.preventDefault();
    };
    const onExport = (event: Event) => {
      const result = (event as CustomEvent<'saved' | 'cancelled' | 'failed'>).detail;
      if (result === 'failed') setFailure('Не удалось записать файл в выбранную папку.');
      else setNotice(result === 'saved' ? 'Файл сохранён.' : 'Сохранение отменено.');
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('beatcut-background', background);
    window.addEventListener('beatcut-export', onExport);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('beatcut-background', background);
      window.removeEventListener('beatcut-export', onExport);
      window.removeEventListener('beforeunload', onBeforeUnload);
      session.stop();
    };
  }, []);

  useEffect(() => {
    if (mode !== 'beat' || page !== 'beat' || beatView !== 'patterns') { setStep(-1); return; }
    const timer = window.setInterval(() => setStep(session.getStep()), 35);
    return () => window.clearInterval(timer);
  }, [mode, page, beatView]);

  useEffect(() => {
    if (busy || wasSaved === project) return;
    pendingSave.current = true;
    const timer = window.setTimeout(() => {
      const copy = session.bundle();
      void saveLocal(copy).then(() => { if (session.getSnapshot().project === copy.project) {
        setWasSaved(copy.project); pendingSave.current = false;
      } }).catch(() => setFailure('Автосохранение не сработало. Сохрани ZIP проекта.'));
    }, 950);
    return () => window.clearTimeout(timer);
  }, [busy, project, wasSaved]);

  useEffect(() => {
    const handleVideo = (event: Event) => {
      const { url, name, error, processing } = (event as CustomEvent<{ url?: string; name?: string; error?: string; processing?: boolean }>).detail;
      setVideoProcessing(!!processing);
      if (processing) return;
      if (error) { setFailure(error); return; }
      if (!url || !name) return;
      void run(async () => {
        const response = await fetch(url);
        if (!response.ok) throw new Error('Не удалось получить звук из видео.');
        const asset = await session.importSound(new File([await response.blob()], name, { type: 'audio/wav' }));
        return afterImport(asset);
      });
    };
    window.addEventListener('beatcut-video', handleVideo);
    return () => window.removeEventListener('beatcut-video', handleVideo);
  }, []);

  const exportAudio = (kind: 'beat' | 'project' | 'jam') => run(async () => {
    const name = kind === 'beat' ? pattern.name : kind === 'jam' ? `${project.name} — джем` : project.name;
    const bytes = kind === 'beat' ? await session.exportBeat(format) : await session.exportProject(format, kind === 'jam', preferences.exportNormalize);
    return saveFile(`${safeName(name)}.${format}`, format === 'mp3' ? 'audio/mpeg' : 'audio/wav', bytes);
  });
  const hasClips = project.tracks.some(({ clips }) => clips.length > 0);
  const hasJam = project.tracks.some(({ type, clips }) => type === 'jam' && clips.length > 0);
  const formatPicker = <label className="format-picker">Формат<select value={format} onChange={(event) => updatePreferences({ format: event.target.value as AudioFormat })}>
    <option value="wav">WAV</option><option value="mp3">MP3 · 320 кбит/с</option>
  </select></label>;
  const hideHelp = () => { setHelp(false); localStorage.setItem('beatcut-tutorial', '1'); };
  const changeScale = (root: NoteName, mode: ScaleMode) => session.setScale({ root, mode, label: `${root} · ${SCALES[mode]}` });
  const mayReplace = () => {
    if (wasSaved === project) return true;
    return window.confirm('Последние изменения ещё сохраняются. Заменить текущий проект?');
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="brand-icon"><AudioLines size={20} /></span><div><strong>BeatCut</strong><small>Mobile {mobileVersion}</small></div></div>
        <label className="tempo">
          <span>BPM</span>
          <input
            aria-label="Темп BPM" type="number" min={MIN_BPM} max={MAX_BPM}
            disabled={busy || recording} key={project.bpm} defaultValue={project.bpm}
            onBlur={(event) => {
              const input = event.currentTarget;
              if (input.valueAsNumber !== project.bpm) session.setTempo(input.valueAsNumber, adaptTempo);
              input.value = String(session.getSnapshot().project.bpm);
            }}
            onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
          />
        </label>
        <button className="icon-button" aria-label="Настройки проекта" aria-expanded={details} onClick={() => setDetails(!details)}><Settings size={19} /></button>
        <button className="icon-button" aria-label="Как пользоваться" onClick={() => setHelp(!help)}><HelpCircle size={19} /></button>
      </header>

      <main className="page">
        {update.update && <AndroidUpdateBanner update={update.update} dismiss={update.dismiss} />}
        {help && <section className="panel project-panel guide" aria-label="Быстрый старт">
          <h2>Собери первый трек</h2>
          <ol><li>Открой <b>Звуки → Пакеты</b> или добавь свой аудио- или видеофайл.</li>
            <li>Загрузи аранжировку в <b>Битах</b> или готовый набор в <b>Пэдах</b>.</li>
            <li>В <b>Проекте</b> коснись клипа (долгое нажатие выделяет несколько), открой <b>Enjoykin</b> или накрути EQ в микшере.</li></ol>
          <div className="toolbar">
            {MOBILE_TEMPLATES.map((tpl) => (
              <button key={tpl.id} type="button" className="secondary" disabled={busy || recording}
                onClick={() => void run(async () => {
                  await session.applyTemplate(tpl);
                  setPage('project');
                  hideHelp();
                  return `Шаблон «${tpl.title}» готов! Нажми «Слушать проект».`;
                })}>
                {tpl.title}
              </button>
            ))}
          </div>
          <div className="toolbar">
            <button type="button" className="primary" onClick={hideHelp}>Поехали!</button>
            <button type="button" className="secondary" disabled={update.checking} onClick={() => void update.check(true)}>
              {update.checking ? 'Проверяю…' : 'Проверить обновления'}
            </button>
          </div>
          {update.message && <p className="muted" role="status">{update.message}</p>}
        </section>}
        {details && <section className="panel project-panel">
          <div className="toolbar">
            <button className="secondary" disabled={busy || recording || !state.canUndo} onClick={() => session.undo()}><Undo2 size={17} /> Отменить</button>
            <button className="secondary" disabled={busy || recording || !state.canRedo} onClick={() => session.redo()}><Redo2 size={17} /> Повторить</button>
            <button className="secondary" disabled={busy || recording} onClick={() => session.tapTempo()}>Натапать BPM</button>
          </div>
          <label className="check-line"><input type="checkbox" checked={adaptTempo}
            onChange={(e) => setAdaptTempo(e.target.checked)} /> Подгонять длину клипов при смене BPM</label>
          <div className="fields">
            <label>Основная нота<select value={project.musicalScale.root} disabled={busy || recording}
              onChange={(event) => changeScale(event.target.value as NoteName, project.musicalScale.mode)}>
              {NOTE_NAMES.map((note) => <option key={note}>{note}</option>)}</select></label>
            <label>Лад<select value={project.musicalScale.mode} disabled={busy || recording}
              onChange={(event) => changeScale(project.musicalScale.root, event.target.value as ScaleMode)}>
              {Object.entries(SCALES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          </div>
          <label>Готовая тональность<select value={project.musicalScale.label} disabled={busy || recording} onChange={(event) => {
            const mood = MOOD_PRESETS.find(({ label }) => label === event.target.value);
            if (mood) session.setScale(mood);
          }}><option value={project.musicalScale.label}>{project.musicalScale.label}</option>
            {MOOD_PRESETS.filter(({ label }) => label !== project.musicalScale.label).map(({ label }) => <option key={label}>{label}</option>)}
          </select></label>
          <fieldset disabled={busy}><Slider label="Общая громкость" value={project.masterVolume ?? 1} max={1.5}
            onValue={(value) => session.setMasterVolume(value)} /></fieldset>
          <PeakMeter />
          <details>
            <summary>Настройки редактора</summary>
            <fieldset disabled={busy}>
              <div className="fields">
                <label>Шаг привязки<select value={preferences.grid}
                  onChange={(e) => updatePreferences({ grid: e.target.value as SnapGrid })}>
                  <option value="sixteenth">¼ доли</option><option value="eighth">½ доли</option>
                  <option value="beat">Доля</option><option value="bar">Такт</option>
                </select></label>
                <label>Линейка<select value={preferences.ruler} onChange={(e) => updatePreferences({ ruler: e.target.value as EditorPreferences['ruler'] })}>
                  <option value="beats">Такты</option><option value="time">Время</option>
                </select></label>
              </div>
              <label className="check-line"><input type="checkbox" checked={preferences.snap}
                onChange={(e) => updatePreferences({ snap: e.target.checked })} /> Магнит</label>
              <label className="check-line"><input type="checkbox" checked={preferences.clipEdges} disabled={!preferences.snap}
                onChange={(e) => updatePreferences({ clipEdges: e.target.checked })} /> Привязка к клипам и курсору</label>
              <label className="check-line"><input type="checkbox" checked={preferences.startupGuide}
                onChange={(e) => updatePreferences({ startupGuide: e.target.checked })} /> Подсказки при запуске</label>
              <label className="check-line"><input type="checkbox" checked={preferences.beginnerGuide}
                onChange={(e) => updatePreferences({ beginnerGuide: e.target.checked })} /> Гид новичка в проекте</label>
              <label>Громкость экспорта<select value={preferences.exportNormalize}
                onChange={(e) => updatePreferences({ exportNormalize: e.target.value as ExportLoudnessMode })}>
                <option value="lufs14">-14 LUFS (стриминг / TikTok / YouTube)</option>
                <option value="peak">Пик -1 дБ (максимум без клипа)</option>
                <option value="off">Без нормализации</option>
              </select></label>
              <label>Тема интерфейса<select value={preferences.theme}
                onChange={(e) => updatePreferences({ theme: e.target.value as MobileTheme })}>
                <option value="studio">Студия (тёмная)</option>
                <option value="midnight">Ночь (OLED)</option>
                <option value="light">Светлая</option>
              </select></label>
              <div>
                <span className="muted" style={{ display: 'block', marginBottom: '.35rem' }}>Акцентный цвет</span>
                <div className="toolbar">
                  {ACCENT_OPTIONS.map((opt) => (
                    <button key={opt.id} type="button" className="secondary"
                      aria-pressed={preferences.accent.toLowerCase() === opt.id.toLowerCase()}
                      onClick={() => updatePreferences({ accent: opt.id })}
                      style={{ borderColor: opt.id }}>
                      <span style={{ width: 10, height: 10, borderRadius: '50%', background: opt.id, display: 'inline-block' }} />
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <details className="mobile-editor-subsettings">
                <summary>Панели и клавиши</summary>
                <label>Рабочее пространство<select value={preferences.workspaceMode} onChange={(event) => {
                  setFloatingOpen(false);
                  updatePreferences({ workspaceMode: event.target.value as DockMode });
                }}>
                  <option value="single">Один раздел</option><option value="left">Панель слева на широком экране</option>
                  <option value="right">Панель справа на широком экране</option><option value="floating">Плавающая панель в проекте</option>
                </select></label>
                <label>Инструмент рядом с проектом<select value={preferences.workspaceTool} onChange={(event) =>
                  updatePreferences({ workspaceTool: event.target.value as WorkspaceTool })}>
                  {PAGES.filter(({ id }) => id !== 'project').map(({ id, label }) =>
                    <option key={id} value={id}>{id === 'visualizer' ? 'Визуализация' : label}</option>)}
                </select></label>
                <label className="check-line"><input type="checkbox" checked={preferences.previewNotes}
                  onChange={(event) => updatePreferences({ previewNotes: event.target.checked })} /> Озвучивать ноты при постановке</label>
                <label className="check-line"><input type="checkbox" checked={preferences.keyboardPiano}
                  onChange={(event) => updatePreferences({ keyboardPiano: event.target.checked })} /> Играть с физической клавиатуры</label>
                <label>Клавиши на экране<select value={preferences.pianoOctaves} onChange={(event) =>
                  updatePreferences({ pianoOctaves: Number(event.target.value) as 1 | 2 })}>
                  <option value={1}>Одна октава</option><option value={2}>Две октавы</option>
                </select></label>
                <Slider label="Громкость клавиш" min={0} value={preferences.pianoGain}
                  onValue={(pianoGain) => updatePreferences({ pianoGain })} />
              </details>
              {formatPicker}
              <button className="secondary" onClick={() => setPreferences(EDITOR_DEFAULTS)}>Сбросить настройки</button>
            </fieldset>
          </details>
        </section>}
        {notice && <div role="status" className="notice">{notice}<button className="dismiss" aria-label="Скрыть сообщение" onClick={() => setNotice('')}>×</button></div>}
        {failure && <div role="alert" className="notice failure">{failure}<button className="dismiss" aria-label="Скрыть ошибку" onClick={() => setFailure('')}>×</button></div>}

        <div ref={dockRoot} className="mobile-workspace" data-layout={effectiveLayout}
          style={{ '--dock-width': `${(dockPreview ?? preferences.workspaceWidth) * 100}%` } as CSSProperties}>
        <div className="mobile-tools" hidden={toolPage === 'project'}>
          {page === 'project' && effectiveLayout !== 'single' && <header className="mobile-dock-title">
            <label>Панель
              <select value={preferences.workspaceTool} onChange={(event) => updatePreferences({ workspaceTool: event.target.value as WorkspaceTool })}>
                {PAGES.filter(({ id }) => id !== 'project').map(({ id, label }) =>
                  <option key={id} value={id}>{id === 'visualizer' ? 'Визуализация' : label}</option>)}
              </select>
            </label>
            {effectiveLayout === 'floating' && <button type="button" className="icon-button" aria-label="Закрыть плавающую панель"
              onClick={() => setFloatingOpen(false)}>×</button>}
          </header>}
        {toolPage === 'composer' && <MobileAutoComposer session={session} onOpenProject={() => setPage('project')} run={run} />}
        {toolPage === 'forge' && <MobileSoundForge session={session} run={run} />}
        {toolPage === 'beat' && (
          <>
            <SectionHeading title="Бит-машина">{pattern.name !== 'Основной бит' && <span className="current-pattern">{pattern.name}</span>}</SectionHeading>
            <div className="pack-switch">
              <button type="button" className="secondary" aria-pressed={beatView === 'patterns'} onClick={() => {
                if (session.getSnapshot().previewId?.startsWith('arrangement-preview:')) session.stop();
                setBeatView('patterns');
              }}>Бит-паттерны</button>
              <button type="button" className="secondary" aria-pressed={beatView === 'arrangements'} onClick={() => setBeatView('arrangements')}>Аранжировки</button>
            </div>
            {beatView === 'arrangements' ? <RecordedArrangements session={session} state={state} disabled={busy || recording} run={run}
              onAdded={(id) => { setSelected(id); setPage('project'); }} /> : <>
            <section className="panel presets" aria-label="Готовые ритмы">
              <div className="fields">
                <label>Жанр<select value={genre} onChange={(event) => {setGenre(event.target.value as BeatGenre | 'all'); setPresetId('');}}>
                  <option value="all">Все жанры</option>{BEAT_GENRES.map((name) => <option key={name}>{name}</option>)}
                </select></label>
                <label>Готовый бит<select value={presetId} onChange={(event) => setPresetId(event.target.value)}>
                  <option value="">Выбери ритм</option>
                  {BEAT_PRESETS.filter((item) => genre === 'all' || item.genre === genre).map((item) =>
                    <option value={item.id} key={item.id}>{item.name} · {item.bpm} BPM</option>)}
                </select></label>
              </div>
              <button className="secondary fill" disabled={!presetId || recording || busy} onClick={() => {
                const preset = BEAT_PRESETS.find(({ id }) => id === presetId);
                if (preset) session.usePreset(preset);
              }}>Загрузить ритм</button>
              {genre !== 'all' && <button className="secondary fill" disabled={busy || recording} onClick={() => void run(async () => {
                const count = await session.loadBeatPack(genre);
                if (count) setPage('sounds');
                return count ? `Пак «${genre}» добавлен. Лупов: ${count}.` : 'Этот пак уже в звуках.';
              })}>Загрузить пак «{genre}»</button>}
              {presetId && <button className="secondary fill" disabled={busy || recording} onClick={() => {
                const preset = BEAT_PRESETS.find(({ id }) => id === presetId);
                if (preset) void run(() => session.previewPreset(preset));
              }}>{state.previewId === 'beat-preset-' + presetId ? 'Стоп превью' : 'Послушать готовый ритм'}</button>}
            </section>

            <div className="toolbar">
              {project.beatPatterns.map((pat, idx) => (
                <button key={pat.id} type="button" className="secondary"
                  aria-pressed={idx === activePatternIdx}
                  onClick={() => session.selectPattern(idx)}>
                  {idx + 1}. {pat.name}
                </button>
              ))}
              <button type="button" className="secondary" disabled={busy} onClick={() => session.addBeatPattern()}>+ Копия</button>
              {project.beatPatterns.length > 1 && <button type="button" className="danger" disabled={busy}
                onClick={() => session.removeBeatPattern()}>Удалить</button>}
            </div>

            <div className="toolbar">
              <button className="primary" aria-pressed={mode === 'beat'} disabled={busy || recording} onClick={() => void report(() => session.togglePlayback('beat'))}>
                {mode === 'beat' ? <Square size={17} /> : <Play size={17} />}{mode === 'beat' ? 'Остановить' : 'Слушать бит'}
              </button>
              <button className="secondary" disabled={busy} onClick={() => openAudioPicker()}><Upload size={17} /> Свой звук</button>
            </div>

            <div className="toolbar">
              <button className="secondary" disabled={busy} onClick={() => session.addBeatLane()}>Добавить звук</button>
              <button className="secondary" disabled={busy} onClick={() => session.clearSteps()}>Очистить шаги</button>
              <button className="secondary" disabled={busy} aria-pressed={stepVelMode}
                onClick={() => setStepVelMode((v) => !v)}>Сила шагов</button>
              <button className="secondary" disabled={busy} aria-pressed={state.beatLive} onClick={() => session.setBeatLive(!state.beatLive)}>Играть бит вместе с проектом</button>
            </div>
            <fieldset disabled={busy}>
              <Slider label={`Свинг (${Math.round((pattern.swing ?? 0) * 100)}%)`} value={pattern.swing ?? 0} max={0.5} step={0.02}
                onValue={(swing) => session.setPatternSwing(swing)} />
            </fieldset>
            <section aria-label="Шаги бит-машины" className="lanes">
              {pattern.lanes.map((lane, laneIndex) => (
                <article className={`panel lane lane-${laneIndex % 4}`} key={lane.id}>
                  <header className="lane-header">
                    <h2>{lane.name}</h2>
                    <SoundPicker label="Звук дорожки" value={lane.assetId} assets={project.assets} disabled={busy} onChange={(id) => session.assignLane(lane.id, id)} />
                  </header>
                  <div className="steps" role="group" aria-label={lane.name}>
                    {lane.steps.map((value, index) => {
                      const velClass = value.active
                        ? value.velocity < 0.5 ? 'vel-low' : value.velocity < 0.8 ? 'vel-mid' : ''
                        : '';
                      return (
                        <button
                          key={index} type="button" aria-label={`${lane.name}, шаг ${index + 1}`}
                          aria-pressed={value.active} disabled={busy}
                          className={`step ${value.active ? 'enabled' : ''} ${velClass} ${step === index ? 'playing' : ''}`}
                          onClick={() => stepVelMode ? session.cycleStepVelocity(lane.id, index) : session.toggleStep(lane.id, index)}
                        >{stepVelMode && value.active ? `${Math.round(value.velocity * 100)}` : index + 1}</button>
                      );
                    })}
                  </div>
                  <details><summary>Настройки звука</summary>
                    <div className="toolbar">
                      <button className="secondary" disabled={busy || recording} onClick={() => void report(() => session.previewBeatLane(laneIndex))}>Послушать звук</button>
                      <button type="button" className="secondary" disabled={busy} onClick={() => session.fillBeatLaneInterval(lane.id, 2)}>Заполнить ½</button>
                      <button type="button" className="secondary" disabled={busy} onClick={() => session.fillBeatLaneInterval(lane.id, 4)}>Заполнить ¼</button>
                      <button className="secondary" disabled={busy} aria-pressed={lane.muted} onClick={() => session.updateBeatLane(lane.id, { muted: !lane.muted })}>Приглушить</button>
                      <button className="secondary" disabled={busy} onClick={() => session.removeBeatLane(lane.id)}>Убрать звук</button>
                    </div>
                    <fieldset disabled={busy}><Slider label="Громкость звука" value={lane.gain} max={1.5}
                      onValue={(gain) => session.updateBeatLane(lane.id, { gain })} /></fieldset>
                  </details>
                </article>
              ))}
            </section>
            <div className="toolbar">
              <button className="secondary" disabled={busy} onClick={() => void run(async () => {
                const clipId = await session.addBeatToProject();
                setEditingBeatId(clipId);
                setSelected(clipId);
                setPage('project');
                return 'Два такта добавлены в проект.';
              })}><Plus size={18} /> В проект</button>
              {editingBeatId && project.tracks.some((t) => t.clips.some((c) => c.id === editingBeatId)) && (
                <button className="primary" disabled={busy} onClick={() => void run(async () => {
                  await session.addBeatToProject(editingBeatId);
                  setPage('project');
                  return 'Бит-клип обновлён!';
                })}>Обновить клип бита</button>
              )}
              <button className="secondary" disabled={busy} onClick={() => void exportAudio('beat')}><Download size={18} /> Скачать бит</button>
              {formatPicker}
            </div>
            </>}
          </>
        )}

        {toolPage === 'pads' && (
          <>
            <SectionHeading title="Джем-пэды" />
            <RecordedJamBank session={session} state={state} disabled={busy || recording} run={run} />
            {pickerPad && <JamSoundPicker session={session} state={state} pad={pickerPad} disabled={busy || recording}
              run={run} onClose={() => setPadPickerId(null)} />}
            <div className="toolbar">
              <button className="primary" disabled={busy || recording} onClick={() => void run(async () => {
                const count = await session.fillStarterPads();
                return count ? `Добавлено лупов: ${count}.` : 'Свободные пэды уже заполнены или набор назначен.';
              })}><Plus size={17} /> Стартовые лупы</button>
              <button className="secondary" disabled={busy} onClick={() => openAudioPicker()}><Upload size={17} /> Свой звук</button>
            </div>
            <div className="toolbar">
              <button className="secondary" disabled={busy || recording}
                aria-pressed={mode === 'pads' && state.jamIsolated && !state.soloPadId}
                onClick={() => void report(() => session.listenToPads())}><Headphones size={16} />
                {mode === 'pads' && state.jamIsolated && !state.soloPadId ? 'Стоп · только пэды' : 'Слушать только пэды'}
              </button>
              <button className="secondary" disabled={busy || recording} aria-pressed={!state.jamIsolated}
                onClick={() => session.setJamIsolation(!state.jamIsolated)}>Пэды вместе с проектом</button>
            </div>
            <p className="muted">Плитка запускает луп в джеме. «Послушать» проигрывает звук один раз, «Соло» зацикливает один пэд без остальных.</p>
            <div className="pad-grid">
              {project.jamPads.map((pad, index) => {
                const phase = pads[pad.id] ?? 'idle';
                const status = pad.assetId ? PAD_STATUS[phase] : 'Выбери звук ниже';
                return (
                  <article key={pad.id} className={`pad-card lane-${index % 4} ${phase !== 'idle' ? 'active' : ''}`}>
                    <button
                      type="button" className="pad-trigger" aria-pressed={phase !== 'idle'}
                      disabled={!pad.assetId || busy} onClick={() => void report(() => session.togglePad(pad))}
                    ><span>{pad.label}</span><small>{status}</small></button>
                    <div className="pad-actions">
                      <button className="secondary" aria-label={`Послушать пэд ${pad.label}`}
                        disabled={!pad.assetId || busy || recording} aria-pressed={state.previewId === pad.assetId && !!pad.assetId}
                        onClick={() => { if (pad.assetId) void report(() => session.preview(pad.assetId!)); }}><Headphones size={16} /></button>
                      <button className="secondary" aria-pressed={state.soloPadId === pad.id}
                        disabled={!pad.assetId || busy || recording} onClick={() => void report(() => session.soloPad(pad))}>
                        {state.soloPadId === pad.id ? 'Стоп соло' : 'Соло'}</button>
                    </div>
                    <button type="button" className="secondary" disabled={busy || recording}
                      aria-label={`Пакеты для пэда ${pad.label}`} onClick={() => setPadPickerId(pad.id)}>Пакеты</button>
                    <SoundPicker label="Звук пэда"  value={pad.assetId} assets={project.assets} disabled={busy || recording} onChange={(id) => session.assignPad(pad.id, id)} />
                    {pad.assetId && <details>
                      <summary>Настройки пэда</summary>
                      <label>Длина лупа<select value={pad.loopBars} disabled={busy || recording} onChange={(event) =>
                        session.updatePad(pad.id, { loopBars: Number(event.target.value) })}>
                        {Array.from({ length: 16 }, (_, index) => <option key={index} value={index + 1}>{index + 1} такт.</option>)}
                      </select></label>
                      <Slider label={`Громкость пэда (${Math.round((pad.volume ?? 0.9) * 100)}%)`}
                        value={pad.volume ?? 0.9} max={1.5} step={0.05}
                        onValue={(volume) => session.updatePad(pad.id, { volume })} />
                      <label>Играть по очереди<select value={pad.group ?? ''} disabled={busy || recording} onChange={(event) =>
                        session.updatePad(pad.id, { group: event.target.value || null })}>
                        <option value="">Без группы</option>
                        {[...new Set(['Бит', 'Бас', 'Мелодия', ...project.jamPads.flatMap((item) => item.group ? [item.group] : [])])]
                          .map((group) => <option key={group}>{group}</option>)}
                      </select></label>
                    </details>}
                  </article>
                );
              })}
            </div>
            <div className="toolbar">
              <button className={recording ? 'danger' : 'secondary'} disabled={busy} onClick={() => void report(async () => {
                const count = await session.toggleJamRecording();
                return count === null ? 'Запись началась. Запусти пэды.' : count > 0 ? `Джем добавлен в проект. Блоков: ${count}.` : 'Пэды не успели сыграть.';
              })}>{recording ? <Square size={16} /> : <Circle size={16} />}{recording ? `Завершить запись · ${state.recordedCount}` : 'Записать джем'}</button>
              <button className="secondary" disabled={busy || mode !== 'pads' || recording} onClick={session.stop}><Square size={17} /> Стоп</button>
            </div>
            {hasJam && <section className="panel project-panel">
              <h2>Последняя запись джема</h2>
              <div className="toolbar">
                <button className="primary" disabled={busy || recording} onClick={() => void report(() => session.togglePlayback('jam'))}>
                  {mode === 'jam' ? 'Стоп' : 'Слушать только джем'}</button>
                <button className="secondary" disabled={busy || recording} onClick={() => void exportAudio('jam')}>Скачать джем</button>
                {formatPicker}
              </div>
            </section>}
          </>
        )}

        {toolPage === 'sounds' && <>
          <SectionHeading title="Звуки" />
          <SoundLibrary session={session} state={state} disabled={busy || recording} run={run}
            onImport={() => openAudioPicker()} onProject={() => setPage('project')} />
        </>}

        <div hidden={toolPage !== 'instrument'} className="instrument-page">
          <SectionHeading title="Синтезатор" />
          <InstrumentPanel key={project.id} session={session} state={state} disabled={busy || recording}
            selected={selected} openRequest={instrumentRequest} importedId={instrumentSample} format={format}
            visible={toolPage === 'instrument'} preferences={preferences}
            onImport={() => openAudioPicker('instrument')} onProject={(id) => { setSelected(id); setPage('project'); }} run={run} />
        </div>

        {toolPage === 'visualizer' && <Suspense fallback={<div className="panel muted">Открываю визуализацию…</div>}>
          <Visualizer key={project.id} session={session} state={state} preferences={preferences} disabled={busy || recording} />
        </Suspense>}
        </div>
        {isDocked && <button className="mobile-dock-divider" type="button" aria-label="Изменить ширину панели"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            dockDrag.current = { pointer: event.pointerId, width: preferences.workspaceWidth };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const gesture = dockDrag.current;
            const bounds = dockRoot.current?.getBoundingClientRect();
            if (!bounds || !gesture || event.pointerId !== gesture.pointer) return;
            const fraction = (event.clientX - bounds.left) / bounds.width;
            gesture.width = Math.min(.58, Math.max(.32, effectiveLayout === 'left' ? fraction : 1 - fraction));
            setDockPreview(gesture.width);
          }}
          onPointerUp={(event) => {
            if (dockDrag.current?.pointer !== event.pointerId) return;
            updatePreferences({ workspaceWidth: dockDrag.current.width });
            dockDrag.current = null;
            setDockPreview(null);
          }}
          onPointerCancel={() => { dockDrag.current = null; setDockPreview(null); }}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            updatePreferences({ workspaceWidth: Math.min(.58, Math.max(.32,
              preferences.workspaceWidth + (event.key === 'ArrowLeft' ? -.02 : .02))) });
          }} />}
        {page === 'project' && (
          <div className="mobile-project-pages">
            <SectionHeading title="Проект">
              <div className="toolbar">
                {preferences.workspaceMode === 'floating' && <button className="icon-button" aria-label="Открыть плавающую панель"
                  onClick={() => setFloatingOpen(true)}><PanelLeft size={18} /></button>}
                <button className="icon-button" disabled={busy || recording || !state.canUndo} aria-label="Отменить" onClick={() => session.undo()}><Undo2 size={18} /></button>
                <button className="icon-button" disabled={busy || recording || !state.canRedo} aria-label="Повторить" onClick={() => session.redo()}><Redo2 size={18} /></button>
              </div>
            </SectionHeading>
            <section className="panel project-panel">
              <label>Название<input value={project.name} disabled={busy} onChange={(event) => session.rename(event.target.value)} /></label>
              {state.unavailable > 0 && <p className="muted">Недоступных звуков: {state.unavailable}. Для переноса с ПК используй упакованный ZIP.</p>}
              <div className="toolbar">
                <button type="button" className="primary" disabled={busy || recording} onClick={() => { if (mayReplace()) projectFile.current?.click(); }}><FolderOpen size={17} /> Открыть проект</button>
                <button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => {
                  await saveLocal(session.bundle());
                  pendingSave.current = false;
                  setWasSaved(session.getSnapshot().project);
                  return 'Проект сохранён на этом устройстве.';
                })}><Save size={17} /> Сохранить</button>
                <button className="secondary" disabled={busy || recording} onClick={() => {
                  if (mayReplace()) void run(async () => { await session.reset(); setSelected(''); return 'Новый проект открыт.'; });
                }}><Plus size={17} /> Новый</button>
              </div>
              <details>
                <summary>Шаблон трека в 1 клик</summary>
                <div className="toolbar">
                  {MOBILE_TEMPLATES.map((tpl) => (
                    <button key={tpl.id} type="button" className="secondary" disabled={busy || recording}
                      onClick={() => {
                        if (mayReplace()) void run(async () => {
                          await session.applyTemplate(tpl);
                          setSelected('');
                          return `Шаблон «${tpl.title}» готов!`;
                        });
                      }}>
                      {tpl.title}
                    </button>
                  ))}
                </div>
              </details>
              <button className="secondary fill" disabled={busy} onClick={() => void run(async () => saveFile(
                `${safeName(project.name)}.zip`, 'application/zip', writeBundle(session.bundle()),
              ))}><Download size={17} /> ZIP для переноса на ПК</button>
            </section>

            {preferences.beginnerGuide && (() => {
              const hasAssets = project.assets.length > 0;
              const hasAnyClips = project.tracks.some((t) => t.clips.length > 0);
              const hasMelOrVoice = project.tracks.some((t) =>
                t.clips.some((c) => c.enjoykinData?.autoTuneEnabled || project.assets.find((a) => a.id === c.assetId)?.instrument));
              const hasMix = project.tracks.some((t) => t.effects.some((fx) => fx.enabled) || t.eq?.enabled || t.compressor?.enabled);
              const guideSteps = [
                { done: hasAssets, label: '1. Добавь звуки или видео', go: () => setPage('sounds') },
                { done: hasAnyClips, label: '2. Поставь бит или сэмпл', go: () => setPage('beat') },
                { done: hasMelOrVoice, label: '3. Напиши мелодию / Enjoykin', go: () => setPage('instrument') },
                { done: hasMix, label: '4. Включи эффект или EQ в микшере', go: () => {} },
              ];
              const doneCount = guideSteps.filter((s) => s.done).length;
              if (doneCount === guideSteps.length) return null;
              return <section className="panel project-panel guide" aria-label="Гид новичка">
                <div className="section-heading">
                  <h2>Гид новичка ({doneCount}/{guideSteps.length})</h2>
                  <button type="button" className="secondary" onClick={() => updatePreferences({ beginnerGuide: false })}>Скрыть</button>
                </div>
                <div className="toolbar">
                  {guideSteps.map((s) => (
                    <button key={s.label} type="button" className="secondary" aria-pressed={s.done} onClick={s.go}>
                      {s.done ? '✓ ' : ''}{s.label}
                    </button>
                  ))}
                </div>
              </section>;
            })()}

            <div className="toolbar">
              <button className="primary" disabled={busy || !hasClips || recording} aria-pressed={mode === 'project'}
                onClick={() => void report(() => session.togglePlayback('project'))}>
                {mode === 'project' ? <Square size={17} /> : <Play size={17} />}{mode === 'project' ? 'Стоп' : 'Слушать проект'}
              </button>
              <button className="secondary" disabled={busy || !hasClips || recording} onClick={() => void exportAudio('project')}>
                <Download size={17} /> Экспорт звука</button>
              {formatPicker}
            </div>
            <TimelineEditor session={session} state={state} disabled={busy || recording} run={run} selected={selected} setSelected={setSelected}
              preferences={preferences} onPreferences={updatePreferences}
              onInstrument={(id) => { setInstrumentRequest({ id }); setPage('instrument'); }}
              onBeatPattern={(clipId) => {
                if (session.loadBeatPatternFromClip(clipId)) {
                  setEditingBeatId(clipId);
                  setPage('beat');
                }
              }} />
          </div>
        )}
        </div>
      </main>

      <nav className="bottom-nav" aria-label="Разделы">
        {PAGES.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-current={page === id ? 'page' : undefined} aria-label={id === 'visualizer' ? 'Визуализация звука' : label} title={id === 'visualizer' ? 'Визуализация звука' : label}
            onClick={() => { setFloatingOpen(false); setPage(id); }}><Icon size={21} />{label}</button>
        ))}
      </nav>
      <input ref={audioFile} aria-label="Выбрать аудио или видео" type="file" accept="audio/*,video/*,.wav,.mp3,.ogg,.flac,.m4a,.aac,.opus,.aiff,.mp4,.mov,.webm,.mkv" hidden onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void run(async () => {
          const asset = await session.importSound(file);
          return afterImport(asset);
        });
      }} />
      <input ref={projectFile} aria-label="Выбрать файл проекта" type="file" accept=".bcut,.zip,application/zip,application/octet-stream" hidden onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void run(async () => {
          if (file.size > MAX_PROJECT_BYTES) throw new Error('Файл проекта превышает 96 МБ.');
          const bundle = readBundle(new Uint8Array(await file.arrayBuffer()), /\.zip$/i.test(file.name));
          const missing = await session.load(bundle);
          setSelected('');
          return missing ? `Проект открыт. Недоступных звуков: ${missing}.` : `«${bundle.project.name}» открыт.`;
        });
      }} />
      {busy && <div className="busy" role="status" aria-label="Обработка"><Music2 size={15} /> Готовлю…</div>}
    </div>
  );
}
