import type { SyllablePitchPlan } from '@audio/dsp/EnjoykinPitchEngine';
import { scaleDegreeToMidi } from '@audio/dsp/MusicTheory';
import {
  buildSyllablePlanAsync,
  renderSyllablePlanAsync,
  stretchAudioBufferAsync,
} from '@audio/dsp/pitchWorkerClient';
import type { AudioClip, MusicalScale } from '@shared/types/project';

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
  const sampleRate = 12000;
  const ctx = new OfflineAudioContext(1, Math.ceil(buffer.duration * sampleRate), sampleRate);
  const input = ctx.createBufferSource();
  input.buffer = buffer;
  input.connect(ctx.destination);
  input.start();
  return buildSyllablePlanAsync(await ctx.startRendering(), scale);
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

export function singPhrase(
  buffer: AudioBuffer,
  plan: SyllablePitchPlan[],
  strength: number,
  rhythmicBpm?: number,
  stepBeats = 0.5,
): Promise<AudioBuffer> {
  return renderSyllablePlanAsync(buffer, plan, strength, rhythmicBpm, stepBeats);
}

export function sliceAudioRange(buffer: AudioBuffer, startSeconds: number, endSeconds: number): AudioBuffer {
  const s0 = Math.max(0, Math.floor(startSeconds * buffer.sampleRate));
  const s1 = Math.min(buffer.length, Math.ceil(endSeconds * buffer.sampleRate));
  const length = Math.max(1, s1 - s0);
  const out = new AudioBuffer({ length, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    out.copyToChannel(buffer.getChannelData(c).subarray(s0, s0 + length), c);
  }
  return out;
}

export function stretchClipAudio(buffer: AudioBuffer, playbackRate: number, pitchSemitones: number): Promise<AudioBuffer> {
  if (buffer.duration / playbackRate > 180) throw new Error('Результат должен быть не длиннее трёх минут.');
  return stretchAudioBufferAsync(buffer, playbackRate, pitchSemitones, true);
}
