import { useEffect, useMemo, useState } from 'react';
import { Check, Mic, Play, Scissors, Sliders, Sparkles, Wand2 } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import type { SyllablePitchPlan } from '@audio/dsp/EnjoykinPitchEngine';
import {
  DEFAULT_VOCAL_SETTINGS,
  VOCAL_STUDIO_PRESETS,
  renderVocalStudioBuffer,
  type VocalStudioSettings,
} from '@audio/dsp/VocalStudioEngine';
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
import { registerGeneratedBuffer } from '../../services/mediaService';
import {
  applyEnjoykinPlanToClip,
  extractClipAudioBuffer,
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

  const [mode, setMode] = useState<'studio' | 'autotune'>('studio');
  const [presetId, setPresetId] = useState<string>('studio');
  const [settings, setSettings] = useState<VocalStudioSettings>(DEFAULT_VOCAL_SETTINGS);
  const [studioBusy, setStudioBusy] = useState(false);

  const [plan, setPlan] = useState<SyllablePitchPlan[]>([]);
  const [strength, setStrength] = useState(0.75);
  const [melodyId, setMelodyId] = useState(ENJOYKIN_MELODY_PRESETS[0].id);
  const [rhythmicQuantize, setRhythmicQuantize] = useState(false);
  const [stepBeats, setStepBeats] = useState(0.5);
  const [analyzing, setAnalyzing] = useState(false);
  const [recording, setRecording] = useState(false);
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
        <div className="text-sm font-semibold text-ink">Вокал Студия — обработка голоса, FX и автотюн</div>
        <div className="max-w-md text-xs text-mute">
          Выбери голосовой клип на таймлайне, запиши голос с микрофона или загрузи файл — применяй студийные пресеты (Рэп, Фонк, Радио, Робот, Космос) или мягкий автотюн в тональность.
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

  const renderStudioClip = async (): Promise<AudioBuffer | null> => {
    const raw = AudioEngine.instance.getBuffer(clip.assetId);
    if (!raw) {
      toast.error('Буфер клипа не найден.');
      return null;
    }
    const sliced = extractClipAudioBuffer(raw, clip, project.bpm);
    return renderVocalStudioBuffer(sliced, settings);
  };

  const previewStudio = async (): Promise<void> => {
    setStudioBusy(true);
    try {
      const processed = await renderStudioClip();
      if (processed) await listen(processed);
    } catch {
      toast.error('Не удалось обработать вокал.');
    } finally {
      setStudioBusy(false);
    }
  };

  const applyStudioToClip = async (): Promise<void> => {
    setStudioBusy(true);
    try {
      const processed = await renderStudioClip();
      if (!processed) return;
      const store = useProjectStore.getState();
      const presetName = VOCAL_STUDIO_PRESETS.find((p) => p.id === presetId)?.name ?? 'Вокал FX';
      store.batchEdits(() => {
        const generated = registerGeneratedBuffer(`${clip.name} · ${presetName}`, processed);
        const tailBeats = (processed.duration * project.bpm) / 60;
        store.replaceClipAsset(clip.id, generated.id, generated.name);
        store.updateClip(clip.id, {
          offsetSeconds: 0,
          durationBeats: clip.loop ? clip.durationBeats : Math.max(clip.durationBeats, tailBeats),
        });
      });
      toast.success(`Обработка «${presetName}» применена к клипу!`);
    } catch {
      toast.error('Не удалось применить обработку к клипу.');
    } finally {
      setStudioBusy(false);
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
      toast.success(`Найдено слогов: ${built.length}.`);
    } catch {
      toast.error('Не удалось проанализировать слоги.');
    } finally {
      setAnalyzing(false);
    }
  };

  const applyMelodyPreset = (id: string): void => {
    setMelodyId(id);
    const preset = ENJOYKIN_MELODY_PRESETS.find((p) => p.id === id);
    if (!preset || plan.length === 0) return;
    setPlan((prev) =>
      prev.map((item, idx) => ({
        ...item,
        targetMidi: scaleDegreeToMidi(project.musicalScale, preset.degrees[idx % preset.degrees.length], 4),
      })),
    );
  };

  const previewCustomPlan = async (): Promise<void> => {
    const buffer = AudioEngine.instance.getBuffer(clip.assetId);
    if (!buffer || plan.length === 0) return;
    setQuickBusy(true);
    try {
      const sliced = extractClipAudioBuffer(buffer, clip, project.bpm);
      const rendered = await renderSyllablePlanAsync(sliced, plan, strength, project.bpm, rhythmicQuantize ? stepBeats : undefined);
      await listen(rendered);
    } catch {
      toast.error('Не удалось прослушать автотюн.');
    } finally {
      setQuickBusy(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-y-auto pr-1 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div className="flex items-center gap-2">
          <Mic size={15} className="text-track-vocal" />
          <span className="font-bold text-ink">Вокал Студия · {clip.name}</span>
          <div className="ml-2 flex rounded-lg bg-bg p-0.5">
            <button
              type="button"
              onClick={() => setMode('studio')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${mode === 'studio' ? 'bg-track-vocal text-white' : 'text-mute hover:text-ink'}`}
            >
              <Sliders size={11} className="mr-1 inline" /> Обработка и FX
            </button>
            <button
              type="button"
              onClick={() => setMode('autotune')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${mode === 'autotune' ? 'bg-accent text-white' : 'text-mute hover:text-ink'}`}
            >
              <Sparkles size={11} className="mr-1 inline" /> Мягкий Автотюн
            </button>
          </div>
        </div>
        {importActions}
      </div>

      {mode === 'studio' ? (
        <div className="grid gap-3 md:grid-cols-[1fr_1.2fr]">
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-mute">Готовые голосовые пресеты (1 клик)</div>
            <div className="grid grid-cols-2 gap-1.5">
              {VOCAL_STUDIO_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setPresetId(preset.id);
                    setSettings({ ...preset.settings });
                  }}
                  className={`rounded-xl border p-2 text-left transition-colors ${
                    presetId === preset.id
                      ? 'border-track-vocal bg-track-vocal/15 text-ink'
                      : 'border-line bg-bg text-ink hover:bg-panel2'
                  }`}
                >
                  <div className="font-bold">{preset.name}</div>
                  <div className="mt-0.5 text-[10px] text-mute">{preset.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col justify-between gap-2 rounded-xl border border-line bg-bg p-3">
            <div className="grid grid-cols-2 gap-x-3 gap-y-2">
              <label className="grid gap-0.5">
                <span className="flex justify-between text-[11px] text-mute">
                  <span>Тон (Питч)</span>
                  <strong className="font-mono text-ink">{settings.pitchSemitones > 0 ? `+${settings.pitchSemitones}` : settings.pitchSemitones} п/т</strong>
                </span>
                <input type="range" className="bc-range" min={-12} max={12} step={1} value={settings.pitchSemitones}
                  onChange={(e) => setSettings({ ...settings, pitchSemitones: Number(e.target.value) })} />
              </label>
              <label className="grid gap-0.5">
                <span className="flex justify-between text-[11px] text-mute">
                  <span>Яркость (EQ)</span>
                  <strong className="font-mono text-ink">{settings.toneDb > 0 ? `+${settings.toneDb}` : settings.toneDb} дБ</strong>
                </span>
                <input type="range" className="bc-range" min={-6} max={6} step={0.5} value={settings.toneDb}
                  onChange={(e) => setSettings({ ...settings, toneDb: Number(e.target.value) })} />
              </label>
              <label className="grid gap-0.5">
                <span className="flex justify-between text-[11px] text-mute">
                  <span>Компрессор</span>
                  <strong className="font-mono text-ink">{Math.round(settings.compression * 100)}%</strong>
                </span>
                <input type="range" className="bc-range" min={0} max={1} step={0.05} value={settings.compression}
                  onChange={(e) => setSettings({ ...settings, compression: Number(e.target.value) })} />
              </label>
              <label className="grid gap-0.5">
                <span className="flex justify-between text-[11px] text-mute">
                  <span>Сатурация</span>
                  <strong className="font-mono text-ink">{Math.round(settings.drive * 100)}%</strong>
                </span>
                <input type="range" className="bc-range" min={0} max={1} step={0.05} value={settings.drive}
                  onChange={(e) => setSettings({ ...settings, drive: Number(e.target.value) })} />
              </label>
              <label className="grid gap-0.5">
                <span className="flex justify-between text-[11px] text-mute">
                  <span>Реверберация</span>
                  <strong className="font-mono text-ink">{Math.round(settings.reverb * 100)}%</strong>
                </span>
                <input type="range" className="bc-range" min={0} max={1} step={0.05} value={settings.reverb}
                  onChange={(e) => setSettings({ ...settings, reverb: Number(e.target.value) })} />
              </label>
              <label className="grid gap-0.5">
                <span className="flex justify-between text-[11px] text-mute">
                  <span>Дилей (Эхо)</span>
                  <strong className="font-mono text-ink">{Math.round(settings.delay * 100)}%</strong>
                </span>
                <input type="range" className="bc-range" min={0} max={1} step={0.05} value={settings.delay}
                  onChange={(e) => setSettings({ ...settings, delay: Number(e.target.value) })} />
              </label>
              <label className="grid gap-0.5">
                <span className="flex justify-between text-[11px] text-mute">
                  <span>Хорус</span>
                  <strong className="font-mono text-ink">{Math.round(settings.chorus * 100)}%</strong>
                </span>
                <input type="range" className="bc-range" min={0} max={1} step={0.05} value={settings.chorus}
                  onChange={(e) => setSettings({ ...settings, chorus: Number(e.target.value) })} />
              </label>
              <div className="flex items-center gap-3 pt-2">
                <label className="flex items-center gap-1.5 text-[11px]">
                  <input type="checkbox" className="accent-accent" checked={settings.radio}
                    onChange={(e) => setSettings({ ...settings, radio: e.target.checked })} />
                  <span>Радио / Мегафон</span>
                </label>
                <label className="flex items-center gap-1.5 text-[11px]">
                  <input type="checkbox" className="accent-accent" checked={settings.robot}
                    onChange={(e) => setSettings({ ...settings, robot: e.target.checked })} />
                  <span>Робот</span>
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2.5">
              <button
                type="button"
                disabled={studioBusy}
                onClick={() => void previewStudio()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-panel2 px-3 py-2 text-xs font-semibold hover:bg-line disabled:opacity-50"
              >
                <Play size={13} /> {studioBusy ? 'Обработка…' : 'Прослушать'}
              </button>
              <button
                type="button"
                disabled={studioBusy}
                onClick={() => void applyStudioToClip()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-track-vocal px-3.5 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
              >
                <Check size={13} /> Применить к клипу
              </button>
              <button
                type="button"
                onClick={() => void sliceClipBySyllablesOnTimeline(clip.id)}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-panel2 px-2.5 py-2 text-xs font-semibold text-mute hover:bg-line hover:text-ink"
              >
                <Scissors size={12} /> Нарезать по слогам
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-2 rounded-xl border border-line bg-bg p-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5">
              <span className="text-mute">Мелодия ({project.musicalScale.label}):</span>
              <select
                value={melodyId}
                onChange={(e) => applyMelodyPreset(e.target.value)}
                className="rounded-lg border border-line bg-panel2 px-2 py-1 text-xs text-ink"
              >
                {ENJOYKIN_MELODY_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              <span className="text-mute">Сила:</span>
              <input type="range" className="bc-range w-24" min={0.2} max={1} step={0.05} value={strength}
                onChange={(e) => setStrength(Number(e.target.value))} />
              <span className="font-mono">{Math.round(strength * 100)}%</span>
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" className="accent-accent" checked={rhythmicQuantize}
                onChange={(e) => setRhythmicQuantize(e.target.checked)} />
              <span>Выровнять в ритм</span>
            </label>
            {rhythmicQuantize && (
              <select value={stepBeats} onChange={(e) => setStepBeats(Number(e.target.value))}
                className="rounded-lg border border-line bg-panel2 px-2 py-1 text-xs text-ink">
                <option value={0.25}>1/16</option>
                <option value={0.5}>1/8</option>
                <option value={1}>1/4</option>
              </select>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={quickBusy || enjoykinBusy} onClick={() => void sing()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">
              <Wand2 size={13} /> {quickBusy ? 'Считаю…' : 'Прослушать автотюн'}
            </button>
            {activePreview && (
              <button type="button" onClick={() => { applySingingPreview(activePreview); setPreview(null); }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-track-vocal px-3 py-1.5 text-xs font-bold text-white">
                <Check size={13} /> Применить к клипу
              </button>
            )}
            <button type="button" disabled={analyzing} onClick={() => void analyzeSyllables()}
              className="rounded-lg bg-panel2 px-3 py-1.5 text-xs font-semibold hover:bg-line">
              {analyzing ? 'Анализ…' : 'Редактор слогов'}
            </button>
          </div>
          {plan.length > 0 && (
            <div className="space-y-2 border-t border-line pt-2">
              <div className="flex flex-wrap gap-1.5">
                {plan.map((item, idx) => (
                  <label key={idx} className="grid gap-0.5 rounded-lg bg-panel2 p-1.5 text-[10px]">
                    <span className="text-mute">Слог {idx + 1}</span>
                    <select
                      value={item.targetMidi}
                      onChange={(e) => {
                        const midi = Number(e.target.value);
                        setPlan((prev) => prev.map((it, i) => (i === idx ? { ...it, targetMidi: midi } : it)));
                      }}
                      className="rounded border border-line bg-bg px-1 py-0.5 text-xs text-ink"
                    >
                      {scaleNotes.map((n) => (
                        <option key={n.midi} value={n.midi}>{midiToNoteName(n.midi)}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <div className="flex gap-2">
                <button type="button" disabled={quickBusy} onClick={() => void previewCustomPlan()}
                  className="rounded-lg bg-panel2 px-2.5 py-1 text-xs font-semibold hover:bg-line">
                  Прослушать слоги
                </button>
                <button type="button" disabled={enjoykinBusy}
                  onClick={() => void applyEnjoykinPlanToClip(clip.id, plan, strength, 'Автотюн', rhythmicQuantize ? project.bpm : undefined, stepBeats)}
                  className="rounded-lg bg-accent px-2.5 py-1 text-xs font-bold text-white">
                  Применить слоги
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {recorder}
    </div>
  );
}
