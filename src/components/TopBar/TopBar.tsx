import { Popup } from '../common/Popup';
import { WorkspaceSwitch } from '../Workspace/WorkspaceSwitch';
import { importFromDialog } from '../../services/mediaService';
import { PlaybackIndicator } from './PlaybackSettings';
import { t, useLanguage } from '../../i18n';
import { StemDialog } from './StemDialog';
import { openStems } from '../../services/stemService';
import { lazy, Suspense, useRef, useState } from 'react';
import appIcon from '../../../build/icon.png';
import {
  AudioLines,
  Bot,
  ChevronDown,
  Clock,
  Download,
  FilePlus,
  Film,
  FolderOpen,
  Hand,
  House,
  Menu,
  Settings2,
  Upload,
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
import { transportPause, transportPlay, transportStop } from '../../services/audioRuntime';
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
    <div
      title={t('Текущее место — такт, доля, шаг')}
      className="min-w-[56px] px-1 text-center font-mono text-sm font-semibold text-ink"
    >
      {formatBarBeat(step / 4, beatsPerBar)}
    </div>
  );
}

function TimePosition({ bpm }: { bpm: number }) {
  const ms = useTransportStore((s) => Math.round((s.positionBeat * 60000) / bpm));
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  return (
    <span className="px-2 font-mono text-xs font-semibold">
      {pad(Math.floor(ms / 60000))}:{pad(Math.floor(ms / 1000) % 60)}.{pad(ms % 1000, 3)}
    </span>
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
  const preferredExport = useUIStore((s) => s.preferredExport);
  const edit = useUIStore((s) => s.workspaceMode === 'edit');
  const tapTimes = useRef<number[]>([]);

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
      {mastering && (
        <Suspense fallback={null}>
          <MasteringDialog close={() => setMastering(false)} />
        </Suspense>
      )}
      {visualizer && (
        <Suspense fallback={null}>
          <VisualizerStudio close={() => setVisualizer(false)} />
        </Suspense>
      )}
      {update && <UpdateBanner update={update} onDismiss={dismiss} />}
      <header className="bc-desktop-bar">
        <div className="bc-file">
          <button
            type="button"
            title={t('Быстрый старт и шаблоны')}
            aria-label={t('Быстрый старт')}
            className="bc-home group relative h-8 w-8 shrink-0 rounded-lg"
            onClick={() => useUIStore.getState().setWelcomeOpen(!useUIStore.getState().welcomeOpen)}
          >
            <img className="h-full w-full group-hover:opacity-30" src={appIcon} alt="" />
            <House size={17} className="absolute inset-0 m-auto opacity-0 group-hover:opacity-100" />
          </button>
          <Popup
            title={t('Файл')}
            trigger={
              <>
                <Menu size={16} />
                <span className="bc-wide">{t('Файл')}</span>
              </>
            }
          >
            <button onClick={() => void createNewProject()}>
              <FilePlus size={15} />
              {t('Новый проект')}
            </button>
            <button onClick={() => void openProjectFromDisk()}>
              <FolderOpen size={15} />
              {t('Открыть')}
              <kbd>Ctrl O</kbd>
            </button>
            <button onClick={() => void saveCurrentProject(true)}>
              <Save size={15} />
              {t('Сохранить как…')}
              <kbd>Ctrl ⇧ S</kbd>
            </button>
            <button
              onClick={async () => {
                if ((await importFromDialog()).length) {
                  const ui = useUIStore.getState();
                  ui.setWelcomeOpen(false);
                  ui.setLibraryTab('sounds');
                  ui.setSoundView('project');
                }
              }}
            >
              <Upload size={15} />
              {t('Аудио и видео')}
            </button>
            <hr />
            <button onClick={undo} disabled={!canUndo}>
              <Undo2 size={15} />
              {t('Отменить')}
              <kbd>Ctrl Z</kbd>
            </button>
            <button onClick={redo} disabled={!canRedo}>
              <Redo2 size={15} />
              {t('Повторить')}
              <kbd>Ctrl ⇧ Z</kbd>
            </button>
          </Popup>
          <div className="relative flex items-center">
            <input
              type="text"
              value={project.name}
              onChange={(e) => setProjectName(e.target.value)}
              title={t('Название твоего трека')}
              aria-label={t('Название проекта')}
              className="truncate rounded-lg border border-line pl-1.5 pr-5 py-1.5 text-sm font-medium text-ink focus:border-accent"
            />
            {dirty && (
              <span
                title={t('Есть несохранённые изменения')}
                className="absolute right-2 h-2 w-2 rounded-full bg-track-sfx"
              />
            )}
          </div>

          <IconButton
            tip={t('Сохранить проект — Ctrl+S')}
            className="px-2"
            onClick={() => void saveCurrentProject(false)}
          >
            <Save size={16} />
          </IconButton>
        </div>
        <WorkspaceSwitch />
        <div className="bc-transport">
          <IconButton
            tip={status === 'playing' ? t('Пауза (Пробел)') : t('Играть (Пробел)')}
            active={status === 'playing'}
            className="h-8 px-3"
            onClick={() => (status === 'playing' ? transportPause() : void transportPlay())}
          >
            {status === 'playing' ? <Pause size={16} /> : <Play size={16} />}
          </IconButton>
          <IconButton tip={t('Стоп и в начало')} className="h-8 px-2.5" onClick={transportStop}>
            <Square size={15} />
          </IconButton>
          <IconButton
            tip={t('Повтор участка (Loop)')}
            active={loop.enabled}
            className="h-8 px-2.5"
            onClick={toggleLoop}
          >
            <Repeat size={15} />
          </IconButton>
          {edit ? (
            <TimePosition bpm={project.bpm} />
          ) : (
            <TransportPosition beatsPerBar={project.timeSignature[0] || 4} />
          )}
          <Popup
            title={t('Темп и тональность')}
            trigger={
              edit ? (
                <Settings2 size={15} />
              ) : (
                <>
                  <b>{project.bpm}</b> BPM <ChevronDown size={12} />
                </>
              )
            }
          >
            <div className="flex items-center gap-2 px-2 py-1">
              <span className="mr-auto text-mute">{t('Темп')}</span>
              <input
                type="number"
                min={MIN_BPM}
                max={MAX_BPM}
                value={project.bpm}
                onChange={(e) => setBpm(Number(e.target.value) || 120)}
                title={t('Скорость трека в ударах в минуту (BPM)')}
                aria-label={t('Темп BPM')}
                className="w-14 rounded bg-panel2 px-1.5 py-1 text-center font-mono text-sm font-semibold text-ink"
              />
              <IconButton
                data-keep-open
                tip={t('Кликай в ритм, чтобы настучать нужный темп')}
                className="h-7 px-2 text-xs"
                onClick={handleTapTempo}
              >
                <Hand size={14} />
                <span className="hidden 2xl:inline">{t('Настучать')}</span>
              </IconButton>
            </div>

            <label
              className="flex items-center gap-1.5 rounded-xl bg-bg px-2.5 py-1"
              title={t('Общее настроение трека — синтезатор и автотюн подстроятся под него')}
            >
              <span className="text-xs text-mute">{t('Настроение')}</span>
              <select
                value={scaleKey}
                onChange={(e) => {
                  const found = MOOD_PRESETS.find((m) => `${m.root}:${m.mode}` === e.target.value);
                  if (found) setScale(found);
                }}
                className="max-w-[120px] rounded bg-panel2 px-2 py-1 text-xs font-medium text-ink xl:max-w-[170px]"
              >
                {!MOOD_PRESETS.some((m) => m.root + ':' + m.mode === scaleKey) && (
                  <option value={scaleKey}>{project.musicalScale.label}</option>
                )}
                {MOOD_PRESETS.map((m) => (
                  <option key={`${m.root}:${m.mode}`} value={`${m.root}:${m.mode}`}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" data-keep-open aria-pressed={metronomeEnabled} onClick={toggleMetronome}>
              <Clock size={15} />
              {t('Метроном (щёлкает в ритм)')}
            </button>
          </Popup>
        </div>
        <div className="bc-actions">
          <PeakMeter />
          <Popup
            title={t('Инструменты')}
            end
            trigger={
              <>
                <Wand2 size={15} />
                <span className="bc-wide">{t('Инструменты')}</span>
                <ChevronDown size={12} />
              </>
            }
          >
            <button type="button" aria-label="AutoComposer" onClick={() => openComposer()}>
              <Wand2 size={15} />
              AutoComposer
            </button>
            <button
              type="button"
              aria-label={t('Продюсер')}
              onClick={() => window.dispatchEvent(new Event('beatcut:producer'))}
            >
              <Bot size={15} />
              {t('Продюсер')}
              <kbd>Ctrl ⇧ P</kbd>
            </button>
            <button type="button" onClick={() => window.dispatchEvent(new Event('beatcut:desk'))}>
              <Menu size={15} />
              AI Playground<kbd>Ctrl K</kbd>
            </button>
            <button type="button" aria-label={t('Визуализация звука')} onClick={() => setVisualizer(true)}>
              <AudioLines size={15} />
              {t('Визуализация звука')}
            </button>
          </Popup>
          <SettingsMenu />
          <QuickStart onCheckUpdate={() => void check(true)} />
          <Popup
            title={t('Экспорт')}
            end
            className="bc-export"
            trigger={
              <>
                <Download size={15} />
                {exporting ? t('Собираю…') : t('Экспорт')}
                <ChevronDown size={13} />
              </>
            }
          >
            <button
              type="button"
              disabled={exporting}
              onClick={() => void exportProjectVideoMp4()}
              style={{ order: edit ? -1 : 1 }}
            >
              <Film size={15} />
              {t('Экспорт видео MP4 (со звуком)')}
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => {
                setMastering(true);
              }}
            >
              <AudioLines size={15} className="text-accent" />
              {t('Мастеринг')} · A/B
            </button>
            {(['wav', 'mp3'] as const).map((format) => (
              <button
                type="button"
                key={format}
                disabled={exporting}
                onClick={() => {
                  void exportProjectAudio(format);
                }}
                className="rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-ink hover:bg-line"
              >
                {t('Экспорт')} {format.toUpperCase()} {t('(весь трек)')}
              </button>
            ))}
            <button
              type="button"
              className="rounded-lg px-2.5 py-2 text-left text-xs font-semibold hover:bg-line"
              disabled={exporting}
              onClick={() => {
                openStems();
              }}
            >
              {t('Дорожки WAV в ZIP')}
            </button>
            {loop.enabled && (
              <button
                type="button"
                disabled={exporting}
                onClick={() => {
                  void exportProjectAudio(preferredExport, true);
                }}
                className="rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-track-jam hover:bg-line"
              >
                {t('Экспорт только петли (Loop)')}
              </button>
            )}
            <button
              type="button"
              className="rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-emerald-300 hover:bg-line"
              disabled={exporting}
              title={t('Мягкое сжатие и выравнивание громкости до −14 LUFS с ограничением пиков')}
              onClick={() => {
                void exportProjectAudio(preferredExport, false, true);
              }}
            >
              {t('Мягкий мастер ·')} {preferredExport.toUpperCase()}
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => {
                void bundleCurrentProject();
              }}
              className="rounded-lg border-t border-line px-2.5 py-2 text-left text-xs font-semibold hover:bg-line disabled:opacity-50"
            >
              {t('Упаковать проект в ZIP')}
            </button>
          </Popup>
        </div>
      </header>
    </>
  );
}
