import { clamp } from '@shared/defaults';
import type { CompositionConfig, GenreId, GenreProfile, MoodEffect, MoodId, SectionType } from './types';

const DROP_STRUCT: SectionType[] = ['intro', 'verse', 'build_up', 'pre_drop', 'drop', 'breakdown', 'build_up', 'second_drop', 'outro'];
const PHONK_STRUCT: SectionType[] = ['intro', 'main_theme', 'drop', 'breakdown', 'second_drop', 'outro'];
const CLUB_STRUCT: SectionType[] = ['intro', 'verse', 'build_up', 'drop', 'breakdown', 'main_theme', 'second_drop', 'outro'];
const CHILL_STRUCT: SectionType[] = ['intro', 'verse', 'main_theme', 'bridge', 'climax', 'outro'];

export const GENRE_PROFILES: Record<GenreId, GenreProfile> = {
  dubstep: {
    id: 'dubstep', label: 'Dubstep', category: 'Bass', bpmRange: [138, 150], defaultBpm: 145,
    preferredScales: ['minor', 'phrygian', 'harmonic_minor'], rhythmFeel: 'halftime',
    bassStyle: 'wobble', secondaryBassStyle: 'growl', leadRole: 'synth_lead',
    chordComplexity: 0.45, syncopation: 0.65, swing: 0.04, sidechainDepth: 0.72, drive: 0.72, reverb: 0.38,
    hasDrop: true, typicalStructure: DROP_STRUCT, drumDensity: 0.75,
  },
  brostep: {
    id: 'brostep', label: 'Brostep', category: 'Bass', bpmRange: [140, 152], defaultBpm: 148,
    preferredScales: ['phrygian', 'minor', 'locrian'], rhythmFeel: 'halftime',
    bassStyle: 'growl', secondaryBassStyle: 'fm', leadRole: 'synth_lead',
    chordComplexity: 0.35, syncopation: 0.78, swing: 0.02, sidechainDepth: 0.8, drive: 0.88, reverb: 0.3,
    hasDrop: true, typicalStructure: DROP_STRUCT, drumDensity: 0.85,
  },
  melodic_dubstep: {
    id: 'melodic_dubstep', label: 'Melodic Dubstep', category: 'Bass', bpmRange: [138, 150], defaultBpm: 142,
    preferredScales: ['minor', 'major', 'lydian'], rhythmFeel: 'halftime',
    bassStyle: 'reese', secondaryBassStyle: 'wobble', leadRole: 'synth_lead',
    chordComplexity: 0.78, syncopation: 0.45, swing: 0.02, sidechainDepth: 0.65, drive: 0.45, reverb: 0.65,
    hasDrop: true, typicalStructure: DROP_STRUCT, drumDensity: 0.68,
  },
  dnb: {
    id: 'dnb', label: 'Drum and Bass', category: 'Bass', bpmRange: [168, 178], defaultBpm: 174,
    preferredScales: ['minor', 'dorian', 'phrygian'], rhythmFeel: 'breakbeat',
    bassStyle: 'reese', secondaryBassStyle: 'rolling', leadRole: 'pluck',
    chordComplexity: 0.6, syncopation: 0.75, swing: 0.06, sidechainDepth: 0.55, drive: 0.5, reverb: 0.4,
    hasDrop: true, typicalStructure: DROP_STRUCT, drumDensity: 0.88,
  },
  neurofunk: {
    id: 'neurofunk', label: 'Neurofunk', category: 'Bass', bpmRange: [170, 178], defaultBpm: 174,
    preferredScales: ['phrygian', 'locrian', 'harmonic_minor'], rhythmFeel: 'breakbeat',
    bassStyle: 'growl', secondaryBassStyle: 'reese', leadRole: 'synth_lead',
    chordComplexity: 0.5, syncopation: 0.85, swing: 0.03, sidechainDepth: 0.65, drive: 0.82, reverb: 0.28,
    hasDrop: true, typicalStructure: DROP_STRUCT, drumDensity: 0.92,
  },
  liquid_dnb: {
    id: 'liquid_dnb', label: 'Liquid DnB', category: 'Bass', bpmRange: [168, 176], defaultBpm: 172,
    preferredScales: ['dorian', 'major', 'minor'], rhythmFeel: 'breakbeat',
    bassStyle: 'sub', secondaryBassStyle: 'rolling', leadRole: 'piano',
    chordComplexity: 0.85, syncopation: 0.55, swing: 0.08, sidechainDepth: 0.42, drive: 0.18, reverb: 0.68,
    hasDrop: true, typicalStructure: CLUB_STRUCT, drumDensity: 0.76,
  },
  jungle: {
    id: 'jungle', label: 'Jungle', category: 'Bass', bpmRange: [160, 172], defaultBpm: 165,
    preferredScales: ['minor', 'dorian', 'pentatonic_minor'], rhythmFeel: 'breakbeat',
    bassStyle: 'sub', secondaryBassStyle: '808', leadRole: 'piano',
    chordComplexity: 0.6, syncopation: 0.9, swing: 0.12, sidechainDepth: 0.35, drive: 0.35, reverb: 0.52,
    hasDrop: true, typicalStructure: CLUB_STRUCT, drumDensity: 0.9,
  },
  phonk: {
    id: 'phonk', label: 'Phonk', category: 'Phonk & Hip-Hop', bpmRange: [122, 138], defaultBpm: 130,
    preferredScales: ['phrygian', 'harmonic_minor', 'minor'], rhythmFeel: 'phonk',
    bassStyle: 'distorted', secondaryBassStyle: '808', leadRole: 'cowbell',
    chordComplexity: 0.3, syncopation: 0.55, swing: 0.08, sidechainDepth: 0.58, drive: 0.78, reverb: 0.32,
    hasDrop: true, typicalStructure: PHONK_STRUCT, drumDensity: 0.76,
  },
  drift_phonk: {
    id: 'drift_phonk', label: 'Drift Phonk', category: 'Phonk & Hip-Hop', bpmRange: [128, 145], defaultBpm: 136,
    preferredScales: ['phrygian', 'harmonic_minor'], rhythmFeel: 'phonk',
    bassStyle: 'distorted', secondaryBassStyle: '808', leadRole: 'cowbell',
    chordComplexity: 0.25, syncopation: 0.62, swing: 0.04, sidechainDepth: 0.7, drive: 0.9, reverb: 0.25,
    hasDrop: true, typicalStructure: PHONK_STRUCT, drumDensity: 0.84,
  },
  brazilian_phonk: {
    id: 'brazilian_phonk', label: 'Brazilian Phonk', category: 'Phonk & Hip-Hop', bpmRange: [130, 142], defaultBpm: 134,
    preferredScales: ['phrygian', 'minor'], rhythmFeel: 'phonk',
    bassStyle: 'distorted', secondaryBassStyle: 'fm', leadRole: 'cowbell',
    chordComplexity: 0.2, syncopation: 0.78, swing: 0.02, sidechainDepth: 0.75, drive: 0.95, reverb: 0.22,
    hasDrop: true, typicalStructure: PHONK_STRUCT, drumDensity: 0.88,
  },
  memphis_phonk: {
    id: 'memphis_phonk', label: 'Memphis Phonk', category: 'Phonk & Hip-Hop', bpmRange: [115, 132], defaultBpm: 124,
    preferredScales: ['minor', 'harmonic_minor', 'blues'], rhythmFeel: 'trap',
    bassStyle: '808', secondaryBassStyle: 'sub', leadRole: 'bell',
    chordComplexity: 0.45, syncopation: 0.5, swing: 0.14, sidechainDepth: 0.4, drive: 0.55, reverb: 0.48,
    hasDrop: false, typicalStructure: PHONK_STRUCT, drumDensity: 0.68,
  },
  trap: {
    id: 'trap', label: 'Trap', category: 'Phonk & Hip-Hop', bpmRange: [130, 152], defaultBpm: 140,
    preferredScales: ['minor', 'harmonic_minor', 'phrygian'], rhythmFeel: 'trap',
    bassStyle: '808', leadRole: 'bell',
    chordComplexity: 0.45, syncopation: 0.65, swing: 0.05, sidechainDepth: 0.48, drive: 0.45, reverb: 0.42,
    hasDrop: true, typicalStructure: PHONK_STRUCT, drumDensity: 0.72,
  },
  dark_trap: {
    id: 'dark_trap', label: 'Dark Trap', category: 'Phonk & Hip-Hop', bpmRange: [128, 148], defaultBpm: 138,
    preferredScales: ['phrygian', 'harmonic_minor', 'locrian'], rhythmFeel: 'trap',
    bassStyle: '808', secondaryBassStyle: 'distorted', leadRole: 'bell',
    chordComplexity: 0.4, syncopation: 0.68, swing: 0.03, sidechainDepth: 0.55, drive: 0.68, reverb: 0.5,
    hasDrop: true, typicalStructure: PHONK_STRUCT, drumDensity: 0.74,
  },
  drill: {
    id: 'drill', label: 'Drill', category: 'Phonk & Hip-Hop', bpmRange: [138, 146], defaultBpm: 142,
    preferredScales: ['harmonic_minor', 'phrygian', 'minor'], rhythmFeel: 'drill',
    bassStyle: '808', leadRole: 'piano',
    chordComplexity: 0.45, syncopation: 0.85, swing: 0.04, sidechainDepth: 0.52, drive: 0.58, reverb: 0.44,
    hasDrop: true, typicalStructure: PHONK_STRUCT, drumDensity: 0.76,
  },
  uk_drill: {
    id: 'uk_drill', label: 'UK Drill', category: 'Phonk & Hip-Hop', bpmRange: [140, 146], defaultBpm: 143,
    preferredScales: ['harmonic_minor', 'phrygian'], rhythmFeel: 'drill',
    bassStyle: '808', leadRole: 'strings',
    chordComplexity: 0.5, syncopation: 0.9, swing: 0.05, sidechainDepth: 0.58, drive: 0.62, reverb: 0.48,
    hasDrop: true, typicalStructure: PHONK_STRUCT, drumDensity: 0.8,
  },
  hip_hop: {
    id: 'hip_hop', label: 'Hip-Hop', category: 'Phonk & Hip-Hop', bpmRange: [85, 102], defaultBpm: 94,
    preferredScales: ['minor', 'dorian', 'pentatonic_minor'], rhythmFeel: 'boom_bap',
    bassStyle: 'sub', leadRole: 'piano',
    chordComplexity: 0.65, syncopation: 0.5, swing: 0.16, sidechainDepth: 0.35, drive: 0.25, reverb: 0.35,
    hasDrop: false, typicalStructure: CHILL_STRUCT, drumDensity: 0.62,
  },
  boom_bap: {
    id: 'boom_bap', label: 'Boom Bap', category: 'Phonk & Hip-Hop', bpmRange: [84, 96], defaultBpm: 90,
    preferredScales: ['dorian', 'minor', 'blues'], rhythmFeel: 'boom_bap',
    bassStyle: 'synth', leadRole: 'piano',
    chordComplexity: 0.75, syncopation: 0.58, swing: 0.22, sidechainDepth: 0.3, drive: 0.32, reverb: 0.3,
    hasDrop: false, typicalStructure: CHILL_STRUCT, drumDensity: 0.65,
  },
  lofi_hiphop: {
    id: 'lofi_hiphop', label: 'Lo-Fi Hip-Hop', category: 'Retro & Chill', bpmRange: [70, 86], defaultBpm: 78,
    preferredScales: ['dorian', 'major', 'minor'], rhythmFeel: 'boom_bap',
    bassStyle: 'sub', leadRole: 'piano',
    chordComplexity: 0.9, syncopation: 0.4, swing: 0.24, sidechainDepth: 0.28, drive: 0.18, reverb: 0.58,
    hasDrop: false, typicalStructure: CHILL_STRUCT, drumDensity: 0.52,
  },
  house: {
    id: 'house', label: 'House', category: 'Club & Electronic', bpmRange: [120, 128], defaultBpm: 124,
    preferredScales: ['minor', 'dorian', 'major'], rhythmFeel: 'four_on_floor',
    bassStyle: 'pluck', leadRole: 'piano',
    chordComplexity: 0.72, syncopation: 0.52, swing: 0.1, sidechainDepth: 0.68, drive: 0.25, reverb: 0.42,
    hasDrop: true, typicalStructure: CLUB_STRUCT, drumDensity: 0.74,
  },
  deep_house: {
    id: 'deep_house', label: 'Deep House', category: 'Club & Electronic', bpmRange: [118, 124], defaultBpm: 121,
    preferredScales: ['dorian', 'minor'], rhythmFeel: 'four_on_floor',
    bassStyle: 'sub', secondaryBassStyle: 'pluck', leadRole: 'pluck',
    chordComplexity: 0.85, syncopation: 0.46, swing: 0.12, sidechainDepth: 0.62, drive: 0.15, reverb: 0.62,
    hasDrop: true, typicalStructure: CLUB_STRUCT, drumDensity: 0.64,
  },
  tech_house: {
    id: 'tech_house', label: 'Tech House', category: 'Club & Electronic', bpmRange: [124, 130], defaultBpm: 126,
    preferredScales: ['phrygian', 'minor', 'dorian'], rhythmFeel: 'four_on_floor',
    bassStyle: 'rolling', leadRole: 'pluck',
    chordComplexity: 0.35, syncopation: 0.66, swing: 0.14, sidechainDepth: 0.74, drive: 0.42, reverb: 0.3,
    hasDrop: true, typicalStructure: CLUB_STRUCT, drumDensity: 0.82,
  },
  progressive_house: {
    id: 'progressive_house', label: 'Progressive House', category: 'Club & Electronic', bpmRange: [124, 130], defaultBpm: 128,
    preferredScales: ['major', 'minor', 'lydian'], rhythmFeel: 'four_on_floor',
    bassStyle: 'rolling', leadRole: 'synth_lead',
    chordComplexity: 0.75, syncopation: 0.42, swing: 0.02, sidechainDepth: 0.72, drive: 0.28, reverb: 0.6,
    hasDrop: true, typicalStructure: CLUB_STRUCT, drumDensity: 0.72,
  },
  techno: {
    id: 'techno', label: 'Techno', category: 'Club & Electronic', bpmRange: [130, 140], defaultBpm: 134,
    preferredScales: ['phrygian', 'minor', 'locrian'], rhythmFeel: 'four_on_floor',
    bassStyle: 'rolling', secondaryBassStyle: 'acid', leadRole: 'acid',
    chordComplexity: 0.25, syncopation: 0.58, swing: 0.03, sidechainDepth: 0.76, drive: 0.65, reverb: 0.45,
    hasDrop: true, typicalStructure: CLUB_STRUCT, drumDensity: 0.84,
  },
  hard_techno: {
    id: 'hard_techno', label: 'Hard Techno', category: 'Club & Electronic', bpmRange: [142, 156], defaultBpm: 148,
    preferredScales: ['phrygian', 'locrian', 'chromatic'], rhythmFeel: 'four_on_floor',
    bassStyle: 'distorted', secondaryBassStyle: 'acid', leadRole: 'acid',
    chordComplexity: 0.2, syncopation: 0.65, swing: 0.0, sidechainDepth: 0.85, drive: 0.92, reverb: 0.38,
    hasDrop: true, typicalStructure: DROP_STRUCT, drumDensity: 0.92,
  },
  trance: {
    id: 'trance', label: 'Trance', category: 'Club & Electronic', bpmRange: [134, 142], defaultBpm: 138,
    preferredScales: ['minor', 'harmonic_minor', 'major'], rhythmFeel: 'four_on_floor',
    bassStyle: 'rolling', leadRole: 'arp',
    chordComplexity: 0.78, syncopation: 0.38, swing: 0.0, sidechainDepth: 0.74, drive: 0.25, reverb: 0.68,
    hasDrop: true, typicalStructure: CLUB_STRUCT, drumDensity: 0.76,
  },
  psytrance: {
    id: 'psytrance', label: 'Psytrance', category: 'Club & Electronic', bpmRange: [138, 148], defaultBpm: 142,
    preferredScales: ['phrygian', 'harmonic_minor'], rhythmFeel: 'psy',
    bassStyle: 'rolling', secondaryBassStyle: 'acid', leadRole: 'acid',
    chordComplexity: 0.3, syncopation: 0.6, swing: 0.0, sidechainDepth: 0.78, drive: 0.5, reverb: 0.45,
    hasDrop: true, typicalStructure: CLUB_STRUCT, drumDensity: 0.84,
  },
  edm: {
    id: 'edm', label: 'EDM / Big Room', category: 'Club & Electronic', bpmRange: [126, 132], defaultBpm: 128,
    preferredScales: ['minor', 'major'], rhythmFeel: 'four_on_floor',
    bassStyle: 'synth', leadRole: 'synth_lead',
    chordComplexity: 0.62, syncopation: 0.45, swing: 0.0, sidechainDepth: 0.78, drive: 0.42, reverb: 0.55,
    hasDrop: true, typicalStructure: DROP_STRUCT, drumDensity: 0.78,
  },
  future_bass: {
    id: 'future_bass', label: 'Future Bass', category: 'Bass', bpmRange: [140, 160], defaultBpm: 150,
    preferredScales: ['major', 'lydian', 'minor'], rhythmFeel: 'halftime',
    bassStyle: '808', secondaryBassStyle: 'sub', leadRole: 'synth_lead',
    chordComplexity: 0.9, syncopation: 0.62, swing: 0.06, sidechainDepth: 0.76, drive: 0.3, reverb: 0.6,
    hasDrop: true, typicalStructure: DROP_STRUCT, drumDensity: 0.68,
  },
  synthwave: {
    id: 'synthwave', label: 'Synthwave', category: 'Retro & Chill', bpmRange: [96, 118], defaultBpm: 108,
    preferredScales: ['minor', 'dorian', 'major'], rhythmFeel: 'four_on_floor',
    bassStyle: 'rolling', leadRole: 'synth_lead',
    chordComplexity: 0.72, syncopation: 0.35, swing: 0.02, sidechainDepth: 0.58, drive: 0.3, reverb: 0.64,
    hasDrop: false, typicalStructure: CHILL_STRUCT, drumDensity: 0.66,
  },
  retrowave: {
    id: 'retrowave', label: 'Retrowave', category: 'Retro & Chill', bpmRange: [100, 122], defaultBpm: 114,
    preferredScales: ['major', 'mixolydian', 'minor'], rhythmFeel: 'four_on_floor',
    bassStyle: 'rolling', leadRole: 'arp',
    chordComplexity: 0.7, syncopation: 0.32, swing: 0.02, sidechainDepth: 0.55, drive: 0.25, reverb: 0.62,
    hasDrop: false, typicalStructure: CHILL_STRUCT, drumDensity: 0.68,
  },
  darkwave: {
    id: 'darkwave', label: 'Darkwave', category: 'Retro & Chill', bpmRange: [108, 128], defaultBpm: 118,
    preferredScales: ['harmonic_minor', 'phrygian', 'minor'], rhythmFeel: 'four_on_floor',
    bassStyle: 'reese', leadRole: 'synth_lead',
    chordComplexity: 0.6, syncopation: 0.4, swing: 0.0, sidechainDepth: 0.5, drive: 0.52, reverb: 0.7,
    hasDrop: false, typicalStructure: CHILL_STRUCT, drumDensity: 0.64,
  },
  ambient: {
    id: 'ambient', label: 'Ambient', category: 'Retro & Chill', bpmRange: [60, 88], defaultBpm: 72,
    preferredScales: ['lydian', 'dorian', 'major', 'minor'], rhythmFeel: 'ambient',
    bassStyle: 'sub', leadRole: 'bell',
    chordComplexity: 0.85, syncopation: 0.2, swing: 0.0, sidechainDepth: 0.1, drive: 0.05, reverb: 0.88,
    hasDrop: false, typicalStructure: CHILL_STRUCT, drumDensity: 0.15,
  },
  chillout: {
    id: 'chillout', label: 'Chillout', category: 'Retro & Chill', bpmRange: [82, 104], defaultBpm: 92,
    preferredScales: ['dorian', 'major', 'pentatonic_minor'], rhythmFeel: 'boom_bap',
    bassStyle: 'sub', leadRole: 'pluck',
    chordComplexity: 0.8, syncopation: 0.35, swing: 0.12, sidechainDepth: 0.25, drive: 0.1, reverb: 0.72,
    hasDrop: false, typicalStructure: CHILL_STRUCT, drumDensity: 0.44,
  },
  breakbeat: {
    id: 'breakbeat', label: 'Breakbeat', category: 'Club & Electronic', bpmRange: [126, 138], defaultBpm: 132,
    preferredScales: ['minor', 'dorian', 'mixolydian'], rhythmFeel: 'breakbeat',
    bassStyle: 'acid', secondaryBassStyle: 'reese', leadRole: 'synth_lead',
    chordComplexity: 0.5, syncopation: 0.78, swing: 0.1, sidechainDepth: 0.52, drive: 0.55, reverb: 0.36,
    hasDrop: true, typicalStructure: CLUB_STRUCT, drumDensity: 0.82,
  },
  uk_garage: {
    id: 'uk_garage', label: 'UK Garage', category: 'Club & Electronic', bpmRange: [128, 136], defaultBpm: 132,
    preferredScales: ['dorian', 'minor', 'major'], rhythmFeel: 'garage',
    bassStyle: 'pluck', secondaryBassStyle: 'sub', leadRole: 'piano',
    chordComplexity: 0.82, syncopation: 0.86, swing: 0.22, sidechainDepth: 0.55, drive: 0.25, reverb: 0.45,
    hasDrop: true, typicalStructure: CLUB_STRUCT, drumDensity: 0.74,
  },
  hyperpop: {
    id: 'hyperpop', label: 'Hyperpop', category: 'Cinematic & Exp', bpmRange: [148, 175], defaultBpm: 162,
    preferredScales: ['major', 'lydian', 'minor'], rhythmFeel: 'trap',
    bassStyle: 'distorted', secondaryBassStyle: '808', leadRole: 'synth_lead',
    chordComplexity: 0.72, syncopation: 0.72, swing: 0.02, sidechainDepth: 0.74, drive: 0.8, reverb: 0.42,
    hasDrop: true, typicalStructure: DROP_STRUCT, drumDensity: 0.84,
  },
  pop_instrumental: {
    id: 'pop_instrumental', label: 'Pop Instrumental', category: 'Cinematic & Exp', bpmRange: [105, 126], defaultBpm: 118,
    preferredScales: ['major', 'minor'], rhythmFeel: 'four_on_floor',
    bassStyle: 'pluck', leadRole: 'piano',
    chordComplexity: 0.65, syncopation: 0.38, swing: 0.04, sidechainDepth: 0.45, drive: 0.15, reverb: 0.45,
    hasDrop: false, typicalStructure: CHILL_STRUCT, drumDensity: 0.64,
  },
  cinematic: {
    id: 'cinematic', label: 'Cinematic', category: 'Cinematic & Exp', bpmRange: [76, 118], defaultBpm: 96,
    preferredScales: ['minor', 'harmonic_minor', 'dorian'], rhythmFeel: 'halftime',
    bassStyle: 'reese', secondaryBassStyle: 'sub', leadRole: 'strings',
    chordComplexity: 0.82, syncopation: 0.32, swing: 0.0, sidechainDepth: 0.22, drive: 0.22, reverb: 0.8,
    hasDrop: true, typicalStructure: CHILL_STRUCT, drumDensity: 0.54,
  },
  orchestral_hybrid: {
    id: 'orchestral_hybrid', label: 'Orchestral Hybrid', category: 'Cinematic & Exp', bpmRange: [108, 136], defaultBpm: 124,
    preferredScales: ['minor', 'harmonic_minor', 'phrygian'], rhythmFeel: 'halftime',
    bassStyle: 'reese', secondaryBassStyle: 'distorted', leadRole: 'brass',
    chordComplexity: 0.84, syncopation: 0.48, swing: 0.0, sidechainDepth: 0.42, drive: 0.48, reverb: 0.74,
    hasDrop: true, typicalStructure: DROP_STRUCT, drumDensity: 0.7,
  },
  industrial: {
    id: 'industrial', label: 'Industrial', category: 'Cinematic & Exp', bpmRange: [118, 138], defaultBpm: 128,
    preferredScales: ['phrygian', 'locrian', 'chromatic'], rhythmFeel: 'four_on_floor',
    bassStyle: 'distorted', secondaryBassStyle: 'fm', leadRole: 'acid',
    chordComplexity: 0.3, syncopation: 0.62, swing: 0.0, sidechainDepth: 0.68, drive: 0.94, reverb: 0.5,
    hasDrop: true, typicalStructure: DROP_STRUCT, drumDensity: 0.86,
  },
  experimental: {
    id: 'experimental', label: 'Experimental Electronic', category: 'Cinematic & Exp', bpmRange: [95, 165], defaultBpm: 128,
    preferredScales: ['lydian', 'locrian', 'melodic_minor', 'chromatic'], rhythmFeel: 'breakbeat',
    bassStyle: 'fm', secondaryBassStyle: 'wobble', leadRole: 'bell',
    chordComplexity: 0.85, syncopation: 0.82, swing: 0.08, sidechainDepth: 0.5, drive: 0.55, reverb: 0.62,
    hasDrop: true, typicalStructure: DROP_STRUCT, drumDensity: 0.72,
  },
};

