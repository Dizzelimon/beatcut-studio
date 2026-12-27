import { t, useLanguage, LanguagePicker } from '../../i18n';
import { useState } from 'react';
import { ArrowRight, AudioLines, Drum, FolderOpen, Grid3x3, Mic, Piano, Plus, Sparkles, Upload, Wand2, Zap } from 'lucide-react';
import { BeatSketch } from './BeatSketch';
import './welcome.css';
import { openComposer } from '@store/composer';
import { archiveRecovery, createNewProject, openProjectFromDisk, restoreRecovery } from '../../services/projectService';
import { useUIStore } from '@store/useUIStore';
import { importFromDialog } from '../../services/mediaService';
import { PROJECT_TEMPLATES, applyProjectTemplate } from '../../services/projectTemplates';
import { loadStarterPack } from '../../services/starterPackService';
import { openVoiceTools } from '../../services/voiceService';

export function WelcomePanel() {
  useLanguage();
  const MODES = [
    {
      title: t('Собрать бит'), description: t('Выбери готовый ритм или собери свой из барабанов и сэмплов.'),
      icon: Drum, color: 'text-track-beat', background: 'bg-track-beat/15',
      start: () => {
        const ui = useUIStore.getState();
        ui.setLibraryTab('beats');
        ui.setDrawerTab('beat');
        ui.setDrawerOpen(true);
      },
    },
    {
      title: t('Поджемить'), description: t('Включай бас, ударные и мелодию на пэдах. Они стартуют в такт.'),
      icon: Grid3x3, color: 'text-track-jam', background: 'bg-track-jam/15',
      start: () => {
        const ui = useUIStore.getState();
        ui.setDrawerTab('pads');
        ui.setDrawerOpen(true);
        void loadStarterPack(true);
      },
    },
    {
      title: t('Написать мелодию'), description: t('Выбери тембр, поставь ноты или аккорд в тональность трека.'),
      icon: Piano, color: 'text-track-melody', background: 'bg-track-melody/15',
      start: () => {
        const ui = useUIStore.getState();
        ui.setDrawerTab('instrument');
        ui.setDrawerOpen(true);
      },
    },
    {
      title: t('Обработать голос'), description: t('Запиши голос или кидай видео, чтобы спеть фразу в Enjoykin и смонтировать ролик.'),
      icon: Mic, color: 'text-track-vocal', background: 'bg-track-vocal/15',
      start: openVoiceTools,
    },
  ];
  const recovery = useUIStore((state) => state.recovery);
  const [busyTemplate, setBusyTemplate] = useState<string | null>(null);
  const [hideAutoBanner, setHideAutoBanner] = useState(() => {
    try { return localStorage.getItem('beatcut.hideAutoStart') === '1'; } catch { return false; }
  });

  function toggleComposer() {
    setHideAutoBanner(!hideAutoBanner);
    try { localStorage.setItem('beatcut.hideAutoStart', hideAutoBanner ? '0' : '1'); } catch { /* Session only */ }
  }

  return (
    <section className="studio-start h-full overflow-auto bg-bg">
      <div className="start-content">
        {recovery && <RecoveryNotice key={recovery.id} name={recovery.name} />}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="mr-auto text-3xl font-bold tracking-tight">{t('Что соберём?')}</h1>
          <LanguagePicker />
          <button onClick={() => window.dispatchEvent(new Event('beatcut:desk'))} className="start-action">
            <Sparkles size={15} className="text-accent" /> AI Playground <kbd className="text-xs text-mute">Ctrl + K</kbd>
          </button>
        </div>

        <div className="start-tools">
          <button className="start-action" onClick={async () => {
            if (await createNewProject()) useUIStore.getState().setWelcomeOpen(false);
          }}><Plus size={16}/>{t('Пустой проект')}</button>
          <button className="start-action" onClick={async () => {
            if (await openProjectFromDisk()) useUIStore.getState().setWelcomeOpen(false);
          }}><FolderOpen size={16}/>{t('Открыть')}</button>
          <button className="start-action" title={t('Добавить свои файлы (аудио или видео)')} onClick={async () => {
            if ((await importFromDialog()).length) {
              const ui = useUIStore.getState();
              ui.setLibraryTab('sounds');
              ui.setSoundView('project');
              ui.setWelcomeOpen(false);
            }
          }}><Upload size={15}/>{t('Аудио и видео')}</button>
          <button className="start-action ml-auto" onClick={() => useUIStore.getState().setWelcomeOpen(false)}>
            {t('К дорожкам')} <ArrowRight size={15}/>
          </button>
        </div>

        {hideAutoBanner ? (
          <button className="start-action mt-4" onClick={toggleComposer}><Wand2 size={15} />{t('Показать AutoComposer')}</button>
        ) : (
          <div className="start-composer">
            <div className="start-intro">
              <div className="flex items-center gap-2 text-xs">
                <AudioLines size={17} className="text-[#c6b6ff]" />
                <strong className="text-[#d1c5ff]">AutoComposer</strong>
                <button className="ml-auto text-[#c2bece] hover:text-white" title={t('Скрывать это предложение при запуске')}
                  onClick={toggleComposer}>{t('Скрыть')}</button>
              </div>
              <h2>{t('Создать трек автоматически')}</h2>
              <p>{t('Начни с жанра, своего ритма или записи. Сравни три версии, выбери лучшие партии и продолжи на дорожках.')}</p>
              <div className="flex flex-wrap items-center gap-2">
                <button className="start-primary" onClick={() => openComposer()}>
                  <Wand2 size={16}/>{t('Создать трек')}
                </button>
                <button className="start-example" onClick={() => openComposer({ kind: 'example' })}>
                  <Zap size={15}/>{t('По примеру')}
                </button>
              </div>
            </div>
            <BeatSketch />
          </div>
        )}

        <div className="start-modes">
          {MODES.map(({ title, description, icon: Icon, color, background, start }) => (
            <button type="button" key={title} className="start-mode group" onClick={() => {
              useUIStore.getState().setWelcomeOpen(false);
              start();
            }}>
              <span className="flex w-full items-center gap-2">
                <span className={`rounded-lg p-2 ${color} ${background}`}><Icon size={18}/></span>
                <strong className="text-sm">{title}</strong>
                <ArrowRight size={15} className="ml-auto shrink-0 text-mute group-hover:text-accent"/>
              </span>
              <span className="mt-2 text-xs leading-relaxed text-mute">{description}</span>
            </button>
          ))}
        </div>

        <div className="mb-2 mt-5 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-mute">
          <Sparkles size={14} className="text-accent" /> {t('Шаблоны проектов')}
        </div>
        <div className="start-templates">
          {PROJECT_TEMPLATES.map((tpl) => (
            <button key={tpl.id} type="button" disabled={busyTemplate !== null} onClick={() => {
              setBusyTemplate(tpl.id);
              void applyProjectTemplate(tpl).finally(() => setBusyTemplate(null));
            }} className="start-mode">
              <span className="flex items-center justify-between gap-2">
                <strong className="text-sm">{t(tpl.title)}</strong>
                <span className="shrink-0 rounded bg-bg px-1.5 py-0.5 font-mono text-[11px] text-accent">{tpl.bpm} BPM</span>
              </span>
              <span className="mt-1 text-xs leading-relaxed text-mute">
                {busyTemplate === tpl.id ? t('Собираю шаблон…') : t(tpl.description)}
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function RecoveryNotice({ name }: { name: string }) {
  const [collapsed, setCollapsed] = useState(false);
  const [archived, setArchived] = useState(false);
  const [busy, setBusy] = useState(false);
  async function run(action: 'restore' | 'archive') {
    setBusy(true);
    try {
      if (action === 'restore') await restoreRecovery();
      else if (await archiveRecovery()) setArchived(true);
    } finally {
      setBusy(false);
    }
  }

  if (collapsed) return (
    <button className="mb-4 text-xs font-semibold text-track-sfx" onClick={() => setCollapsed(false)}>
      {t('Показать копию')} · {name}
    </button>
  );
  return (
    <fieldset disabled={busy} className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-track-sfx/60 bg-panel p-3 text-sm">
      <div className="mr-auto min-w-0 flex-auto">
        <p className="break-words">{t('Найдена копия проекта «')}{name}»</p>
        <p className="text-xs text-mute" role="status">
          {archived ? t('Копия сохранена в Ctrl+K → Версии → Все проекты.') : t('Следующее сохранение может заменить эту копию.')}
        </p>
      </div>
      <button className="rounded-lg bg-track-sfx px-2.5 py-1.5 text-xs font-bold text-[#121216]" onClick={() => void run('restore')}>
        {t('Восстановить проект')}
      </button>
      {!archived && (
        <button className="rounded-lg bg-panel2 px-2.5 py-1.5 text-xs font-semibold" onClick={() => void run('archive')}>
          {t('Сохранить в версиях')}
        </button>
      )}
      <button className="rounded-lg px-2.5 py-1.5 text-xs font-semibold hover:bg-line" onClick={() => setCollapsed(true)}>
        {t('Скрыть копию')}
      </button>
    </fieldset>
  );
}
