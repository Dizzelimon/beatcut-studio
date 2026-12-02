import type { IntroId } from './intro';
import type { TransitionFxKind } from '../transitionFx';
import type { InstrumentNote, InstrumentPatch } from '@shared/types/instrument';
import type { NoteName, ScaleMode, TrackAutomationLane, TrackBusGroup, TrackEqSettings, TrackType } from '@shared/types/project';

export const AUTOCOMPOSER_VERSION = '2.0.0';
export const PPQ = 960;

export type GenreId =
  | 'dubstep' | 'brostep' | 'melodic_dubstep'
  | 'dnb' | 'neurofunk' | 'liquid_dnb' | 'jungle'
  | 'phonk' | 'drift_phonk' | 'brazilian_phonk' | 'memphis_phonk'
  | 'trap' | 'dark_trap' | 'drill' | 'uk_drill'
  | 'hip_hop' | 'boom_bap' | 'lofi_hiphop'
  | 'house' | 'deep_house' | 'tech_house' | 'progressive_house'
  | 'techno' | 'hard_techno' | 'trance' | 'psytrance'
  | 'edm' | 'future_bass'
  | 'synthwave' | 'retrowave' | 'darkwave'
  | 'ambient' | 'chillout'
  | 'breakbeat' | 'uk_garage' | 'hyperpop' | 'pop_instrumental'
  | 'cinematic' | 'orchestral_hybrid' | 'industrial' | 'experimental';

export type MoodId =
  | 'aggressive' | 'dark' | 'melancholic' | 'anxious' | 'epic'
  | 'atmospheric' | 'energetic' | 'happy' | 'calm' | 'relaxing'
  | 'nostalgic' | 'mysterious' | 'futuristic' | 'dramatic' | 'romantic'
  | 'emotional' | 'motivational' | 'chaotic' | 'cinematic' | 'cold'
  | 'warm' | 'euphoric';

export type GenerationMode = 'fast' | 'balanced' | 'creative' | 'pro' | 'experimental';

export type SectionType =
  | 'intro' | 'verse' | 'main_theme' | 'build_up' | 'pre_drop'
  | 'drop' | 'breakdown' | 'bridge' | 'interlude' | 'climax' | 'second_drop' | 'outro';

export type DrumRole = 'kick' | 'snare' | 'clap' | 'hat_closed' | 'hat_open' | 'perc' | 'crash' | 'ride';
export type BassStyle = 'sub' | '808' | 'reese' | 'wobble' | 'growl' | 'acid' | 'rolling' | 'pluck' | 'distorted' | 'fm' | 'synth';
export type RhythmFeel = 'halftime' | 'four_on_floor' | 'trap' | 'drill' | 'breakbeat' | 'boom_bap' | 'phonk' | 'garage' | 'ambient' | 'psy';

export interface CompositionConfig {
  title: string;
  intro?: IntroId;
  genre: GenreId;
  secondaryGenre?: GenreId;
  genreBlend: number; // 0..1 (weight of secondaryGenre)
  durationSeconds: number;
  targetBars?: number;
  bpm: number | 'auto';
  timeSignature: [number, number];
  moods: MoodId[];
  intensity: number;       // 0..1
  complexity: number;      // 0..1
  rootNote: NoteName | 'auto';
  scaleMode: ScaleMode | 'auto';
  harmonicComplexity: number; // 0..1
  dissonance: number;         // 0..1
  chordCount: number;         // 2..8
  melodyDensity: number;      // 0..1
  syncopation: number;        // 0..1
  creativity: number;         // 0..1
  variation: number;          // 0..1
  humanization: number;       // 0..1
  atmosphere: number;         // 0..1
  aggression: number;         // 0..1
  fxAmount: number;           // 0..1
  transitionIntensity: number;// 0..1
  mode: GenerationMode;
  seed: string;
  enabledInstruments: string[]; // empty = auto by genre
  customEnergyCurve?: number[];
  videoMarkersSec?: number[];
}

export interface GenreProfile {
  id: GenreId;
  label: string;
  category: 'Bass' | 'Phonk & Hip-Hop' | 'Club & Electronic' | 'Retro & Chill' | 'Cinematic & Exp';
  bpmRange: [number, number];
  defaultBpm: number;
  preferredScales: ScaleMode[];
  rhythmFeel: RhythmFeel;
  bassStyle: BassStyle;
  secondaryBassStyle?: BassStyle;
  leadRole: 'synth_lead' | 'cowbell' | 'pluck' | 'bell' | 'piano' | 'strings' | 'brass' | 'arp' | 'acid';
  chordComplexity: number; // 0..1
  syncopation: number;     // 0..1
  swing: number;           // 0..0.35
  sidechainDepth: number;  // 0..0.9
  drive: number;           // 0..1
  reverb: number;          // 0..1
  hasDrop: boolean;
  typicalStructure: SectionType[];
  drumDensity: number;     // 0..1
}

export interface MoodEffect {
  id: MoodId;
  label: string;
  scaleBias: ScaleMode[];
  tensionDelta: number;    // -0.4..0.5
  brightnessDelta: number; // -0.4..0.4
  densityDelta: number;    // -0.35..0.35
  reverbDelta: number;     // -0.2..0.45
  driveDelta: number;      // -0.2..0.45
  noteLengthMult: number;  // 0.6..1.8
  tempoBias: number;       // -12..12 BPM
}

