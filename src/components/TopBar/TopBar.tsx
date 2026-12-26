import { PlaybackIndicator } from './PlaybackSettings';
import { t, useLanguage } from '../../i18n';
import { StemDialog } from './StemDialog';
import { openStems } from '../../services/stemService';
import { lazy, Suspense, useRef, useState } from 'react';
import appIcon from '../../../build/icon.png';
import {
  AudioLines, Bot,
  ChevronDown,
  Clock,
  Download,
  FilePlus,
  Film,
  FolderOpen,
  Hand,
  House,
  PanelLeft,
  Pause,
  Play,
  Redo2,
  Repeat,
  Save,
  Square,
  Undo2,
  Wand2,
} from 'lucide-react';
import { MAX_BPM, MIN_BPM, MOOD_PRESETS } from '@shared/defaults';
import { useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { useUIStore } from '@store/useUIStore';
import {
  transportPause,
  transportPlay,
  transportStop,
} from '../../services/audioRuntime';
import {
  bundleCurrentProject,
  createNewProject,
  exportProjectAudio,
  exportProjectVideoMp4,
  openProjectFromDisk,
  saveCurrentProject,
} from '../../services/projectService';
import { IconButton } from '../common/IconButton';
import { PeakMeter } from './PeakMeter';
import { UpdateBanner, useWindowsUpdate } from './UpdateBanner';
import { QuickStart } from './QuickStart';
import { SettingsMenu } from './SettingsMenu';

const MasteringDialog = lazy(() => import('../Mastering/MasteringDialog'));
const VisualizerStudio = lazy(() => import('../Visualizer/VisualizerStudio'));
import { openComposer } from '@store/composer';

function formatBarBeat(positionBeat: number, beatsPerBar: number): string {
  const safe = Math.max(0, positionBeat);
  const bar = Math.floor(safe / beatsPerBar) + 1;
  const beatInBar = Math.floor(safe % beatsPerBar) + 1;
  const sixteenth = Math.floor((safe % 1) * 4) + 1;
  return `${bar}.${beatInBar}.${sixteenth}`;
}

function TransportPosition({ beatsPerBar }: { beatsPerBar: number }) {
  useLanguage();
  const step = useTransportStore((s) => Math.floor(s.positionBeat * 4));
  return (
    <div title={t("Текущее место — такт, доля, шаг")} className="min-w-[56px] px-1 text-center font-mono text-sm font-semibold text-ink">
      {formatBarBeat(step / 4, beatsPerBar)}
    </div>
  );
}

export function TopBar() {
  useLanguage();
  const [mastering, setMastering] = useState(false);
  const [visualizer, setVisualizer] = useState(false);
  const { update, check, dismiss } = useWindowsUpdate();
  const project = useProjectStore((s) => s.project);
  const dirty = useProjectStore((s) => s.dirty);
  const canUndo = useProjectStore((s) => s.canUndo);
  const canRedo = useProjectStore((s) => s.canRedo);
  const undo = useProjectStore((s) => s.undo);
  const redo = useProjectStore((s) => s.redo);
  const setProjectName = useProjectStore((s) => s.setProjectName);
  const setBpm = useProjectStore((s) => s.setBpm);
  const setScale = useProjectStore((s) => s.setScale);

  const status = useTransportStore((s) => s.status);
  const loop = useTransportStore((s) => s.loop);
  const metronomeEnabled = useTransportStore((s) => s.metronomeEnabled);
  const toggleLoop = useTransportStore((s) => s.toggleLoop);
  const toggleMetronome = useTransportStore((s) => s.toggleMetronome);

  const exporting = useUIStore((s) => s.exporting);
  const libraryOpen = useUIStore((s) => s.libraryOpen);
  const videoPanelOpen = useUIStore((s) => s.videoPanelOpen);
  const setLibraryOpen = useUIStore((s) => s.setLibraryOpen);
  const setVideoPanelOpen = useUIStore((s) => s.setVideoPanelOpen);
  const tapTimes = useRef<number[]>([]);
  const exportMenu = useRef<HTMLDetailsElement>(null);

  const handleTapTempo = (): void => {
    const now = performance.now();
    const list = tapTimes.current;
    if (list.length > 0 && now - list[list.length - 1] > 2000) {
      list.length = 0;
    }
    list.push(now);
    if (list.length > 6) list.shift();
    if (list.length >= 2) {
      let sum = 0;
      for (let i = 1; i < list.length; i++) sum += list[i] - list[i - 1];
      const avgMs = sum / (list.length - 1);
      if (avgMs > 100) setBpm(Math.round(60000 / avgMs));
    }
  };

  const scaleKey = `${project.musicalScale.root}:${project.musicalScale.mode}`;

  return (
    <>
    <PlaybackIndicator />
    <StemDialog />
    {mastering && <Suspense fallback={null}><MasteringDialog close={() => setMastering(false)} /></Suspense>}
    {visualizer && <Suspense fallback={null}><VisualizerStudio close={() => setVisualizer(false)} /></Suspense>}
    {update && <UpdateBanner update={update} onDismiss={dismiss} />}
    <header className="bc-desktop-bar flex h-14 shrink-0 items-center justify-between gap-2 border-b border-line bg-panel px-2 xl:px-3">
      <div className="flex shrink-0 items-center gap-1.5">
        <div className="flex shrink-0 items-center gap-2 pr-0.5">
          <button
            type="button"
            title={t("Быстрый старт и шаблоны")}
            aria-label={t("Быстрый старт")}
            className="group relative h-8 w-8 shrink-0 rounded-lg"
            onClick={() => useUIStore.getState().setWelcomeOpen(!useUIStore.getState().welcomeOpen)}
          >
            <img className="h-full w-full group-hover:opacity-30" src={appIcon} alt="" />
            <House size={17} className="absolute inset-0 m-auto opacity-0 group-hover:opacity-100" />
          </button>
          <span className="hidden font-semibold tracking-tight 2xl:inline">BeatCut</span>
        </div>

        <div className="relative flex items-center">
          <input
            type="text"
            value={project.name}
            onChange={(e) => setProjectName(e.target.value)}
            title={t("Название твоего трека")}
            aria-label={t("Название проекта")}
            className="w-24 rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm font-medium text-ink focus:border-accent xl:w-32"
          />
          {dirty && (
            <span
              title={t("Есть несохранённые изменения")}
              className="absolute right-2 h-2 w-2 rounded-full bg-track-sfx"
            />
          )}
        </div>

        <div className="flex items-center gap-1">
          <IconButton tip={t("Новый проект")} className="px-2" onClick={() => void createNewProject()}>
            <FilePlus size={16} />
          </IconButton>
          <IconButton tip={t("Открыть проект (.bcut) — Ctrl+O")} className="px-2" onClick={() => void openProjectFromDisk()}>
            <FolderOpen size={16} />
          </IconButton>
          <IconButton tip={t("Сохранить проект — Ctrl+S")} className="px-2" onClick={() => void saveCurrentProject(false)}>
            <Save size={16} />
          </IconButton>
          <IconButton tip={t("Отменить (Ctrl+Z)")} className="px-2" disabled={!canUndo} onClick={undo}>
            <Undo2 size={16} />
          </IconButton>
          <IconButton tip={t("Повторить (Ctrl+Shift+Z / Ctrl+Y)")} className="px-2" disabled={!canRedo} onClick={redo}>
            <Redo2 size={16} />
          </IconButton>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 xl:gap-2">
        <div className="flex items-center gap-1 rounded-xl bg-bg p-1">
          <IconButton
            tip={status === 'playing' ? t('Пауза (Пробел)') : t('Играть (Пробел)')}
            active={status === 'playing'}
            className="h-8 px-3"
            onClick={() => (status === 'playing' ? transportPause() : void transportPlay())}
          >
            {status === 'playing' ? <Pause size={16} /> : <Play size={16} />}
          </IconButton>
          <IconButton tip={t("Стоп и в начало")} className="h-8 px-2.5" onClick={transportStop}>
            <Square size={15} />
          </IconButton>
          <IconButton
            tip={t("Повтор участка (Loop)")}
            active={loop.enabled}
            className="h-8 px-2.5"
            onClick={toggleLoop}
          >
            <Repeat size={15} />
          </IconButton>
          <IconButton
            tip={t("Метроном (щёлкает в ритм)")}
            active={metronomeEnabled}
            className="h-8 px-2.5"
            onClick={toggleMetronome}
          >
            <Clock size={15} />
          </IconButton>
          <TransportPosition beatsPerBar={project.timeSignature[0] || 4} />
        </div>

        <div className="flex items-center gap-1 rounded-xl bg-bg px-2 py-1">
          <span className="hidden text-xs text-mute xl:inline">{t("Темп")}</span>
          <input
            type="number"
            min={MIN_BPM}
            max={MAX_BPM}
            value={project.bpm}
            onChange={(e) => setBpm(Number(e.target.value) || 120)}
            title={t("Скорость трека в ударах в минуту (BPM)")}
            aria-label={t("Темп BPM")}
            className="w-14 rounded bg-panel2 px-1.5 py-1 text-center font-mono text-sm font-semibold text-ink"
          />
          <IconButton tip={t("Кликай в ритм, чтобы настучать нужный темп")} className="h-7 px-2 text-xs" onClick={handleTapTempo}>
            <Hand size={14} />
            <span className="hidden 2xl:inline">{t("Настучать")}</span>
          </IconButton>
        </div>

        <label className="flex items-center gap-1.5 rounded-xl bg-bg px-2.5 py-1" title={t("Общее настроение трека — синтезатор и автотюн подстроятся под него")}>
          <span className="hidden text-xs text-mute 2xl:inline">{t("Настроение")}</span>
          <select
            value={scaleKey}
            onChange={(e) => {
              const found = MOOD_PRESETS.find((m) => `${m.root}:${m.mode}` === e.target.value);
              if (found) setScale(found);
            }}
            className="max-w-[120px] rounded bg-panel2 px-2 py-1 text-xs font-medium text-ink xl:max-w-[170px]"
          >
            {!MOOD_PRESETS.some(m => m.root + ':' + m.mode === scaleKey) && <option value={scaleKey}>{project.musicalScale.label}</option>}
            {MOOD_PRESETS.map((m) => (
              <option key={`${m.root}:${m.mode}`} value={`${m.root}:${m.mode}`}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <IconButton tip={t("Показать / скрыть библиотеку звуков")} active={libraryOpen} className="h-9 px-2" onClick={() => setLibraryOpen(!libraryOpen)}>
          <PanelLeft size={15} />
        </IconButton>
        <IconButton tip={t("Показать / скрыть видео-монитор")} active={videoPanelOpen} className="h-9 px-2" onClick={() => setVideoPanelOpen(!videoPanelOpen)}>
          <Film size={15} />
        </IconButton>
        <PeakMeter />
            <button
          type="button"
          aria-label="AutoComposer" title={t("BeatCut AutoComposer — автоматически сочинить трек, вариацию или сопровождение")}
          onClick={() => openComposer()}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/15 px-2.5 text-xs font-bold text-accent hover:bg-accent/25"
        >
          <Wand2 size={14} />
          <span className="hidden xl:inline">AutoComposer</span>
        </button>
        <details
          ref={exportMenu}
          className="relative"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && event.currentTarget.open) {
              event.currentTarget.open = false;
              event.currentTarget.querySelector('summary')?.focus();
            }
          }}
        >
          <summary
            className="flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg bg-accent px-2.5 text-xs font-semibold text-white hover:opacity-90"
            onClick={(event) => { if (exporting) event.preventDefault(); }}
            aria-disabled={exporting}
          >
            <Download size={15} />
            <span>{exporting ? t('Собираю…') : t('Экспорт')}</span>
            <ChevronDown size={13} />
          </summary>
          <div className="absolute right-0 top-11 z-[60] grid w-56 gap-1 rounded-xl border border-line bg-panel2 p-1.5 shadow-clip">
            <button type="button" className="flex items-center gap-2 rounded-lg bg-accent/15 px-2.5 py-2 text-left text-xs font-bold hover:bg-accent/25"
              disabled={exporting} onClick={() => {
                if (exportMenu.current) exportMenu.current.open = false;
                setMastering(true);
              }}>
              <AudioLines size={15} className="text-accent" />{t('Мастеринг')} · A/B
            </button>
            {(['wav', 'mp3'] as const).map((format) => (
              <button
                type="button"
                key={format}
                disabled={exporting}
                onClick={() => {
                  if (exportMenu.current) exportMenu.current.open = false;
                  void exportProjectAudio(format);
                }}
                className="rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-ink hover:bg-line"
              >
                {t("Экспорт")} {format.toUpperCase()} {t("(весь трек)")}
              </button>
            ))}
            <button type="button" className="rounded-lg px-2.5 py-2 text-left text-xs font-semibold hover:bg-line" disabled={exporting}
              onClick={() => { if (exportMenu.current) exportMenu.current.open = false; openStems(); }}>
              {t("Дорожки WAV в ZIP")}
            </button>
            {loop.enabled && (
              <button
                type="button"
                disabled={exporting}
                onClick={() => {
                  if (exportMenu.current) exportMenu.current.open = false;
                  void exportProjectAudio(useUIStore.getState().preferredExport, true);
                }}
                className="rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-track-jam hover:bg-line"
              >
                {t("Экспорт только петли (Loop)")}
              </button>
            )}
            <button
              type="button"
              disabled={exporting}
              onClick={() => {
                if (exportMenu.current) exportMenu.current.open = false;
                void exportProjectVideoMp4();
              }}
              className="rounded-lg border-t border-line px-2.5 py-2 text-left text-xs font-semibold text-track-sfx hover:bg-line"
            >
              {t("Экспорт видео MP4 (со звуком)")}
            </button>
            <button type="button" className="rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-emerald-300 hover:bg-line" disabled={exporting}
              title={t("Мягкое сжатие и выравнивание громкости до −14 LUFS с ограничением пиков")}
              onClick={() => { if (exportMenu.current) exportMenu.current.open = false; void exportProjectAudio(useUIStore.getState().preferredExport, false, true); }}>
              {t("Мягкий мастер ·")} {useUIStore.getState().preferredExport.toUpperCase()}
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => {
                if (exportMenu.current) exportMenu.current.open = false;
                void bundleCurrentProject();
              }}
              className="rounded-lg border-t border-line px-2.5 py-2 text-left text-xs font-semibold hover:bg-line disabled:opacity-50"
            >
              {t("Упаковать проект в ZIP")}
            </button>
          </div>
        </details>
        <IconButton tip={t("Визуализация звука")} aria-label={t("Визуализация звука")} onClick={() => setVisualizer(true)} className="text-accent">
          <AudioLines size={17} /><span className="hidden 2xl:inline">{t("Визуализация")}</span>
        </IconButton>
        <IconButton aria-label={t("Продюсер")} tip={t("Продюсер · Ctrl+Shift+P")} className="text-accent" onClick={()=>window.dispatchEvent(new Event('beatcut:producer'))}><Bot size={18}/></IconButton>
        <SettingsMenu />
        <QuickStart onCheckUpdate={() => void check(true)} />
      </div>
    </header>
    </>
  );
}