export const GENRE_LIST: GenreProfile[] = Object.values(GENRE_PROFILES);

export function blendGenreProfiles(primary: GenreProfile, secondary?: GenreProfile, ratio = 0): GenreProfile {
  if (!secondary || secondary.id === primary.id || ratio <= 0.02) return primary;
  const w = clamp(ratio, 0, 1);
  const inv = 1 - w;
  return {
    ...primary,
    label: `${primary.label} × ${secondary.label}`,
    bpmRange: [
      Math.round(primary.bpmRange[0] * inv + secondary.bpmRange[0] * w),
      Math.round(primary.bpmRange[1] * inv + secondary.bpmRange[1] * w),
    ],
    defaultBpm: Math.round(primary.defaultBpm * inv + secondary.defaultBpm * w),
    preferredScales: Array.from(new Set([...primary.preferredScales, ...secondary.preferredScales])),
    rhythmFeel: w > 0.55 ? secondary.rhythmFeel : primary.rhythmFeel,
    bassStyle: primary.bassStyle,
    secondaryBassStyle: secondary.bassStyle,
    leadRole: w > 0.48 ? secondary.leadRole : primary.leadRole,
    chordComplexity: primary.chordComplexity * inv + secondary.chordComplexity * w,
    syncopation: primary.syncopation * inv + secondary.syncopation * w,
    swing: primary.swing * inv + secondary.swing * w,
    sidechainDepth: primary.sidechainDepth * inv + secondary.sidechainDepth * w,
    drive: primary.drive * inv + secondary.drive * w,
    reverb: primary.reverb * inv + secondary.reverb * w,
    hasDrop: primary.hasDrop || secondary.hasDrop,
    drumDensity: primary.drumDensity * inv + secondary.drumDensity * w,
  };
}

