import {
  renderStarterSample, STARTER_SAMPLES, starterSampleKey, type StarterSample,
} from '@audio/BuiltInSamplePack';
import { AudioEngine } from '@audio/AudioEngine';
import type { MediaAsset } from '@shared/types/project';
import { useProjectStore } from '@store/useProjectStore';
import { toast } from '@store/useUIStore';
import { registerGeneratedBuffer } from './mediaService';

const JAM_LOOPS = [
  { sample: 'beat', group: 'Бит' },
  { sample: 'bassLoop', group: 'Бас' },
  { sample: 'chords', group: 'Аккорды' },
  { sample: 'pluckLoop', group: 'Мелодия' },
  { sample: 'cowbellLoop', group: 'Перкуссия' },
] as const;
let busy = false;

export async function loadStarterPack(fillPads = false): Promise<void> {
  if (busy) return;
  busy = true;
  const start = useProjectStore.getState();
  const samples = fillPads ? JAM_LOOPS.map(({ sample }) => sample) : Object.keys(STARTER_SAMPLES) as StarterSample[];
  const engine = AudioEngine.instance;
  const getLoaded = (assets: MediaAsset[], key: string): MediaAsset | undefined =>
    assets.find((asset) => asset.starterSample === key && engine.hasBuffer(asset.id));

  try {
    const renders = await Promise.all(samples.map(async (sample) => {
      const key = starterSampleKey(sample, start.project);
      const buffer = getLoaded(start.project.assets, key) ? undefined : await renderStarterSample(sample, start.project);
      return { sample, key, buffer };
    }));

    const current = useProjectStore.getState();
    if (current.session !== start.session) return;
    if (renders.some(({ sample, key }) => starterSampleKey(sample, current.project) !== key)) {
      toast.info('Темп или тональность изменились. Нажми ещё раз, чтобы собрать звуки с новыми настройками.');
      return;
    }

    const newAssets: MediaAsset[] = [];
    const loaded = new Map<StarterSample, MediaAsset>();
    for (const { sample, key, buffer } of renders) {
      let asset = getLoaded(current.project.assets, key);
      if (!asset && buffer) {
        const spec = STARTER_SAMPLES[sample];
        const suffix = spec.bars ? ` · ${start.project.bpm} BPM` : '';
        asset = registerGeneratedBuffer(spec.name + suffix, buffer, key);
        newAssets.push(asset);
      }
      if (asset) loaded.set(sample, asset);
    }

    if (!fillPads) {
      current.addStarterAssets(newAssets);
      toast.success(newAssets.length ? 'Стартовый набор готов! Перетащи звук на дорожку или нажми «+».' : 'Этот стартовый набор уже загружен.');
      return;
    }

    const pads = [...current.project.jamPads];
    let filled = 0;
    for (const { sample, group } of JAM_LOOPS) {
      const asset = loaded.get(sample);
      if (!asset || pads.some((pad) => pad.assetId === asset.id)) continue;
      const index = pads.findIndex((pad) => pad.group === group && !pad.assetId);
      const target = index >= 0 ? index : pads.findIndex((pad) => !pad.assetId);
      if (target < 0) continue;
      pads[target] = {
        ...pads[target], assetId: asset.id, group,
        label: STARTER_SAMPLES[sample].name, loopBars: STARTER_SAMPLES[sample].bars,
      };
      filled++;
    }
    current.addStarterAssets(newAssets, filled ? pads : undefined);
    if (filled) toast.success(`Заполнено пэдов — ${filled}. Нажми на плитку, чтобы запустить луп.`);
    else toast.info('Подходящие лупы уже назначены или свободных пэдов нет.');
  } catch {
    toast.error('Не удалось собрать стартовые звуки. Попробуй ещё раз.');
  } finally {
    busy = false;
  }
}
