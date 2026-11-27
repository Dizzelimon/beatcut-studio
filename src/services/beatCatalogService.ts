import { AudioEngine } from '@audio/AudioEngine';
import { makeCatalogPattern, type BeatPreset } from '@audio/BeatCatalog';
import { renderBeatPatternToBuffer } from '@audio/BeatMakerEngine';
import { useProjectStore } from '@store/useProjectStore';
import { toast, useUIStore } from '@store/useUIStore';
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