export const MOOD_PROFILES: Record<MoodId, MoodEffect> = {
  aggressive: { id: 'aggressive', label: 'Агрессивное', scaleBias: ['phrygian', 'locrian', 'minor'], tensionDelta: 0.4, brightnessDelta: 0.25, densityDelta: 0.25, reverbDelta: -0.1, driveDelta: 0.4, noteLengthMult: 0.72, tempoBias: 6 },
  dark: { id: 'dark', label: 'Мрачное', scaleBias: ['phrygian', 'harmonic_minor', 'minor'], tensionDelta: 0.35, brightnessDelta: -0.32, densityDelta: 0.05, reverbDelta: 0.15, driveDelta: 0.22, noteLengthMult: 1.05, tempoBias: -2 },
  melancholic: { id: 'melancholic', label: 'Меланхоличное', scaleBias: ['minor', 'dorian'], tensionDelta: 0.15, brightnessDelta: -0.22, densityDelta: -0.15, reverbDelta: 0.28, driveDelta: -0.1, noteLengthMult: 1.35, tempoBias: -6 },
  anxious: { id: 'anxious', label: 'Тревожное', scaleBias: ['locrian', 'harmonic_minor', 'phrygian'], tensionDelta: 0.48, brightnessDelta: 0.1, densityDelta: 0.2, reverbDelta: 0.12, driveDelta: 0.18, noteLengthMult: 0.75, tempoBias: 4 },
  epic: { id: 'epic', label: 'Эпическое', scaleBias: ['minor', 'harmonic_minor', 'dorian'], tensionDelta: 0.22, brightnessDelta: 0.22, densityDelta: 0.2, reverbDelta: 0.35, driveDelta: 0.15, noteLengthMult: 1.3, tempoBias: 2 },
  atmospheric: { id: 'atmospheric', label: 'Атмосферное', scaleBias: ['lydian', 'dorian', 'minor'], tensionDelta: 0.05, brightnessDelta: -0.05, densityDelta: -0.22, reverbDelta: 0.42, driveDelta: -0.15, noteLengthMult: 1.65, tempoBias: -4 },
  energetic: { id: 'energetic', label: 'Энергичное', scaleBias: ['minor', 'major', 'mixolydian'], tensionDelta: 0.12, brightnessDelta: 0.3, densityDelta: 0.28, reverbDelta: -0.05, driveDelta: 0.2, noteLengthMult: 0.8, tempoBias: 6 },
  happy: { id: 'happy', label: 'Весёлое', scaleBias: ['major', 'lydian', 'mixolydian'], tensionDelta: -0.28, brightnessDelta: 0.32, densityDelta: 0.15, reverbDelta: 0.05, driveDelta: -0.12, noteLengthMult: 0.9, tempoBias: 4 },
  calm: { id: 'calm', label: 'Спокойное', scaleBias: ['major', 'dorian', 'pentatonic_minor'], tensionDelta: -0.32, brightnessDelta: -0.15, densityDelta: -0.3, reverbDelta: 0.25, driveDelta: -0.2, noteLengthMult: 1.5, tempoBias: -8 },
  relaxing: { id: 'relaxing', label: 'Расслабляющее', scaleBias: ['lydian', 'major', 'dorian'], tensionDelta: -0.35, brightnessDelta: -0.2, densityDelta: -0.32, reverbDelta: 0.35, driveDelta: -0.2, noteLengthMult: 1.65, tempoBias: -10 },
  nostalgic: { id: 'nostalgic', label: 'Ностальгическое', scaleBias: ['dorian', 'major', 'minor'], tensionDelta: 0.05, brightnessDelta: -0.12, densityDelta: -0.08, reverbDelta: 0.28, driveDelta: 0.05, noteLengthMult: 1.25, tempoBias: -4 },
  mysterious: { id: 'mysterious', label: 'Загадочное', scaleBias: ['harmonic_minor', 'dorian', 'lydian'], tensionDelta: 0.28, brightnessDelta: -0.18, densityDelta: -0.12, reverbDelta: 0.34, driveDelta: 0.0, noteLengthMult: 1.2, tempoBias: -3 },
  futuristic: { id: 'futuristic', label: 'Футуристическое', scaleBias: ['lydian', 'phrygian', 'melodic_minor'], tensionDelta: 0.2, brightnessDelta: 0.28, densityDelta: 0.12, reverbDelta: 0.22, driveDelta: 0.18, noteLengthMult: 0.95, tempoBias: 3 },
  dramatic: { id: 'dramatic', label: 'Драматическое', scaleBias: ['harmonic_minor', 'minor'], tensionDelta: 0.34, brightnessDelta: 0.05, densityDelta: 0.1, reverbDelta: 0.3, driveDelta: 0.15, noteLengthMult: 1.25, tempoBias: 0 },
  romantic: { id: 'romantic', label: 'Романтическое', scaleBias: ['major', 'lydian', 'minor'], tensionDelta: -0.12, brightnessDelta: 0.05, densityDelta: -0.14, reverbDelta: 0.32, driveDelta: -0.18, noteLengthMult: 1.4, tempoBias: -6 },
  emotional: { id: 'emotional', label: 'Эмоциональное', scaleBias: ['minor', 'major', 'dorian'], tensionDelta: 0.18, brightnessDelta: 0.1, densityDelta: 0.05, reverbDelta: 0.32, driveDelta: 0.0, noteLengthMult: 1.3, tempoBias: -2 },
  motivational: { id: 'motivational', label: 'Мотивационное', scaleBias: ['major', 'mixolydian', 'minor'], tensionDelta: -0.08, brightnessDelta: 0.26, densityDelta: 0.18, reverbDelta: 0.15, driveDelta: 0.08, noteLengthMult: 1.0, tempoBias: 4 },
  chaotic: { id: 'chaotic', label: 'Хаотичное', scaleBias: ['locrian', 'chromatic', 'phrygian'], tensionDelta: 0.5, brightnessDelta: 0.2, densityDelta: 0.35, reverbDelta: 0.05, driveDelta: 0.38, noteLengthMult: 0.65, tempoBias: 8 },
  cinematic: { id: 'cinematic', label: 'Кинематографичное', scaleBias: ['minor', 'harmonic_minor', 'dorian'], tensionDelta: 0.24, brightnessDelta: 0.0, densityDelta: -0.05, reverbDelta: 0.4, driveDelta: 0.08, noteLengthMult: 1.5, tempoBias: -4 },
  cold: { id: 'cold', label: 'Холодное', scaleBias: ['phrygian', 'minor', 'lydian'], tensionDelta: 0.18, brightnessDelta: 0.22, densityDelta: -0.12, reverbDelta: 0.32, driveDelta: 0.05, noteLengthMult: 1.15, tempoBias: -2 },
  warm: { id: 'warm', label: 'Тёплое', scaleBias: ['major', 'dorian', 'pentatonic_minor'], tensionDelta: -0.2, brightnessDelta: -0.16, densityDelta: -0.05, reverbDelta: 0.22, driveDelta: 0.08, noteLengthMult: 1.2, tempoBias: -3 },
  euphoric: { id: 'euphoric', label: 'Эйфорическое', scaleBias: ['major', 'lydian'], tensionDelta: -0.15, brightnessDelta: 0.36, densityDelta: 0.22, reverbDelta: 0.35, driveDelta: 0.08, noteLengthMult: 1.1, tempoBias: 5 },
};

