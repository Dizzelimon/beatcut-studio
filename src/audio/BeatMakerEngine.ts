import { clamp, createId } from '@shared/defaults';
import type { BeatLane, BeatPattern, BeatStep, SynthDrumKind } from '@shared/types/project';
import { AudioEngine } from './AudioEngine';

export type { SynthDrumKind };

function makeEmptySteps(activeIndices: number[] = []): BeatStep[] {
  const active = new Set(activeIndices);
  return Array.from({ length: 16 }, (_, i) => ({
    active: active.has(i),
    velocity: i % 4 === 0 ? 1 : 0.82,
  }));
}

export function createDefaultBeatPattern(): BeatPattern {
  return {
    id: createId('pat'),
    name: 'Основной бит',
    stepCount: 16,
    swing: 0,
    lanes: [
      { id: createId('ln'), name: 'Бочка (Kick)', kind: 'kick', assetId: null, steps: makeEmptySteps([0, 6, 8, 14]), gain: 1, muted: false },
      { id: createId('ln'), name: 'Снейр (Snare)', kind: 'snare', assetId: null, steps: makeEmptySteps([4, 12]), gain: 0.9, muted: false },
      { id: createId('ln'), name: 'Хай-хэт (Hat)', kind: 'hihat', assetId: null, steps: makeEmptySteps([0, 2, 4, 6, 8, 10, 12, 14]), gain: 0.65, muted: false },
      { id: createId('ln'), name: 'Клэп / Эффект', kind: 'clap', assetId: null, steps: makeEmptySteps([4, 12, 15]), gain: 0.85, muted: false },
    ],
  };
}

export function isBeatPattern(value: unknown): value is BeatPattern {
  if (!value || typeof value !== 'object') return false;
  const p = value as Partial<BeatPattern>;
  return (
    typeof p.id === 'string' &&
    typeof p.name === 'string' &&
    typeof p.stepCount === 'number' &&
    p.stepCount >= 1 &&
    p.stepCount <= 64 &&
    Array.isArray(p.lanes) &&
    p.lanes.every((l) => l && typeof l.id === 'string' && typeof l.name === 'string' && Array.isArray(l.steps))
  );
}

function guessDrumKind(lane: BeatLane, index: number): SynthDrumKind {
  if (lane.kind) return lane.kind;
  const n = lane.name.toLowerCase();
  if (n.includes('бочк') || n.includes('kick')) return 'kick';
  if (n.includes('снейр') || n.includes('snare')) return 'snare';
  if (n.includes('хэт') || n.includes('hat')) return 'hihat';
  if (n.includes('клэп') || n.includes('clap')) return 'clap';
  const order: SynthDrumKind[] = ['kick', 'snare', 'hihat', 'clap'];
  return order[index % order.length];
}

export function stepSwingOffsetBeats(stepIndex: number, stepBeats: number, swing = 0): number {
  if (swing <= 0 || stepIndex % 2 === 0) return 0;
  return clamp(swing, 0, 0.6) * stepBeats * 0.5;
}

export function triggerSynthDrum(
  ctx: BaseAudioContext,
  destination: AudioNode,
  kind: SynthDrumKind,
  when: number,
  gainAmount: number,
): void {
  const t = Math.max(when, ctx.currentTime);
  const g = clamp(gainAmount, 0.01, 1.5);

  if (kind === 'kick') {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);
    env.gain.setValueAtTime(g * 1.1, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    osc.connect(env);
    env.connect(destination);
    osc.start(t);
    osc.stop(t + 0.26);
    return;
  }

  const dur = kind === 'hihat' ? 0.06 : 0.18;
  const noiseBuf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuf;

  const filter = ctx.createBiquadFilter();
  const env = ctx.createGain();

  if (kind === 'hihat') {
    filter.type = 'highpass';
    filter.frequency.value = 6800;
    env.gain.setValueAtTime(g * 0.45, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
  } else if (kind === 'snare') {
    filter.type = 'bandpass';
    filter.frequency.value = 1800;
    env.gain.setValueAtTime(g * 0.75, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.16);

    const body = ctx.createOscillator();
    const bodyEnv = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(210, t);
    body.frequency.exponentialRampToValueAtTime(110, t + 0.07);
    bodyEnv.gain.setValueAtTime(g * 0.55, t);
    bodyEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    body.connect(bodyEnv);
    bodyEnv.connect(destination);
    body.start(t);
    body.stop(t + 0.1);
  } else {
    filter.type = 'bandpass';
    filter.frequency.value = 1300;
    filter.Q.value = 1.4;
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(g * 0.75, t + 0.008);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
  }

  noise.connect(filter);
  filter.connect(env);
  env.connect(destination);
  noise.start(t);
  noise.stop(t + dur + 0.01);
}

export function triggerLaneStep(
  ctx: BaseAudioContext,
  destination: AudioNode,
  lane: BeatLane,
  laneIndex: number,
  when: number,
  velocity: number,
): void {
  const vol = clamp(lane.gain * velocity, 0, 1.5);
  if (vol <= 0.001) return;

  if (lane.assetId) {
    const buffer = AudioEngine.instance.getBuffer(lane.assetId);
    if (buffer) {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const gain = ctx.createGain();
      gain.gain.value = vol;
      src.connect(gain);
      gain.connect(destination);
      const t = Math.max(when, ctx.currentTime);
      src.start(t);
      if (buffer.duration > 2) {
        gain.gain.setValueAtTime(vol, t + 1.985);
        gain.gain.linearRampToValueAtTime(0.0001, t + 2);
        src.stop(t + 2.005);
      }
      return;
    }
  }

  triggerSynthDrum(ctx, destination, guessDrumKind(lane, laneIndex), when, vol);
}

export async function renderBeatPatternToBuffer(
  pattern: BeatPattern,
  bpm: number,
  bars = 2,
  sampleRate = 44100,
  beatsPerPattern = 4,
): Promise<AudioBuffer> {
  const spb = 60 / bpm;
  const stepBeats = beatsPerPattern / pattern.stepCount;
  const stepSec = spb * stepBeats;
  const totalSteps = pattern.stepCount * Math.max(1, bars);
  const exactDurSec = totalSteps * stepSec;
  const frames = Math.ceil(exactDurSec * sampleRate);

  const ctx = new OfflineAudioContext(2, frames, sampleRate);
  const swing = pattern.swing ?? 0;

  for (let s = 0; s < totalSteps; s++) {
    const stepIdx = s % pattern.stepCount;
    const when = s * stepSec + stepSwingOffsetBeats(stepIdx, stepBeats, swing) * spb;
    pattern.lanes.forEach((lane, laneIndex) => {
      if (lane.muted) return;
      const step = lane.steps[stepIdx];
      if (step?.active) {
        triggerLaneStep(ctx, ctx.destination, lane, laneIndex, when, step.velocity);
      }
    });
  }

  return ctx.startRendering();
}
