import {
  PROJECT_FORMAT_VERSION,
  type AudioClip,
  type MusicalScale,
  type Project,
  type Track,
  type TrackCompressorSettings,
  type TrackEqSettings,
  type TrackType,
} from './types/project';

export const MIN_BPM = 60;
export const MAX_BPM = 200;
export const DEFAULT_BPM = 120;
export const MIN_CLIP_BEATS = 0.25;

export const DEFAULT_TRACK_EQ: TrackEqSettings = {
  enabled: false,
  highPassHz: 20,
  lowDb: 0,
  lowMidDb: 0,
  midDb: 0,
  highMidDb: 0,
  highDb: 0,
};

export const DEFAULT_TRACK_COMPRESSOR: TrackCompressorSettings = {
  enabled: false,
  amount: 0.35,
};

export function createId(prefix = 'id'): string {
  const rnd =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rnd}`;
}

export const clamp = (v: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, v));

export const MOOD_PRESETS: MusicalScale[] = [
  { root: 'C', mode: 'minor', label: 'Грустный / До минор' },
  { root: 'C', mode: 'major', label: 'Весёлый / До мажор' },
  { root: 'A', mode: 'minor', label: 'Лирика / Ля минор' },
  { root: 'E', mode: 'phrygian', label: 'Тёмный / Ми фригийский' },
  { root: 'D', mode: 'pentatonic_minor', label: 'Простой хит / Ре пентатоника' },
  { root: 'G', mode: 'major', label: 'Светлый / Соль мажор' },
];

export interface TrackTypeMeta {
  label: string;
  icon: 'Film' | 'Drum' | 'Piano' | 'Mic' | 'Laugh' | 'Grid3x3';
  color: string;
}

export const TRACK_CUSTOM_COLORS = [
  '#A855F7', '#FF7A3D', '#3D9BFF', '#FF4FA3', '#FFC93D', '#3DDC97', '#22D3EE', '#F43F5E',
] as const;

export const TRACK_TYPE_META: Record<TrackType, TrackTypeMeta> = {
  video: { label: 'Видео', icon: 'Film', color: '#A855F7' },
  beat: { label: 'Бит', icon: 'Drum', color: '#FF7A3D' },
  melody: { label: 'Мелодия', icon: 'Piano', color: '#3D9BFF' },
  vocal_enjoykin: { label: 'Голос', icon: 'Mic', color: '#FF4FA3' },
  meme_sfx: { label: 'Звуковые эффекты', icon: 'Laugh', color: '#FFC93D' },
  jam: { label: 'Джем', icon: 'Grid3x3', color: '#3DDC97' },
};

export function createTrack(type: TrackType, name?: string): Track {
  return {
    id: createId('trk'),
    name: name ?? TRACK_TYPE_META[type].label,
    type,
    volume: 1,
    pan: 0,
    muted: false,
    solo: false,
    effects: [],
    eq: { ...DEFAULT_TRACK_EQ },
    compressor: { ...DEFAULT_TRACK_COMPRESSOR },
    clips: [],
  };
}

export function createClipDefaults(
  assetId: string,
  name: string,
  startBeat: number,
  durationBeats: number,
): AudioClip {
  return {
    id: createId('clp'),
    assetId,
    name,
    startBeat,
    durationBeats,
    offsetSeconds: 0,
    gain: 1,
    fadeInBeats: 0,
    fadeOutBeats: 0,
    loop: false,
    playbackRate: 1,
    pitchSemitones: 0,
    preservePitch: true,
  };
}

export function createEmptyProject(name = 'Мой первый бит'): Project {
  return {
    id: createId('prj'),
    name,
    version: PROJECT_FORMAT_VERSION,
    bpm: DEFAULT_BPM,
    timeSignature: [4, 4],
    musicalScale: MOOD_PRESETS[0],
    tracks: [createTrack('beat'), createTrack('meme_sfx')],
    assets: [],
    jamPads: [],
    beatPatterns: [],
  };
}