export const MOOD_LIST: MoodEffect[] = Object.values(MOOD_PROFILES);

export function combineMoods(moodIds: MoodId[]): MoodEffect {
  const list = moodIds.map((id) => MOOD_PROFILES[id]).filter(Boolean);
  if (list.length === 0) return MOOD_PROFILES.dark;
  const n = list.length;
  const scales: MoodEffect['scaleBias'] = [];
  for (const m of list) scales.push(...m.scaleBias);
  return {
    id: list[0].id,
    label: list.map((m) => m.label).join(' + '),
    scaleBias: Array.from(new Set(scales)),
    tensionDelta: clamp(list.reduce((s, m) => s + m.tensionDelta, 0) / n, -0.4, 0.5),
    brightnessDelta: clamp(list.reduce((s, m) => s + m.brightnessDelta, 0) / n, -0.4, 0.4),
    densityDelta: clamp(list.reduce((s, m) => s + m.densityDelta, 0) / n, -0.35, 0.35),
    reverbDelta: clamp(list.reduce((s, m) => s + m.reverbDelta, 0) / n, -0.2, 0.45),
    driveDelta: clamp(list.reduce((s, m) => s + m.driveDelta, 0) / n, -0.2, 0.45),
    noteLengthMult: clamp(list.reduce((s, m) => s + m.noteLengthMult, 0) / n, 0.6, 1.8),
    tempoBias: Math.round(list.reduce((s, m) => s + m.tempoBias, 0) / n),
  };
}