export interface CompositionSection {
  id: string;
  type: SectionType;
  label: string;
  startBar: number;
  bars: number;
  energy: number; // 0.1..1.0
  hasDrums: boolean;
  hasBass: boolean;
  hasLead: boolean;
  hasCounter: boolean;
  hasChords: boolean;
  hasArp: boolean;
  hasPad: boolean;
  isSecondClimax?: boolean;
}

export interface ChordEvent {
  bar: number;
  durationBars: number;
  rootMidi: number;
  degree: number;
  quality: 'maj' | 'min' | 'dim' | 'aug' | 'sus2' | 'sus4' | 'maj7' | 'min7' | 'dom7' | 'add9';
  notes: number[]; // voiced MIDI notes (with Voice Leading)
  bassMidi: number;
}

export interface DrumHit {
  role: DrumRole;
  step: number;     // 16th-note step from start of section/song
  velocity: number; // 0.1..1
  microShift?: number; // -0.15..0.15 of a step
  roll?: 1 | 2 | 3 | 4;
}

export interface TransitionEvent {
  type: TransitionFxKind | 'impact';
  reason: string;
  beat: number;
  durationBeats: number;
  intensity: number;
}

export interface ComposedMidiTrack {
  id: string;
  role: 'lead' | 'counter' | 'chords' | 'arp' | 'pad' | 'bass' | 'bass_response' | 'cowbell' | 'fx_synth';
  name: string;
  trackType: TrackType;
  busGroup: TrackBusGroup;
  color: string;
  patch: InstrumentPatch;
  notes: InstrumentNote[];
  volume: number;
  pan: number;
  sidechainAmount: number;
  reverbSend: number;
  delaySend: number;
  eq: TrackEqSettings;
  automation: TrackAutomationLane[];
}

export interface EvaluationReport {
  overall: number; // 0..100
  genreMatch: number;
  harmonyScore: number;
  melodyScore: number;
  rhythmScore: number;
  arrangementScore: number;
  mixScore: number;
  notes: string[];
}

export interface ComposedSong {
  id: string;
  introId: IntroId;
  regeneration?: number;
  version: string;
  config: CompositionConfig;
  resolvedBpm: number;
  resolvedRoot: NoteName;
  resolvedScale: ScaleMode;
  totalBars: number;
  totalBeats: number;
  durationSeconds: number;
  sections: CompositionSection[];
  chords: ChordEvent[];
  drumHits: DrumHit[];
  transitions: TransitionEvent[];
  midiTracks: ComposedMidiTrack[];
  evaluation: EvaluationReport;
  createdAt: number;
}

export interface GenerationProgress {
  percent: number;
  stage: string;
}

/**
 * Детерминированный генератор случайных чисел (FNV-1a хэш + Mulberry32).
 * Одинаковый seed всегда даёт идентичную последовательность.
 */
export class SeededRandom {
  private state: number;

  constructor(seed: string | number) {
    const str = String(seed);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    this.state = (h >>> 0) || 0x9e3779b9;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  int(min: number, max: number): number {
    return Math.floor(this.range(min, max + 1));
  }

  chance(prob: number): boolean {
    return this.next() < prob;
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length) % items.length];
  }

  weightedPick<T>(items: ReadonlyArray<{ item: T; weight: number }>): T {
    const total = items.reduce((s, e) => s + Math.max(0, e.weight), 0);
    if (total <= 0) return items[0].item;
    let r = this.next() * total;
    for (const e of items) {
      r -= Math.max(0, e.weight);
      if (r <= 0) return e.item;
    }
    return items[items.length - 1].item;
  }

  fork(salt: string): SeededRandom {
    return new SeededRandom(`${this.state}:${salt}`);
  }
}

export function stepsToTicks(steps: number): number {
  return Math.round((steps * PPQ) / 4);
}

export function ticksToBeats(ticks: number): number {
  return ticks / PPQ;
}

export function beatsToSeconds(beats: number, bpm: number): number {
  return (beats * 60) / Math.max(40, Math.min(240, bpm));
}

export function defaultCompositionConfig(overrides: Partial<CompositionConfig> = {}): CompositionConfig {
  return {
    title: 'Новый AI-трек',
    genre: 'dubstep',
    genreBlend: 0,
    durationSeconds: 120,
    bpm: 'auto',
    timeSignature: [4, 4],
    moods: ['dark', 'aggressive'],
    intensity: 0.78,
    complexity: 0.65,
    rootNote: 'auto',
    scaleMode: 'auto',
    harmonicComplexity: 0.55,
    dissonance: 0.3,
    chordCount: 4,
    melodyDensity: 0.6,
    syncopation: 0.5,
    creativity: 0.7,
    variation: 0.65,
    humanization: 0.35,
    atmosphere: 0.5,
    aggression: 0.65,
    fxAmount: 0.55,
    transitionIntensity: 0.7,
    mode: 'pro',
    seed: `bc-${Math.random().toString(36).slice(2, 8)}`,
    enabledInstruments: [],
    ...overrides,
  };
}
