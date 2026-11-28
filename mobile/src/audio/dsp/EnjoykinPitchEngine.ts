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

function toMono(buffer: AudioBuffer): Float32Array {
  const len = buffer.length;
  const out = new Float32Array(len);
  const chCount = buffer.numberOfChannels;
  for (let c = 0; c < chCount; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < len; i++) out[i] += data[i] / chCount;
  }
  return out;
}

function detectPitchYin(
  frame: Float32Array,
  sampleRate: number,
  minHz = 85,
  maxHz = 650,
): { hz: number | null; confidence: number } {
  const half = Math.floor(frame.length / 2);
  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxLag = Math.min(half - 1, Math.floor(sampleRate / minHz));
  if (maxLag <= minLag) return { hz: null, confidence: 0 };

  let rms = 0;
  for (let i = 0; i < frame.length; i++) rms += frame[i] * frame[i];
  rms = Math.sqrt(rms / frame.length);
  if (rms < 0.012) return { hz: null, confidence: 0 };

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

function pitchShiftChannel(
  input: Float32Array,
  sampleRate: number,
  semitones: number,
  timeScale = 1,
): Float32Array {
  const pitchFactor = Math.pow(2, semitones / 12);
  const outLen = Math.max(1, Math.round(input.length / clamp(timeScale, 0.25, 4)));

  if (Math.abs(semitones) < 0.03 && Math.abs(timeScale - 1) < 0.01) {
    return new Float32Array(input);
  }

  const winSize = Math.max(512, Math.round(sampleRate * 0.042));
  const outHop = Math.floor(winSize / 4);
  const inHop = outHop * timeScale;

  const hann = new Float32Array(winSize);
  for (let i = 0; i < winSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winSize - 1)));
  }

  const output = new Float32Array(outLen);
  const norm = new Float32Array(outLen);

  let inCenter = 0;
  for (let outPos = 0; outPos < outLen; outPos += outHop) {
    for (let j = 0; j < winSize; j++) {
      const dst = outPos + j;
      if (dst >= outLen) break;

      const srcIdx = inCenter + (j - winSize / 2) * pitchFactor + winSize / 2;
      if (srcIdx < 0 || srcIdx >= input.length - 1) continue;

      const i0 = Math.floor(srcIdx);
      const frac = srcIdx - i0;
      const sample = input[i0] * (1 - frac) + input[i0 + 1] * frac;
      const w = hann[j];

      output[dst] += sample * w;
      norm[dst] += w;
    }
    inCenter += inHop;
    if (inCenter >= input.length) break;
  }

  for (let i = 0; i < outLen; i++) {
    if (norm[i] > 1e-4) output[i] /= norm[i];
  }
  return output;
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

export interface SyllablePitchPlan {
  startSeconds: number;
  endSeconds: number;
  detectedMidi: number | null;
  targetMidi: number;
}

export class EnjoykinPitchEngine implements PitchEngine {
  readonly id = 'enjoykin-ola-yin';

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
    const mono = toMono(buffer);
    const sr = buffer.sampleRate;
    const hopSec = 0.01;
    const hop = Math.max(1, Math.round(sr * hopSec));
    const numFrames = Math.floor(mono.length / hop);
    if (numFrames < 4) return [{ startSeconds: 0, endSeconds: buffer.duration }];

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

    if (maxRms < 0.008) return [{ startSeconds: 0, endSeconds: buffer.duration }];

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
          endSeconds: Math.min(buffer.duration, seg.end * hopSec + 0.015),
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
          endSeconds: Math.min(buffer.duration, cuts[k + 1] * hopSec + 0.01),
        });
      }
    }

    if (finalSegs.length === 0) {
      return [{ startSeconds: 0, endSeconds: buffer.duration }];
    }
    return finalSegs;
  }

  async buildSyllablePlan(buffer: AudioBuffer, scale: MusicalScale): Promise<SyllablePitchPlan[]> {
    const segments = await this.detectSyllables(buffer);
    const mono = toMono(buffer);
    const sr = buffer.sampleRate;

    return segments.map((seg) => {
      const detected = estimateSegmentMidi(mono, sr, seg.startSeconds, seg.endSeconds);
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

  async processBuffer(request: PitchStretchRequest): Promise<AudioBuffer> {
    const { buffer, playbackRate, pitchSemitones, preservePitch } = request;
    const sr = buffer.sampleRate;
    const chCount = buffer.numberOfChannels;

    const effectiveSemitones = preservePitch
      ? pitchSemitones
      : pitchSemitones + 12 * Math.log2(clamp(playbackRate, 0.25, 4));

    const processedChannels: Float32Array[] = [];
    for (let c = 0; c < chCount; c++) {
      processedChannels.push(
        pitchShiftChannel(buffer.getChannelData(c), sr, effectiveSemitones, clamp(playbackRate, 0.25, 4)),
      );
    }

    const outLen = processedChannels[0].length;
    const out = new AudioBuffer({ numberOfChannels: chCount, length: outLen, sampleRate: sr });
    for (let c = 0; c < chCount; c++) {
      out.copyToChannel(processedChannels[c] as Parameters<AudioBuffer['copyToChannel']>[0], c);
    }
    return out;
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
  ): Promise<AudioBuffer> {
    const sr = buffer.sampleRate;
    const chCount = buffer.numberOfChannels;
    const len = buffer.length;
    const out = new AudioBuffer({ numberOfChannels: chCount, length: len, sampleRate: sr });
    const xfade = Math.round(sr * 0.01);

    for (let c = 0; c < chCount; c++) {
      const src = buffer.getChannelData(c);
      const dst = new Float32Array(src);

      for (const item of plan) {
        const s0 = Math.max(0, Math.floor(item.startSeconds * sr));
        const s1 = Math.min(len, Math.ceil(item.endSeconds * sr));
        if (s1 - s0 < 64) continue;

        const currentMidi = item.detectedMidi ?? 57;
        const shift = clamp((item.targetMidi - currentMidi) * clamp(strength, 0, 1), -14, 14);
        if (Math.abs(shift) < 0.08) continue;

        const slice = src.subarray(s0, s1);
        const shifted = pitchShiftChannel(slice, sr, shift, 1);

        for (let i = 0; i < shifted.length && s0 + i < len; i++) {
          let mix = 1;
          if (i < xfade) mix = i / xfade;
          else if (i > shifted.length - xfade) mix = (shifted.length - i) / xfade;
          mix = clamp(mix, 0, 1);
          dst[s0 + i] = dst[s0 + i] * (1 - mix) + shifted[i] * mix;
        }
      }

      out.copyToChannel(dst as Parameters<AudioBuffer['copyToChannel']>[0], c);
    }

    return out;
  }

  dispose(): void {}
}
