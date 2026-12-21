import { soloStem } from '../audio/stems';
import { renderProjectToBuffer } from '@audio/WavExporter';
import type { Project } from '@shared/types/project';
import type { VisualizerScene } from '@shared/visualizer';
import { createVisualSignal, offlineVisualSignal } from './audio';

export async function trackSignals(project: Project, scene: VisualizerScene, audio: AudioBuffer,
  sampleRate: 44100 | 48000, start: number, end: number, signal: AbortSignal, maxFrames: number) {
  const solo = project.tracks.some(t => t.solo);
  const tracks = project.tracks.filter(t => solo ? t.solo : !t.muted);
  const stems = new Map<string, ReturnType<typeof offlineVisualSignal>>();
  const sources = new Set(scene.layers.filter(l => l.visible).map(l => l.sourceTrackId));
  const selected = tracks.filter(t => sources.has(t.id) && t.clips.some(c =>
    !c.muted && c.gain > 0 && c.startBeat < end && c.startBeat + c.durationBeats > start));
  // A linked source can be muted or absent during the selected loop. Never feed it the full mix.
  for (const id of sources) {
    if (!id || selected.some(t => t.id === id)) continue;
    const silence = createVisualSignal(audio.sampleRate);
    silence.spectrum.fill(-120);
    stems.set(id, () => silence);
  }
  if (selected.length * audio.length > maxFrames) {
    throw new Error('Для отдельных дорожек выдели фрагмент петлёй или выбери «Весь микс» в части слоёв.');
  }
  for (const track of selected) {
    const stem = await renderProjectToBuffer({ ...soloStem(project, [track.id]), masterVolume: 1 }, {
      range: { startBeat: start, endBeat: end },
      sampleRate, normalize: 'off', tailSeconds: 0,
    });
    signal.throwIfAborted();
    stems.set(track.id, offlineVisualSignal(stem));
  }
  return stems;
}
