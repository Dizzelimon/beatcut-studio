import { clamp } from '@shared/defaults';
import type { MusicalScale } from '@shared/types/project';
import { freqToMidi, noteNameToMidi, snapMidiToScale } from './MusicTheory';
import type {
  AutoTuneOptions,
  PitchEngine,
  PitchFrame,
  PitchStretchRequest,
  SyllableSegment,
} from './PitchEngineInterface';

export interface SyllablePitchPlan {
  startSeconds: number;
  endSeconds: number;
  detectedMidi: number | null;
  targetMidi: number;
}

export function toMonoChannelData(channels: Float32Array[], length: number): Float32Array {
  const out = new Float32Array(length);
  const chCount = channels.length || 1;
  for (let c = 0; c < channels.length; c++) {
    const data = channels[c];
    for (let i = 0; i < length; i++) out[i] += data[i] / chCount;
  }
  return out;
}

function toMono(buffer: AudioBuffer): Float32Array {
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
  return toMonoChannelData(channels, buffer.length);
}

export function detectPitchYin(
  frame: Float32Array,
  sampleRate: number,
  minHz = 80,
  maxHz = 680,
): { hz: number | null; confidence: number } {
  const half = Math.floor(frame.length / 2);
  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxLag = Math.min(half - 1, Math.floor(sampleRate / minHz));
  if (maxLag <= minLag) return { hz: null, confidence: 0 };

  let rms = 0;
  for (let i = 0; i < frame.length; i++) rms += frame[i] * frame[i];
  rms = Math.sqrt(rms / frame.length);
  if (rms < 0.01) return { hz: null, confidence: 0 };

  const diff = new Float32Array(maxLag + 1);
  for (let tau = minLag; tau <= maxLag; tau++) {
    let sum = 0;
    for (let i = 0; i < half; i++) {
      const d = frame[i] - frame[i + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }

  const cmndf = new Float32Array(maxLag + 1);
  let runningSum = 0;
  for (let tau = 1; tau <= maxLag; tau++) {
    runningSum += diff[tau];
    cmndf[tau] = runningSum > 0 ? (diff[tau] * tau) / runningSum : 1;
  }

  const threshold = 0.2;
  let bestTau = -1;
  for (let tau = minLag; tau <= maxLag; tau++) {
    if (cmndf[tau] < threshold) {
      while (tau + 1 <= maxLag && cmndf[tau + 1] < cmndf[tau]) tau++;
      bestTau = tau;
      break;
    }
  }

  if (bestTau < 0) {
    let minVal = Infinity;
    for (let tau = minLag; tau <= maxLag; tau++) {
      if (cmndf[tau] < minVal) {
        minVal = cmndf[tau];
        bestTau = tau;
      }
    }
    if (minVal > 0.45) return { hz: null, confidence: 0 };
  }

  let refinedTau = bestTau;
  if (bestTau > minLag && bestTau < maxLag) {
    const s0 = cmndf[bestTau - 1];
    const s1 = cmndf[bestTau];
    const s2 = cmndf[bestTau + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-6) {
      refinedTau = bestTau + (s2 - s0) / denom;
    }
  }

  const confidence = clamp(1 - cmndf[bestTau], 0, 1);
  return { hz: sampleRate / refinedTau, confidence };
}

/**
 * WSOLA (Waveform Similarity Overlap-Add) time-stretch + cubic Hermite pitch resampling.
 * Значительно снижает металлический фазовый призвук по сравнению с наивным OLA.
 */
function wsolaTimeStretch(input: Float32Array, sampleRate: number, timeScale: number): Float32Array {
  const safeScale = clamp(timeScale, 0.25, 4);
  if (Math.abs(safeScale - 1) < 0.005 || input.length < 256) {
    return new Float32Array(input);
  }

  // timeScale > 1 means faster playback (shorter output), < 1 means slower playback (longer output)
  const outLen = Math.max(1, Math.round(input.length / safeScale));
  const winSize = Math.max(512, Math.round(sampleRate * 0.036));
  const halfWin = winSize >> 1;
  const synHop = Math.max(128, Math.floor(winSize / 4));
  const anaHop = synHop * safeScale;
  const maxTolerance = Math.min(halfWin, Math.round(sampleRate * 0.012));

  const hann = new Float32Array(winSize);
  for (let i = 0; i < winSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winSize - 1)));
  }

  const out = new Float32Array(outLen);
  const norm = new Float32Array(outLen);

  // First grain copied directly
  for (let j = 0; j < winSize && j < outLen && j < input.length; j++) {
    const w = hann[j];
    out[j] += input[j] * w;
    norm[j] += w;
  }

  let naturalNextPos = synHop;
  let idealAnaPos = anaHop;
  const overlapCheckLen = Math.min(synHop, halfWin);

  for (let outPos = synHop; outPos < outLen; outPos += synHop) {
    const nominal = Math.round(idealAnaPos);
    if (nominal >= input.length) break;

    // Find best offset near `nominal` whose beginning matches natural continuation from `naturalNextPos`
    let bestOffset = nominal;
    if (naturalNextPos + overlapCheckLen < input.length && nominal + overlapCheckLen < input.length) {
      let bestCorr = -Infinity;
      const searchStart = Math.max(0, nominal - maxTolerance);
      const searchEnd = Math.min(input.length - overlapCheckLen - 1, nominal + maxTolerance);
      // Stride 2 for fast yet accurate waveform similarity search
      for (let cand = searchStart; cand <= searchEnd; cand += 2) {
        let dot = 0;
        let eA = 0;
        let eB = 0;
        for (let k = 0; k < overlapCheckLen; k += 2) {
          const a = input[naturalNextPos + k];
          const b = input[cand + k];
          dot += a * b;
          eA += a * a;
          eB += b * b;
        }
        const denom = Math.sqrt(eA * eB) + 1e-8;
        const score = dot / denom;
        if (score > bestCorr) {
          bestCorr = score;
          bestOffset = cand;
        }
      }
    }

    for (let j = 0; j < winSize; j++) {
      const dst = outPos + j;
      const src = bestOffset + j;
      if (dst >= outLen || src >= input.length) break;
      const w = hann[j];
      out[dst] += input[src] * w;
      norm[dst] += w;
    }

    naturalNextPos = bestOffset + synHop;
    idealAnaPos += anaHop;
  }

  for (let i = 0; i < outLen; i++) {
    if (norm[i] > 1e-4) out[i] /= norm[i];
  }
  return out;
}