/**
 * Локальный парсер текстового описания композиции (RU + EN) на базе правил, словарей и синонимов.
 */
export function parseCompositionPrompt(prompt: string): Partial<CompositionConfig> {
  const text = prompt.toLowerCase();
  const out: Partial<CompositionConfig> = {};

  // 1. Genre detection (longest/specific first)
  const genrePatterns: Array<[RegExp, GenreId]> = [
    [/melodic\s*dubstep|мелодич\w*\s*дабстеп/, 'melodic_dubstep'],
    [/brostep|бростеп/, 'brostep'],
    [/dubstep|дабстеп/, 'dubstep'],
    [/drift\s*phonk|дрифт\s*фонк/, 'drift_phonk'],
    [/brazilian\s*phonk|бразиль\w*\s*фонк/, 'brazilian_phonk'],
    [/memphis\s*phonk|мемфис\s*фонк/, 'memphis_phonk'],
    [/phonk|фонк/, 'phonk'],
    [/neurofunk|нейрофанк/, 'neurofunk'],
    [/liquid\s*(dnb|drum)|ликвид/, 'liquid_dnb'],
    [/drum\s*(and|&|n)\s*bass|dnb|днб|драм\s*н\s*бэйс/, 'dnb'],
    [/jungle|джангл/, 'jungle'],
    [/uk\s*drill|юк\s*дрилл/, 'uk_drill'],
    [/drill|дрилл/, 'drill'],
    [/dark\s*trap|дарк\s*трэп|мрачн\w*\s*трэп/, 'dark_trap'],
    [/trap|трэп/, 'trap'],
    [/lo-?fi|лоу-?фай|лофи/, 'lofi_hiphop'],
    [/boom\s*bap|бум\s*бэп/, 'boom_bap'],
    [/hip-?hop|хип-?хоп|рэп/, 'hip_hop'],
    [/deep\s*house|дип\s*хаус/, 'deep_house'],
    [/tech\s*house|тек\s*хаус/, 'tech_house'],
    [/progressive\s*house|прогрессив\s*хаус/, 'progressive_house'],
    [/house|хаус/, 'house'],
    [/hard\s*techno|хард\s*техно/, 'hard_techno'],
    [/techno|техно/, 'techno'],
    [/psytrance|псайтранс/, 'psytrance'],
    [/trance|транс/, 'trance'],
    [/future\s*bass|фьючер\s*бас/, 'future_bass'],
    [/synthwave|синтвейв/, 'synthwave'],
    [/retrowave|ретровейв/, 'retrowave'],
    [/darkwave|дарквейв/, 'darkwave'],
    [/ambient|эмбиент/, 'ambient'],
    [/chillout|чиллаут|чилл/, 'chillout'],
    [/uk\s*garage|гэридж/, 'uk_garage'],
    [/breakbeat|брейкбит/, 'breakbeat'],
    [/hyperpop|гиперпоп/, 'hyperpop'],
    [/orchestral|оркестр/, 'orchestral_hybrid'],
    [/cinematic|кинематограф|саундтрек/, 'cinematic'],
    [/industrial|индастриал/, 'industrial'],
    [/experimental|эксперимент/, 'experimental'],
    [/edm|едм/, 'edm'],
    [/pop|поп/, 'pop_instrumental'],
  ];

  const matchedGenres: GenreId[] = [];
  for (const [rx, gid] of genrePatterns) {
    if (rx.test(text) && !matchedGenres.includes(gid)) matchedGenres.push(gid);
  }
  if (matchedGenres.length > 0) out.genre = matchedGenres[0];
  if (matchedGenres.length > 1) {
    out.secondaryGenre = matchedGenres[1];
    out.genreBlend = 0.4;
  }

  // 2. BPM detection
  const bpmMatch = /(\d{2,3})\s*(bpm|бпм|уд\/мин)/.exec(text) ?? /(?:темп|bpm)\s*(\d{2,3})/.exec(text);
  if (bpmMatch) {
    const val = Number(bpmMatch[1] || bpmMatch[2]);
    if (val >= 60 && val <= 200) out.bpm = val;
  }

  // 3. Duration detection
  const minMatch = /(\d+(?:[.,]\d+)?)\s*(?:мин|min)/.exec(text);
  const secMatch = /(\d+)\s*(?:сек|sec)/.exec(text);
  if (minMatch) {
    out.durationSeconds = clamp(Math.round(Number(minMatch[1].replace(',', '.')) * 60), 15, 600);
  } else if (secMatch) {
    out.durationSeconds = clamp(Number(secMatch[1]), 15, 600);
  }

  // 4. Moods detection
  const moodPatterns: Array<[RegExp, MoodId]> = [
    [/агрессив|жёстк|жестк|злой|тяжёл|тяжел|aggressive|heavy/, 'aggressive'],
    [/мрачн|тёмн|темн|dark|evil/, 'dark'],
    [/меланхол|грустн|печаль|sad|melanchol/, 'melancholic'],
    [/тревож|напряж|anxious|tense/, 'anxious'],
    [/эпич|мощн|epic/, 'epic'],
    [/атмосфер|воздуш|космос|atmospher|space/, 'atmospheric'],
    [/энерг|драйв|кач|boing|energetic/, 'energetic'],
    [/весёл|весел|радост|happy|bright/, 'happy'],
    [/спокойн|тих|calm/, 'calm'],
    [/расслаб|мягк|relax|chill/, 'relaxing'],
    [/ностальг|ретро|nostalg|retro/, 'nostalgic'],
    [/загадоч|таинств|myster/, 'mysterious'],
    [/футурист|кибер|cyber|futur/, 'futuristic'],
    [/драмат|dramat/, 'dramatic'],
    [/романт|нежно|romant/, 'romantic'],
    [/эмоцион|мелодич|emotion|melodic/, 'emotional'],
    [/мотивац|вдохнов|motivat/, 'motivational'],
    [/хаот|безум|chaotic/, 'chaotic'],
    [/кино|кинематограф|cinematic/, 'cinematic'],
    [/холод|ледян|cold|icy/, 'cold'],
    [/тёпл|тепл|warm/, 'warm'],
    [/эйфор|euphor/, 'euphoric'],
  ];
  const moods: MoodId[] = [];
  for (const [rx, mid] of moodPatterns) {
    if (rx.test(text)) moods.push(mid);
  }
  if (moods.length > 0) out.moods = moods.slice(0, 4);

  // 5. Intensity / Melodic second half / Drops
  if (/тяжёл\w*\s*бас|тяжел\w*\s*бас|жирн\w*\s*бас|heavy\s*bass/.test(text)) {
    out.aggression = 0.85;
    out.intensity = 0.88;
  }
  if (/мелодич\w*\s*(втор|част)|melodic/.test(text)) {
    out.melodyDensity = 0.78;
    out.harmonicComplexity = 0.72;
  }
  if (/дв\w*\s*drop|дв\w*\s*дроп|two\s*drop|2\s*drop|2\s*дроп/.test(text)) {
    out.durationSeconds = Math.max(out.durationSeconds ?? 150, 150);
  }
  if (/профессионал|pro\b/.test(text)) out.mode = 'pro';
  if (/эксперимент|experimental/.test(text)) out.mode = 'experimental';

  return out;
}
