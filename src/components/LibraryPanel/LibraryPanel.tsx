import { BeginnerChecklist } from '../Start/BeginnerChecklist';
import { t, useLanguage } from '../../i18n';
import { useState, type ReactNode } from 'react';
import { SoundPacksPanel } from './SoundPacksPanel';
import { BeatCatalogPanel } from './BeatCatalogPanel';
import {
  Drum,
  Film,
  Grid3x3,
  Music,
  Pause,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { EFFECT_PRESETS } from '@audio/dsp/EffectPresets';
import { useProjectStore } from '@store/useProjectStore';
import { useStage2Store } from '@store/useStage2Store';
import { toast, useUIStore, type LibraryTab } from '@store/useUIStore';
import {
  addAssetToTimeline,
  importFromDialog,
  toggleAssetPreview,
} from '../../services/mediaService';
import { loadStarterPack } from '../../services/starterPackService';
import { toggleJamPad } from '../../services/stage2Service';

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}:${s.toFixed(0).padStart(2, '0')}` : `${s.toFixed(1)}с`;
}

export function LibraryPanel() {
  useLanguage();
  const edit = useUIStore(s => s.workspaceMode === 'edit');
  const soundView = useUIStore(s => s.soundView);
  const setSoundView = useUIStore(s => s.setSoundView);
  const [search, setSearch] = useState('');
  const project = useProjectStore((s) => s.project);
  const removeAsset = useProjectStore((s) => s.removeAsset);
  const addTrackEffect = useProjectStore((s) => s.addTrackEffect);
  const updateTrackEffect = useProjectStore((s) => s.updateTrackEffect);
  const removeTrackEffect = useProjectStore((s) => s.removeTrackEffect);

  const libraryTab = useUIStore((s) => s.libraryTab);
  const setLibraryTab = useUIStore((s) => s.setLibraryTab);
  const previewingAssetId = useUIStore((s) => s.previewingAssetId);
  const importing = useUIStore((s) => s.importing);
  const selectedTrackId = useUIStore((s) => s.selectedTrackId);
  const setSelectedTrack = useUIStore((s) => s.setSelectedTrack);
  const setDrawerTab = useUIStore((s) => s.setDrawerTab);
  const setDrawerOpen = useUIStore((s) => s.setDrawerOpen);

  const padStates = useStage2Store((s) => s.padStates);

  const activeTrack =
    project.tracks.find((t) => t.id === selectedTrackId) ?? project.tracks[0] ?? null;

  const tabs: Array<{ id: LibraryTab; label: string; icon: ReactNode }> = [
    { id: 'sounds', label: 'Звуки', icon: <Music size={15} /> },
    { id: 'beats', label: 'Биты', icon: <Drum size={15} /> },
    { id: 'effects', label: 'Эффекты', icon: <Sparkles size={15} /> },
    { id: 'pads', label: 'Пэды', icon: <Grid3x3 size={15} /> },
  ];

  return (
    <aside className="flex h-full min-w-0 flex-col overflow-auto border-r border-line bg-panel">
      {!edit && <div className="bc-library-tabs grid grid-cols-4 gap-1 border-b border-line p-2">
        {tabs.map((tab) => (
          <button
            title={t(tab.label)} key={tab.id}
            type="button"
            onClick={() => setLibraryTab(tab.id)}
            className={[
              'flex items-center justify-center gap-1 rounded-lg py-2 text-[11px] font-semibold transition-colors',
              libraryTab === tab.id ? 'bg-accent text-white' : 'bg-panel2 text-mute hover:text-ink',
            ].join(' ')}
          >
            <span className="hidden xl:inline">{tab.icon}</span>
            <span className="truncate">{t(tab.label)}</span>
          </button>
        ))}
      </div>}

      {libraryTab === 'beats' && <BeatCatalogPanel />}

      {libraryTab === 'sounds' && (
        <div className="flex min-h-0 flex-1 flex-col p-3">
          <button
            type="button"
            onClick={() => { setSoundView('project'); void importFromDialog(); }}
            className="mb-3 flex w-full items-center justify-center gap-2 rounded-xl2 border border-dashed border-accent/70 bg-accent/10 py-3 text-sm font-semibold text-ink transition-colors hover:bg-accent/20"
          >
            <Upload size={16} className="text-accent" />
            <span>{importing > 0 ? `Загружаю (${importing})...` : t(edit ? 'Импорт файлов' : 'Добавить свои файлы')}</span>
          </button>

          {!edit && <div className="mb-3 grid shrink-0 grid-cols-2 gap-1">
            {([['packs', 'Пакеты'], ['project', 'В проекте']] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={soundView === value} onClick={() => setSoundView(value)}
                className={`rounded-lg py-2 text-xs font-semibold ${soundView === value ? 'bg-accent text-white' : 'bg-panel2 hover:bg-line'}`}>
                {t(label)}
              </button>
            ))}
          </div>}
          {soundView === 'packs' ? <SoundPacksPanel /> : <>
          {!edit && <button
            type="button"
            onClick={() => void loadStarterPack()}
            className="mb-3 flex w-full items-center justify-center gap-2 rounded-xl2 border border-accent/40 bg-accent/20 px-2 py-2.5 text-xs font-semibold text-ink hover:bg-accent/40"
          >
            <Sparkles size={15} className="shrink-0 text-accent" />
            Загрузить стартовый набор звуков
          </button>}

          {project.assets.length > 5 && (
            <input
              type="search"
              aria-label="Поиск звуков"
              placeholder={t("Найти файл…")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="mb-2 w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs"
            />
          )}
          {search.trim() && project.assets.length > 5 && !project.assets.some((asset) => asset.name.toLowerCase().includes(search.trim().toLowerCase())) && (
            <p className="mb-2 text-xs text-mute">Звуки по этому запросу не найдены.</p>
          )}

          <div className="scroll-smooth-area flex-1 space-y-2 overflow-y-auto pr-1">
            {project.assets.length === 0 ? (
              <div className="rounded-xl2 bg-bg p-4 text-center text-xs leading-relaxed text-mute">
                {t('Перетащи сюда видео или звук, затем добавь файл на дорожку кнопкой «+».')}
              </div>
            ) : (
              project.assets.filter((asset) => project.assets.length <= 5 || asset.name.toLowerCase().includes(search.trim().toLowerCase())).map((asset) => {
                const isPlaying = previewingAssetId === asset.id;
                return (
                  <div
                    key={asset.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/x-bcut-asset', asset.id);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    title="Перетащи на таймлайн или нажми +"
                    className="group flex items-center gap-2 rounded-xl bg-panel2 p-2 transition-colors hover:bg-line/80"
                  >
                    <button
                      type="button"
                      onClick={() => void toggleAssetPreview(asset.id)}
                      title={isPlaying ? 'Остановить' : 'Прослушать'}
                      className={[
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors',
                        isPlaying ? 'bg-accent text-white' : 'bg-bg text-ink hover:bg-accent/80',
                      ].join(' ')}
                    >
                      {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 text-xs font-medium text-ink">
                        {asset.sourceKind === 'video' && (
                          <Film size={12} className="shrink-0 text-track-sfx" />
                        )}
                        {asset.sourceKind === 'generated' && (
                          <Sparkles size={12} className="shrink-0 text-track-vocal" />
                        )}
                        <span className="truncate">{asset.name}</span>
                      </div>
                      <div className="font-mono text-[11px] text-mute">
                        {formatDuration(asset.durationSeconds)}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => addAssetToTimeline(asset.id)}
                      title="Добавить на выбранную дорожку"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-bg text-ink hover:bg-accent hover:text-white"
                    >
                      <Plus size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeAsset(asset.id)}
                      title="Удалить звук из проекта"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-mute opacity-0 transition-opacity hover:bg-red-500/20 hover:text-red-400 group-hover:opacity-100"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                );
              })
            )}
          </div>
          </>}
        </div>
      )}

      {libraryTab === 'effects' && (
        <div className="scroll-smooth-area flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
          {activeTrack ? (
            <>
              <div className="rounded-xl bg-bg p-2.5">
                <div className="mb-1 text-[11px] text-mute">Эффекты для дорожки:</div>
                <select
                  value={activeTrack.id}
                  onChange={(e) => setSelectedTrack(e.target.value)}
                  className="w-full rounded-lg bg-panel2 px-2 py-1.5 text-xs font-semibold text-ink"
                >
                  {project.tracks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.effects.length})
                    </option>
                  ))}
                </select>
              </div>

              {activeTrack.effects.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-ink">Активные на дорожке</div>
                  {activeTrack.effects.map((fx) => {
                    const meta = EFFECT_PRESETS.find((p) => p.id === fx.presetId);
                    return (
                      <div key={fx.id} className="rounded-xl bg-panel2 p-2.5">
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold">
                            <input
                              type="checkbox"
                              checked={fx.enabled}
                              onChange={(e) =>
                                updateTrackEffect(activeTrack.id, fx.id, { enabled: e.target.checked })
                              }
                              className="accent-accent"
                            />
                            <span style={{ color: meta?.color ?? '#ECECF3' }}>
                              {meta?.name ?? fx.presetId}
                            </span>
                          </label>
                          <button
                            type="button"
                            onClick={() => removeTrackEffect(activeTrack.id, fx.id)}
                            title="Убрать эффект"
                            className="rounded p-1 text-mute hover:bg-red-500/20 hover:text-red-400"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-mute">Сила</span>
                          <input
                            type="range"
                            onPointerDown={(e) => useProjectStore.getState().beginEditGesture(e.pointerId)}
                            className="bc-range flex-1"
                            min={0}
                            max={1}
                            step={0.02}
                            value={fx.intensity}
                            onChange={(e) =>
                              updateTrackEffect(activeTrack.id, fx.id, {
                                intensity: Number(e.target.value),
                              })
                            }
                          />
                          <span className="w-8 text-right font-mono text-[11px]">
                            {Math.round(fx.intensity * 100)}%
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div>
                <div className="mb-2 text-xs font-semibold text-ink">Добавить в 1 клик</div>
                <div className="grid grid-cols-1 gap-2">
                  {EFFECT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        addTrackEffect(activeTrack.id, preset.id, preset.defaultIntensity);
                        toast.success(`Эффект «${preset.name}» добавлен на «${activeTrack.name}»`);
                      }}
                      className="flex items-center justify-between rounded-xl border border-line bg-bg px-3 py-2 text-left transition-colors hover:border-accent hover:bg-panel2"
                    >
                      <div>
                        <div className="text-xs font-semibold" style={{ color: preset.color }}>
                          {preset.name}
                        </div>
                        <div className="text-[11px] text-mute">{preset.shortDesc}</div>
                      </div>
                      <Plus size={15} className="shrink-0 text-mute" />
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="text-xs text-mute">Добавь дорожку на таймлайн, чтобы вешать эффекты.</div>
          )}
        </div>
      )}

      {libraryTab === 'pads' && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
          <p className="text-xs leading-relaxed text-mute">
            Нажимай плитки как в Incredibox — звуки включатся идеально в начало следующего такта.
          </p>
          <div className="grid flex-1 grid-cols-2 content-start gap-2 overflow-y-auto">
            {project.jamPads.map((pad) => {
              const st = padStates[pad.id] ?? 'idle';
              const isPlaying = st === 'playing';
              const isQueued = st === 'queued_on' || st === 'queued_off';
              return (
                <button
                  key={pad.id}
                  type="button"
                  onClick={() => void toggleJamPad(pad.id)}
                  style={{
                    borderColor: isPlaying || isQueued ? pad.color : 'rgb(var(--bc-line))',
                    backgroundColor: isPlaying ? `${pad.color}33` : 'rgb(var(--bc-bg))',
                  }}
                  className={[
                    'flex h-20 flex-col justify-between rounded-xl border-2 p-2 text-left transition-all',
                    isQueued ? 'animate-pulse' : '',
                  ].join(' ')}
                >
                  <span className="truncate text-xs font-bold text-ink">{pad.label}</span>
                  <span className="truncate text-[10px] text-mute">
                    {st === 'playing'
                      ? '● Играет'
                      : st === 'queued_on'
                        ? 'Ждёт такт...'
                        : pad.assetId
                          ? 'Готов'
                          : 'Пусто'}
                  </span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => {
              setDrawerTab('pads');
              setDrawerOpen(true);
            }}
            className="w-full rounded-xl bg-accent py-2 text-xs font-semibold text-white hover:opacity-90"
          >
            Настроить и записать джем ↓
          </button>
        </div>
      )}
      <BeginnerChecklist/>
    </aside>
  );
}
