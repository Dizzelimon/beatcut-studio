import type { SilenceTrimResult } from '@shared/types/audio';

export function measureSilence(
  buffer: AudioBuffer,
  fromSec: number,
  toSec: number,
  thresholdDb = -50,
  guardStartSec = 0.004,
  guardEndSec = 0.02,
): SilenceTrimResult {
  const sr = buffer.sampleRate;
  const len = buffer.length;
  const from = Math.min(len, Math.max(0, Math.floor(fromSec * sr)));
  const to = Math.min(len, Math.max(from, Math.ceil(toSec * sr)));
  const thr = Math.pow(10, thresholdDb / 20);

  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));

  const loud = (i: number): boolean => {
    for (const data of channels) {
      if (Math.abs(data[i]) >= thr) return true;
    }
    return false;
  };

  let first = -1;
  for (let i = from; i < to; i++) {
    if (loud(i)) {
      first = i;
      break;
    }
  }
  if (first < 0) return { startSeconds: 0, endSeconds: 0, isSilent: true };

  let last = first;
  for (let i = to - 1; i > first; i--) {
    if (loud(i)) {
      last = i;
      break;
    }
  }

  const startSeconds = Math.max(0, (first - from) / sr - guardStartSec);
  const endSeconds = Math.max(0, (to - 1 - last) / sr - guardEndSec);
  return { startSeconds, endSeconds, isSilent: false };
}
