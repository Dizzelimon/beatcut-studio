import { detectPitchYin } from './dsp/EnjoykinPitchEngine';
import { freqToMidi, snapMidiToScale } from './dsp/MusicTheory';
import { clamp } from '@shared/defaults';
import type { InstrumentNote } from '@shared/types/instrument';
import type { MusicalScale } from '@shared/types/project';

// Decimate with a moving average before pitch detection. 43 ms covers three cycles of low male voice.
const rate = 12000,
  hop = 120,
  size = 512;
export function sketchInput(b: AudioBuffer, offset = 0, seconds = 30) {
  const start = Math.max(0, Math.floor(offset * b.sampleRate));
  const ratio = b.sampleRate / rate;
  const n = Math.max(0, Math.floor(Math.min(seconds * rate, (b.length - start) / ratio)));
  const out = new Float32Array(n);
  const channels = Array.from({ length: Math.min(b.numberOfChannels, 2) }, (_, i) => b.getChannelData(i));
  let peak = 0.02;
  for (let i = 0; i < n; i++) {
    let x = 0;
    const first = start + Math.floor(i * ratio),
      last = Math.max(first + 1, start + Math.floor((i + 1) * ratio));
    for (const c of channels) for (let k = first; k < last; k++) x += c[k];
    out[i] = x / ((last - first) * channels.length);
    peak = Math.max(peak, Math.abs(out[i]));
  }
  for (let i = 0; i < n; i++) out[i] /= peak;
  return out;
}
function rms(b: Float32Array) {
  let power = 0;
  for (const x of b) power += x * x;
  return Math.sqrt(power / b.length);
}
export async function voiceNotes(
  b: AudioBuffer,
  bpm: number,
  grid: number,
  scale?: MusicalScale,
  offset = 0,
  signal?: AbortSignal,
) {
  const analysis = scan(b, bpm, grid, scale, offset, 30);
  for (;;) {
    signal?.throwIfAborted();
    const step = analysis.next();
    if (step.done) return step.value;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}
export function transcribeLine(b: AudioBuffer, bpm: number) {
  const iter = scan(b, bpm, 0.5, undefined, 0, 60);
  for (;;) {
    const step = iter.next();
    if (step.done) {
      if (!step.value.length) throw Error('Не удалось выделить ноты. Напой один голос без аккомпанемента.');
      return step.value;
    }
  }
}
function* scan(
  b: AudioBuffer,
  bpm: number,
  grid: number,
  scale: MusicalScale | undefined,
  offset: number,
  seconds: number,
) {
  const mono = sketchInput(b, offset, seconds),
    freqs: number[] = [],
    energy: number[] = [];
  for (let i = 0; i + size <= mono.length; i += hop) {
    if (i % (hop * 80) === 0) yield;
    const frame = mono.subarray(i, i + size),
      v = rms(frame);
    energy.push(v);
    const detected = v > 0.024 ? detectPitchYin(frame, rate, 72, 970) : undefined;
    freqs.push(detected?.hz && detected.confidence > 0.73 ? freqToMidi(detected.hz) : 0);
  }
  const smooth = freqs.map((_, i) => {
    const sorted = freqs.slice(Math.max(0, i - 2), i + 3).sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  });
  type Part = { pitch: number; start: number; end: number; level: number };
  const parts: Part[] = [];
  let cur: Part | undefined;
  for (let i = 0; i < smooth.length; i++) {
    const m = smooth[i];
    if (!m) continue;
    if (cur && i - cur.end <= 3 && Math.abs(cur.pitch - m) < 0.68) {
      cur.pitch = cur.pitch * 0.89 + m * 0.11;
      cur.end = i + 1;
      cur.level = Math.max(cur.level, energy[i]);
    } else {
      cur = { pitch: m, start: i, end: i + 1, level: energy[i] };
      parts.push(cur);
    }
  }
  const notes: InstrumentNote[] = [];
  const stepsPerFrame = bpm / 1500;
  const round = (n: number) => (grid > 0 ? Math.round(n / grid) * grid : Math.round(n * 100) / 100);
  let origin = -1,
    previousEnd = -99;
  for (const part of parts) {
    if (part.end - part.start < 6) continue;
    if (origin < 0) origin = part.start;
    const startStep = round((part.start - origin) * stepsPerFrame);
    const end = Math.max(startStep + Math.max(0.15, grid), round((part.end - origin) * stepsPerFrame));
    const midi = scale ? snapMidiToScale(part.pitch, scale) : Math.round(part.pitch);
    const prev = notes.at(-1);
    if (prev && prev.midi === midi && part.start - previousEnd <= 4) {
      prev.lengthSteps = end - prev.startStep;
    } else {
      if (prev && prev.startStep === startStep) notes.pop();
      else if (prev) prev.lengthSteps = Math.min(prev.lengthSteps, startStep - prev.startStep);
      notes.push({
        midi,
        startStep,
        lengthSteps: end - startStep,
        velocity: clamp(0.27 + 0.77 * Math.sqrt(part.level), 0.3, 1),
      });
    }
    previousEnd = part.end;
  }
  return notes;
}
export function tapPattern(times: { seconds: number; strength: number }[], bpm: number) {
  const lane = Array<number>(16).fill(0);
  if (!times.length) return lane;
  const start = times[0].seconds;
  for (const x of times) {
    const pos = Math.round(((x.seconds - start) * bpm) / 15);
    if (pos >= 0 && pos < 16) lane[pos] = Math.max(lane[pos], clamp(x.strength, 0.1, 1));
  }
  return lane;
}
export function knockPattern(buffer: AudioBuffer, bpm: number, offset = 0) {
  const samples = sketchInput(buffer, offset);
  const events: { seconds: number; strength: number }[] = [];
  let avg = 0,
    prev = -1;
  for (let i = 0; i + 60 < samples.length; i += 60) {
    const level = rms(samples.subarray(i, i + 60)),
      seconds = i / rate;
    if (level > Math.max(0.055, avg * 2.7) && seconds - prev > 0.058) {
      events.push({ seconds, strength: Math.min(1, 0.4 + level * 1.6) });
      prev = seconds;
    }
    avg = 0.86 * avg + 0.14 * level;
  }
  return tapPattern(events, bpm);
}
