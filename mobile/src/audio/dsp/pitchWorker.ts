import { clamp } from '@shared/defaults';
import type { MusicalScale } from '@shared/types/project';
import {
  buildSyllablePlanFromChannels,
  pitchShiftChannel,
  renderSyllablePlanToChannels,
  type SyllablePitchPlan,
} from './EnjoykinPitchEngine';

export type PitchWorkerRequest =
  | {
      id: number;
      op: 'buildPlan';
      channels: Float32Array[];
      length: number;
      sampleRate: number;
      scale: MusicalScale;
    }
  | {
      id: number;
      op: 'renderPlan';
      channels: Float32Array[];
      length: number;
      sampleRate: number;
      plan: SyllablePitchPlan[];
      strength: number;
      rhythmicBpm?: number;
      stepBeats?: number;
    }
  | {
      id: number;
      op: 'stretch';
      channels: Float32Array[];
      sampleRate: number;
      playbackRate: number;
      pitchSemitones: number;
      preservePitch: boolean;
    };

export type PitchWorkerResponse =
  | { id: number; ok: true; op: 'buildPlan'; plan: SyllablePitchPlan[] }
  | { id: number; ok: true; op: 'channels'; channels: Float32Array[]; sampleRate: number }
  | { id: number; ok: false; error: string };

self.onmessage = (event: MessageEvent<PitchWorkerRequest>) => {
  const req = event.data;
  try {
    if (req.op === 'buildPlan') {
      const plan = buildSyllablePlanFromChannels(req.channels, req.length, req.sampleRate, req.scale);
      const res: PitchWorkerResponse = { id: req.id, ok: true, op: 'buildPlan', plan };
      self.postMessage(res);
      return;
    }
    if (req.op === 'renderPlan') {
      const channels = renderSyllablePlanToChannels(
        req.channels,
        req.length,
        req.sampleRate,
        req.plan,
        req.strength,
        req.rhythmicBpm,
        req.stepBeats,
      );
      const res: PitchWorkerResponse = { id: req.id, ok: true, op: 'channels', channels, sampleRate: req.sampleRate };
      (self as unknown as { postMessage: (m: unknown, t: Transferable[]) => void }).postMessage(
        res,
        channels.map((c) => c.buffer),
      );
      return;
    }
    const rate = clamp(req.playbackRate, 0.25, 4);
    const semitones = req.preservePitch ? req.pitchSemitones : req.pitchSemitones + 12 * Math.log2(rate);
    const channels = req.channels.map((ch) => pitchShiftChannel(ch, req.sampleRate, semitones, rate));
    const res: PitchWorkerResponse = { id: req.id, ok: true, op: 'channels', channels, sampleRate: req.sampleRate };
    (self as unknown as { postMessage: (m: unknown, t: Transferable[]) => void }).postMessage(
      res,
      channels.map((c) => c.buffer),
    );
  } catch (err) {
    const res: PitchWorkerResponse = {
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : 'Ошибка обработки аудио',
    };
    self.postMessage(res);
  }
};
