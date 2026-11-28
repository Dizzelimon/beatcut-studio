import { Circle, Headphones, Play, Sparkles, Square } from 'lucide-react';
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
import {
  stopAllJamPads,
  previewJamPad,
  setJamIsolation,
  toggleJamPad,
  toggleJamRecording,
} from '../../services/stage2Service';

export function JamPadsPanel() {
  const project = useProjectStore((s) => s.project);
  const updateJamPad = useProjectStore((s) => s.updateJamPad);

  const padStates = useStage2Store((s) => s.padStates);
  const jamRecording = useStage2Store((s) => s.jamRecording);
  const jamClipIds = useStage2Store((s) => s.jamClipIds);
  const jamOnly = useStage2Store((s) => s.jamOnly);
  const savedJam = [...project.tracks].reverse().find((track) => track.type === 'jam' && track.clips.length);
  const recorded = selectJamRecording(project, jamClipIds.length ? jamClipIds : savedJam?.clips.map(({ id }) => id) ?? []);
  const jamRecordedCount = useStage2Store((s) => s.jamRecordedCount);

  return (
    <div className="flex h-full flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-mute">
          Назначь звуки на плитки и кликай по ним — они включаются ровно в такт. Плитки с одной группой (например, «Бит») мягко сменяют друг друга.
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={jamRecording} aria-pressed={jamOnly} onClick={() => setJamIsolation(!jamOnly)}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50 ${jamOnly ? 'bg-track-jam text-bg' : 'bg-panel2 hover:bg-line'}`}>
            <Headphones size={13} /> {jamOnly ? 'Играют только пэды' : 'Слушать только пэды'}
          </button>
          <button
            type="button"
            onClick={() => void loadStarterPack(true)}
            className="flex items-center gap-1.5 rounded-lg bg-accent/25 px-3 py-1.5 text-xs font-semibold text-ink hover:bg-accent/45"
          >
            <Sparkles size={13} className="text-accent" />
            Заполнить пэды стартовыми лупами
          </button>
          <button
            type="button"
            onClick={() => void toggleJamRecording()}
            className={[
              'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
              jamRecording
                ? 'bg-red-500 text-white animate-pulse'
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
                <Play size={13} /> Слушать только запись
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
            <span>Остановить все</span>
          </button>
        </div>
      </div>

      <div className="grid flex-1 grid-cols-2 gap-2.5 overflow-y-auto sm:grid-cols-4">
        {project.jamPads.map((pad) => {
          const state = padStates[pad.id] ?? 'idle';
          const isPlaying = state === 'playing';
          const isQueued = state === 'queued_on' || state === 'queued_off';

          return (
            <div
              key={pad.id}
              style={{
                borderColor: isPlaying || isQueued ? pad.color : '#2E2E3A',
                backgroundColor: isPlaying ? `${pad.color}26` : '#121216',
              }}
              className={[
                'flex flex-col justify-between rounded-xl2 border-2 p-2.5 transition-all',
                isQueued ? 'animate-pulse' : '',
              ].join(' ')}
            >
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

                <div className="my-1 text-xs font-semibold" style={{ color: isPlaying ? pad.color : '#8B8B9C' }}>
                  {state === 'playing' && '● Играет · нажми, чтобы остановить'}
                  {state === 'queued_on' && '⏳ Включится в такт...'}
                  {state === 'queued_off' && '⏳ Выключится в такт...'}
                  {state === 'idle' && (pad.assetId ? 'Запустить луп' : 'Выбери звук ниже')}
                </div>
              </button>

              <div className="mt-1 flex items-center gap-1.5 border-t border-line/60 pt-1.5">
                <button type="button" aria-label={`Послушать пэд ${pad.label}`} title="Послушать звук пэда отдельно"
                  disabled={!pad.assetId || jamRecording} onClick={() => void previewJamPad(pad.id).catch(() => toast.error('Не удалось включить звук.'))}
                  className="rounded bg-panel2 p-1.5 hover:bg-line disabled:opacity-40"><Headphones size={13} /></button>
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
                  className="min-w-0 flex-1 rounded bg-panel2 px-1.5 py-1 text-[11px] text-ink outline-none"
                >
                  <option value="">— Выбрать звук —</option>
                  <option value="import">Выбрать свой файл…</option>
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
                  className="w-12 rounded bg-panel2 px-1 py-1 text-[11px] text-mute outline-none"
                >
                  <option value={1}>1т</option>
                  <option value={2}>2т</option>
                  <option value={4}>4т</option>
                </select>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