function resampleCubic(input: Float32Array, targetLength: number): Float32Array {
  if (targetLength <= 1) return new Float32Array(1);
  if (input.length === targetLength) return new Float32Array(input);
  const out = new Float32Array(targetLength);
  const ratio = (input.length - 1) / (targetLength - 1);
  for (let i = 0; i < targetLength; i++) {
    const pos = i * ratio;
    const i1 = Math.floor(pos);
    const t = pos - i1;
    const y0 = input[Math.max(0, i1 - 1)];
    const y1 = input[i1];
    const y2 = input[Math.min(input.length - 1, i1 + 1)];
    const y3 = input[Math.min(input.length - 1, i1 + 2)];
    const a0 = -0.5 * y0 + 1.5 * y1 - 1.5 * y2 + 0.5 * y3;
    const a1 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
    const a2 = -0.5 * y0 + 0.5 * y2;
    const a3 = y1;
    out[i] = ((a0 * t + a1) * t + a2) * t + a3;
  }
  return out;
}

export function pitchShiftChannel(
  input: Float32Array,
  sampleRate: number,
  semitones: number,
  timeScale = 1,
): Float32Array {
  const safeTime = clamp(timeScale, 0.25, 4);
  const pitchFactor = Math.pow(2, clamp(semitones, -24, 24) / 12);
  const finalLength = Math.max(1, Math.round(input.length / safeTime));

  if (Math.abs(semitones) < 0.03 && Math.abs(safeTime - 1) < 0.008) {
    return new Float32Array(input);
  }

  // Pure speed change without pitch shift, or combined pitch+time:
  // First time-stretch by (safeTime / pitchFactor) using WSOLA, then resample to finalLength!
  // Resampling multiplies pitch by pitchFactor and scales duration back to finalLength.
  const stretchRatio = clamp(safeTime / pitchFactor, 0.2, 5);
  const stretched = wsolaTimeStretch(input, sampleRate, stretchRatio);
  return resampleCubic(stretched, finalLength);
}

