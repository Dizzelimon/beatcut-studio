import { ArrowRight, Drum, Grid3x3, Mic, Piano, Upload } from 'lucide-react';
import { useUIStore } from '@store/useUIStore';
import { discardRecovery, restoreRecovery } from '../../services/projectService';
import { importFromDialog } from '../../services/mediaService';
import { loadStarterPack } from '../../services/starterPackService';
import { openVoiceTools } from '../../services/voiceService';

const MODES = [
  {
    title: 'Собрать бит', description: 'Выбери готовый ритм или собери свой из барабанов и сэмплов.',
    icon: Drum, color: 'text-track-beat', background: 'bg-track-beat/15',
    start: () => {
      const ui = useUIStore.getState();
      ui.setLibraryTab('beats');
      ui.setDrawerTab('beat');
      ui.setDrawerOpen(true);
    },
  },
  {
    title: 'Поджемить', description: 'Включай бас, ударные и мелодию на пэдах. Они стартуют в такт.',
    icon: Grid3x3, color: 'text-track-jam', background: 'bg-track-jam/15',
    start: () => {
      const ui = useUIStore.getState();
      ui.setDrawerTab('pads');
      ui.setDrawerOpen(true);
      void loadStarterPack(true);
    },
  },
  {
    title: 'Написать мелодию', description: 'Выбери тембр, расставь ноты или добавь свой сэмпл.',
    icon: Piano, color: 'text-track-melody', background: 'bg-track-melody/15',
    start: () => {
      const ui = useUIStore.getState();
      ui.setDrawerTab('instrument');
      ui.setDrawerOpen(true);
    },
  },
  {
    title: 'Обработать голос', description: 'Запиши голос или выбери видео, чтобы спеть фразу.',
    icon: Mic, color: 'text-track-vocal', background: 'bg-track-vocal/15',
    start: openVoiceTools,
  },
];

export function WelcomePanel() {
  const recoveryName = useUIStore((state) => state.recoveryName);
  return (
    <section className="flex h-full flex-col overflow-auto bg-bg px-6 py-8 md:px-10">
      <div className="mx-auto my-auto w-full max-w-4xl">
        {recoveryName && (
          <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-track-sfx/60 bg-panel p-3 text-sm">
            <p className="mr-auto">Найдена копия проекта «{recoveryName}»</p>
            <button type="button" className="rounded-lg bg-track-sfx px-2.5 py-1.5 text-xs font-bold text-bg" onClick={() => void restoreRecovery()}>Восстановить проект</button>
            <button type="button" className="rounded-lg bg-panel2 px-2.5 py-1.5 text-xs font-semibold hover:bg-line" onClick={discardRecovery}>Скрыть копию</button>
          </div>
        )}
        <h1 className="text-3xl font-bold tracking-tight">Что соберём?</h1>
        <div className="mt-5 grid gap-3 grid-cols-2 xl:grid-cols-4">
          {MODES.map(({ title, description, icon: Icon, color, background, start }) => (
            <button
              type="button"
              key={title}
              className="group flex min-h-40 flex-col items-start rounded-2xl border border-line bg-panel p-4 text-left hover:border-accent/70 hover:bg-panel2"
              onClick={() => {
                useUIStore.getState().setWelcomeOpen(false);
                start();
              }}
            >
              <span className={`rounded-xl p-2.5 ${color} ${background}`}><Icon size={21} /></span>
              <span className="mt-3 text-base font-bold">{title}</span>
              <span className="mt-1 flex-1 text-xs leading-relaxed text-mute">{description}</span>
              <ArrowRight size={17} className="mt-2 self-end text-accent transition-transform group-hover:translate-x-1" />
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-xs font-bold text-white hover:opacity-90"
            onClick={async () => {
              if ((await importFromDialog()).length) {
                const ui = useUIStore.getState();
                ui.setLibraryTab('sounds');
                ui.setWelcomeOpen(false);
              }
            }}
          >
            <Upload size={15} /> Добавить свои файлы
          </button>
          <button type="button" className="rounded-lg bg-panel2 px-3 py-2 text-xs font-semibold hover:bg-line" onClick={() => useUIStore.getState().setWelcomeOpen(false)}>
            Открыть таймлайн
          </button>
        </div>
      </div>
    </section>
  );
}
