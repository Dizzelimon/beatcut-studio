import { AudioLines, Check, ChevronDown, Film, Lock, Maximize, Minimize, RotateCcw } from 'lucide-react';
import { useUIStore } from '@store/useUIStore';
import { t, useLanguage } from '../../i18n';
import { Popup } from '../common/Popup';

export function WorkspaceSwitch() {
  useLanguage();
  const mode = useUIStore((s) => s.workspaceMode);
  const welcome = useUIStore((s) => s.welcomeOpen);
  const focus = useUIStore((s) => s.focusTimeline);
  const locked = useUIStore((s) => s.workspace.locked);
  const library = useUIStore((s) => s.libraryOpen);
  const monitor = useUIStore((s) => s.videoPanelOpen);
  const drawer = useUIStore((s) => s.drawerOpen);
  const ui = useUIStore.getState;
  const panels = [
    [t(mode === 'edit' ? 'Медиафайлы' : 'Библиотека'), library, () => ui().setLibraryOpen(!library)],
    [t('Видео-монитор'), monitor, () => ui().setVideoPanelOpen(!monitor)],
    [t(mode === 'edit' ? 'Свойства' : 'Инструменты'), drawer, () => ui().setDrawerOpen(!drawer)],
  ] as const;

  return (
    <div className="bc-modes" role="group" aria-label={t('Рабочее пространство')}>
      {(['edit', 'sound'] as const).map((value, i) => {
        const label = t(i ? 'Звук' : 'Монтаж');
        const Icon = i ? AudioLines : Film;
        return (
          <button
            key={value}
            type="button"
            data-mode={value}
            aria-pressed={!welcome && mode === value}
            title={label + ' · Alt+' + (i + 1)}
            onClick={() => ui().openWorkspace(value)}
          >
            <Icon size={15} />
            {label}
          </button>
        );
      })}
      {focus && (
        <button type="button" title={t('Вернуть панели') + ' · F6'} onClick={ui().toggleFocus}>
          <Minimize size={15} />
        </button>
      )}
      <Popup title={t('Расположение панелей')} trigger={<ChevronDown size={15} />}>
        {panels.map(([label, on, toggle]) => (
          <button
            key={label}
            type="button"
            aria-pressed={on && !focus}
            onClick={() => {
              ui().setWelcomeOpen(false);
              if (!(focus || welcome) || !on) toggle();
            }}
          >
            <Check size={15} style={{ visibility: on && !focus ? 'visible' : 'hidden' }} />
            {label}
          </button>
        ))}
        <hr />
        <button type="button" onClick={ui().toggleFocus}>
          {focus ? <Minimize size={15} /> : <Maximize size={15} />}
          {t(focus ? 'Вернуть панели' : 'Только таймлайн')}
          <kbd>F6</kbd>
        </button>
        <button
          type="button"
          aria-pressed={locked}
          onClick={() => ui().setWorkspace((w) => ({ ...w, locked: !w.locked }))}
        >
          <Lock size={15} />
          {t(locked ? 'Разблокировать панели' : 'Закрепить панели')}
        </button>
        <button
          type="button"
          onClick={() => {
            ui().setWelcomeOpen(false);
            ui().resetWorkspace();
          }}
        >
          <RotateCcw size={15} />
          {t('Сбросить эту раскладку')}
        </button>
      </Popup>
    </div>
  );
}
