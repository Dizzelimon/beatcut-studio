import { detectPitchYin } from './dsp/EnjoykinPitchEngine';
import { freqToMidi } from './dsp/MusicTheory';

export function detectSampleRoot(buffer: AudioBuffer): number | null {
  const stride = Math.max(1, Math.round(buffer.sampleRate / 11025));
  const rate = buffer.sampleRate / stride;
  const hop = Math.round(buffer.sampleRate / 200);
  const limit = Math.min(buffer.length, buffer.sampleRate * 15);
  let onset = limit;
  let samples = buffer.getChannelData(0);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let offset = 0; offset < onset; offset += hop) {
      const end = Math.min(limit, offset + stride * 8);
      if (data.subarray(offset, end).some((sample) => Math.abs(sample) >= .018)) {
        samples = data;
        onset = offset;
        break;
      }
    }
  }
  if (onset === limit) return null;

  const frame = new Float32Array(2048);
  const candidates: number[] = [];
  for (const delay of [.012, .045, .09, .16, .25, .4]) {
    const start = onset + Math.round(delay * buffer.sampleRate);
    const length = Math.min(frame.length, Math.floor((samples.length - start) / stride));
    if (length < rate * .032) continue;
    for (let i = 0; i < length; i++) {
      let sum = 0;
      for (let j = 0; j < stride; j++) sum += samples[start + i * stride + j];
      frame[i] = sum / stride;
    }
    const { hz, confidence } = detectPitchYin(frame.subarray(0, length), rate, Math.max(28, 2.2 * rate / length), 1550);
    if (hz && confidence >= .84) candidates.push(freqToMidi(hz));
  }
  const best = candidates.map((pitch) => candidates.filter((other) => Math.abs(pitch - other) < .45))
    .sort((a, b) => b.length - a.length)[0];
  if (!best || best.length < Math.max(2, Math.ceil(candidates.length * .55))) return null;
  return Math.round(best.reduce((sum, midi) => sum + midi, 0) / best.length * 100) / 100;
}
