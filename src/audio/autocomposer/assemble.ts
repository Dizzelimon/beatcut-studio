import {
  assembleProjectFromSong as assemble,
  releaseComposerPreview,
  type SoundOverrides,
} from '@shared/sound/composer/engine';
import { AudioEngine } from '@audio/AudioEngine';
import { loadRecordedBuffer, RECORDED_BY_ID } from '@audio/RecordedSounds';
import { computePeaks } from '@audio/WaveformGenerator';
import { createId } from '@shared/defaults';
import type { ComposedSong, DrumRole } from './types';
import type { MediaAsset } from '@shared/types/project';
const kit: Partial<Record<DrumRole, [string, string, number]>> = {
  kick: ['rust-kick', 'rust-kick-soft', 0.72],
  snare: ['snare-2', 'snare-1', 0.69],
  hat_closed: ['rust-hat', 'rust-hat-soft', 0.44],
};
export async function assembleProjectFromSong(
  song: ComposedSong,
  overrides: SoundOverrides = {},
  signal?: AbortSignal,
) {
  const files = { ...overrides },
    layers = new Map<string, { name: string; buffer: AudioBuffer; threshold: number }>();
  if (song.config.naturalKit)
    for (const [role, pair] of Object.entries(kit)) {
      const id = 'drum:' + role;
      if (files[id] || !song.drumHits.some((h) => h.role === role)) continue;
      signal?.throwIfAborted();
      const [main, soft, threshold] = pair,
        [hard, quiet] = await Promise.all([loadRecordedBuffer(main), loadRecordedBuffer(soft)]);
      files[id] = { name: RECORDED_BY_ID.get(main)!.name, buffer: hard };
      layers.set(id, { name: RECORDED_BY_ID.get(soft)!.name, buffer: quiet, threshold });
    }
  const project = await assemble(song, files, signal);
  try {
    const decisions = project.autoComposer?.decisions ?? [];
    if (song.sections[0]?.type !== 'intro' && decisions[0]?.id === 'intro') decisions.shift();
    const drumIds = decisions.filter((d) => d.id.startsWith('drum:')),
      hats = song.drumHits.filter((h) => h.role === 'hat_closed').map((h) => h.step + (h.microShift ?? 0));
    const stepSeconds = (song.totalBeats * 60) / (song.resolvedBpm * song.totalBars * 16);
    const drums = project.tracks.filter((t) => t.type === 'beat');
    if (song.config.sourcePatch?.sampleAssetId && files['midi:lead']) {
      const original = song.config.sourcePatch,
        lead = song.midiTracks.find((t) => t.role === 'lead'),
        track = project.tracks.find((t) => t.name === lead?.name);
      for (const clip of track?.clips ?? []) {
        const seq = clip.midiData;
        if (seq)
          seq.patch = {
            ...structuredClone(original),
            sampleAssetId: seq.patch.sampleAssetId,
            sampleRootMidi: seq.patch.sampleRootMidi,
          };
      }
    }
    for (const [index, track] of drums.entries()) {
      const decision = drumIds[index];
      if (!decision) continue;
      const layer = layers.get(decision.id);
      if (decision.id === 'drum:kick') track.volume = 0.78;
      if (decision.id === 'drum:hat_closed') track.volume = 0.63;
      let assetId: string | undefined;
      if (layer) {
        const id = createId('layer'),
          buffer = layer.buffer;
        const asset: MediaAsset = {
          id,
          name: layer.name,
          path: 'generated://' + id + '.wav',
          originalPath: 'generated://' + id + '.wav',
          sourceKind: 'generated',
          durationSeconds: buffer.duration,
          sampleRate: buffer.sampleRate,
          channels: buffer.numberOfChannels,
          ...computePeaks(buffer, 80),
        };
        project.assets.push(asset);
        AudioEngine.instance.registerBuffer(id, buffer);
        decision.source = 'Записи CC0 · ' + files[decision.id]!.name + ' / ' + layer.name;
        assetId = id;
      }
      for (const clip of track.clips) {
        const seq = clip.midiData;
        if (!seq) continue;
        for (const n of seq.notes) {
          if (layer && n.velocity < layer.threshold) {
            n.sampleVariantId = assetId;
            n.lengthSteps = Math.min(seq.bars * 16 - n.startStep, layer.buffer.duration / stepSeconds);
          }
          if (decision.id === 'drum:hat_open') {
            const at = clip.startBeat / (seq.stepBeats ?? 0.25) + n.startStep,
              close = hats.find((t) => t > at);
            if (close !== undefined) n.lengthSteps = Math.min(n.lengthSteps, Math.max(0.05, close - at));
            seq.patch.releaseMs = 9;
          }
        }
      }
    }
    const cowbell = song.midiTracks.find((t) => t.role === 'cowbell');
    if (cowbell && !files['midi:cowbell'])
      for (const clip of project.tracks.find((t) => t.name === cowbell.name)?.clips ?? []) {
        if (clip.midiData?.patch.sampleAssetId)
          Object.assign(clip.midiData.patch, { drive: cowbell.patch.drive, cutoffHz: cowbell.patch.cutoffHz * 2.35 });
      }
    signal?.throwIfAborted();
    return project;
  } catch (error) {
    releaseComposerPreview(project);
    throw error;
  }
}