export function detectSyllablesFromMono(mono: Float32Array, sampleRate: number): SyllableSegment[] {
  const duration = mono.length / sampleRate;
  const hopSec = 0.01;
  const hop = Math.max(1, Math.round(sampleRate * hopSec));
  const numFrames = Math.floor(mono.length / hop);
  if (numFrames < 4) return [{ startSeconds: 0, endSeconds: duration }];

  const env = new Float32Array(numFrames);
  let maxRms = 0;
  for (let f = 0; f < numFrames; f++) {
    let sum = 0;
    const base = f * hop;
    for (let i = 0; i < hop; i++) {
      const s = mono[base + i];
      sum += s * s;
    }
    const rms = Math.sqrt(sum / hop);
    env[f] = rms;
    if (rms > maxRms) maxRms = rms;
  }

  if (maxRms < 0.008) return [{ startSeconds: 0, endSeconds: duration }];

  const smooth = new Float32Array(numFrames);
  for (let i = 0; i < numFrames; i++) {
    const a = env[Math.max(0, i - 1)];
    const b = env[i];
    const c = env[Math.min(numFrames - 1, i + 1)];
    smooth[i] = (a + 2 * b + c) / 4;
  }

  const activeThr = maxRms * 0.12;
  const raw: Array<{ start: number; end: number }> = [];
  let inSeg = false;
  let segStart = 0;

  for (let i = 0; i < numFrames; i++) {
    if (!inSeg && smooth[i] >= activeThr) {
      inSeg = true;
      segStart = i;
    } else if (inSeg && smooth[i] < activeThr * 0.65) {
      inSeg = false;
      raw.push({ start: segStart, end: i });
    }
  }
  if (inSeg) raw.push({ start: segStart, end: numFrames });

  const merged: Array<{ start: number; end: number }> = [];
  for (const seg of raw) {
    const prev = merged[merged.length - 1];
    if (prev && (seg.start - prev.end) * hopSec < 0.05) {
      prev.end = seg.end;
    } else {
      merged.push({ ...seg });
    }
  }

  const finalSegs: SyllableSegment[] = [];
  for (const seg of merged) {
    const dur = (seg.end - seg.start) * hopSec;
    if (dur < 0.07) continue;

    if (dur <= 0.35) {
      finalSegs.push({
        startSeconds: Math.max(0, seg.start * hopSec - 0.008),
        endSeconds: Math.min(duration, seg.end * hopSec + 0.015),
      });
      continue;
    }

    const cuts: number[] = [seg.start];
    let lastCut = seg.start;
    for (let i = seg.start + 12; i < seg.end - 12; i++) {
      const localMin = smooth[i] <= smooth[i - 1] && smooth[i] <= smooth[i + 1];
      if (!localMin) continue;
      const leftPeak = Math.max(...smooth.subarray(Math.max(lastCut, i - 14), i));
      const rightPeak = Math.max(...smooth.subarray(i + 1, Math.min(seg.end, i + 15)));
      const valleyDepth = smooth[i] / Math.max(1e-5, Math.min(leftPeak, rightPeak));
      if (valleyDepth < 0.52 && (i - lastCut) * hopSec >= 0.14) {
        cuts.push(i);
        lastCut = i;
      }
    }
    cuts.push(seg.end);

    for (let k = 0; k < cuts.length - 1; k++) {
      finalSegs.push({
        startSeconds: Math.max(0, cuts[k] * hopSec - 0.005),
        endSeconds: Math.min(duration, cuts[k + 1] * hopSec + 0.01),
      });
    }
  }

  return finalSegs.length > 0 ? finalSegs : [{ startSeconds: 0, endSeconds: duration }];
}

