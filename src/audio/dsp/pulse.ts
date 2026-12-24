export function pulse(onsets: number[], fps: number, prior: number) {
  // Suppress steady spectral energy so the cycle follows transients, even in a dense mix.
  const baseline = onsets.reduce((sum, n) => sum + n, 0) / Math.max(onsets.length, 1);
  onsets = onsets.map((n) => Math.max(0, n - baseline));
  const limit = Math.min(onsets.length - 1, Math.ceil(4 * fps + 3)),
    corr = new Float64Array(limit + 1);
  const norm = onsets.reduce((s, n) => s + n * n, 0) || 1;
  for (let lag = 2; lag <= limit; lag++) {
    let sum = 0;
    for (let i = lag; i < onsets.length; i++) sum += onsets[i] * onsets[i - lag];
    corr[lag] = sum / norm;
  }
  const at = (t: number) => {
    const i = Math.round(t);
    return ((corr[i - 1] || 0) + 2 * (corr[i] || 0) + (corr[i + 1] || 0)) / 4;
  };
  let score = 0.035,
    result = 0;
  for (let bpm = 60; bpm <= 200; bpm++) {
    const t = (60 * fps) / bpm,
      value =
        (at(t) + 0.68 * at(t * 2) + 1.1 * at(t * 4) + 0.48 * at(t / 2) + 0.15 * at(t * 3)) *
        (1 - 0.115 * Math.abs(Math.log2(bpm / prior)));
    if (value > score) {
      score = value;
      result = bpm;
    }
  }
  return result;
}
