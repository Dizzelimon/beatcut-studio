import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Mic, Play, Scissors, Sparkles, Wand2 } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import type { SyllablePitchPlan } from '@audio/dsp/EnjoykinPitchEngine';
import {
  ENJOYKIN_MELODY_PRESETS,
  getScaleNotesInRange,
  midiToNoteName,
  scaleDegreeToMidi,
} from '@audio/dsp/MusicTheory';
import { buildSyllablePlanAsync, renderSyllablePlanAsync } from '@audio/dsp/pitchWorkerClient';
import { findClipInProject, useProjectStore } from '@store/useProjectStore';
import { useStage2Store } from '@store/useStage2Store';
import { toast, useUIStore } from '@store/useUIStore';
import { stopAudioPreview } from '../../services/beatCatalogService';
import {
  applySingingPreview,
  isSingingPreviewCurrent,
  prepareSingingPreview,
  type EnjoykinPreview,
} from '../../services/enjoykinPreviewService';
import {
  applyEnjoykinPlanToClip,
  extractClipAudioBuffer,
  quickAutoTuneClip,
  sliceClipBySyllablesOnTimeline,
} from '../../services/stage2Service';
import { importVoiceFile } from '../../services/voiceService';
import { VoiceRecorder } from '../Start/VoiceRecorder';

