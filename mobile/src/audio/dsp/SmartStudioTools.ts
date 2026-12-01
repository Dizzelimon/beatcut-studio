import { clamp } from '@shared/defaults';

export type StemMode = 'instrumental' | 'vocal' | 'bass' | 'drums';

/**
 * 4-дорожечный спектральный Stem-разделитель (Вокал / Ударные / Бас / Минус):
 * сочетает многополосный кроссовер, Mid/Side-маску и разделение транзиентов (ударные vs гармоники).
 * Работает полностью локально и офлайн.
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
    lp1.frequency.value = 175;
    lp1.Q.value = 0.707;
    const lp2 = ctx.createBiquadFilter();
    lp2.type = 'lowpass';
    lp2.frequency.value = 175;
    lp2.Q.value = 0.707;
    const boost = ctx.createGain();
    boost.gain.value = 1.28;
    src.connect(lp1).connect(lp2).connect(boost).connect(ctx.destination);
    src.start(0);
    return ctx.startRendering();
  }

  if (mode === 'drums') {
    // Transient / Percussive separation using dual-envelope follower (fast attack vs slow harmonic sustain)
    const ctx = new OfflineAudioContext(2, len, sr);
    const dBuf = ctx.createBuffer(2, len, sr);
    const dL = dBuf.getChannelData(0);
    const dR = dBuf.getChannelData(1);

    const fastA = Math.exp(-1 / (sr * 0.004));
    const slowA = Math.exp(-1 / (sr * 0.065));
    let envFast = 0;
    let envSlow = 0;

    for (let i = 0; i < len; i++) {
      const mono = Math.abs(left[i] + right[i]) * 0.5;
      envFast = fastA * envFast + (1 - fastA) * mono;
      envSlow = slowA * envSlow + (1 - slowA) * mono;
      // Percussive mask: spikes when fast transient envelope rises above sustained harmonic bed
      const ratio = envFast / (envSlow + 1e-4);
      const mask = clamp((ratio - 0.92) * 1.45, 0, 1);
      const gain = 0.06 + 0.94 * mask * mask;
      dL[i] = left[i] * gain * 1.35;
      dR[i] = right[i] * gain * 1.35;
    }

    const src = ctx.createBufferSource();
    src.buffer = dBuf;
    const punch = ctx.createBiquadFilter();
    punch.type = 'peaking';
    punch.frequency.value = 95;
    punch.Q.value = 0.9;
    punch.gain.value = 3.0;
    const snap = ctx.createBiquadFilter();
    snap.type = 'highshelf';
    snap.frequency.value = 4200;
    snap.gain.value = 2.5;
    src.connect(punch).connect(snap).connect(ctx.destination);
    src.start(0);
    return ctx.startRendering();
  }

  if (mode === 'instrumental') {
    // Adaptive Wiener-style center suppression on vocal band + full low-end preservation
    const ctx = new OfflineAudioContext(2, len, sr);
    const sideBuf = ctx.createBuffer(2, len, sr);
    const sL = sideBuf.getChannelData(0);
    const sR = sideBuf.getChannelData(1);

    let midEnv = 0;
    let sideEnv = 0;
    const envCoeff = Math.exp(-1 / (sr * 0.012));

    for (let i = 0; i < len; i++) {
      const mid = (left[i] + right[i]) * 0.5;
      const side = (left[i] - right[i]) * 0.5;
      midEnv = envCoeff * midEnv + (1 - envCoeff) * Math.abs(mid);
      sideEnv = envCoeff * sideEnv + (1 - envCoeff) * Math.abs(side);
      // Wiener-like attenuation of centered vocal energy while preserving stereo instruments
      const wiener = clamp((sideEnv * sideEnv) / (sideEnv * sideEnv + midEnv * midEnv * 1.6 + 1e-7), 0, 1);
      const residualMid = mid * wiener * 0.35;
      sL[i] = side * 1.15 + residualMid;
      sR[i] = -side * 1.15 + residualMid;
    }

    const sideSrc = ctx.createBufferSource();
    sideSrc.buffer = sideBuf;
    const sideHp = ctx.createBiquadFilter();
    sideHp.type = 'highpass';
    sideHp.frequency.value = 145;
    sideSrc.connect(sideHp).connect(ctx.destination);

    // Keep punchy low-end bass & kick from original centered mix
    const bassSrc = ctx.createBufferSource();
    bassSrc.buffer = input;
    const bassLp = ctx.createBiquadFilter();
    bassLp.type = 'lowpass';
    bassLp.frequency.value = 155;
    bassLp.Q.value = 0.707;
    const bassGain = ctx.createGain();
    bassGain.gain.value = 1.08;
    bassSrc.connect(bassLp).connect(bassGain).connect(ctx.destination);

    sideSrc.start(0);
    bassSrc.start(0);
    return ctx.startRendering();
  }

  // mode === 'vocal': Wiener center-dominance mask + vocal formant band-pass (185 Hz .. 7.8 kHz)
  const ctx = new OfflineAudioContext(2, len, sr);
  const vBuf = ctx.createBuffer(2, len, sr);
  const vL = vBuf.getChannelData(0);
  const vR = vBuf.getChannelData(1);

  let midEnv = 0;
  let sideEnv = 0;
  const envCoeff = Math.exp(-1 / (sr * 0.01));

  for (let i = 0; i < len; i++) {
    const mid = (left[i] + right[i]) * 0.5;
    const side = Math.abs(left[i] - right[i]) * 0.5;
    midEnv = envCoeff * midEnv + (1 - envCoeff) * Math.abs(mid);
    sideEnv = envCoeff * sideEnv + (1 - envCoeff) * side;
    const centerPower = midEnv * midEnv;
    const totalPower = centerPower + sideEnv * sideEnv * 1.8 + 1e-8;
    const mask = clamp(centerPower / totalPower, 0, 1);
    const sample = mid * (0.08 + 0.92 * mask * mask) * 1.25;
    vL[i] = sample;
    vR[i] = sample;
  }

  const src = ctx.createBufferSource();
  src.buffer = vBuf;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 185;
  hp.Q.value = 0.85;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 7800;
  lp.Q.value = 0.7;
  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 2850;
  presence.Q.value = 1.1;
  presence.gain.value = 2.8;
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
  sensitivity = 1.35,
): number[] {
  const sr = buffer.sampleRate;
  const data = buffer.getChannelData(0);
  const win = Math.max(256, Math.round(sr * 0.025)); // 25ms window
  const frameCount = Math.floor(data.length / win);
  if (frameCount < 4) return [];

  const energies = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    let sum = 0;
    const base = f * win;
    for (let i = 0; i < win; i++) {
      const s = data[base + i];
      sum += s * s;
    }
    energies[f] = Math.sqrt(sum / win);
  }

  const flux = new Float32Array(frameCount);
  for (let f = 1; f < frameCount; f++) {
    flux[f] = Math.max(0, energies[f] - energies[f - 1]);
  }

  const points: number[] = [];
  const lookback = 24;
  let lastSec = -minIntervalSec;

  for (let f = 2; f < frameCount - 1; f++) {
    const start = Math.max(0, f - lookback);
    let localAvg = 0;
    for (let j = start; j < f; j++) localAvg += flux[j];
    localAvg /= Math.max(1, f - start);

    const val = flux[f];
    const isPeak = val > flux[f - 1] && val >= flux[f + 1];
    const sec = (f * win) / sr;

    if (isPeak && val > Math.max(0.015, localAvg * sensitivity) && sec - lastSec >= minIntervalSec) {
      points.push(sec);
      lastSec = sec;
    }
  }
  return points;
}