function estimateSegmentMidi(mono: Float32Array, sr: number, startSec: number, endSec: number): number | null {
  const winSize = Math.round(sr * 0.04);
  const hop = Math.round(sr * 0.012);
  const start = Math.max(0, Math.floor(startSec * sr));
  const end = Math.min(mono.length, Math.ceil(endSec * sr));
  const midis: number[] = [];

  for (let pos = start; pos + winSize <= end; pos += hop) {
    const slice = mono.subarray(pos, pos + winSize);
    const { hz, confidence } = detectPitchYin(slice, sr);
    if (hz && confidence > 0.5) {
      midis.push(freqToMidi(hz));
    }
  }

  if (midis.length === 0) return null;
  midis.sort((a, b) => a - b);
  return midis[Math.floor(midis.length / 2)];
}

export function buildSyllablePlanFromChannels(
  channels: Float32Array[],
  length: number,
  sampleRate: number,
  scale: MusicalScale,
): SyllablePitchPlan[] {
  const mono = toMonoChannelData(channels, length);
  const segments = detectSyllablesFromMono(mono, sampleRate);
  return segments.map((seg) => {
    const detected = estimateSegmentMidi(mono, sampleRate, seg.startSeconds, seg.endSeconds);
    const fallbackMidi = 57;
    const targetMidi = snapMidiToScale(detected ?? fallbackMidi, scale);
    return {
      startSeconds: seg.startSeconds,
      endSeconds: seg.endSeconds,
      detectedMidi: detected,
      targetMidi,
    };
  });
}

export function renderSyllablePlanToChannels(
  channels: Float32Array[],
  length: number,
  sampleRate: number,
  plan: SyllablePitchPlan[],
  strength = 1.0,
  rhythmicBpm?: number,
  stepBeats = 0.5,
): Float32Array[] {
  const xfade = Math.round(sampleRate * 0.01);

  if (rhythmicBpm && rhythmicBpm > 0 && plan.length > 0) {
    // Rhythmic speech quantization (YTPMV / Enjoykin beat-sync mode)
    const stepSec = (60 / rhythmicBpm) * clamp(stepBeats, 0.25, 2);
    const totalLength = Math.max(length, Math.ceil(plan.length * stepSec * sampleRate));
    return channels.map((src) => {
      const dst = new Float32Array(totalLength);
      plan.forEach((item, index) => {
        const s0 = Math.max(0, Math.floor(item.startSeconds * sampleRate));
        const s1 = Math.min(length, Math.ceil(item.endSeconds * sampleRate));
        if (s1 - s0 < 64) return;
        const currentMidi = item.detectedMidi ?? 57;
        const shift = clamp((item.targetMidi - currentMidi) * clamp(strength, 0, 1), -14, 14);
        const slice = src.subarray(s0, s1);
        const shifted = Math.abs(shift) >= 0.08 ? pitchShiftChannel(slice, sampleRate, shift, 1) : slice;
        const dstStart = Math.round(index * stepSec * sampleRate);
        const maxCopy = Math.min(shifted.length, Math.round(stepSec * 1.15 * sampleRate));
        const fade = Math.min(xfade, Math.floor(maxCopy / 4));
        for (let i = 0; i < maxCopy && dstStart + i < totalLength; i++) {
          let w = 1;
          if (i < fade) w = i / fade;
          else if (i > maxCopy - fade) w = (maxCopy - i) / fade;
          dst[dstStart + i] += shifted[i] * clamp(w, 0, 1);
        }
      });
      return dst;
    });
  }

  return channels.map((src) => {
    const dst = new Float32Array(src);
    for (const item of plan) {
      const s0 = Math.max(0, Math.floor(item.startSeconds * sampleRate));
      const s1 = Math.min(length, Math.ceil(item.endSeconds * sampleRate));
      if (s1 - s0 < 64) continue;

      const currentMidi = item.detectedMidi ?? 57;
      const shift = clamp((item.targetMidi - currentMidi) * clamp(strength, 0, 1), -14, 14);
      if (Math.abs(shift) < 0.08) continue;

      const slice = src.subarray(s0, s1);
      const shifted = pitchShiftChannel(slice, sampleRate, shift, 1);

      for (let i = 0; i < shifted.length && s0 + i < length; i++) {
        let mix = 1;
        if (i < xfade) mix = i / xfade;
        else if (i > shifted.length - xfade) mix = (shifted.length - i) / xfade;
        mix = clamp(mix, 0, 1);
        dst[s0 + i] = dst[s0 + i] * (1 - mix) + shifted[i] * mix;
      }
    }
    return dst;
  });
}

