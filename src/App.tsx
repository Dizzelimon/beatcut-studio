import { t, useLanguage } from './i18n';
import { Producer } from './playground/Producer';
import { Desk } from './playground/Desk'
import { Guard } from './playground/Guard'
import { installPlayground } from './playground/run';
import { ComposerHost } from './components/AutoComposer/AutoComposerModal';
import { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { TopBar } from './components/TopBar/TopBar';
import { Workspace } from './components/Workspace/Workspace';
import { Timeline } from './components/Timeline/Timeline';
import { BeginnerChecklist } from './components/Start/BeginnerChecklist';
import { Toasts } from './components/common/Toasts';
import { initAudioRuntime } from './services/audioRuntime';
import { importFiles } from './services/mediaService';
import { installCloseProtection, installProjectAutosave } from './services/projectService';
import { installShortcuts } from './services/shortcuts';
import { WelcomePanel } from './components/Start/WelcomePanel';
import { THEME_PRESETS, toast, useUIStore } from '@store/useUIStore';

function hasFiles(e: React.DragEvent): boolean {
  return Array.from(e.dataTransfer.types).includes('Files');
}

function hexToRgbTuple(hex: string): string {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  if (Number.isNaN(n)) return '124 92 255';
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

export default function App() {
  useLanguage();
  const welcomeOpen = useUIStore((state) => state.welcomeOpen);
  const theme = useUIStore((state) => state.theme);
  const accentColor = useUIStore((state) => state.accentColor);
  const uiDensity = useUIStore((state) => state.uiDensity);

  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);

  useEffect(() => {
    const t = THEME_PRESETS[theme] ?? THEME_PRESETS.studio;
    const root = document.documentElement.style;
    root.setProperty('--bc-bg', hexToRgbTuple(t.bg));
    root.setProperty('--bc-panel', hexToRgbTuple(t.panel));
    root.setProperty('--bc-panel2', hexToRgbTuple(t.panel2));
    root.setProperty('--bc-line', hexToRgbTuple(t.line));
    root.setProperty('--bc-ink', hexToRgbTuple(t.ink));
    root.setProperty('--bc-mute', hexToRgbTuple(t.mute));
    root.setProperty('--bc-accent', hexToRgbTuple(accentColor));
    root.setProperty('--bc-font-size', uiDensity === 'compact' ? '13px' : uiDensity === 'large' ? '15.5px' : '14px');
  }, [theme, accentColor, uiDensity]);

  useEffect(() => {
    initAudioRuntime();
    const disconnect = installPlayground();
    const removeShortcuts = installShortcuts();
    const removeCloseProtection = installCloseProtection();
    const removeAutosave = installProjectAutosave();

    const onError = (): void =>
      toast.error(t('Что-то пошло не так. Если повторится — сохрани проект и перезапусти приложение.'));
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onError);
    return () => {
      disconnect();
      removeShortcuts();
      removeCloseProtection();
      removeAutosave();
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onError);
    };
  }, []);

  return (
    <div
      className="flex h-full flex-col bg-bg text-ink"
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        depth.current += 1;
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!hasFiles(e)) return;
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        depth.current = 0;
        setDragging(false);
        if (e.dataTransfer.files.length > 0) {
          void importFiles(e.dataTransfer.files).then((assets) => {
            if (!assets.length) return;
            useUIStore.getState().setLibraryTab('sounds');
            useUIStore.getState().setWelcomeOpen(false);
            if (assets.some((a) => a.sourceKind === 'video')) {
              useUIStore.getState().setVideoPanelOpen(true);
            }
          });
        }
      }}
    >
      <TopBar />
      <Workspace welcome={welcomeOpen}>
        {welcomeOpen ? <WelcomePanel /> : <Timeline />}
      </Workspace>
      <BeginnerChecklist />
      <Toasts />
      <ComposerHost />
      <Guard />
      <Desk />
      <Producer />

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-[90] flex items-center justify-center bg-bg/80">
          <div className="flex flex-col items-center gap-3 rounded-xl2 border-2 border-dashed border-accent bg-panel px-14 py-10">
            <Upload size={36} className="text-accent" />
            <div className="text-lg font-semibold">{t("Отпусти файл — добавлю в «Мои звуки»")}</div>
            <div className="text-sm text-mute">{t("Подойдут звуки и видео (mp4, webm, mkv, mov)")}</div>
          </div>
        </div>
      )}
    </div>
  );
}

