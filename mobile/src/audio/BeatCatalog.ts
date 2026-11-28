import type { BeatLane, BeatPattern } from '@shared/types/project';
import { createId } from '@shared/defaults';

export const BEAT_GENRES = ['Хип-хоп', 'Трэп', 'Фонк', 'Лоу-фай', 'Танцевальные', 'Брейки'] as const;
export type BeatGenre = (typeof BEAT_GENRES)[number];

export interface BeatPreset {
  id: string;
  name: string;
  genre: BeatGenre;
  bpm: number;
  hits: readonly [number[], number[], number[], number[]];
}

const preset = (id: string, name: string, genre: BeatGenre, bpm: number, hits: BeatPreset['hits']): BeatPreset =>
  ({ id, name, genre, bpm, hits });

export const BEAT_PRESETS: readonly BeatPreset[] = [
  preset('city', 'Ночной район', 'Хип-хоп', 92, [[0,6,8,14], [4,12], [0,2,4,6,8,10,12,14], [15]]),
  preset('boom-bap', 'Бум-бэп', 'Хип-хоп', 88, [[0,3,7,10], [4,12], [0,2,5,6,8,10,13,14], [12]]),
  preset('sidewalk', 'На районе', 'Хип-хоп', 98, [[0,2,7,8,11], [4,12,15], [0,3,6,8,10,14], [4,12]]),
  preset('west', 'Западный вайб', 'Хип-хоп', 104, [[0,5,8,10,14], [4,12], [1,3,5,7,9,11,13,15], [6,14]]),
  preset('low-end', 'Низкий пролёт', 'Трэп', 140, [[0,3,7,10], [8], [0,2,4,6,7,8,10,11,12,14,15], [8,15]]),
  preset('hat-roll', 'Россыпь хэтов', 'Трэп', 150, [[0,5,11,14], [8], [0,2,4,6,8,10,12,13,14,15], [7,8]]),
  preset('dark-trap', 'Чёрный лёд', 'Трэп', 132, [[0,2,6,11,13], [8,15], [1,3,4,6,7,9,10,12,14], [8]]),
  preset('bounce', 'Прыжок', 'Трэп', 156, [[0,3,6,10,12], [8], [0,4,5,6,8,11,12,13,15], [3,8,14]]),
  preset('drive', 'Ночной дрифт', 'Фонк', 162, [[0,4,8,12], [4,12], [2,3,6,7,10,11,14,15], [4,12]]),
  preset('garage', 'Гаражный фонк', 'Фонк', 148, [[0,3,8,10], [4,12], [0,2,3,6,8,10,11,14], [0,6,12,14]]),
  preset('neon', 'Неон', 'Фонк', 174, [[0,4,7,8,11,12], [4,12], [2,6,9,10,14], [3,4,12,15]]),
  preset('haze', 'Туман над трассой', 'Фонк', 137, [[0,5,8,11,15], [4,12], [0,2,6,7,8,10,14,15], [2,7,10,13]]),
  preset('rain', 'Дождь за окном', 'Лоу-фай', 76, [[0,7,10], [4,12], [0,3,6,8,11,14], []]),
  preset('coffee', 'Кофе с утра', 'Лоу-фай', 82, [[0,3,8,11], [4,11,12], [2,5,7,10,13,15], []]),
  preset('vinyl', 'Старый винил', 'Лоу-фай', 70, [[0,6,9,14], [4,12], [0,2,5,7,8,11,13,15], [11]]),
  preset('sunday', 'Поздний завтрак', 'Лоу-фай', 85, [[0,7,8], [4,12,15], [1,4,6,9,12,14], [8]]),
  preset('house', 'Ночной хаус', 'Танцевальные', 124, [[0,4,8,12], [4,12], [2,6,10,14], [4,12]]),
  preset('techno', 'Пульс техно', 'Танцевальные', 136, [[0,4,8,12], [4,12], [1,2,5,6,9,10,13,14], [3,7,11,15]]),
  preset('disco', 'Диско-пятница', 'Танцевальные', 116, [[0,4,8,12,15], [4,12], [0,2,4,6,8,10,12,14,15], [6,13]]),
  preset('dem-bow', 'Летний дембоу', 'Танцевальные', 100, [[0,4,8,12], [3,7,11,15], [0,2,4,6,8,10,12,14], [3,7,11,15]]),
  preset('dnb', 'Драм-н-бейс', 'Брейки', 172, [[0,10], [4,12], [0,2,4,6,8,10,12,14,15], [7,12]]),
  preset('jungle', 'Джангл', 'Брейки', 168, [[0,6,10,13], [4,7,12,15], [1,2,5,8,9,11,14], [3,12]]),
  preset('breakbeat', 'Ломаный ритм', 'Брейки', 128, [[0,3,9,14], [4,12], [0,2,5,6,8,11,13,15], [4,7,15]]),
  preset('ukg', 'Гараж 2-step', 'Брейки', 132, [[0,7,10,14], [4,12], [2,5,7,9,11,14,15], [4,12]]),
];

const DRUM_NAMES = ['Бочка (Kick)', 'Снейр (Snare)', 'Хай-хэт (Hat)', 'Клэп'];
const LANE_GAINS = [0.8, 0.66, 0.64, 0.50];

export function makeCatalogPattern(preset: BeatPreset, existing?: BeatPattern): BeatPattern {
  const lanes: BeatLane[] = preset.hits.map((hits, index) => {
    const accents = new Set(hits);
    return {
      id: createId('ln'),
      name: DRUM_NAMES[index],
      assetId: null,
      gain: LANE_GAINS[index],
      muted: false,
      steps: Array.from({ length: 16 }, (_, step) => ({
        active: accents.has(step),
        velocity: step % 4 === 0 ? 1 : step % 2 === 0 ? 0.83 : 0.68,
      })),
    };
  });
  return { id: existing?.id ?? createId('pat'), name: preset.name, stepCount: 16, lanes: [...lanes, ...(existing?.lanes.slice(4) ?? [])] };
}