export function extractChannels(buffer: AudioBuffer): Float32Array[] {
  const out: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    out.push(new Float32Array(buffer.getChannelData(c)));
  }
  return out;
}

export function buildAudioBufferFromChannels(channels: Float32Array[], sampleRate: number): AudioBuffer {
  const out = new AudioBuffer({
    numberOfChannels: channels.length,
    length: channels[0]?.length ?? 1,
    sampleRate,
  });
  for (let c = 0; c < channels.length; c++) {
    out.copyToChannel(channels[c] as Float32Array<ArrayBuffer>, c);
  }
  return out;
}

export class EnjoykinPitchEngine implements PitchEngine {
  readonly id = 'enjoykin-wsola-yin';

  async init(_ctx: BaseAudioContext): Promise<void> {}

  async analyzePitch(buffer: AudioBuffer): Promise<PitchFrame[]> {
    const mono = toMono(buffer);
    const sr = buffer.sampleRate;
    const winSize = Math.round(sr * 0.04);
    const hop = Math.round(sr * 0.015);
    const frames: PitchFrame[] = [];

    for (let pos = 0; pos + winSize <= mono.length; pos += hop) {
      const { hz, confidence } = detectPitchYin(mono.subarray(pos, pos + winSize), sr);
      frames.push({
        timeSeconds: pos / sr,
        frequencyHz: hz,
        confidence,
      });
    }
    return frames;
  }

  async detectSyllables(buffer: AudioBuffer): Promise<SyllableSegment[]> {
    return detectSyllablesFromMono(toMono(buffer), buffer.sampleRate);
  }

  async buildSyllablePlan(buffer: AudioBuffer, scale: MusicalScale): Promise<SyllablePitchPlan[]> {
    return buildSyllablePlanFromChannels(extractChannels(buffer), buffer.length, buffer.sampleRate, scale);
  }

  async processBuffer(request: PitchStretchRequest): Promise<AudioBuffer> {
    const { buffer, playbackRate, pitchSemitones, preservePitch } = request;
    const sr = buffer.sampleRate;
    const rate = clamp(playbackRate, 0.25, 4);
    const effectiveSemitones = preservePitch
      ? pitchSemitones
      : pitchSemitones + 12 * Math.log2(rate);

    const processedChannels = extractChannels(buffer).map((ch) =>
      pitchShiftChannel(ch, sr, effectiveSemitones, rate),
    );
    return buildAudioBufferFromChannels(processedChannels, sr);
  }

  async autoTuneToScale(buffer: AudioBuffer, options: AutoTuneOptions): Promise<AudioBuffer> {
    const plan = await this.buildSyllablePlan(buffer, options.scale);
    const fixedMidi = options.targetNote ? noteNameToMidi(options.targetNote) : null;
    const updated = plan.map((item) => ({
      ...item,
      targetMidi: fixedMidi ?? item.targetMidi,
    }));
    return this.renderSyllablePlan(buffer, updated, options.strength);
  }

  async renderSyllablePlan(
    buffer: AudioBuffer,
    plan: SyllablePitchPlan[],
    strength = 1.0,
    rhythmicBpm?: number,
    stepBeats = 0.5,
  ): Promise<AudioBuffer> {
    const channels = renderSyllablePlanToChannels(
      extractChannels(buffer),
      buffer.length,
      buffer.sampleRate,
      plan,
      strength,
      rhythmicBpm,
      stepBeats,
    );
    return buildAudioBufferFromChannels(channels, buffer.sampleRate);
  }

  dispose(): void {}
}
