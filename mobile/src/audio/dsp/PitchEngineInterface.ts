import type { MusicalScale } from '@shared/types/project';

export interface PitchFrame {
  timeSeconds: number;
  frequencyHz: number | null;
  confidence: number;
}

export interface SyllableSegment {
  startSeconds: number;
  endSeconds: number;
}

export interface PitchStretchRequest {
  buffer: AudioBuffer;
  playbackRate: number;
  pitchSemitones: number;
  preservePitch: boolean;
}

export interface AutoTuneOptions {
  scale: MusicalScale;
  strength: number;
  targetNote?: string;
}

export interface PitchEngine {
  readonly id: string;
  init(ctx: BaseAudioContext): Promise<void>;
  analyzePitch(buffer: AudioBuffer): Promise<PitchFrame[]>;
  detectSyllables(buffer: AudioBuffer): Promise<SyllableSegment[]>;
  processBuffer(request: PitchStretchRequest): Promise<AudioBuffer>;
  autoTuneToScale(buffer: AudioBuffer, options: AutoTuneOptions): Promise<AudioBuffer>;
  createRealtimeNode?(ctx: BaseAudioContext, request: Omit<PitchStretchRequest, 'buffer'>): AudioNode;
  dispose(): void;
}

export class NullPitchEngine implements PitchEngine {
  readonly id = 'null';
  async init(): Promise<void> {}
  async analyzePitch(): Promise<PitchFrame[]> {
    return [];
  }
  async detectSyllables(buffer: AudioBuffer): Promise<SyllableSegment[]> {
    return [{ startSeconds: 0, endSeconds: buffer.duration }];
  }
  async processBuffer(request: PitchStretchRequest): Promise<AudioBuffer> {
    return request.buffer;
  }
  async autoTuneToScale(buffer: AudioBuffer): Promise<AudioBuffer> {
    return buffer;
  }
  dispose(): void {}
}

let current: PitchEngine = new NullPitchEngine();

export function getPitchEngine(): PitchEngine {
  return current;
}

export function setPitchEngine(engine: PitchEngine): void {
  current.dispose();
  current = engine;
}
