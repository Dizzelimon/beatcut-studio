import { AudioEngine } from '@audio/AudioEngine';
import { ENJOYKIN_MELODY_PRESETS, scaleDegreeToMidi } from '@audio/dsp/MusicTheory';
import type { SyllablePitchPlan } from '@audio/dsp/EnjoykinPitchEngine';
import { buildSyllablePlanAsync, renderSyllablePlanAsync } from '@audio/dsp/pitchWorkerClient';
import type { AudioClip, MusicalScale } from '@shared/types/project';
import { MIN_CLIP_BEATS } from '@shared/defaults';
import { findClipInProject, useProjectStore } from '@store/useProjectStore';
import { toast } from '@store/useUIStore';
import { registerGeneratedBuffer } from './mediaService';
import { extractClipAudioBuffer } from './stage2Service';
import { stopAudioPreview } from './beatCatalogService';

export interface EnjoykinPreview {
  session: number;
  clip: AudioClip;
  scale: MusicalScale;
  voice: AudioBuffer;
  original: AudioBuffer;
  plan: SyllablePitchPlan[];
  rhythmicQuantize: boolean;
}

export async function prepareSingingPreview(
  clipId: string,
  strength: number,
  melodyId = ENJOYKIN_MELODY_PRESETS[0].id,
  rhythmicQuantize = false,
  stepBeats = 0.5,
): Promise<EnjoykinPreview | null> {
  const { project, session } = useProjectStore.getState();
  const clip = findClipInProject(project, clipId)?.clip;
  const source = clip && AudioEngine.instance.getBuffer(clip.assetId);
  if (!clip || !source) throw new Error('Звук клипа не загружен.');

  const original = extractClipAudioBuffer(source, clip, project.bpm);
  const detected = await buildSyllablePlanAsync(original, project.musicalScale);
  const preset = ENJOYKIN_MELODY_PRESETS.find((p) => p.id === melodyId) ?? ENJOYKIN_MELODY_PRESETS[0];
  const degrees = preset.degrees;

  const plan = detected.map((syllable, index) => {
    const degree = degrees[index % degrees.length];
    const note = scaleDegreeToMidi(project.musicalScale, degree, 3);
    const octave = Math.round((syllable.targetMidi - note) / 12);
    return { ...syllable, targetMidi: note + octave * 12 };
  });

  const voice = await renderSyllablePlanAsync(
    original,
    plan,
    strength,
    rhythmicQuantize ? project.bpm : undefined,
    stepBeats,
  );
  const candidate: EnjoykinPreview = {
    session,
    clip,
    scale: project.musicalScale,
    voice,
    original,
    plan,
    rhythmicQuantize,
  };
  return isSingingPreviewCurrent(candidate) ? candidate : null;
}

export function isSingingPreviewCurrent(preview: EnjoykinPreview): boolean {
  const { project, session } = useProjectStore.getState();
  return session === preview.session && project.musicalScale === preview.scale &&
    findClipInProject(project, preview.clip.id)?.clip === preview.clip;
}

export function applySingingPreview(preview: EnjoykinPreview): void {
  if (!isSingingPreviewCurrent(preview)) return;
  stopAudioPreview();
  const store = useProjectStore.getState();
  const { clip, voice, plan, rhythmicQuantize } = preview;
  const spb = 60 / store.project.bpm;
  store.batchEdits(() => {
    const name = `${clip.name.replace(/\s*\(Enjoykin\)$/, '')} (Enjoykin)`;
    const asset = registerGeneratedBuffer(name, voice);
    store.replaceClipAsset(clip.id, asset.id, asset.name);
    const durationBeats = Math.max(MIN_CLIP_BEATS, voice.duration / (spb * clip.playbackRate));
    store.updateClip(clip.id, {
      durationBeats: rhythmicQuantize ? durationBeats : Math.min(clip.durationBeats, durationBeats),
      enjoykinData: {
        autoTuneEnabled: true,
        pitchCurve: plan.map((part) => ({ beatOffset: part.startSeconds / (spb * clip.playbackRate), semitone: part.targetMidi })),
      },
    });
  });
  toast.success('Поющая версия добавлена на таймлайн.');
}
