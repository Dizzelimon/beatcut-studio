import type { MusicalScale } from '@shared/types/project';
import {
  EnjoykinPitchEngine,
  buildAudioBufferFromChannels,
  extractChannels,
  type SyllablePitchPlan,
} from './EnjoykinPitchEngine';
import type { PitchWorkerRequest, PitchWorkerResponse } from './pitchWorker';

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (res: PitchWorkerResponse) => void; reject: (err: Error) => void }>();
const fallbackEngine = new EnjoykinPitchEngine();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!worker) {
    try {
      worker = new Worker(new URL('./pitchWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<PitchWorkerResponse>) => {
        const msg = event.data;
        const entry = pending.get(msg.id);
        if (!entry) return;
        pending.delete(msg.id);
        entry.resolve(msg);
      };
      worker.onerror = () => {
        for (const [id, entry] of pending) {
          pending.delete(id);
          entry.reject(new Error('Ошибка фонового обработчика звука'));
        }
        worker?.terminate();
        worker = null;
      };
    } catch {
      return null;
    }
  }
  return worker;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

function runWorker(
  req: DistributiveOmit<PitchWorkerRequest, 'id'>,
  transfers: Transferable[] = [],
): Promise<PitchWorkerResponse> {
  const w = getWorker();
  if (!w) return Promise.reject(new Error('Worker unavailable'));
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ ...req, id } as PitchWorkerRequest, transfers);
  });
}

export async function buildSyllablePlanAsync(buffer: AudioBuffer, scale: MusicalScale): Promise<SyllablePitchPlan[]> {
  try {
    const channels = extractChannels(buffer);
    const res = await runWorker(
      { op: 'buildPlan', channels, length: buffer.length, sampleRate: buffer.sampleRate, scale },
      channels.map((c) => c.buffer),
    );
    if (res.ok && res.op === 'buildPlan') return res.plan;
  } catch {
    /* fallback below */
  }
  return fallbackEngine.buildSyllablePlan(buffer, scale);
}

export async function renderSyllablePlanAsync(
  buffer: AudioBuffer,
  plan: SyllablePitchPlan[],
  strength: number,
  rhythmicBpm?: number,
  stepBeats = 0.5,
): Promise<AudioBuffer> {
  try {
    const channels = extractChannels(buffer);
    const res = await runWorker(
      {
        op: 'renderPlan',
        channels,
        length: buffer.length,
        sampleRate: buffer.sampleRate,
        plan,
        strength,
        rhythmicBpm,
        stepBeats,
      },
      channels.map((c) => c.buffer),
    );
    if (res.ok && res.op === 'channels') {
      return buildAudioBufferFromChannels(res.channels, res.sampleRate);
    }
  } catch {
    /* fallback below */
  }
  return fallbackEngine.renderSyllablePlan(buffer, plan, strength, rhythmicBpm, stepBeats);
}

export async function stretchAudioBufferAsync(
  buffer: AudioBuffer,
  playbackRate: number,
  pitchSemitones: number,
  preservePitch: boolean,
): Promise<AudioBuffer> {
  try {
    const channels = extractChannels(buffer);
    const res = await runWorker(
      { op: 'stretch', channels, sampleRate: buffer.sampleRate, playbackRate, pitchSemitones, preservePitch },
      channels.map((c) => c.buffer),
    );
    if (res.ok && res.op === 'channels') {
      return buildAudioBufferFromChannels(res.channels, res.sampleRate);
    }
  } catch {
    /* fallback below */
  }
  return fallbackEngine.processBuffer({ buffer, playbackRate, pitchSemitones, preservePitch });
}
