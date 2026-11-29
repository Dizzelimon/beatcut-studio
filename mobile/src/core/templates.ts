export interface MobileTemplate {
  id: string;
  title: string;
  description: string;
  bpm: number;
  scaleIndex: number;
  presetId: string;
  synthPresetIndex: number;
  bassDegrees: number[];
  addEffectId?: string;
}

export const MOBILE_TEMPLATES: MobileTemplate[] = [
  {
    id: 'lofi_chill',
    title: 'Лоу-фай за 1 клик',
    description: 'Бит 82 BPM + мягкий бас и клавиши под вокал.',
    bpm: 82,
    scaleIndex: 2,
    presetId: 'coffee',
    synthPresetIndex: 0,
    bassDegrees: [0, 3, 2, 4],
    addEffectId: 'lofi_vinyl',
  },
  {
    id: 'phonk_drift',
    title: 'Фонк-ремикс',
    description: 'Ритм 154 BPM, плотный 808-бас и драйв для Enjoykin.',
    bpm: 154,
    scaleIndex: 3,
    presetId: 'drive',
    synthPresetIndex: 2,
    bassDegrees: [0, 0, 1, 4],
    addEffectId: 'phonk_drive',
  },
  {
    id: 'trap_hit',
    title: 'Трэп-старт',
    description: '140 BPM трэп-бит, глубокий 808 и дорожка под голос.',
    bpm: 140,
    scaleIndex: 0,
    presetId: 'low-end',
    synthPresetIndex: 1,
    bassDegrees: [0, 0, 3, 4],
  },
];
