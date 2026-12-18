import { openComposer } from '@store/composer';
import { useState } from 'react';
import { ArrowUpRight, Copy, Play, Plus, RefreshCw, Sparkles, Trash2, Volume2, VolumeX } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { applyGenreTemplateToPattern, GENRE_BEAT_TEMPLATES, renderBeatPatternToBuffer, triggerLaneStep } from '@audio/BeatMakerEngine';
import { encodeWav16 } from '@audio/WavExporter';
import { clamp, createId } from '@shared/defaults';
import { findClipInProject, useProjectStore } from '@store/useProjectStore';
import { useStage2Store } from '@store/useStage2Store';
import { useTransportStore } from '@store/useTransportStore';
import { toast, useUIStore } from '@store/useUIStore';
import { AudioSaveButtons } from '../common/AudioSaveButtons';
import { transportPlay } from '../../services/audioRuntime';
import { importFromDialog } from '../../services/mediaService';
import { saveAudioExport } from '../../services/projectService';
import { bakeBeatPatternToTimeline } from '../../services/stage2Service';

export function BeatMakerPanel() {
  const project = useProjectStore((s) => s.project);
  const updateBeatPattern = useProjectStore((s) => s.updateBeatPattern);
  const addBeatPattern = useProjectStore((s) => s.addBeatPattern);
  const removeBeatPattern = useProjectStore((s) => s.removeBeatPattern);

  const selectedClipId = useUIStore((s) => s.selectedClipIds[0]);
  const activeIdx = useUIStore((s) => s.activeBeatPatternIndex);
  const setActiveIdx = useUIStore((s) => s.setActiveBeatPatternIndex);

  const beatMakerLive = useStage2Store((s) => s.beatMakerLive);
  const setBeatMakerLive = useStage2Store((s) => s.setBeatMakerLive);
  const activeBeatStep = useStage2Store((s) => s.activeBeatStep);
  const status = useTransportStore((s) => s.status);

  const [editingClipId, setEditingClipId] = useState<string | null>(null);

  const safeIdx = Math.min(activeIdx, Math.max(0, project.beatPatterns.length - 1));
  const pattern = project.beatPatterns[safeIdx] ?? project.beatPatterns[0];
  if (!pattern) return null;

  const selectedFound = selectedClipId ? findClipInProject(project, selectedClipId) : null;
  const selectedAsset = selectedFound ? project.assets.find((a) => a.id === selectedFound.clip.assetId) : undefined;
  const editingFound = editingClipId ? findClipInProject(project, editingClipId) : null;

  const toggleStep = (laneId: string, stepIdx: number, cycleVelocity = false): void => {
    updateBeatPattern(pattern.id, (pat) => ({
      ...pat,
      lanes: pat.lanes.map((lane) =>
        lane.id === laneId
          ? {
              ...lane,
              steps: lane.steps.map((st, idx) => {
                if (idx !== stepIdx) return st;
                if (cycleVelocity && st.active) {
                  const nextVel = st.velocity > 0.85 ? 0.65 : st.velocity > 0.45 ? 0.35 : 1;
                  return { ...st, velocity: nextVel };
                }
                return { ...st, active: !st.active };
              }),
            }
          : lane,
      ),
    }));
  };

  const cycleRoll = (laneId: string, stepIdx: number): void => {
    updateBeatPattern(pattern.id, (pat) => ({
      ...pat,
      lanes: pat.lanes.map((lane) =>
        lane.id === laneId
          ? {
              ...lane,
              steps: lane.steps.map((st, idx) => {
                if (idx !== stepIdx) return st;
                const cur = st.roll ?? 1;
                const next = (cur === 1 ? 2 : cur === 2 ? 3 : cur === 3 ? 4 : 1) as 1 | 2 | 3 | 4;
                return { ...st, active: true, roll: next };
              }),
            }
          : lane,
      ),
    }));
  };

  const clearAll = (): void => {
    updateBeatPattern(pattern.id, (pat) => ({
      ...pat,
      lanes: pat.lanes.map((lane) => ({
        ...lane,
        steps: lane.steps.map((st) => ({ ...st, active: false })),
      })),
    }));
  };

  const fillEvery = (laneId: string, interval: number): void => {
    updateBeatPattern(pattern.id, (pat) => ({
      ...pat,
      lanes: pat.lanes.map((lane) =>
        lane.id === laneId
          ? {
              ...lane,
              steps: lane.steps.map((st, idx) => ({
                ...st,
                active: idx % interval === 0,
                velocity: idx % 4 === 0 ? 1 : 0.78,
              })),
            }
          : lane,
      ),
    }));
  };

  const addCustomLane = (): void => {
    updateBeatPattern(pattern.id, (pat) => ({
      ...pat,
      lanes: [
        ...pat.lanes,
        {
          id: createId('ln'),
          name: `Звук ${pat.lanes.length + 1}`,
          assetId: project.assets[0]?.id ?? null,
          steps: Array.from({ length: pat.stepCount }, () => ({ active: false, velocity: 0.9 })),
          gain: 0.9,
          muted: false,
        },
      ],
    }));
  };

  const previewLane = async (laneIndex: number): Promise<void> => {
    await AudioEngine.instance.resume();
    const lane = pattern.lanes[laneIndex];
    if (!lane) return;
    triggerLaneStep(
      AudioEngine.instance.context,
      AudioEngine.instance.masterInput,
      lane,
      laneIndex,
      AudioEngine.instance.context.currentTime,
      1,
    );
  };

  const reopenClipBeat = (): void => {
    if (!selectedFound || !selectedAsset?.beatPattern) return;
    const loaded = structuredClone(selectedAsset.beatPattern);
    updateBeatPattern(pattern.id, () => ({ ...loaded, id: pattern.id }));
    setEditingClipId(selectedFound.clip.id);
    toast.info(`Загружен бит из клипа «${selectedFound.clip.name}». Отредактируй и нажми «Обновить клип».`);
  };

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" title="Сочинить музыку под выбранный ритм" className="shrink-0 rounded-lg bg-accent/20 px-2 py-1 text-xs font-bold text-violet-300 disabled:opacity-40"
            disabled={!pattern?.lanes.some(l => !l.muted && l.steps.some(s => s.active))}
            onClick={() => openComposer({kind: 'beat', pattern: structuredClone(pattern)})}>Трек из бита</button>
          {/* Переключатель паттернов FL Studio style */}
          <div className="flex items-center gap-1 rounded-lg bg-bg p-0.5">
            {project.beatPatterns.map((pat, idx) => (
              <button
                key={pat.id}
                type="button"
                onClick={() => setActiveIdx(idx)}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                  idx === safeIdx ? 'bg-track-beat text-[#121216]' : 'text-mute hover:text-ink'
                }`}
              >
                {idx + 1}. {pat.name}
              </button>
            ))}
            <button
              type="button"
              title="Создать копию паттерна (например, для сбивки или припева)"
              onClick={() => {
                addBeatPattern(pattern.id);
                setActiveIdx(project.beatPatterns.length);
              }}
              className="rounded-md px-1.5 py-1 text-[11px] text-mute hover:bg-panel2 hover:text-ink"
            >
              <Copy size={12} />
            </button>
            {project.beatPatterns.length > 1 && (
              <button
                type="button"
                title="Удалить этот паттерн"
                onClick={() => {
                  removeBeatPattern(pattern.id);
                  setActiveIdx(Math.max(0, safeIdx - 1));
                }}
                className="rounded-md px-1.5 py-1 text-[11px] text-mute hover:text-red-400"
              >
                <Trash2 size={12} />
              </button>
            )}
          </div>

          <select
            aria-label="Сгенерировать бит по жанру"
            value=""
            onChange={(e) => {
              const tpl = GENRE_BEAT_TEMPLATES.find((g) => g.id === e.target.value);
              if (!tpl) return;
              updateBeatPattern(pattern.id, (pat) => applyGenreTemplateToPattern(pat, tpl));
              useProjectStore.getState().setBpm(tpl.bpm);
              toast.success(`Сгенерирован бит: ${tpl.label} (ПКМ по шагу — ролл 2×/3×/4×)`);
            }}
            className="rounded-lg border border-line bg-bg px-2 py-1 text-[11px] font-semibold text-ink"
          >
            <option value="" disabled>Генератор бита…</option>
            {GENRE_BEAT_TEMPLATES.map((g) => (
              <option key={g.id} value={g.id}>{g.label}</option>
            ))}
          </select>

          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-bg px-2 py-1 text-xs font-semibold">
            <input
              type="checkbox"
              checked={beatMakerLive}
              onChange={(e) => setBeatMakerLive(e.target.checked)}
              className="accent-track-beat"
            />
            <span>Живьём</span>
          </label>

          {status !== 'playing' && (
            <button
              type="button"
              onClick={() => {
                setBeatMakerLive(true);
                void transportPlay();
              }}
              className="flex items-center gap-1 rounded-lg bg-track-beat px-2.5 py-1 text-xs font-bold text-[#121216] hover:opacity-90"
            >
              <Play size={13} />
              <span>Слушать</span>
            </button>
          )}

          <label className="flex items-center gap-1.5 rounded-lg bg-bg px-2 py-1 text-[11px] text-mute" title="Свинг сдвигает чётные шаги для живого кача">
            <span>Свинг</span>
            <input
              type="range"
              className="bc-range w-14"
              min={0}
              max={0.6}
              step={0.05}
              value={pattern.swing ?? 0}
              onChange={(e) =>
                updateBeatPattern(pattern.id, (pat) => ({ ...pat, swing: clamp(Number(e.target.value), 0, 0.6) }))
              }
            />
            <span className="w-7 font-mono text-ink">{Math.round((pattern.swing ?? 0) * 100)}%</span>
          </label>

          <button
            type="button"
            onClick={() => useUIStore.getState().setLibraryTab('beats')}
            className="rounded-lg bg-accent/25 px-2 py-1 text-xs font-semibold hover:bg-accent/50"
          >
            Каталог битов
          </button>
          <button
            type="button"
            onClick={clearAll}
            className="rounded-lg bg-bg px-2 py-1 text-xs text-mute hover:text-ink"
          >
            Очистить
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {selectedAsset?.beatPattern && (
            <button
              type="button"
              onClick={reopenClipBeat}
              className="flex items-center gap-1 rounded-lg bg-panel2 px-2 py-1.5 text-xs font-semibold hover:bg-line"
            >
              <Sparkles size={13} className="text-track-beat" /> Открыть бит клипа
            </button>
          )}
          {editingFound && (
            <button
              type="button"
              onClick={() => void bakeBeatPatternToTimeline(2, undefined, editingFound.clip.id)}
              className="flex items-center gap-1 rounded-lg bg-track-jam px-2.5 py-1.5 text-xs font-bold text-[#121216] hover:opacity-90"
            >
              <RefreshCw size={13} /> Обновить клип
            </button>
          )}
          <button
            type="button"
            onClick={addCustomLane}
            className="flex items-center gap-1 rounded-lg bg-panel2 px-2 py-1.5 text-xs font-semibold text-ink hover:bg-line"
          >
            <Plus size={14} />
            <span>Строка</span>
          </button>
          <button
            type="button"
            onClick={() =>
              void bakeBeatPatternToTimeline(2).then((id) => {
                if (id) setEditingClipId(id);
              })
            }
            className="flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-semibold text-white hover:opacity-90"
          >
            <ArrowUpRight size={14} />
            <span>В трек</span>
          </button>
          <AudioSaveButtons
            label="Скачать"
            onSave={(format) => {
              void saveAudioExport(format, pattern.name, async () =>
                encodeWav16(await renderBeatPatternToBuffer(pattern, project.bpm, 2, 44100, project.timeSignature[0] || 4)));
            }}
          />
        </div>
      </div>

      <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
        {pattern.lanes.map((lane, laneIdx) => (
          <div key={lane.id} className="flex items-center gap-2 rounded-xl bg-bg px-2.5 py-1.5">
            <button
              type="button"
              onClick={() => void previewLane(laneIdx)}
              title="Нажми, чтобы проверить звук строки"
              className="w-28 shrink-0 truncate rounded bg-panel2 px-2 py-1 text-left text-xs font-semibold text-ink hover:bg-line"
            >
              {lane.name}
            </button>

            <select
              value={lane.assetId ?? ''}
              onChange={async (e) => {
                const wanted = e.target.value;
                const session = useProjectStore.getState().session;
                const chosen = wanted === 'import' ? (await importFromDialog(false))[0] : project.assets.find((a) => a.id === wanted);
                if (useProjectStore.getState().session !== session || (wanted && !chosen)) return;
                const assetId = chosen?.id ?? null;
                updateBeatPattern(pattern.id, (pat) => ({
                  ...pat,
                  lanes: pat.lanes.map((l) =>
                    l.id === lane.id
                      ? { ...l, assetId, name: chosen ? chosen.name : l.name }
                      : l,
                  ),
                }));
              }}
              title="Выбери встроенный барабан или свой звук"
              className="w-28 shrink-0 rounded bg-panel2 px-1.5 py-1 text-[11px] text-mute outline-none"
            >
              <option value="">Встроенный</option>
              <option value="import">Свой файл…</option>
              {project.assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              title="Быстро заполнить каждые 2 шага (для хэтов)"
              onClick={() => fillEvery(lane.id, 2)}
              className="rounded bg-panel2 px-1.5 py-1 text-[10px] font-semibold text-mute hover:text-ink"
            >
              ½
            </button>
            <button
              type="button"
              title="Быстро заполнить каждые 4 шага (прямая бочка)"
              onClick={() => fillEvery(lane.id, 4)}
              className="rounded bg-panel2 px-1.5 py-1 text-[10px] font-semibold text-mute hover:text-ink"
            >
              ¼
            </button>

            <button
              type="button"
              onClick={() =>
                updateBeatPattern(pattern.id, (pat) => ({
                  ...pat,
                  lanes: pat.lanes.map((l) => (l.id === lane.id ? { ...l, muted: !l.muted } : l)),
                }))
              }
              title={lane.muted ? 'Включить строку' : 'Заглушить строку'}
              className="rounded p-1 text-mute hover:bg-panel2 hover:text-ink"
            >
              {lane.muted ? <VolumeX size={14} className="text-red-400" /> : <Volume2 size={14} />}
            </button>

            <div className="grid flex-1 gap-1" style={{ gridTemplateColumns: `repeat(${pattern.stepCount}, minmax(0, 1fr))` }}>
              {lane.steps.map((step, sIdx) => {
                const isGroupAlt = Math.floor(sIdx / 4) % 2 === 1;
                const isCurrent = activeBeatStep === sIdx && beatMakerLive;
                return (
                  <button
                    key={sIdx}
                    type="button"
                    onClick={(e) => toggleStep(lane.id, sIdx, e.shiftKey)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      cycleRoll(lane.id, sIdx);
                    }}
                    title="Клик — вкл/выкл, Shift+Клик — сила удара, ПКМ — ролл (2× / 3× / 4×)"
                    aria-label={`${lane.name}, шаг ${sIdx + 1}`}
                    aria-pressed={step.active}
                    className={[
                      'relative h-8 overflow-hidden rounded-md border transition-all',
                      step.active
                        ? 'border-track-beat bg-track-beat/25 shadow-sm'
                        : isGroupAlt
                          ? 'border-line bg-panel2 hover:bg-line'
                          : 'border-line/60 bg-panel hover:bg-line',
                      isCurrent ? 'ring-2 ring-white' : '',
                    ].join(' ')}
                  >
                    {step.active && (
                      <>
                        <span
                          className="pointer-events-none absolute inset-x-0 bottom-0 bg-track-beat"
                          style={{ height: `${Math.round(clamp(step.velocity, 0.25, 1) * 100)}%` }}
                        />
                        {step.roll && step.roll > 1 && (
                          <span className="pointer-events-none relative z-10 text-[9px] font-black text-[#121216]">
                            {step.roll}×
                          </span>
                        )}
                      </>
                    )}
                  </button>
                );
              })}
            </div>

            {pattern.lanes.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  updateBeatPattern(pattern.id, (pat) => ({
                    ...pat,
                    lanes: pat.lanes.filter((l) => l.id !== lane.id),
                  }))
                }
                title="Удалить строку"
                className="rounded p-1 text-mute hover:bg-red-500/20 hover:text-red-400"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
