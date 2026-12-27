import { t, useLanguage } from '../../i18n';
import { CheckCircle2, Circle, Sparkles, X } from 'lucide-react';
import { useProjectStore } from '@store/useProjectStore';
import { useUIStore } from '@store/useUIStore';

export function BeginnerChecklist() {
  useLanguage();
  const project = useProjectStore((s) => s.project);
  const beginnerMode = useUIStore((s) => s.beginnerMode);
  const guideDismissed = useUIStore((s) => s.guideDismissed);
  const libraryTab = useUIStore((s) => s.libraryTab);
  const editingPads = useUIStore((s) => s.drawerOpen && s.drawerTab === 'pads');
  const welcomeOpen = useUIStore((s) => s.welcomeOpen);
  const setGuideDismissed = useUIStore((s) => s.setGuideDismissed);
  const setDrawerTab = useUIStore((s) => s.setDrawerTab);
  const setDrawerOpen = useUIStore((s) => s.setDrawerOpen);
  const setLibraryTab = useUIStore((s) => s.setLibraryTab);

  const hide = useUIStore((s) => s.workspaceMode === 'edit' || s.focusTimeline || !s.libraryOpen);
  if (hide || !beginnerMode || guideDismissed || welcomeOpen || libraryTab === 'pads' || editingPads) return null;

  const hasSounds = project.assets.length > 0;
  const hasClips = project.tracks.some((t) => t.clips.length > 0);
  const hasFxOrEq = project.tracks.some((t) => t.effects.length > 0 || t.eq?.enabled || t.compressor?.enabled);
  const hasEnjoykinOrMelody = project.tracks.some((t) =>
    t.clips.some(
      (c) =>
        (t.type === 'melody' && !!c.midiData) ||
        c.enjoykinData?.autoTuneEnabled ||
        project.assets.find((a) => a.id === c.assetId)?.instrument,
    ),
  );

  const steps = [
    {
      done: hasSounds,
      label: t('Добавь звуки или стартовый набор'),
      action: () => setLibraryTab('sounds'),
    },
    {
      done: hasClips,
      label: t('Поставь бит или сэмпл на дорожку'),
      action: () => {
        setDrawerTab('beat');
        setDrawerOpen(true);
      },
    },
    {
      done: hasEnjoykinOrMelody,
      label: t('Напиши мелодию или спой фразу'),
      action: () => {
        setDrawerTab('enjoykin');
        setDrawerOpen(true);
      },
    },
    {
      done: hasFxOrEq,
      label: t('Добавь эффект или подкрути EQ'),
      action: () => {
        setDrawerTab('mixer');
        setDrawerOpen(true);
      },
    },
  ];

  const completed = steps.filter((s) => s.done).length;
  if (completed === steps.length) return null;

  return (
    <aside aria-label={t('Помощник новичка')} className="shrink-0 border-t border-line p-2 text-xs">
      <details>
        <summary className="cursor-pointer p-1">
          <span className="inline-flex items-center gap-1.5 align-middle font-semibold text-mute">
            <Sparkles size={13} className="text-accent" /> {t('Гид новичка')} ({completed}/{steps.length})
          </span>
        </summary>
        <div className="mt-2 max-h-36 space-y-1.5 overflow-auto">
          {steps.map((step) => (
            <button
              key={step.label}
              type="button"
              onClick={step.action}
              className="flex w-full items-center gap-2 rounded-lg bg-bg px-2 py-1.5 text-left transition-colors hover:bg-panel2"
            >
              {step.done ? (
                <CheckCircle2 size={14} className="shrink-0 text-track-jam" />
              ) : (
                <Circle size={14} className="shrink-0 text-mute" />
              )}
              <span className={step.done ? 'line-through text-mute' : 'text-ink'}>{step.label}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => setGuideDismissed(true)}
            className="flex items-center gap-1 text-left text-mute hover:text-ink"
          >
            <X size={13} />
            {t('Скрыть гид (можно вернуть в Настройках)')}
          </button>
        </div>
      </details>
    </aside>
  );
}
