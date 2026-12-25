import { t, useLanguage, LanguagePicker } from '../../i18n';
import { useState } from 'react';
import { ArrowRight, Drum, FolderOpen, Grid3x3, Mic, Piano, Plus, Sparkles, Upload, Wand2, Zap } from 'lucide-react';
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

  return (
    <section className="flex h-full flex-col overflow-auto bg-bg px-6 py-8 md:px-10">
      <div className="mx-auto my-auto w-full max-w-4xl">
        {recovery && <RecoveryNotice key={recovery.id} name={recovery.name} />}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <LanguagePicker />
          <h1 className="text-3xl font-bold tracking-tight">{t("Что соберём?")}</h1>
          <button onClick={()=>window.dispatchEvent(new Event('beatcut:desk'))} className="flex items-center gap-2 rounded-xl bg-panel2 border border-accent/40 px-4 py-2 text-sm text-ink hover:border-accent"><Sparkles size={16} className="text-accent"/> AI Playground <kbd className="text-xs text-mute">Ctrl + K</kbd></button>
        </div>

        {!hideAutoBanner && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/50 bg-gradient-to-r from-accent/15 via-panel to-emerald-500/10 p-4">
            <div className="flex items-start gap-3">
              <span className="rounded-xl bg-accent/20 p-2.5 text-accent"><Wand2 size={22} /></span>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-extrabold text-ink">{t("Создать трек автоматически")}</span>
                  <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-white">AutoComposer 5.0</span>
                </div>
                <p className="mt-0.5 text-xs text-mute">
                  {t("Начни с жанра, своего ритма или записи. Сравни три версии, выбери лучшие партии и продолжи на дорожках.")}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => { openComposer(); }}
                className="flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-extrabold text-white hover:brightness-110"
              >
                <Wand2 size={14} /> {t("Создать трек")}
              </button>
              <button
                type="button"
                onClick={() => { openComposer({kind:'example'}); }}
                className="flex items-center gap-1.5 rounded-xl bg-emerald-500/20 px-3 py-2 text-xs font-bold text-emerald-300 hover:bg-emerald-500/30"
              >
                <Zap size={14} /> {t("По примеру")}
              </button>
              <button
                type="button"
                onClick={() => { createNewProject(); useUIStore.getState().setWelcomeOpen(false); }}
                className="flex items-center gap-1 rounded-xl bg-panel2 px-3 py-2 text-xs font-semibold text-ink hover:bg-line"
              >
                <Plus size={13} /> {t("Пустой проект")}
              </button>
              <button
                type="button"
                onClick={() => void openProjectFromDisk().then((ok) => { if (ok) useUIStore.getState().setWelcomeOpen(false); })}
                className="flex items-center gap-1 rounded-xl bg-panel2 px-3 py-2 text-xs font-semibold text-ink hover:bg-line"
              >
                <FolderOpen size={13} /> {t("Открыть")}
              </button>
              <button
                type="button"
                title={t("Скрывать это предложение при запуске")}
                onClick={() => {
                  setHideAutoBanner(true);
                  try { localStorage.setItem('beatcut.hideAutoStart', '1'); } catch { /* ignore */ }
                }}
                className="text-[10px] text-mute hover:text-ink"
              >
                {t("Скрыть")}
              </button>
            </div>
          </div>
        )}
        <div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
          {MODES.map(({ title, description, icon: Icon, color, background, start }) => (
            <button
              type="button"
              key={title}
              className="group flex min-h-36 flex-col items-start rounded-2xl border border-line bg-panel p-4 text-left hover:border-accent/70 hover:bg-panel2"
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

        <div className="mt-6">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-mute">
            <Sparkles size={13} className="text-accent" /> {t("Готовые стартовые шаблоны (1 клик для новичков)")}
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
            {PROJECT_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                disabled={busyTemplate !== null}
                onClick={() => {
                  setBusyTemplate(tpl.id);
                  void applyProjectTemplate(tpl).finally(() => setBusyTemplate(null));
                }}
                className="flex flex-col rounded-xl border border-line bg-panel p-3 text-left transition-colors hover:border-accent hover:bg-panel2 disabled:opacity-50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-ink">{tpl.title}</span>
                  <span className="rounded bg-bg px-1.5 py-0.5 font-mono text-[10px] text-accent">{tpl.bpm} BPM</span>
                </div>
                <span className="mt-1 text-xs text-mute">{busyTemplate === tpl.id ? t('Собираю шаблон…') : tpl.description}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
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
            <Upload size={15} /> {t("Добавить свои файлы (аудио или видео)")}
          </button>
          <button type="button" className="rounded-lg bg-panel2 px-3 py-2 text-xs font-semibold hover:bg-line" onClick={() => useUIStore.getState().setWelcomeOpen(false)}>
            {t("Открыть пустой таймлайн")}
          </button>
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
