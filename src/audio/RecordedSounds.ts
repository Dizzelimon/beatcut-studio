import manifest from './recorded-sounds.json';
import { AudioEngine } from './AudioEngine';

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
const buffers = new Map<string, Promise<AudioBuffer>>();
const CACHE_SIZE = 24;

export function loadRecordedBuffer(id: string): Promise<AudioBuffer> {
  const cached = buffers.get(id);
  if (cached) {
    buffers.delete(id);
    buffers.set(id, cached);
    return cached;
  }
  const sample = RECORDED_BY_ID.get(id);
  if (!sample) return Promise.reject(new Error('Звук не найден'));
  const task = (async () => {
    const bytes = await window.bcut.readRecordedSound(sample.file);
    if (!bytes) throw new Error('Не удалось прочитать звук');
    return AudioEngine.instance.decode(bytes);
  })();
  buffers.set(id, task);
  if (buffers.size > CACHE_SIZE) {
    const oldest = buffers.keys().next().value;
    if (oldest) buffers.delete(oldest);
  }
  void task.catch(() => { if (buffers.get(id) === task) buffers.delete(id); });
  return task;
}
