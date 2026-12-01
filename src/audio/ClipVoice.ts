import { clamp } from '@shared/defaults';
import type { AudioClip } from '@shared/types/project';

export interface ClipVoiceParams {
  ctx: BaseAudioContext;
  destination: AudioNode;
  buffer: AudioBuffer;
  clip: AudioClip;
  bpm: number;
  when: number;
  elapsedBeats: number;
  limitBeats?: number;
  /** Если передан предварительно растянутый буфер (preservePitch), playbackRate в нём уже применён. */
  preStretched?: boolean;
}

export interface ClipVoice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  stopAt: number;
}

const reversedCache = new WeakMap<AudioBuffer, AudioBuffer>();

function getReversedBuffer(ctx: BaseAudioContext, buf: AudioBuffer): AudioBuffer {
  const cached = reversedCache.get(buf);
  if (cached && cached.sampleRate === buf.sampleRate) return cached;
  const rev = ctx.createBuffer(buf.numberOfChannels, buf.length, buf.sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const src = buf.getChannelData(c);
    const dst = rev.getChannelData(c);
    const last = src.length - 1;
    for (let i = 0; i < src.length; i++) dst[i] = src[last - i];
  }
  reversedCache.set(buf, rev);
  return rev;
}

const MIN_FADE_IN = 0.003;
const MIN_FADE_OUT = 0.006;

export function effectiveClipPlaybackRate(clip: AudioClip, preStretched = false): number {
  if (preStretched) return 1;
  const baseRate = clamp(clip.playbackRate || 1, 0.25, 4);
  const pitchSemitones = clamp(clip.pitchSemitones || 0, -24, 24);
  if (clip.preservePitch || Math.abs(pitchSemitones) < 0.01) {
    return baseRate;
  }
  return clamp(baseRate * Math.pow(2, pitchSemitones / 12), 0.25, 4);
}

export function startClipVoice(p: ClipVoiceParams): ClipVoice | null {
  const { ctx, destination, buffer, clip, bpm } = p;
  if (clip.muted || clip.video?.muted) return null;

  const spb = 60 / bpm;
  const userRate = clamp(clip.playbackRate || 1, 0.25, 4);
  const rate = effectiveClipPlaybackRate(clip, p.preStretched);

  let when = p.when;
  let elapsedBeats = p.elapsedBeats;

  const late = Math.max(0, ctx.currentTime - when);
  if (late > 0) {
    when += late;
    elapsedBeats += late / spb;
  }

  const clipDur = clip.durationBeats * spb;
  const elapsed = elapsedBeats * spb;
  const remain = Math.min(clipDur - elapsed, (p.limitBeats ?? Infinity) * spb - late);
  if (remain < 1 / ctx.sampleRate) return null;

  // Offset inside buffer scales by 1/userRate if preStretched already compressed/expanded timeline duration
  const offsetScale = p.preStretched ? 1 / userRate : 1;
  const offset = Math.max(0, clip.offsetSeconds * offsetScale);
  const unit = buffer.duration - offset;
  if (unit <= 0.001) return null;

  const consumed = elapsed * rate;
  let position: number;
  if (clip.loop) {
    position = offset + (consumed % unit);
  } else {
    position = offset + consumed;
    if (position >= buffer.duration) return null;
  }

  const source = ctx.createBufferSource();
  source.buffer = clip.reverse ? getReversedBuffer(ctx, buffer) : buffer;
  source.playbackRate.value = rate;
  if (clip.loop) {
    source.loop = true;
    source.loopStart = offset;
    source.loopEnd = buffer.duration;
  }

  let fadeIn = Math.max(MIN_FADE_IN, clip.fadeInBeats * spb);
  let fadeOut = Math.max(MIN_FADE_OUT, clip.fadeOutBeats * spb);
  if (fadeIn + fadeOut > clipDur) {
    const k = clipDur / (fadeIn + fadeOut);
    fadeIn *= k;
    fadeOut *= k;
  }
  const g = clamp(clip.gain, 0, 2) * (clip.phaseInvert ? -1 : 1);
  const voiceEnd = elapsed + remain;
  const earlyStop = voiceEnd < clipDur;
  const cutoffStart = voiceEnd - Math.min(MIN_FADE_OUT, remain);
  const envAt = (t: number): number => {
    const inK = fadeIn > 0 ? Math.min(1, t / fadeIn) : 1;
    const outK = fadeOut > 0 ? Math.min(1, (clipDur - t) / fadeOut) : 1;
    const cutoff = earlyStop ? (voiceEnd - t) / (voiceEnd - cutoffStart) : 1;
    return g * Math.max(0, Math.min(inK, outK, cutoff));
  };

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(envAt(elapsed), when);
  const points: number[] = [];
  if (elapsed < fadeIn && fadeIn < voiceEnd) points.push(fadeIn);
  const fadeOutStart = clipDur - fadeOut;
  if (fadeOutStart > elapsed && fadeOutStart < voiceEnd) points.push(fadeOutStart);
  if (earlyStop && cutoffStart > elapsed) points.push(cutoffStart);
  points.push(voiceEnd);
  points.sort((a, b) => a - b);
  let prev = -1;
  for (const t of points) {
    if (t - prev < 1e-6) continue;
    gain.gain.linearRampToValueAtTime(envAt(t), when + (t - elapsed));
    prev = t;
  }

  if (clip.mono) {
    gain.channelCount = 1;
    gain.channelCountMode = 'explicit';
  }
  source.connect(gain);
  if (clip.pan && Math.abs(clip.pan) > 0.01 && typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(clip.pan, -1, 1);
    gain.connect(panner);
    panner.connect(destination);
  } else {
    gain.connect(destination);
  }
  const stopAt = when + remain;
  source.start(when, position);
  source.stop(stopAt + 0.005);

  return { source, gain, stopAt };
}
