import type { InstrumentSequence } from './instrument';

/**
 * Единый контракт данных проекта BeatCut (.bcut = JSON этого формата).
 * ВАЖНО: все позиции клипов на таймлайне хранятся в БИТАХ, не в секундах.
 */

export const PROJECT_FORMAT_VERSION = 1;

export type NoteName =
  | 'C' | 'C#' | 'D' | 'D#' | 'E' | 'F'
  | 'F#' | 'G' | 'G#' | 'A' | 'A#' | 'B';

export type ScaleMode = 'major' | 'minor' | 'phrygian' | 'pentatonic_minor';

export interface MusicalScale {
  root: NoteName;
  mode: ScaleMode;
  label: string;
}

export type TrackType = 'beat' | 'melody' | 'vocal_enjoykin' | 'meme_sfx' | 'jam';

export type AssetSourceKind = 'audio' | 'video' | 'generated';

export interface MediaAsset {
  id: string;
  name: string;
  path: string;
  originalPath: string;
  sourceKind: AssetSourceKind;
  generatedFile?: string;
  bundledFile?: string;
  starterSample?: string;
  instrument?: InstrumentSequence;
  durationSeconds: number;
  sampleRate: number;
  channels: number;
  peaks: number[];
  peaksPerSecond: number;
}

export interface TrackEffect {
  id: string;
  presetId: string;
  enabled: boolean;
  intensity: number;
}

export interface EnjoykinPitchPoint {
  beatOffset: number;
  semitone: number;
}

export interface EnjoykinData {
  autoTuneEnabled: boolean;
  targetNote?: string;
  pitchCurve?: EnjoykinPitchPoint[];
}

export interface AudioClip {
  id: string;
  assetId: string;
  name: string;
  startBeat: number;
  durationBeats: number;
  offsetSeconds: number;
  gain: number;
  fadeInBeats: number;
  fadeOutBeats: number;
  loop: boolean;
  playbackRate: number;
  pitchSemitones: number;
  preservePitch: boolean;
  enjoykinData?: EnjoykinData;
}

export interface Track {
  id: string;
  name: string;
  type: TrackType;
  volume: number;
  pan: number;
  muted: boolean;
  solo: boolean;
  effects: TrackEffect[];
  clips: AudioClip[];
}

export interface JamPadSlot {
  id: string;
  label: string;
  assetId: string | null;
  color: string;
  loopBars: number;
  group: string | null;
}

export interface BeatStep {
  active: boolean;
  velocity: number;
}

export interface BeatLane {
  id: string;
  name: string;
  assetId: string | null;
  steps: BeatStep[];
  gain: number;
  muted: boolean;
}

export interface BeatPattern {
  id: string;
  name: string;
  stepCount: number;
  lanes: BeatLane[];
}

export interface Project {
  id: string;
  name: string;
  version: number;
  bpm: number;
  masterVolume?: number;
  timeSignature: [number, number];
  musicalScale: MusicalScale;
  tracks: Track[];
  assets: MediaAsset[];
  jamPads: JamPadSlot[];
  beatPatterns: BeatPattern[];
}
