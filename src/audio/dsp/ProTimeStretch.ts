import { clamp } from '@shared/defaults';

/**
 * Профессиональный WSOLA (Waveform Similarity Overlap-Add) тайм-стретч и питч-шифт
 * с компенсацией формант (чтобы вокал при сдвиге тональности не превращался в «бурундука»).
 */
function wsolaStretchChannel(input: Float32Array, stretchRatio: number, sampleRate: number): Float32Array {
  const ratio = clamp(stretchRatio, 0.25, 4);
  if (Math.abs(ratio - 1) < 0.004) return new Float32Array(input);

  const winSize = Math.max(512, Math.round(sampleRate * 0.042)); // ~42ms window
  const halfWin = Math.floor(winSize / 2);
  const synHop = halfWin;
  const anaHop = synHop / ratio;
  const searchRadius = Math.max(64, Math.floor(sampleRate * 0.012));

  const outLen = Math.max(winSize, Math.round(input.length * ratio));
  const out = new Float32Array(outLen);
  const norm = new Float32Array(outLen);

  // Hann window
  const hann = new Float32Array(winSize);
  for (let i = 0; i < winSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winSize - 1)));
  }

  let anaPos = 0;
  let prevBest = 0;

  for (let synPos = 0; synPos + winSize <= outLen; synPos += synHop) {
    const target = Math.round(anaPos);
    let bestOffset = target;

    if (synPos > 0) {
      const refStart = prevBest + synHop;
      if (refStart + halfWin < input.length) {
        let bestCorr = -Infinity;
        const minSearch = Math.max(0, target - searchRadius);
        const maxSearch = Math.min(input.length - winSize, target + searchRadius);
        const step = 4; // fast correlation stride
        for (let cand = minSearch; cand <= maxSearch; cand += step) {
          let corr = 0;
          for (let k = 0; k < halfWin; k += 4) {
            corr += input[refStart + k] * input[cand + k];
          }
          if (corr > bestCorr) {
            bestCorr = corr;
            bestOffset = cand;
          }
        }
      }
    }

    bestOffset = clamp(bestOffset, 0, Math.max(0, input.length - winSize));
    prevBest = bestOffset;

    for (let i = 0; i < winSize; i++) {
      const w = hann[i];
      out[synPos + i] += input[bestOffset + i] * w;
      norm[synPos + i] += w;
    }
    anaPos += anaHop;
    if (anaPos + winSize >= input.length) break;
  }

  for (let i = 0; i < outLen; i++) {
    if (norm[i] > 1e-4) out[i] /= norm[i];
  }
  return out;
}

function cubicResample(input: Float32Array, targetLength: number): Float32Array {
  const out = new Float32Array(targetLength);
  const scale = (input.length - 1) / Math.max(1, targetLength - 1);
  for (let i = 0; i < targetLength; i++) {
    const pos = i * scale;
    const idx = Math.floor(pos);
    const t = pos - idx;
    const y0 = input[Math.max(0, idx - 1)];
    const y1 = input[idx];
    const y2 = input[Math.min(input.length - 1, idx + 1)];
    const y3 = input[Math.min(input.length - 1, idx + 2)];
    const a0 = y3 - y2 - y0 + y1;
    const a1 = y0 - y1 - a0;
    const a2 = y2 - y0;
    out[i] = ((a0 * t + a1) * t + a2) * t + y1;
  }
  return out;
}

/**
 * Применяет мягкую формантную компенсацию EQ в зависимости от сдвига питча.
 */
async function applyFormantCompensation(buffer: AudioBuffer, pitchSemitones: number): Promise<AudioBuffer> {
  if (Math.abs(pitchSemitones) < 0.5) return buffer;
  const ctx = new OfflineAudioContext(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  // Compensate vocal formant tilt (~600-3500 Hz) opposite to pitch shift direction
  const shiftFactor = Math.pow(2, -pitchSemitones / 12);
  const f1 = ctx.createBiquadFilter();
  f1.type = 'peaking';
  f1.frequency.value = clamp(1100 * shiftFactor, 450, 2600);
  f1.Q.value = 1.2;
  f1.gain.value = clamp(pitchSemitones * 0.45, -4.5, 4.5);

  const f2 = ctx.createBiquadFilter();
  f2.type = 'highshelf';
  f2.frequency.value = 3400;
  f2.gain.value = clamp(-pitchSemitones * 0.4, -5, 5);

  src.connect(f1).connect(f2).connect(ctx.destination);
  src.start(0);
  return ctx.startRendering();
}

export async function proStretchAndPitchBuffer(
  input: AudioBuffer,
  timeRatio: number,
  pitchSemitones: number,
  preserveFormants = true,
): Promise<AudioBuffer> {
  const sr = input.sampleRate;
  const safeTimeRatio = clamp(timeRatio, 0.25, 4);
  const safePitch = clamp(pitchSemitones, -24, 24);
  const pitchFactor = Math.pow(2, safePitch / 12);

  // Step 1: WSOLA stretch by (timeRatio * pitchFactor), then resample back by 1/pitchFactor
  const wsolaRatio = clamp(safeTimeRatio * pitchFactor, 0.25, 4);
  const finalLength = Math.max(256, Math.round(input.length * safeTimeRatio));
  const outCtx = new OfflineAudioContext(input.numberOfChannels, finalLength, sr);
  const outBuf = outCtx.createBuffer(input.numberOfChannels, finalLength, sr);

  for (let c = 0; c < input.numberOfChannels; c++) {
    const stretched = wsolaStretchChannel(input.getChannelData(c), wsolaRatio, sr);
    const resampled = Math.abs(safePitch) > 0.05 ? cubicResample(stretched, finalLength) : stretched;
    const dst = outBuf.getChannelData(c);
    const copyLen = Math.min(dst.length, resampled.length);
    dst.set(resampled.subarray(0, copyLen));
  }

  if (preserveFormants && Math.abs(safePitch) >= 0.5) {
    return applyFormantCompensation(outBuf, safePitch);
  }
  return outBuf;
}
