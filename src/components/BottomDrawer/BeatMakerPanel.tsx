import { ArrowUpRight, Play, Plus, Trash2, Volume2, VolumeX } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { renderBeatPatternToBuffer, triggerLaneStep } from '@audio/BeatMakerEngine';
import { createId } from '@shared/defaults';
import { useProjectStore } from '@store/useProjectStore';
import { useStage2Store } from '@store/useStage2Store';
import { useTransportStore } from '@store/useTransportStore';
import { encodeWav16 } from '@audio/WavExporter';
import { useUIStore } from '@store/useUIStore';
import { AudioSaveButtons } from '../common/AudioSaveButtons';
import { importFromDialog } from '../../services/mediaService';
import { saveAudioExport } from '../../services/projectService';
import { transportPlay } from '../../services/audioRuntime';
import { bakeBeatPatternToTimeline } from '../../services/stage2Service';

export function BeatMakerPanel() {
  const project = useProjectStore((s) => s.project);
  const updateBeatPattern = useProjectStore((s) => s.updateBeatPattern);

  const beatMakerLive = useStage2Store((s) => s.beatMakerLive);
  const setBeatMakerLive = useStage2Store((s) => s.setBeatMakerLive);
  const activeBeatStep = useStage2Store((s) => s.activeBeatStep);
  const status = useTransportStore((s) => s.status);

  const pattern = project.beatPatterns[0];
  if (!pattern) return null;

  const toggleStep = (laneId: string, stepIdx: number): void => {
    updateBeatPattern(pattern.id, (pat) => ({
      ...pat,
      lanes: pat.lanes.map((lane) =>
        lane.id === laneId
          ? {
              ...lane,
              steps: lane.steps.map((st, idx) => (idx === stepIdx ? { ...st, active: !st.active } : st)),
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

  const addCustomLane = (): void => {
    updateBeatPattern(pattern.id, (pat) => ({
      ...pat,
      lanes: [
        ...pat.lanes,
        {
          id: createId('ln'),
          name: `Звук ${pat.lanes.length + 1}`,
          assetId: project.assets[0]?.id ?? null,
          steps: Array.from({ length: 16 }, () => ({ active: false, velocity: 0.9 })),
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

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-bg px-2.5 py-1.5 text-xs font-semibold">
            <input
              type="checkbox"
              checked={beatMakerLive}
              onChange={(e) => setBeatMakerLive(e.target.checked)}
              className="accent-track-beat"
            />
            <span>Играть живьём с треком</span>
          </label>

          {status !== 'playing' && (
            <button
              type="button"
              onClick={() => {
                setBeatMakerLive(true);
                void transportPlay();
              }}
              className="flex items-center gap-1 rounded-lg bg-track-beat px-2.5 py-1.5 text-xs font-bold text-bg hover:opacity-90"
            >
              <Play size={13} />
              <span>Послушать бит</span>
            </button>
          )}

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => useUIStore.getState().setLibraryTab('beats')}
              className="rounded-lg bg-accent/25 px-2 py-1 text-xs font-semibold hover:bg-accent/50"
            >
              Готовые биты
            </button>
            <button
              type="button"
              onClick={clearAll}
              className="rounded-lg bg-bg px-2 py-1 text-xs text-mute hover:text-ink"
            >
              Очистить
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={addCustomLane}
            className="flex items-center gap-1 rounded-lg bg-panel2 px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-line"
          >
            <Plus size={14} />
            <span>Строка</span>
          </button>
          <button
            type="button"
            onClick={() => void bakeBeatPatternToTimeline(2)}
            className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
          >
            <ArrowUpRight size={14} />
            <span>Добавить бит в трек</span>
          </button>
          <AudioSaveButtons
            label="Скачать бит"
            onSave={(format) => {
              void saveAudioExport(format, pattern.name, async () =>
                encodeWav16(await renderBeatPatternToBuffer(pattern, project.bpm, 2)));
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
              title="Выбери встроенный барабан или любой свой звук/мем"
              className="w-32 shrink-0 rounded bg-panel2 px-1.5 py-1 text-[11px] text-mute outline-none"
            >
              <option value="">Встроенный звук</option>
              <option value="import">Выбрать свой файл…</option>
              {project.assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>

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

            <div className="grid flex-1 gap-1" style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }}>
              {lane.steps.map((step, sIdx) => {
                const isGroupAlt = Math.floor(sIdx / 4) % 2 === 1;
                const isCurrent = activeBeatStep === sIdx && beatMakerLive;
                return (
                  <button
                    key={sIdx}
                    type="button"
                    onClick={() => toggleStep(lane.id, sIdx)}
                    aria-label={`${lane.name}, шаг ${sIdx + 1}`}
                    aria-pressed={step.active}
                    className={[
                      'h-8 rounded-md border transition-all',
                      step.active
                        ? 'border-track-beat bg-track-beat shadow-sm'
                        : isGroupAlt
                          ? 'border-line bg-panel2 hover:bg-line'
                          : 'border-line/60 bg-panel hover:bg-line',
                      isCurrent ? 'ring-2 ring-white' : '',
                    ].join(' ')}
                  />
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
