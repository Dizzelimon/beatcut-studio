import { AudioEngine } from '@audio/AudioEngine';
import { useProjectStore } from '@store/useProjectStore';
import { toast, useUIStore } from '@store/useUIStore';
import { addAssetToTimeline, importFromDialog, registerGeneratedBuffer } from './mediaService';
import { stopAudioPreview } from './beatCatalogService';

export function openVoiceTools(): void {
  const ui = useUIStore.getState();
  ui.setWelcomeOpen(false);
  ui.setDrawerTab('enjoykin');
  ui.setDrawerOpen(true);
  ui.setLibraryTab('sounds');
}

function addVoiceClip(assetId: string): string | null {
  const store = useProjectStore.getState();
  const track = store.project.tracks.find(({ type }) => type === 'vocal_enjoykin');
  const trackId = track?.id ?? store.addTrack('vocal_enjoykin');
  useUIStore.getState().setSelectedTrack(trackId);
  return addAssetToTimeline(assetId, trackId);
}

export async function importVoiceFile(): Promise<void> {
  const start = useProjectStore.getState();
  const [asset] = await importFromDialog(false);
  const store = useProjectStore.getState();
  if (!asset || start.session !== store.session) return;
  store.batchEdits(() => addVoiceClip(asset.id));
  openVoiceTools();
}

export function keepVoiceRecording(buffer: AudioBuffer): void {
  stopAudioPreview();
  const store = useProjectStore.getState();
  const count = store.project.assets.filter((asset) => asset.name.startsWith('Запись голоса')).length;
  store.batchEdits(() => {
    const asset = registerGeneratedBuffer(`Запись голоса ${count + 1}`, buffer);
    addVoiceClip(asset.id);
  });
  openVoiceTools();
  toast.success('Голос добавлен. Нажми «Спеть фразу» для предпрослушивания.');
}

export async function decodeVoiceRecording(chunks: Blob[], mimeType: string): Promise<AudioBuffer> {
  const blob = new Blob(chunks, { type: mimeType });
  return AudioEngine.instance.decode(new Uint8Array(await blob.arrayBuffer()));
}
