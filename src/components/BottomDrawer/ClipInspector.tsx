import { ArrowLeftRight, Mic, RotateCcw, Scissors, Wand2 } from 'lucide-react';
import { findClipInProject, useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { editClipTime, normalizeClip, reverseClip } from '../../services/clipEditingService';
import { useUIStore, toast } from '@store/useUIStore';
import { trimSilenceOnClip } from '../../services/mediaService';
import { sliceClipBySyllablesOnTimeline } from '../../services/stage2Service';
import { LabeledSlider } from '../common/LabeledSlider';

export function ClipInspector() {
  const project = useProjectStore((s) => s.project);
  const updateClip = useProjectStore((s) => s.updateClip);
  const selectedClipIds = useUIStore((s) => s.selectedClipIds);
  const setDrawerTab = useUIStore((s) => s.setDrawerTab);

  const found =
    selectedClipIds.length === 1 ? findClipInProject(project, selectedClipIds[0]) : null;

  if (!found) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-mute">
        Кликни по любому клипу на таймлайне, чтобы настроить его громкость, скорость, зацикливание или убрать паузы.
      </div>
    );
  }

  const { clip } = found;

  return (
    <div className="grid h-full grid-cols-1 gap-3 overflow-y-auto md:grid-cols-[1.1fr_1fr_1fr_1fr_1.1fr]">
      <div className="flex flex-col justify-between rounded-xl bg-bg p-3">
        <div>
          <div className="text-xs text-mute">Выбранный клип</div>
          <input
            type="text"
            value={clip.name}
            onChange={(e) => updateClip(clip.id, { name: e.target.value })}
            className="mt-1 w-full rounded-lg bg-panel2 px-2 py-1 text-sm font-semibold text-ink"
          />
        </div>

        <label className="mt-3 flex cursor-pointer items-center justify-between rounded-lg bg-panel2 px-3 py-2 text-xs font-medium">
          <span>Зациклить (Луп ↻)</span>
          <input
            type="checkbox"
            checked={clip.loop}
            onChange={(e) => updateClip(clip.id, { loop: e.target.checked })}
            className="h-4 w-4 accent-accent"
          />
        </label>
      </div>

      <div className="grid gap-1.5 rounded-xl bg-bg p-2.5">
        <h3 className="text-xs font-bold">Точное время</h3>
        <TimeField label="Позиция на дорожке · мс" value={clip.startBeat * 60000 / project.bpm}
          update={(value) => editClipTime(clip.id, 'start', value)} />
        <TimeField label="Длина клипа · мс" value={clip.durationBeats * 60000 / project.bpm}
          update={(value) => editClipTime(clip.id, 'length', value)} />
        <TimeField label="Начало в источнике · мс" value={clip.offsetSeconds * 1000}
          update={(value) => editClipTime(clip.id, 'offset', value)} />
        <button className="rounded-lg bg-panel2 px-2 py-1 text-xs hover:bg-line" onClick={() => {
          const parts = useProjectStore.getState().splitClip(clip.id, useTransportStore.getState().positionBeat);
          if (parts) useUIStore.getState().setSelection([parts[1]]);
          else toast.info('Поставь курсор внутри клипа.');
        }}>Разрезать по курсору</button>
        <button className="flex items-center justify-center gap-1 rounded-lg bg-panel2 px-2 py-1.5 text-xs hover:bg-line"
          onClick={() => reverseClip(clip.id)}><ArrowLeftRight size={14} /> Развернуть звук</button>
        <button className="rounded-lg bg-panel2 px-2 py-1.5 text-xs hover:bg-line"
          onClick={() => normalizeClip(clip.id)}>Выровнять громкость</button>
      </div>
      <div className="flex flex-col justify-center gap-3 rounded-xl bg-bg p-3">
        <LabeledSlider
          label="Громкость клипа"
          tip="Сделать конкретный кусок тише или громче"
          value={clip.gain}
          min={0}
          max={2}
          step={0.02}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(gain) => updateClip(clip.id, { gain })}
        />
        <LabeledSlider
          label="Скорость"
          tip="Замедлить или ускорить звук"
          value={clip.playbackRate}
          min={0.5}
          max={2}
          step={0.05}
          format={(v) => `${v.toFixed(2)}×`}
          onChange={(playbackRate) => updateClip(clip.id, { playbackRate })}
        />
      </div>

      <div className="flex flex-col justify-center gap-3 rounded-xl bg-bg p-3">
        <LabeledSlider
          label="Плавный вход (Fade In)"
          tip="Плавное появление звука в начале клипа"
          value={clip.fadeInBeats}
          min={0}
          max={4}
          step={0.125}
          format={(v) => `${v.toFixed(2)} б.`}
          onChange={(fadeInBeats) => updateClip(clip.id, { fadeInBeats })}
        />
        <LabeledSlider
          label="Плавный выход (Fade Out)"
          tip="Плавное затухание звука в конце клипа"
          value={clip.fadeOutBeats}
          min={0}
          max={4}
          step={0.125}
          format={(v) => `${v.toFixed(2)} б.`}
          onChange={(fadeOutBeats) => updateClip(clip.id, { fadeOutBeats })}
        />
      </div>

      <div className="flex flex-col justify-center gap-2 rounded-xl bg-bg p-3">
        <button
          type="button"
          onClick={() => trimSilenceOnClip(clip.id)}
          className="flex items-center justify-center gap-2 rounded-lg bg-panel2 py-2 text-xs font-semibold text-ink hover:bg-line"
        >
          <Wand2 size={14} className="text-track-sfx" />
          <span>Убрать паузы по краям</span>
        </button>
        <button
          type="button"
          onClick={() => void sliceClipBySyllablesOnTimeline(clip.id)}
          className="flex items-center justify-center gap-2 rounded-lg bg-panel2 py-2 text-xs font-semibold text-ink hover:bg-line"
        >
          <Scissors size={14} className="text-track-melody" />
          <span>Нарезать по слогам</span>
        </button>
        <button
          type="button"
          onClick={() => setDrawerTab('enjoykin')}
          className="flex items-center justify-center gap-2 rounded-lg bg-track-vocal/20 py-2 text-xs font-semibold text-track-vocal hover:bg-track-vocal/30"
        >
          <Mic size={14} />
          <span>Спеть фразу →</span>
        </button>
        {project.assets.some(({ id, instrument }) => id === clip.assetId && instrument) &&
          <button type="button" className="rounded-lg bg-accent/25 px-2 py-1.5 text-xs hover:bg-accent/45"
            onClick={() => setDrawerTab('instrument')}>Синтезатор →</button>}
        <button
          type="button"
          onClick={() =>
            updateClip(clip.id, { gain: 1, playbackRate: 1, fadeInBeats: 0, fadeOutBeats: 0 })
          }
          className="flex items-center justify-center gap-1.5 text-[11px] text-mute hover:text-ink"
        >
          <RotateCcw size={12} />
          <span>Сбросить настройки</span>
        </button>
      </div>
    </div>
  );
}

function TimeField({ label, value, update }: { label: string; value: number; update: (value: number) => void }) {
  const rounded = Math.round(value);
  return <label className="grid gap-0.5 text-[10px] text-mute">{label}
    <input type="number" min={0} step={1} key={rounded} defaultValue={rounded}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      onBlur={(e) => {
        const next = e.currentTarget.valueAsNumber;
        e.currentTarget.value = String(rounded);
        if (Number.isFinite(next) && next !== rounded) update(next);
      }}
      className="rounded border border-line bg-panel2 px-2 py-1 text-xs text-ink" />
  </label>;
}
