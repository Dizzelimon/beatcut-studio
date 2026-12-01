import { clamp } from '@shared/defaults';

export type StemMode = 'instrumental' | 'vocal' | 'bass';

/**
 * Локальное разделение стерео-трека на дорожки (Вокал / Минус / Бас)
 * на базе Mid/Side фазового разделения + кроссовера (работает офлайн без внешних API).
 */
export async function isolateStemBuffer(input: AudioBuffer, mode: StemMode): Promise<AudioBuffer> {
  const sr = input.sampleRate;
  const len = input.length;
  const left = input.getChannelData(0);
  const right = input.numberOfChannels > 1 ? input.getChannelData(1) : left;

  if (mode === 'bass') {
    const ctx = new OfflineAudioContext(2, len, sr);
    const src = ctx.createBufferSource();
    src.buffer = input;
    const lp1 = ctx.createBiquadFilter();
    lp1.type = 'lowpass';
    lp1.frequency.value = 185;
    lp1.Q.value = 0.707;
    const lp2 = ctx.createBiquadFilter();
    lp2.type = 'lowpass';
    lp2.frequency.value = 185;
    lp2.Q.value = 0.707;
    const boost = ctx.createGain();
    boost.gain.value = 1.25;
    src.connect(lp1).connect(lp2).connect(boost).connect(ctx.destination);
    src.start(0);
    return ctx.startRendering();
  }

  if (mode === 'instrumental') {
    // Side (L - R) removes centered vocals, while Lowpass(<150Hz) preserves centered punchy kick & sub-bass
    const ctx = new OfflineAudioContext(2, len, sr);
    const sideBuf = ctx.createBuffer(2, len, sr);
    const sL = sideBuf.getChannelData(0);
    const sR = sideBuf.getChannelData(1);
    for (let i = 0; i < len; i++) {
      const side = (left[i] - right[i]) * 0.85;
      sL[i] = side;
      sR[i] = -side;
    }

    const sideSrc = ctx.createBufferSource();
    sideSrc.buffer = sideBuf;
    const sideHp = ctx.createBiquadFilter();
    sideHp.type = 'highpass';
    sideHp.frequency.value = 145;
    sideSrc.connect(sideHp).connect(ctx.destination);

    // Keep low-end bass from original centered mix
    const bassSrc = ctx.createBufferSource();
    bassSrc.buffer = input;
    const bassLp = ctx.createBiquadFilter();
    bassLp.type = 'lowpass';
    bassLp.frequency.value = 155;
    bassLp.Q.value = 0.707;
    const bassGain = ctx.createGain();
    bassGain.gain.value = 1.05;
    bassSrc.connect(bassLp).connect(bassGain).connect(ctx.destination);

    sideSrc.start(0);
    bassSrc.start(0);
    return ctx.startRendering();
  }

  // mode === 'vocal': isolate centered Mid vocal band (190 Hz .. 7.5 kHz) with side-energy suppression
  const ctx = new OfflineAudioContext(2, len, sr);
  const vBuf = ctx.createBuffer(2, len, sr);
  const vL = vBuf.getChannelData(0);
  const vR = vBuf.getChannelData(1);
  for (let i = 0; i < len; i++) {
    const mid = (left[i] + right[i]) * 0.5;
    const side = Math.abs(left[i] - right[i]) * 0.5;
    const midAbs = Math.abs(mid);
    // Soft center-dominance mask: attenuates wide instruments while keeping centered voice
    const mask = midAbs > 1e-5 ? clamp((midAbs - side * 0.72) / (midAbs + 1e-5), 0, 1) : 0;
    const sample = mid * (0.18 + 0.82 * mask) * 1.15;
    vL[i] = sample;
    vR[i] = sample;
  }

  const src = ctx.createBufferSource();
  src.buffer = vBuf;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 190;
  hp.Q.value = 0.8;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 7600;
  lp.Q.value = 0.7;
  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 2800;
  presence.Q.value = 1.1;
  presence.gain.value = 2.5;
  src.connect(hp).connect(lp).connect(presence).connect(ctx.destination);
  src.start(0);
  return ctx.startRendering();
}

/**
 * Находит сильные удары ритма (транзиенты/дропы) в аудио-буфере и возвращает их позиции в секундах.
 */
export function detectBeatCutPointsSeconds(
  buffer: AudioBuffer,
  minIntervalSec = 0.45,
  sensitivity = 1.45,
): number[] {
  const sr = buffer.sampleRate;
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
  const hop = Math.max(256, Math.round(sr / 80)); // 80 Hz resolution
  const frames = Math.floor(buffer.length / hop);
  if (frames < 16) return [];

  const flux = new Float32Array(frames);
  let prev = 0;
  for (let f = 0; f < frames; f++) {
    const base = f * hop;
    let sum = 0;
    for (let i = 0; i < hop; i++) {
      const s = (ch0[base + i] + ch1[base + i]) * 0.5;
      sum += s * s;
    }
    const rms = Math.sqrt(sum / hop);
    flux[f] = Math.max(0, rms - prev * 0.82);
    prev = rms;
  }

  // Adaptive local threshold (moving average over +/- 12 frames)
  const cuts: number[] = [];
  let lastCutSec = -minIntervalSec;
  const win = 12;

  for (let f = 2; f < frames - 2; f++) {
    let avg = 0;
    const from = Math.max(0, f - win);
    const to = Math.min(frames - 1, f + win);
    for (let j = from; j <= to; j++) avg += flux[j];
    avg /= (to - from + 1);

    const val = flux[f];
    if (
      val > Math.max(0.015, avg * sensitivity) &&
      val >= flux[f - 1] &&
      val >= flux[f + 1]
    ) {
      const sec = (f * hop) / sr;
      if (sec - lastCutSec >= minIntervalSec && sec < buffer.duration - 0.25) {
        cuts.push(sec);
        lastCutSec = sec;
      }
    }
  }
  return cuts;
}
