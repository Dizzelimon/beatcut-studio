export interface PeaksResult {
  peaks: number[];
  peaksPerSecond: number;
}

export function computePeaks(buffer: AudioBuffer, peaksPerSecond = 100): PeaksResult {
  const total = Math.max(1, Math.ceil(buffer.duration * peaksPerSecond));
  const peaks = new Array<number>(total).fill(0);
  const samplesPerPeak = buffer.sampleRate / peaksPerSecond;
  const stride = Math.max(1, Math.floor(samplesPerPeak / 64));

  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < total; i++) {
      const start = Math.floor(i * samplesPerPeak);
      const end = Math.min(data.length, Math.floor((i + 1) * samplesPerPeak));
      let max = peaks[i];
      for (let s = start; s < end; s += stride) {
        const v = Math.abs(data[s]);
        if (v > max) max = v;
      }
      peaks[i] = max;
    }
  }

  for (let i = 0; i < total; i++) {
    peaks[i] = Math.round(Math.min(1, peaks[i]) * 1000) / 1000;
  }
  return { peaks, peaksPerSecond };
}
