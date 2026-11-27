import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Mic, Scissors, Sparkles, Wand2 } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { VoiceRecorder } from '../Start/VoiceRecorder';
import { importVoiceFile } from '../../services/voiceService';
import { applySingingPreview, isSingingPreviewCurrent, prepareSingingPreview, type EnjoykinPreview } from '../../services/enjoykinPreviewService';
import { stopAudioPreview } from '../../services/beatCatalogService';
import type { SyllablePitchPlan } from '@audio/dsp/EnjoykinPitchEngine';
import {
  ENJOYKIN_MELODY_PRESETS,
  getScaleNotesInRange,
  midiToNoteName,
  scaleDegreeToMidi,
} from '@audio/dsp/MusicTheory';
import { findClipInProject, useProjectStore } from '@store/useProjectStore';
import { useStage2Store } from '@store/useStage2Store';
import { toast, useUIStore } from '@store/useUIStore';
import {
  applyEnjoykinPlanToClip,
  getEnjoykinEngine,
  quickAutoTuneClip,
  sliceClipBySyllablesOnTimeline,
} from '../../services/stage2Service';

export function EnjoykinPanel() {
  const project = useProjectStore((s) => s.project);
  const selectedClipIds = useUIStore((s) => s.selectedClipIds);
  const enjoykinBusy = useStage2Store((s) => s.enjoykinBusy);

  const found =
    selectedClipIds.length === 1 ? findClipInProject(project, selectedClipIds[0]) : null;

  const [plan, setPlan] = useState<SyllablePitchPlan[]>([]);
  const [strength, setStrength] = useState(1.0);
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
          Выбери клип с фразой, запиши голос или добавь свой файл.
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
      const candidate = await prepareSingingPreview(clip.id, strength);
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
      const built = await getEnjoykinEngine().buildSyllablePlan(buffer, project.musicalScale);
      if (findClipInProject(useProjectStore.getState().project, clip.id)?.clip !== clip) return;
      setPlan(built);
      toast.success(`Найдено слогов: ${built.length}. Выбирай мелодию или крути ноты!`);
    } finally {
      setAnalyzing(false);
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
        <button type="button" disabled={quickBusy || enjoykinBusy} onClick={() => void sing()} className="inline-flex items-center gap-1.5 rounded-lg bg-track-vocal px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
          <Sparkles size={14} /> {quickBusy ? 'Готовлю мелодию…' : 'Спеть фразу'}
        </button>
        {activePreview && (
          <>
            <button type="button" onClick={() => void listen(activePreview.original)} className="rounded-lg bg-panel2 px-2 py-2 text-xs hover:bg-line">Послушать оригинал</button>
            <button type="button" onClick={() => void listen(activePreview.voice)} className="rounded-lg bg-panel2 px-2 py-2 text-xs hover:bg-line">Послушать результат</button>
            <button type="button" onClick={() => applySingingPreview(activePreview)} className="rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-white">Применить к клипу</button>
          </>
        )}
        <button type="button" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)} className="ml-auto rounded-lg bg-panel2 px-2 py-2 text-xs hover:bg-line">
          {advanced ? 'Скрыть настройки слогов' : 'Настроить слоги'}
        </button>
      </div>
      {!advanced && <p className="px-2 text-xs text-mute">Клип «{clip.name}». Услышишь мелодию, затем сможешь применить её к клипу.</p>}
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
            <span>Сила автотюна</span>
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
            onClick={() => void applyEnjoykinPlanToClip(clip.id, plan, strength)}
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
            <span className="text-[11px] text-mute">Готовые мелодии ({project.musicalScale.label}):</span>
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
                <div className="text-[10px] font-semibold text-mute">Слог {idx + 1}</div>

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
