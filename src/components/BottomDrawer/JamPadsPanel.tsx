import { Circle, Headphones, Play, Radio, Sparkles, Square } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { renderProjectToBuffer, renderProjectToWav } from '@audio/WavExporter';
import { toast } from '@store/useUIStore';
import { transportStop } from '../../services/audioRuntime';
import { AudioSaveButtons } from '../common/AudioSaveButtons';
import { importFromDialog } from '../../services/mediaService';
import { saveAudioExport, selectJamRecording } from '../../services/projectService';
import { loadStarterPack } from '../../services/starterPackService';
import { useProjectStore } from '@store/useProjectStore';
import { useStage2Store } from '@store/useStage2Store';
import { useTransportStore } from '@store/useTransportStore';
import {
  stopAllJamPads,
  previewJamPad,
  setJamIsolation,
  soloJamPad,
  toggleJamPad,
  toggleJamRecording,
} from '../../services/stage2Service';

export function JamPadsPanel() {
  const project = useProjectStore((s) => s.project);
  const updateJamPad = useProjectStore((s) => s.updateJamPad);

  const padStates = useStage2Store((s) => s.padStates);
  const soloPadId = useStage2Store((s) => s.soloPadId);
  const jamRecording = useStage2Store((s) => s.jamRecording);
  const jamClipIds = useStage2Store((s) => s.jamClipIds);
  const jamOnly = useStage2Store((s) => s.jamOnly);
  const status = useTransportStore((s) => s.status);
  const positionBeat = useTransportStore((s) => s.positionBeat);

  const beatsPerBar = project.timeSignature[0] || 4;
  const barProgress = status === 'playing' ? (positionBeat % beatsPerBar) / beatsPerBar : 0;

  const savedJam = [...project.tracks].reverse().find((track) => track.type === 'jam' && track.clips.length);
  const recorded = selectJamRecording(project, jamClipIds.length ? jamClipIds : savedJam?.clips.map(({ id }) => id) ?? []);
  const jamRecordedCount = useStage2Store((s) => s.jamRecordedCount);

  return (
    <div className="flex h-full flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-mute">
          <span>Кликай плитки как в Incredibox — они вступают ровно в такт.</span>
          {status === 'playing' && (
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-panel2" title="Прогресс текущего такта">
              <div className="h-full bg-track-jam transition-[width] duration-75" style={{ width: `${Math.round(barProgress * 100)}%` }} />
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={jamRecording} aria-pressed={jamOnly} onClick={() => setJamIsolation(!jamOnly)}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50 ${jamOnly ? 'bg-track-jam text-[#121216]' : 'bg-panel2 hover:bg-line'}`}>
            <Headphones size={13} /> {jamOnly ? 'Играют только пэды' : 'Слушать только пэды'}
          </button>
          <button
            type="button"
            onClick={() => void loadStarterPack(true)}
            className="flex items-center gap-1.5 rounded-lg bg-accent/25 px-3 py-1.5 text-xs font-semibold text-ink hover:bg-accent/45"
          >
            <Sparkles size={13} className="text-accent" />
            Заполнить пэды лупами
          </button>
          <button
            type="button"
            onClick={() => void toggleJamRecording()}
            className={[
              'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
              jamRecording
                ? 'animate-pulse bg-red-500 text-white'
                : 'bg-accent text-white hover:opacity-90',
            ].join(' ')}
          >
            <Circle size={12} className="fill-current" />
            <span>
              {jamRecording
                ? `Стоп запись (блоков: ${jamRecordedCount})`
                : 'Записать джем на дорожку'}
            </span>
          </button>
          {recorded.tracks.length > 0 && !jamRecording && (
            <>
              <button
                type="button"
                onClick={async () => {
                  try {
                    transportStop(); stopAllJamPads();
                    await AudioEngine.instance.previewAudio(await renderProjectToBuffer(recorded, { tailSeconds: 0 }));
                  }
                  catch { toast.error('Не удалось прослушать запись джема.'); }
                }}
                className="flex items-center gap-1 rounded-lg bg-panel2 px-2 py-1.5 text-xs font-semibold hover:bg-line"
              >
                <Play size={13} /> Слушать запись
              </button>
              <AudioSaveButtons
                label="Скачать джем"
                onSave={(format) => void saveAudioExport(format, recorded.name, () => renderProjectToWav(recorded, { tailSeconds: 0 }))}
              />
            </>
          )}
          <button
            type="button"
            onClick={stopAllJamPads}
            className="flex items-center gap-1 rounded-lg bg-panel2 px-3 py-1.5 text-xs font-semibold text-ink hover:bg-line"
          >
            <Square size={12} />
            <span>Стоп все</span>
          </button>
        </div>
      </div>

      <div className="grid flex-1 grid-cols-2 gap-2.5 overflow-y-auto sm:grid-cols-4">
        {project.jamPads.map((pad) => {
          const state = padStates[pad.id] ?? 'idle';
          const isPlaying = state === 'playing';
          const isQueued = state === 'queued_on' || state === 'queued_off';
          const isSolo = soloPadId === pad.id;

          return (
            <div
              key={pad.id}
              style={{
                borderColor: isPlaying || isQueued ? pad.color : 'rgb(var(--bc-line))',
                backgroundColor: isPlaying ? `${pad.color}24` : 'rgb(var(--bc-bg))',
              }}
              className={[
                'relative flex flex-col justify-between overflow-hidden rounded-xl2 border-2 p-2.5 transition-all',
                isQueued ? 'animate-pulse' : '',
              ].join(' ')}
            >
              {isPlaying && status === 'playing' && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-1 transition-[width] duration-75"
                  style={{ width: `${Math.round(barProgress * 100)}%`, backgroundColor: pad.color }}
                />
              )}

              <button
                type="button"
                onClick={() => void toggleJamPad(pad.id)}
                className="flex flex-1 flex-col items-start justify-between text-left"
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span className="truncate text-sm font-bold text-ink">{pad.label}</span>
                  {pad.group && (
                    <span className="rounded bg-panel2 px-1.5 py-0.5 text-[10px] font-semibold text-mute">
                      {pad.group}
                    </span>
                  )}
                </div>

                <div className="my-1 text-xs font-semibold" style={{ color: isPlaying ? pad.color : 'rgb(var(--bc-mute))' }}>
                  {state === 'playing' && '● Играет · нажми для стопа'}
                  {state === 'queued_on' && '⏳ Включится в такт...'}
                  {state === 'queued_off' && '⏳ Выключится в такт...'}
                  {state === 'idle' && (pad.assetId ? 'Запустить луп' : 'Выбери звук ниже')}
                </div>
              </button>

              <div className="mt-1 flex items-center gap-1 border-t border-line/60 pt-1.5">
                <button
                  type="button"
                  aria-label={`Послушать пэд ${pad.label}`}
                  title="Разовое прослушивание"
                  disabled={!pad.assetId || jamRecording}
                  onClick={() => void previewJamPad(pad.id).catch(() => toast.error('Не удалось включить звук.'))}
                  className="rounded bg-panel2 p-1 hover:bg-line disabled:opacity-40"
                >
                  <Headphones size={12} />
                </button>
                <button
                  type="button"
                  title="Соло: зациклить только этот пэд"
                  disabled={!pad.assetId || jamRecording}
                  onClick={() => void soloJamPad(pad.id)}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold disabled:opacity-40 ${
                    isSolo ? 'bg-track-sfx text-[#121216]' : 'bg-panel2 text-mute hover:text-ink'
                  }`}
                >
                  <Radio size={11} className="inline" /> S
                </button>
                <select
                  value={pad.assetId ?? ''}
                  onChange={async (e) => {
                    const value = e.target.value;
                    if (value !== 'import') {
                      updateJamPad(pad.id, { assetId: value || null });
                      return;
                    }
                    const state = useProjectStore.getState();
                    const [asset] = await importFromDialog(false);
                    if (asset && useProjectStore.getState().session === state.session) {
                      updateJamPad(pad.id, { assetId: asset.id, label: asset.name });
                    }
                  }}
                  className="min-w-0 flex-1 rounded bg-panel2 px-1 py-1 text-[10px] text-ink outline-none"
                >
                  <option value="">— Звук —</option>
                  <option value="import">Свой файл…</option>
                  {project.assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <select
                  value={pad.loopBars}
                  onChange={(e) => updateJamPad(pad.id, { loopBars: Number(e.target.value) })}
                  title="Длина лупа в тактах"
                  className="w-10 rounded bg-panel2 px-1 py-1 text-[10px] text-mute outline-none"
                >
                  <option value={1}>1т</option>
                  <option value={2}>2т</option>
                  <option value={4}>4т</option>
                </select>
              </div>
              {pad.assetId && (
                <div className="mt-1 flex items-center gap-1.5">
                  <span className="text-[10px] text-mute">Громк.</span>
                  <input
                    type="range"
                    className="bc-range flex-1"
                    min={0}
                    max={1.3}
                    step={0.05}
                    value={pad.volume ?? 0.9}
                    onPointerDown={(e) => useProjectStore.getState().beginEditGesture(e.pointerId)}
                    onChange={(e) => updateJamPad(pad.id, { volume: Number(e.target.value) })}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