export function EnjoykinPanel() {
  const project = useProjectStore((s) => s.project);
  const selectedClipIds = useUIStore((s) => s.selectedClipIds);
  const enjoykinBusy = useStage2Store((s) => s.enjoykinBusy);

  const found =
    selectedClipIds.length === 1 ? findClipInProject(project, selectedClipIds[0]) : null;

  const [plan, setPlan] = useState<SyllablePitchPlan[]>([]);
  const [strength, setStrength] = useState(1.0);
  const [melodyId, setMelodyId] = useState(ENJOYKIN_MELODY_PRESETS[0].id);
  const [rhythmicQuantize, setRhythmicQuantize] = useState(false);
  const [stepBeats, setStepBeats] = useState(0.5);
  const [analyzing, setAnalyzing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [quickBusy, setQuickBusy] = useState(false);
  const [preview, setPreview] = useState<EnjoykinPreview | null>(null);

  const activePreview = preview && found?.clip === preview.clip && isSingingPreviewCurrent(preview) ? preview : null;
  const recorder = recording ? <VoiceRecorder onClose={() => setRecording(false)} /> : null;
  const importActions = (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="rounded-lg bg-track-vocal px-3 py-2 text-xs font-bold text-white" onClick={() => setRecording(true)}>Записать голос</button>
      <button type="button" className="rounded-lg bg-panel2 px-3 py-2 text-xs font-semibold hover:bg-line" onClick={() => void importVoiceFile()}>Выбрать аудио или видео</button>
    </div>
  );

  const scaleNotes = useMemo(
    () => getScaleNotesInRange(project.musicalScale, 45, 72),
    [project.musicalScale],
  );

  useEffect(() => {
    setPlan([]);
    setPreview(null);
  }, [found?.clip.id, found?.clip.assetId, project.musicalScale]);
  useEffect(() => () => stopAudioPreview(), []);

  if (!found) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
        <Mic size={26} className="text-track-vocal" />
        <div className="text-sm font-semibold text-ink">Режим Enjoykin — заставь любую фразу петь</div>
        <div className="max-w-md text-xs text-mute">
          Выбери клип с фразой, запиши голос с микрофона или выбери файл — программа сама нарежет слоги и споёт их в тональность.
        </div>
        {importActions}
        {recorder}
      </div>
    );
  }

  const { clip } = found;

  const listen = async (take: AudioBuffer): Promise<void> => {
    try {
      await AudioEngine.instance.previewAudio(take, undefined, { offset: 0, duration: take.duration, rate: clip.playbackRate });
    } catch {
      toast.error('Не удалось прослушать фразу.');
    }
  };

  const sing = async (): Promise<void> => {
    setQuickBusy(true);
    try {
      const candidate = await prepareSingingPreview(clip.id, strength, melodyId, rhythmicQuantize, stepBeats);
      if (!candidate || useUIStore.getState().drawerTab !== 'enjoykin' || !useUIStore.getState().selectedClipIds.includes(clip.id)) return;
      setPreview(candidate);
      await listen(candidate.voice);
    } catch (error) {
      toast.error(error instanceof Error && error.message.endsWith('.') ? error.message : 'Не удалось обработать фразу.');
    } finally {
      setQuickBusy(false);
    }
  };

  const analyzeSyllables = async (): Promise<void> => {
    const buffer = AudioEngine.instance.getBuffer(clip.assetId);
    if (!buffer) {
      toast.error('Буфер клипа не найден.');
      return;
    }
    setAnalyzing(true);
    try {
      const sliced = extractClipAudioBuffer(buffer, clip, project.bpm);
      const built = await buildSyllablePlanAsync(sliced, project.musicalScale);
      if (findClipInProject(useProjectStore.getState().project, clip.id)?.clip !== clip) return;
      setPlan(built);
      toast.success(`Найдено слогов: ${built.length}. Выбирай мелодию или крути ноты!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Ошибка поиска слогов.');
    } finally {
      setAnalyzing(false);
    }
  };

  const previewSingleSyllable = async (item: SyllablePitchPlan): Promise<void> => {
    const buffer = AudioEngine.instance.getBuffer(clip.assetId);
    if (!buffer) return;
    try {
      const sliced = extractClipAudioBuffer(buffer, clip, project.bpm);
      const start = Math.max(0, Math.floor(item.startSeconds * sliced.sampleRate));
      const end = Math.min(sliced.length, Math.ceil(item.endSeconds * sliced.sampleRate));
      if (end - start < 64) return;
      const single = new AudioBuffer({ sampleRate: sliced.sampleRate, length: end - start, numberOfChannels: sliced.numberOfChannels });
      for (let c = 0; c < sliced.numberOfChannels; c++) {
        single.getChannelData(c).set(sliced.getChannelData(c).subarray(start, end));
      }
      const rendered = await renderSyllablePlanAsync(
        single,
        [{ startSeconds: 0, endSeconds: single.duration, detectedMidi: item.detectedMidi, targetMidi: item.targetMidi }],
        strength,
      );
      await AudioEngine.instance.previewAudio(rendered);
    } catch {
      /* ignore */
    }
  };

  const shiftSyllableInScale = (index: number, deltaSteps: number): void => {
    if (scaleNotes.length === 0) return;
    setPlan((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;
        let curIdx = scaleNotes.findIndex((n) => n.midi >= item.targetMidi);
        if (curIdx < 0) curIdx = scaleNotes.length - 1;
        const nextIdx = Math.max(0, Math.min(scaleNotes.length - 1, curIdx + deltaSteps));
        return { ...item, targetMidi: scaleNotes[nextIdx].midi };
      }),
    );
  };

  const applyMelodyPreset = (degrees: number[]): void => {
    if (plan.length === 0) {
      toast.info('Сначала нажми «1. Найти слоги».');
      return;
    }
    setPlan((prev) =>
      prev.map((item, i) => {
        const deg = degrees[i % degrees.length];
        return { ...item, targetMidi: scaleDegreeToMidi(project.musicalScale, deg, 3) };
      }),
    );
  };

  return (
    <div className="flex h-full flex-col gap-2.5 overflow-y-auto">
      {recorder}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-bg p-2.5">
        <select
          aria-label="Выбор мелодии"
          value={melodyId}
          onChange={(e) => setMelodyId(e.target.value)}
          className="rounded-lg border border-line bg-panel2 px-2 py-1.5 text-xs text-ink"
        >
          {ENJOYKIN_MELODY_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
        </select>

        <label className="flex items-center gap-1.5 text-xs text-mute" title="Расставить слоги точно в ритм трека (эффект YTPMV / Enjoykin)">
          <input
            type="checkbox"
            checked={rhythmicQuantize}
            onChange={(e) => setRhythmicQuantize(e.target.checked)}
            className="accent-track-vocal"
          />
          <span>В ритм</span>
        </label>
        {rhythmicQuantize && (
          <select
            aria-label="Шаг ритмизации"
            value={stepBeats}
            onChange={(e) => setStepBeats(Number(e.target.value))}
            className="rounded-lg border border-line bg-panel2 px-1.5 py-1 text-xs text-ink"
          >
            <option value={0.25}>¼ доли (быстро)</option>
            <option value={0.5}>½ доли (средне)</option>
            <option value={1}>1 доля (медленно)</option>
          </select>
        )}

        <button type="button" disabled={quickBusy || enjoykinBusy} onClick={() => void sing()} className="inline-flex items-center gap-1.5 rounded-lg bg-track-vocal px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
          <Sparkles size={14} /> {quickBusy ? 'Готовлю мелодию…' : 'Спеть фразу'}
        </button>

        {activePreview && (
          <>
            <button type="button" onClick={() => void listen(activePreview.original)} className="rounded-lg bg-panel2 px-2 py-2 text-xs hover:bg-line">Оригинал</button>
            <button type="button" onClick={() => void listen(activePreview.voice)} className="rounded-lg bg-panel2 px-2 py-2 text-xs hover:bg-line">Результат</button>
            <button type="button" onClick={() => applySingingPreview(activePreview)} className="rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-white">Применить к клипу</button>
          </>
        )}
        <button type="button" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)} className="ml-auto rounded-lg bg-panel2 px-2 py-2 text-xs hover:bg-line">
          {advanced ? 'Скрыть слоги' : 'Настроить слоги'}
        </button>
      </div>

      {!advanced && <p className="px-2 text-xs text-mute">Клип «{clip.name}». Выбери мелодию, при желании включи «В ритм» и нажми «Спеть фразу».</p>}
      {!advanced && importActions}

      {advanced && <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={analyzing || enjoykinBusy}
              onClick={() => void analyzeSyllables()}
              className="flex items-center gap-1.5 rounded-lg bg-track-vocal px-3 py-1.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
            >
              <Mic size={14} />
              <span>{analyzing ? 'Ищу слоги...' : '1. Найти слоги'}</span>
            </button>

            <button
              type="button"
              disabled={enjoykinBusy}
              onClick={() => void quickAutoTuneClip(clip.id, strength)}
              className="flex items-center gap-1.5 rounded-lg bg-panel2 px-3 py-1.5 text-xs font-semibold text-ink hover:bg-line disabled:opacity-50"
            >
              <Wand2 size={14} className="text-track-sfx" />
              <span>Автотюн в 1 клик</span>
            </button>

            <button
              type="button"
              disabled={enjoykinBusy}
              onClick={() => void sliceClipBySyllablesOnTimeline(clip.id)}
              className="flex items-center gap-1.5 rounded-lg bg-panel2 px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-line disabled:opacity-50"
            >
              <Scissors size={13} />
              <span>Нарезать на таймлайне</span>
            </button>
          </div>

          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-mute">
              <span>Сила</span>
              <input
                type="range"
                className="bc-range w-24"
                min={0.2}
                max={1}
                step={0.05}
                value={strength}
                onChange={(e) => setStrength(Number(e.target.value))}
              />
              <span className="w-9 font-mono text-ink">{Math.round(strength * 100)}%</span>
            </label>

            <button
              type="button"
              disabled={plan.length === 0 || enjoykinBusy}
              onClick={() => void applyEnjoykinPlanToClip(clip.id, plan, strength, 'Enjoykin', rhythmicQuantize, stepBeats)}
              className="flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-40"
            >
              <Sparkles size={14} />
              <span>{enjoykinBusy ? 'Обрабатываю...' : 'Применить ноты'}</span>
            </button>
          </div>
        </div>

        {plan.length > 0 ? (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-mute">Мелодии ({project.musicalScale.label}):</span>
              {ENJOYKIN_MELODY_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyMelodyPreset(preset.degrees)}
                  className="rounded-md bg-panel2 px-2 py-1 text-[11px] font-medium text-ink hover:bg-accent hover:text-white"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="flex flex-1 gap-2 overflow-x-auto pb-1">
              {plan.map((item, idx) => (
                <div
                  key={`${item.startSeconds}-${idx}`}
                  className="flex w-24 shrink-0 flex-col items-center justify-between rounded-xl border border-line bg-bg p-2"
                >
                  <div className="flex w-full items-center justify-between text-[10px] font-semibold text-mute">
                    <span>Слог {idx + 1}</span>
                    <button
                      type="button"
                      title="Прослушать этот слог"
                      onClick={() => void previewSingleSyllable(item)}
                      className="rounded p-0.5 text-ink hover:bg-panel2"
                    >
                      <Play size={10} />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => shiftSyllableInScale(idx, 1)}
                    title="Нота выше по гамме"
                    className="flex h-6 w-full items-center justify-center rounded bg-panel2 text-ink hover:bg-line"
                  >
                    <ChevronUp size={14} />
                  </button>

                  <div className="font-mono text-base font-bold text-track-vocal">
                    {midiToNoteName(item.targetMidi)}
                  </div>

                  <button
                    type="button"
                    onClick={() => shiftSyllableInScale(idx, -1)}
                    title="Нота ниже по гамме"
                    className="flex h-6 w-full items-center justify-center rounded bg-panel2 text-ink hover:bg-line"
                  >
                    <ChevronDown size={14} />
                  </button>

                  <div className="font-mono text-[10px] text-mute">
                    {(item.endSeconds - item.startSeconds).toFixed(2)}с
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-line bg-bg/50 px-4 text-center text-xs text-mute">
            Клип «{clip.name}» готов. Нажми <strong className="mx-1 text-ink">«1. Найти слоги»</strong>, чтобы разбить речь на ноты и задать мелодию, или <strong className="mx-1 text-ink">«Автотюн в 1 клик»</strong>.
          </div>
        )}
      </>}
    </div>
  );
}
