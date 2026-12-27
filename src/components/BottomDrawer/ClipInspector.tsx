import { ArrowLeftRight, Copy, Drum, Film, Mic, Piano, RotateCcw, Scissors, Trash2, Wand2 } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { detectBpmFromBuffer, detectKeyFromBuffer } from '@audio/dsp/AudioAnalyzer';
import { isolateStemBuffer, type StemMode } from '@audio/dsp/SmartStudioTools';
import { createClipDefaults } from '@shared/defaults';
import { registerGeneratedBuffer } from '../../services/mediaService';
import { findClipInProject, useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { editClipTime, normalizeClip, reverseClip } from '../../services/clipEditingService';
import { useUIStore, toast } from '@store/useUIStore';
import { trimSilenceOnClip } from '../../services/mediaService';
import { sliceClipBySyllablesOnTimeline } from '../../services/stage2Service';
import { LabeledSlider } from '../common/LabeledSlider';

export function ClipInspector() {
  const edit = useUIStore(s => s.workspaceMode === 'edit');
  const project = useProjectStore((s) => s.project);
  const updateClip = useProjectStore((s) => s.updateClip);
  const removeClips = useProjectStore((s) => s.removeClips);
  const duplicateClips = useProjectStore((s) => s.duplicateClips);
  const selectedClipIds = useUIStore((s) => s.selectedClipIds);
  const setSelection = useUIStore((s) => s.setSelection);
  const setDrawerTab = useUIStore((s) => s.setDrawerTab);

  if (selectedClipIds.length > 1) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <div className="text-sm font-bold text-ink">Выбрано клипов: {selectedClipIds.length}</div>
        <p className="max-w-md text-xs text-mute">
          Ты можешь перетащить их мышкой сразу группой, сдвигать стрелками ←/→, дублировать или удалить.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-lg bg-panel2 px-3 py-2 text-xs font-semibold hover:bg-line"
            onClick={() => {
              const copies = duplicateClips(selectedClipIds);
              if (copies.length) setSelection(copies);
            }}
          >
            <Copy size={14} /> Дублировать все
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-500/20 px-3 py-2 text-xs font-semibold text-red-400 hover:bg-red-500/30"
            onClick={() => {
              removeClips(selectedClipIds);
              setSelection([]);
            }}
          >
            <Trash2 size={14} /> Удалить выбранные
          </button>
          <button
            type="button"
            className="rounded-lg bg-bg px-3 py-2 text-xs text-mute hover:text-ink"
            onClick={() => setSelection([])}
          >
            Снять выделение
          </button>
        </div>
      </div>
    );
  }

  const found = selectedClipIds.length === 1 ? findClipInProject(project, selectedClipIds[0]) : null;
  if (!found) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-mute">
        Кликни по любому клипу на таймлайне (или выдели несколько рамкой мышкой), чтобы настроить громкость, питч, скорость и видео.
      </div>
    );
  }

  const { clip } = found;
  const asset = project.assets.find(({ id }) => id === clip.assetId);
  const isVideo = asset?.sourceKind === 'video';

  return (
    <div className="grid h-full grid-cols-1 gap-3 overflow-y-auto md:grid-cols-[1.05fr_1fr_1.15fr_1fr_1.1fr]">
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

        <label className="mt-2 flex cursor-pointer items-center justify-between rounded-lg bg-panel2 px-3 py-2 text-xs font-medium">
          <span>Зациклить (Луп ↻)</span>
          <input
            type="checkbox"
            checked={clip.loop}
            onChange={(e) => updateClip(clip.id, { loop: e.target.checked })}
            className="h-4 w-4 accent-accent"
          />
        </label>

        {isVideo && !edit && (
          <button
            type="button"
            onClick={() => useUIStore.getState().setVideoPanelOpen(true)}
            className="mt-2 flex items-center justify-center gap-1.5 rounded-lg bg-track-sfx/20 px-2 py-1.5 text-xs font-semibold text-track-sfx hover:bg-track-sfx/30"
          >
            <Film size={13} /> Открыть видео-монитор
          </button>
        )}
      </div>

      <div className="grid gap-1.5 rounded-xl bg-bg p-2.5">
        <h3 className="text-xs font-bold">Точное время</h3>
        <TimeField label="Позиция на дорожке · мс" value={clip.startBeat * 60000 / project.bpm}
          update={(value) => editClipTime(clip.id, 'start', value)} />
        <TimeField label="Длина клипа · мс" value={clip.durationBeats * 60000 / project.bpm}
          update={(value) => editClipTime(clip.id, 'length', value)} />
        <TimeField label="Начало в источнике · мс" value={clip.offsetSeconds * 1000}
          update={(value) => editClipTime(clip.id, 'offset', value)} />
        <div className="grid grid-cols-2 gap-1">
          <button className="rounded-lg bg-panel2 px-2 py-1 text-[11px] hover:bg-line" onClick={() => {
            const parts = useProjectStore.getState().splitClip(clip.id, useTransportStore.getState().positionBeat);
            if (parts) setSelection([parts[1]]);
            else toast.info('Поставь курсор внутри клипа.');
          }}>Разрезать</button>
          {!isVideo && <button className="flex items-center justify-center gap-1 rounded-lg bg-panel2 px-2 py-1 text-[11px] hover:bg-line"
            onClick={() => reverseClip(clip.id)}><ArrowLeftRight size={12} /> Реверс</button>}
        </div>
                <button className="rounded-lg bg-panel2 px-2 py-1 text-[11px] hover:bg-line"
          onClick={() => normalizeClip(clip.id)}>Выровнять громкость</button>
        <div className="grid grid-cols-2 gap-1">
          <button
            type="button"
            className="rounded-lg bg-accent/20 px-2 py-1 text-[11px] font-semibold text-accent hover:bg-accent/30"
            title="Определить темп (BPM) и тональность клипа и применить к проекту"
            onClick={() => {
              const buf = AudioEngine.instance.getBuffer(clip.assetId);
              if (!buf) { toast.error('Звук клипа ещё не загружен.'); return; }
              const bpm = detectBpmFromBuffer(buf);
              const key = detectKeyFromBuffer(buf);
              const store = useProjectStore.getState();
              if (bpm) store.setBpm(bpm);
              if (key) store.setScale(key);
              if (bpm || key) {
                toast.success(`Определено: ${bpm ? `${bpm} BPM` : ''}${bpm && key ? ' · ' : ''}${key ? key.label : ''}`);
              } else {
                toast.info('Не удалось точно определить BPM/тональность — слишком короткий или тихий клип.');
              }
            }}
          >
            BPM / Тон
          </button>
          <button
            type="button"
            className="rounded-lg bg-panel2 px-2 py-1 text-[11px] font-semibold hover:bg-line"
            title="Слайсер: нарезать клип на ровные куски по 1 доле"
            onClick={() => {
              const store = useProjectStore.getState();
              if (clip.durationBeats < 1.5) {
                toast.info('Клип слишком короткий для нарезки по долям.');
                return;
              }
              const step = clip.durationBeats >= 8 ? 2 : 1;
              let currentId = clip.id;
              let count = 0;
              store.batchEdits(() => {
                for (let b = clip.startBeat + step; b < clip.startBeat + clip.durationBeats - 0.1; b += step) {
                  const res = store.splitClip(currentId, b);
                  if (!res) break;
                  currentId = res[1];
                  count++;
                }
              });
              if (count > 0) toast.success(`Слайсер нарезал клип на ${count + 1} частей!`);
            }}
          >
            Слайсер
          </button>
        </div>
        <div className="grid grid-cols-4 gap-1 pt-0.5">
          {([
            ['instrumental', 'Минус'],
            ['vocal', 'Вокал'],
            ['drums', 'Ударные'],
            ['bass', 'Бас'],
          ] as [StemMode, string][]).map(([stemMode, stemLabel]) => (
            <button
              key={stemMode}
              type="button"
              title={`Локальное выделение дорожки: ${stemLabel} (появится на новой дорожке)`}
              className="rounded-lg bg-track-vocal/15 px-1.5 py-1 text-[10px] font-bold text-track-vocal hover:bg-track-vocal/25"
              onClick={async () => {
                const buf = AudioEngine.instance.getBuffer(clip.assetId);
                if (!buf) { toast.error('Звук клипа ещё не загружен.'); return; }
                try {
                  toast.info(`Выделяю «${stemLabel}»…`);
                  const stemBuf = await isolateStemBuffer(buf, stemMode);
                  const store = useProjectStore.getState();
                  store.batchEdits(() => {
                    const assetOut = registerGeneratedBuffer(`${clip.name} · ${stemLabel}`, stemBuf);
                    const trType = stemMode === 'vocal' ? 'vocal_enjoykin' : (stemMode === 'bass' || stemMode === 'drums') ? 'beat' : 'melody';
                    const newTrackId = store.addTrack(trType, `${stemLabel} · ${clip.name.slice(0, 18)}`);
                    const newClip = createClipDefaults(assetOut.id, assetOut.name, clip.startBeat, clip.durationBeats);
                    newClip.offsetSeconds = clip.offsetSeconds;
                    newClip.playbackRate = clip.playbackRate;
                    store.addClip(newTrackId, newClip);
                  });
                  toast.success(`Дорожка «${stemLabel}» создана!`);
                } catch {
                  toast.error('Не удалось разделить дорожку.');
                }
              }}
            >
              {stemLabel}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col justify-center gap-2 rounded-xl bg-bg p-3">
        <LabeledSlider
          label="Громкость клипа"
          tip="Сделать конкретный кусок тише или громче"
          value={clip.gain}
          min={0}
          max={2}
          step={0.02}
          format={(v) => v <= 0.001 ? "-∞ дБ" : `${Math.round(v * 100)}% (${(20 * Math.log10(v)).toFixed(1)} дБ)`}
          onChange={(gain) => updateClip(clip.id, { gain })}
        />
        <LabeledSlider
          label="Скорость"
          tip="Замедлить или ускорить звук (независимо от тона при включённом сохранении тона)"
          value={clip.playbackRate}
          min={0.25}
          max={4}
          step={0.05}
          format={(v) => `${v.toFixed(2)}×`}
          onChange={(playbackRate) => updateClip(clip.id, { playbackRate })}
        />
        <div className="flex flex-wrap gap-1">
          {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2].map((spd) => (
            <button
              key={spd}
              type="button"
              onClick={() => updateClip(clip.id, { playbackRate: spd })}
              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${Math.abs(clip.playbackRate - spd) < 0.02 ? 'bg-accent text-white' : 'bg-panel2 text-mute hover:text-ink'}`}
            >
              {spd}×
            </button>
          ))}
        </div>
        <LabeledSlider
          label="Высота тона (Питч)"
          tip="Сдвинуть ноту клипа вверх или вниз в полутонах"
          value={clip.pitchSemitones}
          min={-12}
          max={12}
          step={1}
          format={(v) => `${v > 0 ? `+${v}` : v} п/т`}
          onChange={(pitchSemitones) => updateClip(clip.id, { pitchSemitones })}
        />
        <label className="flex cursor-pointer items-center gap-2 text-[11px] text-mute">
          <input
            type="checkbox"
            checked={clip.preservePitch}
            onChange={(e) => updateClip(clip.id, { preservePitch: e.target.checked })}
            className="accent-accent"
          />
          <span>Сохранять тон при смене скорости</span>
        </label>
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-mute">
            <input
              type="checkbox"
              checked={Boolean(clip.formantPreserve)}
              onChange={(e) => updateClip(clip.id, { formantPreserve: e.target.checked, preservePitch: true })}
              className="accent-accent"
            />
            <span>Форманты (без «бурундука»)</span>
          </label>
          <button
            type="button"
            title="Определить темп клипа и автоматически растянуть под BPM проекта"
            className="rounded-lg bg-accent/20 px-2 py-0.5 text-[10px] font-bold text-accent hover:bg-accent/30"
            onClick={() => {
              const buf = AudioEngine.instance.getBuffer(clip.assetId);
              if (!buf) { toast.error('Звук клипа ещё не загружен.'); return; }
              const detectedBpm = detectBpmFromBuffer(buf);
              if (!detectedBpm || detectedBpm < 50) { toast.info('Не удалось определить ритм клипа.'); return; }
              const ratio = Math.max(0.5, Math.min(2, project.bpm / detectedBpm));
              updateClip(clip.id, {
                playbackRate: Number(ratio.toFixed(3)),
                preservePitch: true,
                formantPreserve: true,
              });
              toast.success(`Auto-Warp: ${detectedBpm} → ${project.bpm} BPM (${ratio.toFixed(2)}×)`);
            }}
          >
            Auto-Warp BPM
          </button>
        </div>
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
        <LabeledSlider
          label="Панорама клипа"
          tip="Сдвиг клипа влево / вправо (неразрушающий)"
          value={clip.pan ?? 0}
          min={-1}
          max={1}
          step={0.05}
          format={(v) => (Math.abs(v) < 0.03 ? 'Центр' : v < 0 ? `L ${Math.round(-v * 100)}%` : `R ${Math.round(v * 100)}%`)}
          onChange={(pan) => updateClip(clip.id, { pan })}
        />
        <div className="flex flex-wrap gap-1 pt-0.5">
          <button
            type="button"
            onClick={() => updateClip(clip.id, { reverse: !clip.reverse })}
            className={`rounded-lg px-2 py-1 text-[10px] font-bold ${clip.reverse ? 'bg-accent text-white' : 'bg-panel2 text-mute hover:text-ink'}`}
          >
            Reverse
          </button>
          <button
            type="button"
            onClick={() => updateClip(clip.id, { mono: !clip.mono })}
            className={`rounded-lg px-2 py-1 text-[10px] font-bold ${clip.mono ? 'bg-accent text-white' : 'bg-panel2 text-mute hover:text-ink'}`}
          >
            Mono
          </button>
          <button
            type="button"
            onClick={() => updateClip(clip.id, { phaseInvert: !clip.phaseInvert })}
            className={`rounded-lg px-2 py-1 text-[10px] font-bold ${clip.phaseInvert ? 'bg-accent text-white' : 'bg-panel2 text-mute hover:text-ink'}`}
          >
            Ø Фаза
          </button>
          <button
            type="button"
            onClick={() => updateClip(clip.id, { muted: !clip.muted })}
            className={`rounded-lg px-2 py-1 text-[10px] font-bold ${clip.muted ? 'bg-red-500/30 text-red-300' : 'bg-panel2 text-mute hover:text-ink'}`}
          >
            Mute
          </button>
          <button
            type="button"
            title="Сбросить все неразрушающие настройки клипа"
            onClick={() => updateClip(clip.id, {
              gain: 1, pan: 0, playbackRate: 1, pitchSemitones: 0, preservePitch: true,
              formantPreserve: false, fadeInBeats: 0, fadeOutBeats: 0,
              reverse: false, mono: false, phaseInvert: false, muted: false,
            })}
            className="rounded-lg bg-panel2 px-2 py-1 text-[10px] font-bold text-mute hover:text-ink"
          >
            Сброс
          </button>
        </div>
      </div>

      <div className="flex flex-col justify-center gap-1.5 rounded-xl bg-bg p-3">
        <button
          type="button"
          onClick={() => trimSilenceOnClip(clip.id)}
          className="flex items-center justify-center gap-2 rounded-lg bg-panel2 py-1.5 text-xs font-semibold text-ink hover:bg-line"
        >
          <Wand2 size={13} className="text-track-sfx" />
          <span>Убрать паузы</span>
        </button>
        <button
          type="button"
          onClick={() => void sliceClipBySyllablesOnTimeline(clip.id)}
          className="flex items-center justify-center gap-2 rounded-lg bg-panel2 py-1.5 text-xs font-semibold text-ink hover:bg-line"
        >
          <Scissors size={13} className="text-track-melody" />
          <span>Нарезать по слогам</span>
        </button>
        <button
          type="button"
          onClick={() => setDrawerTab('enjoykin')}
          className="flex items-center justify-center gap-2 rounded-lg bg-track-vocal/20 py-1.5 text-xs font-semibold text-track-vocal hover:bg-track-vocal/30"
        >
          <Mic size={13} />
          <span>Спеть фразу →</span>
        </button>
        {asset?.instrument && (
          <button
            type="button"
            className="flex items-center justify-center gap-1.5 rounded-lg bg-accent/25 px-2 py-1.5 text-xs font-semibold hover:bg-accent/45"
            onClick={() => setDrawerTab('instrument')}
          >
            <Piano size={13} /> Открыть в синтезаторе →
          </button>
        )}
        {asset?.beatPattern && (
          <button
            type="button"
            className="flex items-center justify-center gap-1.5 rounded-lg bg-track-beat/25 px-2 py-1.5 text-xs font-semibold text-track-beat hover:bg-track-beat/35"
            onClick={() => setDrawerTab('beat')}
          >
            <Drum size={13} /> Открыть в бит-машине →
          </button>
        )}
        <button
          type="button"
          onClick={() =>
            updateClip(clip.id, {
              gain: 1, playbackRate: 1, pitchSemitones: 0, preservePitch: true, fadeInBeats: 0, fadeOutBeats: 0,
            })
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
