import type { VisualizerScene } from '../visualizer';
import type { InstrumentSequence } from './instrument';

/**
 * Единый контракт данных проекта BeatCut (.bcut = JSON этого формата).
 * ВАЖНО: все позиции клипов на таймлайне хранятся в БИТАХ, не в секундах.
 */

export const PROJECT_FORMAT_VERSION = 1;

export type NoteName =
  | 'C' | 'C#' | 'D' | 'D#' | 'E' | 'F'
  | 'F#' | 'G' | 'G#' | 'A' | 'A#' | 'B';

export type ScaleMode =
  | 'major'
  | 'minor'
  | 'harmonic_minor'
  | 'melodic_minor'
  | 'dorian'
  | 'phrygian'
  | 'lydian'
  | 'mixolydian'
  | 'locrian'
  | 'pentatonic_minor'
  | 'blues'
  | 'chromatic';

export interface MusicalScale {
  root: NoteName;
  mode: ScaleMode;
  label: string;
}

export type TrackType = 'video' | 'beat' | 'melody' | 'vocal_enjoykin' | 'meme_sfx' | 'jam';

export type AssetSourceKind = 'audio' | 'video' | 'generated';

export type SynthDrumKind = 'kick' | 'snare' | 'hihat' | 'clap';

export type VideoFilterPreset = 'none' | 'bw' | 'warm' | 'cool' | 'contrast' | 'vivid' | 'vignette';

export interface ClipVideoSettings {
  enabled: boolean;
  muted?: boolean;
  opacity?: number;
  filter?: VideoFilterPreset;
  fit?: 'contain' | 'cover';
  pulseToBeat?: boolean;
  zoom?: number;
  endZoom?: number;
}

export type TrackBusGroup = 'master' | 'drums' | 'bass' | 'vocal' | 'synth';

export type AutomationParam = 'volume' | 'pan' | 'filterCutoff' | 'reverbSend' | 'delaySend' | 'parallelMix';

export type CurveShape='linear'|'exponential'|'smooth'|'bezier';
export interface AutomationPoint {
  curve?:CurveShape;
  c1?:number;
  c2?:number;
  beat: number;
  value: number;
}

export interface TrackAutomationLane {
  param: AutomationParam;
  enabled: boolean;
  points: AutomationPoint[];
  links?: AutomationParam[];
}

export interface TrackRoutingSettings {
  busGroup: TrackBusGroup;
  reverbSend: number; // 0..1
  delaySend: number; // 0..1
  sidechainSourceTrackId?: string | null;
  sidechainSources?:string[];
  reverbPre?:boolean;
  delayPre?:boolean;
  parallelMix?:number;
  sidechainAmount?: number; // 0..1
  filterCutoffHz?: number; // 120..20000
}

export interface EqBand { hz:number; gainDb:number; q:number }
export interface TrackEqSettings {
  bands?: EqBand[];
  enabled: boolean;
  highPassHz: number;
  lowDb: number;
  lowMidDb: number;
  midDb: number;
  highMidDb: number;
  highDb: number;
}

export interface TrackCompressorSettings {
  manual?: boolean;
  thresholdDb?: number;
  ratio?: number;
  attackMs?: number;
  releaseMs?: number;
  kneeDb?: number;
  makeupDb?: number;
  mix?: number;
  enabled: boolean;
  amount: number; // 0..1
}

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
  beatPattern?: BeatPattern;
  durationSeconds: number;
  sampleRate: number;
  channels: number;
  peaks: number[];
  peaksPerSecond: number;
}

export interface TrackEffect {
  branch?:'A'|'B';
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
  video?: ClipVideoSettings;
  midiData?: InstrumentSequence;
  formantPreserve?: boolean;
  pan?: number;
  reverse?: boolean;
  mono?: boolean;
  phaseInvert?: boolean;
  fadeInCurve?: 'linear' | 'exp' | 'log' | 's-curve';
  fadeOutCurve?: 'linear' | 'exp' | 'log' | 's-curve';
  stretchMode?: 'auto' | 'percussive' | 'melodic' | 'speech' | 'resample';
  muted?: boolean;
  color?: string;
}

export interface Track {
  nativeFX?: import('../nativeFX').NativeFX;
  frozenSource?: { id: string; muted: boolean; solo: boolean };
  id: string;
  name: string;
  type: TrackType;
  volume: number;
  pan: number;
  muted: boolean;
  solo: boolean;
  locked?: boolean;
  color?: string;
  effects: TrackEffect[];
  programFX?: import('../dspProgram').DSPProgram;
  bypassProgramFX?: boolean;
  dsp?: import('../trackDSP').TrackDSP;
  eq?: TrackEqSettings;
  compressor?: TrackCompressorSettings;
  routing?: TrackRoutingSettings;
  automation?: TrackAutomationLane[];
  clips: AudioClip[];
}

export interface JamPadSlot {
  id: string;
  label: string;
  assetId: string | null;
  color: string;
  loopBars: number;
  group: string | null;
  volume?: number;
}

export interface BeatStep {
  active: boolean;
  velocity: number;
  roll?: 1 | 2 | 3 | 4;
}

export interface BeatLane {
  id: string;
  name: string;
  kind?: SynthDrumKind;
  assetId: string | null;
  steps: BeatStep[];
  gain: number;
  muted: boolean;
}

export interface BeatPattern {
  id: string;
  name: string;
  stepCount: number;
  swing?: number;
  lanes: BeatLane[];
}

export interface ProjectSectionMarker {
  id: string;
  label: string;
  beat: number;
  lengthBeats?: number;
  color?: string;
}

export interface ProjectAutoComposerMeta {
  version: string;
  seed: string;
  genre: string;
  secondaryGenre?: string;
  moods: string[];
  bpm: number;
  durationSec: number;
  energyCurve: number[];
  generatedAt: number;
  lockedTrackIds?: string[];
  introId?: string;
  decisions?: Array<{ id: string; label: string; source: string; reason: string }>;
}

export interface Project {
  id: string;
  name: string;
  version: number;
  bpm: number;
  masterVolume?: number;
  gameAudio?:import('../gameAudio').GameSettings;
  mixer?:import('../mixer').Mixer;
  visualizer?: VisualizerScene;
  timeSignature: [number, number];
  musicalScale: MusicalScale;
  tracks: Track[];
  assets: MediaAsset[];
  jamPads: JamPadSlot[];
  beatPatterns: BeatPattern[];
  sections?: ProjectSectionMarker[];
  autoComposer?: ProjectAutoComposerMeta;
}
