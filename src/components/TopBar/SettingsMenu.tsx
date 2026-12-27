import { PlaybackSettings } from './PlaybackSettings';
import { t, useLanguage, LanguagePicker } from '../../i18n';
import { Playground } from '../../playground/Panel';
import { Bot } from 'lucide-react';
import { AREA_LABELS, PANEL_IDS, PANEL_NAMES, createWorkspace, placePanel, type PanelArea, type WorkspacePreset } from '@shared/workspaceLayout';
import { useEffect, useRef, useState } from 'react';
import { Layout, Palette, PanelsTopLeft, RotateCcw, Settings, Sliders, Volume2, X } from 'lucide-react';
import type { ExportLoudnessMode, SnapMode } from '@shared/types/audio';
import {
  ACCENT_COLORS,
  THEME_PRESETS,
  useUIStore,
  type ThemePreset,
  type UiDensity,
  type VideoAspect,
  type WaveformStyle,
} from '@store/useUIStore';

const SELECT = 'rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink';
type SettingsTab = 'playground' | 'appearance' | 'editor' | 'audio' | 'workspace';

export function SettingsMenu() {
  useLanguage();
  const ui = useUIStore();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<SettingsTab>('appearance');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (ui.settingsOpen && !dialog.open) dialog.showModal();
    else if (!ui.settingsOpen && dialog.open) dialog.close();
  }, [ui.settingsOpen]);

  return (
    <>
      <button
        type="button"
        aria-label={t("Настройки и оформление")}
        title={t("Настройки программы и редактирование интерфейса")}
        onClick={() => ui.setSettingsOpen(true)}
        className="flex h-9 items-center gap-1 rounded-lg bg-panel2 px-2.5 text-xs font-semibold hover:bg-line"
      >
        <Settings size={15} />
        <span className="hidden xl:inline">{t("Настройки")}</span>
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby="settings-modal-title"
        onClose={() => ui.setSettingsOpen(false)}
        className="max-h-[90vh] w-[650px] max-w-[94vw] overflow-y-auto rounded-2xl border border-line bg-panel p-5 text-ink shadow-clip backdrop:bg-black/65"
      >
        <header className="mb-4 flex items-center justify-between border-b border-line pb-3">
          <h2 id="settings-modal-title" className="flex items-center gap-2 text-lg font-bold">
            <Settings size={18} className="text-accent" />
            {t("Настройки и интерфейс")}
          </h2>
          <button
            type="button"
            aria-label={t("Закрыть настройки")}
            onClick={() => ui.setSettingsOpen(false)}
            className="rounded-lg bg-panel2 p-1.5 hover:bg-line"
          >
            <X size={16} />
          </button>
        </header>
        <div className="mb-3"><LanguagePicker /></div>

        <div className="mb-4 flex gap-1.5 rounded-xl bg-bg p-1">
          {[
            { id: 'playground' as const, label: t('ИИ и MCP'), icon: <Bot size={14} /> },
            { id: 'appearance' as const, label: t('Интерфейс и тема'), icon: <Palette size={14} /> },
            { id: 'editor' as const, label: t('Таймлайн и помощь'), icon: <Layout size={14} /> },
            { id: 'audio' as const, label: t('Звук и экспорт'), icon: <Volume2 size={14} /> },
            { id: 'workspace' as const, label: t('Панели и клавиши'), icon: <PanelsTopLeft size={14} /> },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                tab === item.id ? 'bg-accent text-white' : 'text-mute hover:text-ink'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        {tab === 'playground' && <Playground />}
        {tab === 'appearance' && (
          <div className="grid gap-3.5 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1">
                <span className="text-mute">{t("Тема оформления")}</span>
                <select
                  value={ui.theme}
                  onChange={(e) => ui.setTheme(e.target.value as ThemePreset)}
                  className={SELECT}
                >
                  {Object.entries(THEME_PRESETS).map(([id, meta]) => (
                    <option key={id} value={id}>{meta.label}</option>
                  ))}
                </select>
              </label>

              <div className="grid gap-1">
                <span className="text-mute">{t("Акцентный цвет кнопок")}</span>
                <div className="flex items-center gap-2 rounded-lg border border-line bg-bg px-2.5 py-1.5">
                  {ACCENT_COLORS.map((color) => (
                    <button
                      key={color.hex}
                      type="button"
                      title={color.name}
                      aria-label={color.name}
                      onClick={() => ui.setAccentColor(color.hex)}
                      style={{ backgroundColor: color.hex }}
                      className={`h-5 w-5 rounded-full transition-transform ${
                        ui.accentColor === color.hex ? 'scale-125 ring-2 ring-white' : 'opacity-75 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1">
                <span className="text-mute">{t("Размер текста и отступы")}</span>
                <select
                  value={ui.uiDensity}
                  onChange={(e) => ui.setUiDensity(e.target.value as UiDensity)}
                  className={SELECT}
                >
                  <option value="compact">{t("Компактный (больше места)")}</option>
                  <option value="normal">{t("Стандартный")}</option>
                  <option value="large">{t("Крупный (удобнее читать)")}</option>
                </select>
              </label>

              <label className="grid gap-1">
                <span className="text-mute">{t("Высота дорожек")}</span>
                <select
                  value={ui.trackHeight}
                  onChange={(e) => ui.setTrackHeight(Number(e.target.value) as 64 | 82 | 104)}
                  className={SELECT}
                >
                  <option value={64}>{t("Компактная (64 px)")}</option>
                  <option value={82}>{t("Стандартная (82 px)")}</option>
                  <option value={104}>{t("Крупная (104 px)")}</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1">
                <span className="text-mute">{t("Рисунок волны на клипах")}</span>
                <select
                  value={ui.waveformStyle}
                  onChange={(e) => ui.setWaveformStyle(e.target.value as WaveformStyle)}
                  className={SELECT}
                >
                  <option value="mirror">{t("Симметричная (по центру)")}</option>
                  <option value="bars">{t("Столбиками снизу")}</option>
                  <option value="solid">{t("Плотная волна")}</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-bg px-3 py-2">
                <input
                  type="checkbox"
                  checked={ui.libraryOpen}
                  onChange={(e) => ui.setLibraryOpen(e.target.checked)}
                  className="accent-accent"
                />
                <span>{t("Показывать панель библиотеки")}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-bg px-3 py-2">
                <input
                  type="checkbox"
                  checked={ui.videoPanelOpen}
                  onChange={(e) => ui.setVideoPanelOpen(e.target.checked)}
                  className="accent-accent"
                />
                <span>{t("Показывать видео-монитор")}</span>
              </label>
            </div>
          </div>
        )}

        {tab === 'editor' && (
          <div className="grid gap-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1">
                <span className="text-mute">{t("Магнитная сетка")}</span>
                <select
                  value={ui.snapMode}
                  onChange={(e) => ui.setSnapMode(e.target.value as SnapMode)}
                  className={SELECT}
                >
                  <option value="off">{t("Выключена")}</option>
                  <option value="bar">{t("1 такт")}</option>
                  <option value="quarter">{t("Доля")}</option>
                  <option value="eighth">{t("½ доли")}</option>
                  <option value="sixteenth">{t("¼ доли")}</option>
                </select>
              </label>

              <label className="grid gap-1">
                <span className="text-mute">{t("Линейка времени")}</span>
                <select
                  value={ui.rulerMode}
                  onChange={(e) => ui.setRulerMode(e.target.value as 'beats' | 'time')}
                  className={SELECT}
                >
                  <option value="beats">{t("Такты (музыкально)")}</option>
                  <option value="time">{t("Секунды (как в CapCut)")}</option>
                </select>
              </label>
            </div>

            <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-bg px-3 py-2">
              <input type="checkbox" className="accent-accent" checked={ui.edgeSnap} onChange={(e) => ui.setEdgeSnap(e.target.checked)} />
              <span>{t("Притягивать к краям других клипов и курсору")}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-bg px-3 py-2">
              <input type="checkbox" className="accent-accent" checked={ui.followPlayhead} onChange={(e) => ui.setFollowPlayhead(e.target.checked)} />
              <span>{t("Автопрокрутка таймлайна за курсором при игре")}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-bg px-3 py-2">
              <input type="checkbox" className="accent-accent" checked={ui.confirmDelete} onChange={(e) => ui.setConfirmDelete(e.target.checked)} />
              <span>{t("Спрашивать подтверждение перед удалением клипов")}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-bg px-3 py-2">
              <input type="checkbox" className="accent-accent" checked={ui.startupGuide} onChange={(e) => ui.setStartupGuide(e.target.checked)} />
              <span>{t("Показывать экран «Быстрый старт» при запуске")}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-bg px-3 py-2">
              <input
                type="checkbox"
                className="accent-accent"
                checked={ui.beginnerMode}
                onChange={(e) => {
                  ui.setBeginnerMode(e.target.checked);
                  if (e.target.checked) ui.setGuideDismissed(false);
                }}
              />
              <span>{t("Помощник новичка (пошаговый чек-лист на экране)")}</span>
            </label>
          </div>
        )}

        {tab === 'audio' && (
          <div className="grid gap-3 text-xs">
            <PlaybackSettings />
            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1">
                <span className="text-mute">{t("Частота экспорта")}</span>
                <select
                  value={ui.exportSampleRate}
                  onChange={(e) => ui.setExportSampleRate(Number(e.target.value) as 44100 | 48000)}
                  className={SELECT}
                >
                  <option value={44100}>{t("44 100 Гц (стандарт музыки)")}</option>
                  <option value={48000}>{t("48 000 Гц (стандарт видео)")}</option>
                </select>
              </label>

              <label className="grid gap-1">
                <span className="text-mute">{t("Выравнивание громкости экспорта")}</span>
                <select
                  value={ui.exportNormalize}
                  onChange={(e) => ui.setExportNormalize(e.target.value as ExportLoudnessMode)}
                  className={SELECT}
                >
                  <option value="peak">{t("Пик до -1 dB (максимально чисто)")}</option>
                  <option value="truepeak">{t("Лимитер True Peak · −1 dBTP")}</option>
                  <option value="lufs14">{t("-14 LUFS (идеально для YouTube / TikTok)")}</option>
                  <option value="off">{t("Без нормализации (как в миксе)")}</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1">
                <span className="text-mute">{t("Быстрый экспорт (Ctrl+E)")}</span>
                <select
                  value={ui.preferredExport}
                  onChange={(e) => ui.setPreferredExport(e.target.value as 'wav' | 'mp3')}
                  className={SELECT}
                >
                  <option value="wav">{t("WAV (без сжатия)")}</option>
                  <option value="mp3">{t("MP3 (320 кбит/с)")}</option>
                </select>
              </label>

              <label className="grid gap-1">
                <span className="text-mute">{t("Формат видео по умолчанию")}</span>
                <select
                  value={ui.videoAspect}
                  onChange={(e) => ui.setVideoAspect(e.target.value as VideoAspect)}
                  className={SELECT}
                >
                  <option value="16:9">{t("16:9 (Горизонтальное)")}</option>
                  <option value="9:16">{t("9:16 (Вертикальное Shorts/TikTok)")}</option>
                  <option value="1:1">{t("1:1 (Квадрат)")}</option>
                </select>
              </label>
            </div>

            <label className="flex items-center justify-between gap-3 rounded-lg bg-bg px-3 py-2.5">
              <span className="text-mute">{t("Громкость метронома")}</span>
              <input
                type="range"
                className="bc-range w-44"
                min={0}
                max={1.2}
                step={0.05}
                value={ui.metronomeVolume}
                onChange={(e) => ui.setMetronomeVolume(Number(e.target.value))}
              />
              <span className="w-10 text-right font-mono">{Math.round(ui.metronomeVolume * 100)}%</span>
            </label>
          </div>
        )}

        {tab === 'workspace' && (
          <div className="grid gap-4 text-xs">
            <section className="grid gap-2.5">
              <h3 className="font-semibold">{t("Рабочее пространство")}</h3>
              <p className="text-mute">{t("Потяни панель за название к подсвеченному краю или к заголовку другой панели. Отпусти над таймлайном, чтобы оставить её плавающей.")}</p>
              <select aria-label={t("Готовая раскладка")} value="" className={SELECT} onChange={(event) => {
                const preset = event.target.value as WorkspacePreset;
                ui.openWorkspace(preset === 'edit' ? 'edit' : 'sound');
                if (preset === 'compose') {
                  ui.setWorkspace(value => ({ ...createWorkspace(preset), locked: value.locked }));
                  ui.setDrawerTab('instrument');
                  ui.setDrawerOpen(true);
                }
              }}>
                <option value="" disabled>{t("Выбрать готовую раскладку…")}</option>
                <option value="studio">{t("Звук")}</option>
                <option value="edit">{t("Монтаж видео")}</option>
                <option value="compose">{t("Сочинение музыки")}</option>
              </select>
              <div className="grid grid-cols-3 gap-2">
                {PANEL_IDS.map((id) => <label key={id} className="grid gap-1">
                  <span className="text-mute">{t(PANEL_NAMES[id])}</span>
                  <select className={SELECT} value={ui.workspace.areas[id]} onChange={(event) => {
                    const area = event.target.value as PanelArea;
                    ui.setWorkspace((value) => placePanel(value, id, area));
                  }}>
                    {Object.entries(AREA_LABELS).map(([area, label]) => <option key={area} value={area}>{t(label)}</option>)}
                  </select>
                </label>)}
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-bg px-3 py-2">
                <input type="checkbox" className="accent-accent" checked={ui.workspace.locked} onChange={(event) => {
                  const locked = event.target.checked;
                  ui.setWorkspace((value) => ({ ...value, locked }));
                }} /> {t("Зафиксировать панели от случайного перетаскивания")}
              </label>
            </section>
            <section className="grid gap-2.5 border-t border-line pt-3">
              <h3 className="font-semibold">{t("Синтезатор")}</h3>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-bg px-3 py-2">
                <input type="checkbox" className="accent-accent" checked={ui.instrumentPreviewNotes}
                  onChange={(event) => ui.setInstrumentPreviewNotes(event.target.checked)} /> {t("Озвучивать ноту при постановке")}
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-bg px-3 py-2">
                <input type="checkbox" className="accent-accent" checked={ui.instrumentKeyboard}
                  onChange={(event) => ui.setInstrumentKeyboard(event.target.checked)} /> {t("Играть на клавиатуре, когда выбран синтезатор")}
              </label>
              <label className="flex items-center justify-between gap-3 rounded-lg bg-bg px-3 py-2">
                <span>{t("Громкость клавиш и предпросмотра нот")}</span>
                <input type="range" className="bc-range w-40" min={0} max={1} step={.05} value={ui.instrumentPreviewGain}
                  onChange={(event) => ui.setInstrumentPreviewGain(Number(event.target.value))} />
                <span className="w-10 text-right font-mono">{Math.round(ui.instrumentPreviewGain * 100)}%</span>
              </label>
            </section>
          </div>
        )}

        <footer className="mt-5 flex items-center justify-between border-t border-line pt-3">
          <button
            type="button"
            onClick={() => ui.resetUISettings()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-panel2 px-3 py-2 text-xs font-semibold text-mute hover:bg-line hover:text-ink"
          >
            <RotateCcw size={13} /> {t("Сбросить настройки")}
          </button>
          <button
            type="button"
            onClick={() => ui.setSettingsOpen(false)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-bold text-white hover:opacity-90"
          >
            <Sliders size={13} /> {t("Готово")}
          </button>
        </footer>
      </dialog>
    </>
  );
}
