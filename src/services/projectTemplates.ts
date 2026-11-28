import { BEAT_PRESETS, makeCatalogPattern } from '@audio/BeatCatalog';
import { renderBeatPatternToBuffer } from '@audio/BeatMakerEngine';
import { renderInstrument, INSTRUMENT_PRESETS } from '@audio/InstrumentEngine';
import { scaleDegreeToMidi } from '@audio/dsp/MusicTheory';
import { MOOD_PRESETS, createClipDefaults, createTrack } from '@shared/defaults';
import { useProjectStore } from '@store/useProjectStore';
import { toast, useUIStore } from '@store/useUIStore';
import { registerGeneratedBuffer } from './mediaService';
import { loadStarterPack } from './starterPackService';

export interface ProjectTemplate {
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

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'lofi_chill',
    title: 'Лоу-фай за 1 клик',
    description: 'Уютный бит 82 BPM + мягкий бас и клавиши — идеально, чтобы добавить голос.',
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
    description: 'Агрессивный ритм 154 BPM, плотный 808-бас и драйв. Кидай фразу в Enjoykin!',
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
    description: 'Качающий 140 BPM трэп-бит, глубокий 808 и место под вокал.',
    bpm: 140,
    scaleIndex: 0,
    presetId: 'low-end',
    synthPresetIndex: 1,
    bassDegrees: [0, 0, 3, 4],
  },
];

export async function applyProjectTemplate(template: ProjectTemplate): Promise<void> {
  const store = useProjectStore.getState();
  const ui = useUIStore.getState();
  const scale = MOOD_PRESETS[template.scaleIndex] ?? MOOD_PRESETS[0];
  const preset = BEAT_PRESETS.find((p) => p.id === template.presetId) ?? BEAT_PRESETS[0];
  const pattern = makeCatalogPattern(preset);

  try {
    const beatBuf = await renderBeatPatternToBuffer(pattern, template.bpm, 2);
    const instPreset = INSTRUMENT_PRESETS[template.synthPresetIndex] ?? INSTRUMENT_PRESETS[0];
    const sequence = {
      name: instPreset.name,
      patch: structuredClone(instPreset.patch),
      bars: 2,
      notes: template.bassDegrees.flatMap((deg, barIdx) => [
        { midi: scaleDegreeToMidi(scale, deg, template.synthPresetIndex === 0 ? 4 : 2), startStep: barIdx * 8, lengthSteps: 6, velocity: 0.85 },
        { midi: scaleDegreeToMidi(scale, deg + 2, template.synthPresetIndex === 0 ? 4 : 2), startStep: barIdx * 8 + 6, lengthSteps: 2, velocity: 0.7 },
      ]),
    };
    const synthBuf = await renderInstrument(sequence, template.bpm, 4);

    store.batchEdits(() => {
      store.setProjectName(template.title);
      store.setBpm(template.bpm);
      store.setScale(scale);
      store.setBeatPatterns([pattern]);

      const beatTrack = store.project.tracks.find((t) => t.type === 'beat') ?? createTrack('beat');
      const melodyId = store.project.tracks.find((t) => t.type === 'melody')?.id ?? store.addTrack('melody');
      if (!store.project.tracks.some((t) => t.type === 'vocal_enjoykin')) {
        store.addTrack('vocal_enjoykin', 'Голос / Видео');
      }

      const beatAsset = registerGeneratedBuffer(`${preset.name} (2 такт.)`, beatBuf, undefined, undefined, structuredClone(pattern));
      const beatClip = createClipDefaults(beatAsset.id, beatAsset.name, 0, 8);
      beatClip.loop = true;
      store.addClip(beatTrack.id, beatClip);

      const synthAsset = registerGeneratedBuffer(sequence.name, synthBuf, undefined, structuredClone(sequence));
      const synthClip = createClipDefaults(synthAsset.id, synthAsset.name, 0, 8);
      synthClip.loop = true;
      store.addClip(melodyId, synthClip);

      if (template.addEffectId) {
        store.addTrackEffect(beatTrack.id, template.addEffectId, 0.45);
      }
      ui.setSelection([beatClip.id]);
    });

    await loadStarterPack(false);
    ui.setWelcomeOpen(false);
    toast.success(`Шаблон «${template.title}» готов! Нажми Пробел, чтобы послушать.`);
  } catch {
    toast.error('Не удалось загрузить шаблон.');
  }
}
