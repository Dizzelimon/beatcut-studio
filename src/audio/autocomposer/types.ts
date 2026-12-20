import {
  defaultCompositionConfig as defaults,
  type CompositionConfig as Base,
  type ComposedSong as Song,
} from '@shared/sound/composer/types';
import type { InstrumentNote, InstrumentPatch } from '@shared/types/instrument';
import type { BeatPattern } from '@shared/types/project';
export * from '@shared/sound/composer/types';
export const AUTOCOMPOSER_VERSION = '5.0.0';
export interface Reference {
  energy: number[];
  density?: number[];
  rhythm: number[];
  low: number;
  air: number;
  drop: number;
  swing: number;
}
export interface CompositionConfig extends Base {
  player?: 'auto' | 'electronic' | 'guitar' | 'keys' | 'wind' | 'strings';
  grooveWeight?: number;
  formWeight?: number;
  energyWeight?: number;
  toneWeight?: number;
  memory?: number;
  densityWeight?: number;
  dialogue?: number;
  breath?: number;
  loop?: boolean;
  skipIntro?: boolean;
  drops?: number;
  noDrums?: boolean;
  noBass?: boolean;
  noLead?: boolean;
  chordBars?: number;
  naturalKit?: boolean;
  reference?: Reference;
  followGroove?: boolean;
  followForm?: boolean;
  followTone?: boolean;
  guide?: InstrumentNote[];
  sourceBeat?: BeatPattern;
  sourcePatch?: InstrumentPatch;
  extend?: boolean;
}
export interface ComposedSong extends Song {
  config: CompositionConfig;
}
export type Lock = 'melody' | 'bass' | 'chords' | 'drums' | 'transitions';
export type Part = Lock | 'intro' | 'sound_design';
export function defaultCompositionConfig(c: Partial<CompositionConfig> = {}): CompositionConfig {
  return { ...defaults(), title: 'Мой трек', memory: 0.72, dialogue: 0.62, breath: 0.62, aggression: 0.53, ...c };
}
export function barWidth([n, d]: [number, number]) {
  return (n * 4) / d;
}
export function newSeed() {
  return 'bc-' + crypto.randomUUID().slice(0, 8);
}
