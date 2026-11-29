import manifest from './recorded-sounds.json';

export const SOUND_CATEGORIES = [
  ['drums', 'Ударные'], ['percussion', 'Перкуссия'], ['bass', 'Басы и 808'],
  ['keys', 'Клавиши'], ['guitar', 'Гитары и духовые'], ['loops', 'Лупы'], ['effects', 'Атмосфера и эффекты'],
] as const;

export interface SoundLoop {
  bpm: number;
  beats: number;
  key?: string;
}

export interface RecordedSound {
  id: string;
  name: string;
  category: (typeof SOUND_CATEGORIES)[number][0];
  author: string;
  source: string;
  license: 'CC0-1.0';
  file: string;
  rootMidi?: number;
  loop?: SoundLoop;
}

export const RECORDED_SOUNDS = manifest as RecordedSound[];
export const RECORDED_BY_ID = new Map(RECORDED_SOUNDS.map((sound) => [sound.id, sound]));
