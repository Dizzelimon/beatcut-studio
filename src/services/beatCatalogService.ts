import { AudioEngine } from '@audio/AudioEngine';
import { BEAT_PRESETS, makeCatalogPattern, type BeatGenre, type BeatPreset } from '@audio/BeatCatalog';
import { renderBeatPatternToBuffer } from '@audio/BeatMakerEngine';
import { useProjectStore } from '@store/useProjectStore';
import { toast, useUIStore } from '@store/useUIStore';
import { registerGeneratedBuffer } from './mediaService';
import { bakeBeatPatternToTimeline } from './stage2Service';

export function loadBeatPreset(preset: BeatPreset, usePresetTempo: boolean): void {
  const store = useProjectStore.getState();
  const [first, ...others] = store.project.beatPatterns;
  store.batchEdits(() => {
    store.setBeatPatterns([makeCatalogPattern(preset, first), ...others]);
    if (usePresetTempo) store.setBpm(preset.bpm);
  });
  const ui = useUIStore.getState();
  ui.setWelcomeOpen(false);
  ui.setDrawerTab('beat');
  ui.setDrawerOpen(true);
  toast.success(`«${preset.name}» открыт в бит-машине`);
}

export function addBeatPresetToTimeline(preset: BeatPreset): Promise<void> {
  return bakeBeatPatternToTimeline(2, makeCatalogPattern(preset));
}

export function renderBeatPreview(preset: BeatPreset): Promise<AudioBuffer> {
  return renderBeatPatternToBuffer(makeCatalogPattern(preset), preset.bpm, 2);
}

export function stopAudioPreview(): void {
  AudioEngine.instance.stopPreview();
  useUIStore.getState().setPreviewing(null);
}

export async function loadBeatPack(genre: BeatGenre): Promise<void> {
  const initial = useProjectStore.getState();
  const presets = BEAT_PRESETS.filter((preset) => preset.genre === genre);
  const pending = presets.map((preset) => ({ preset, key: `beatpack:1:${preset.id}:${initial.project.bpm}` }))
    .filter(({ key }) => !initial.project.assets.some(({ id, starterSample }) => starterSample === key && AudioEngine.instance.hasBuffer(id)));
  if (!pending.length) { toast.info('Этот пак уже загружен.'); return; }

  try {
    const rendered = await Promise.all(pending.map(async ({ preset, key }) => ({
      preset, key, buffer: await renderBeatPatternToBuffer(makeCatalogPattern(preset), initial.project.bpm, 2),
    })));
    const current = useProjectStore.getState();
    if (current.session !== initial.session) return;
    if (current.project.bpm !== initial.project.bpm) { toast.info('Темп изменился. Загрузи пак ещё раз.'); return; }
    const assets = rendered.map(({ preset, key, buffer }) =>
      registerGeneratedBuffer(`${preset.name} · ${current.project.bpm} BPM`, buffer, key));
    current.addStarterAssets(assets);
    useUIStore.getState().setLibraryTab('sounds');
    toast.success(`Пак «${genre}» добавлен в звуки. Лупов: ${assets.length}.`);
  } catch {
    toast.error('Не удалось собрать пак битов.');
  }
}
