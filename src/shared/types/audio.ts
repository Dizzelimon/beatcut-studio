import type { AudioClip, Track } from './project';

export type SnapMode = 'off' | 'bar' | 'quarter' | 'eighth' | 'sixteenth';

export const SNAP_STEP_BEATS: Record<Exclude<SnapMode, 'off'>, number> = {
  bar: 4,
  quarter: 1,
  eighth: 0.5,
  sixteenth: 0.25,
};

export type TransportStatus = 'stopped' | 'playing' | 'paused';

export interface LoopRegion {
  enabled: boolean;
  startBeat: number;
  endBeat: number;
}

export interface ClipPlaybackPlan {
  clip: AudioClip;
  trackId: string;
  when: number;
  bufferOffset: number;
  duration: number;
}

export interface SchedulerHooks {
  onScheduleWindow?: (win: {
    fromBeat: number;
    toBeat: number;
    bpm: number;
    beatToTime: (beat: number) => number;
    ctx: BaseAudioContext;
    destination: AudioNode;
  }) => void;
  onBar?: (barIndex: number, time: number) => void;
}

export interface TrackAudioState {
  track: Track;
  audible: boolean;
}

export type ExportLoudnessMode = 'off' | 'peak' | 'lufs14' | 'truepeak';

export interface ExportOptions {
  sampleRate: 44100 | 48000;
  tailSeconds: number;
  normalize: ExportLoudnessMode;
  ceilingDb?: number;
  limiterReleaseMs?: number;
  master?: boolean;
  range?: { startBeat: number; endBeat: number };
}

export interface SilenceTrimResult {
  startSeconds: number;
  endSeconds: number;
  isSilent: boolean;
}
