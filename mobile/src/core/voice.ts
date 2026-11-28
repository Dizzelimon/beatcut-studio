import { EnjoykinPitchEngine, type SyllablePitchPlan } from '@audio/dsp/EnjoykinPitchEngine';
import { scaleDegreeToMidi } from '@audio/dsp/MusicTheory';
import type { AudioClip, MusicalScale } from '@shared/types/project';

const engine = new EnjoykinPitchEngine();

export function extractClipAudio(source: AudioBuffer, clip: AudioClip, bpm: number, limit = 30): AudioBuffer {
  const start = Math.floor(clip.offsetSeconds * source.sampleRate);
  const duration = clip.durationBeats * 60 / bpm * clip.playbackRate;
  if (Math.min(duration, source.duration - clip.offsetSeconds) > limit) {
    throw new Error(`Для этой операции нужна фраза не длиннее ${limit} сек. Разрежь клип на части.`);
  }
  const length = Math.min(source.length - start, Math.round(duration * source.sampleRate));
  if (length < source.sampleRate * 0.06) throw new Error('Фраза слишком короткая.');
  const result = new AudioBuffer({ length, numberOfChannels: source.numberOfChannels, sampleRate: source.sampleRate });
  for (let index = 0; index < source.numberOfChannels; index++) {
    result.copyToChannel(source.getChannelData(index).subarray(start, start + length), index);
  }
  return result;
}

export async function detectPhrase(buffer: AudioBuffer, scale: MusicalScale): Promise<SyllablePitchPlan[]> {
  // The analysis uses mono at a lower rate. Rendering retains the original stereo and sample rate.
  const sampleRate = 12000;
  const ctx = new OfflineAudioContext(1, Math.ceil(buffer.duration * sampleRate), sampleRate);
  const input = ctx.createBufferSource();
  input.buffer = buffer;
  input.connect(ctx.destination);
  input.start();
  return engine.buildSyllablePlan(await ctx.startRendering(), scale);
}

export function melodyFor(
  plan: SyllablePitchPlan[],
  scale: MusicalScale,
  degrees: readonly number[],
): SyllablePitchPlan[] {
  return plan.map((syllable, index) => {
    const note = scaleDegreeToMidi(scale, degrees[index % degrees.length], 3);
    return { ...syllable, targetMidi: note + Math.round((syllable.targetMidi - note) / 12) * 12 };
  });
}

export function singPhrase(buffer: AudioBuffer, plan: SyllablePitchPlan[], strength: number): Promise<AudioBuffer> {
  return engine.renderSyllablePlan(buffer, plan, strength);
}

export function stretchClipAudio(buffer: AudioBuffer, playbackRate: number, pitchSemitones: number): Promise<AudioBuffer> {
  if (buffer.duration / playbackRate > 180) throw new Error('Результат должен быть не длиннее трёх минут.');
  return engine.processBuffer({ buffer, playbackRate, pitchSemitones, preservePitch: true });
}
