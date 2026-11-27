import { AudioEngine } from '@audio/AudioEngine';
import { ENJOYKIN_MELODY_PRESETS, scaleDegreeToMidi } from '@audio/dsp/MusicTheory';
import type { SyllablePitchPlan } from '@audio/dsp/EnjoykinPitchEngine';
import type { AudioClip, MusicalScale } from '@shared/types/project';
import { MIN_CLIP_BEATS } from '@shared/defaults';
import { findClipInProject, useProjectStore } from '@store/useProjectStore';
import { toast } from '@store/useUIStore';
import { registerGeneratedBuffer } from './mediaService';
import { getEnjoykinEngine } from './stage2Service';
import { stopAudioPreview } from './beatCatalogService';

export interface EnjoykinPreview {
  session: number;
  clip: AudioClip;
  scale: MusicalScale;
  voice: AudioBuffer;
  original: AudioBuffer;
  plan: SyllablePitchPlan[];
}

export async function prepareSingingPreview(clipId: string, strength: number): Promise<EnjoykinPreview | null> {
  const { project, session } = useProjectStore.getState();
  const clip = findClipInProject(project, clipId)?.clip;
  const source = clip && AudioEngine.instance.getBuffer(clip.assetId);
  if (!clip || !source) throw new Error('Звук клипа не загружен.');
  const start = Math.max(0, Math.floor(clip.offsetSeconds * source.sampleRate));
  const wanted = Math.round(clip.durationBeats * 60 / project.bpm * clip.playbackRate * source.sampleRate);
  const count = Math.min(source.length - start, wanted);
  if (count < source.sampleRate * 0.06) throw new Error('Фраза слишком короткая для обработки.');

  const original = new AudioBuffer({ sampleRate: source.sampleRate, length: count, numberOfChannels: source.numberOfChannels });
  for (let channel = 0; channel < original.numberOfChannels; channel++) {
    original.getChannelData(channel).set(source.getChannelData(channel).subarray(start, start + count));
  }

  const engine = getEnjoykinEngine();
  const detected = await engine.buildSyllablePlan(original, project.musicalScale);
  const degrees = ENJOYKIN_MELODY_PRESETS[0].degrees;
  const plan = detected.map((syllable, index) => {
    const degree = degrees[index % degrees.length];
    const note = scaleDegreeToMidi(project.musicalScale, degree, 3);
    const octave = Math.round((syllable.targetMidi - note) / 12);
    return { ...syllable, targetMidi: note + octave * 12 };
  });
  const voice = await engine.renderSyllablePlan(original, plan, strength);
  const candidate = { session, clip, scale: project.musicalScale, voice, original, plan };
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
  const { clip, voice, plan } = preview;
  const spb = 60 / store.project.bpm;
  store.batchEdits(() => {
    const name = `${clip.name.replace(/\s*\(Enjoykin\)$/, '')} (Enjoykin)`;
    const asset = registerGeneratedBuffer(name, voice);
    store.replaceClipAsset(clip.id, asset.id, asset.name);
    store.updateClip(clip.id, {
      durationBeats: Math.max(MIN_CLIP_BEATS, Math.min(clip.durationBeats, voice.duration / (spb * clip.playbackRate))),
      enjoykinData: {
        autoTuneEnabled: true,
        pitchCurve: plan.map((part) => ({ beatOffset: part.startSeconds / (spb * clip.playbackRate), semitone: part.targetMidi })),
      },
    });
  });
  toast.success('Поющая версия добавлена на таймлайн.');
}
