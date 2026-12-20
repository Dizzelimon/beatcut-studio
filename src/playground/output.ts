import type { Request } from '../shared/playground';
import type { Project } from '@shared/types/project';
import { lookup, required } from './editor';
import { exportMidiFile } from '@audio/MidiFileIO';
import { renderProjectToWav } from '@audio/WavExporter';
import { bundleCurrentProject, exportProjectVideoMp4 } from '../services/projectService';
export async function writeExport(p: Project, r: Request, signal: AbortSignal) {
  if (r.name === 'audio_excerpt') {
    const { encodeWav16 } = await import('@audio/WavExporter');
    const audio = await (
      await import('./analysis')
    ).excerpt(p, { ...r.args, beats: Math.min(Number(r.args.beats ?? 4), 6) });
    signal.throwIfAborted();
    const bytes = encodeWav16(audio, false);
    let text = '';
    for (let i = 0; i < bytes.length; i += 16000) text += String.fromCharCode(...bytes.slice(i, i + 16000));
    return btoa(text);
  }
  const { format, clipId, master } = r.args;
  if (format === 'stems') {
    const { exportStems } = await import('../services/stemService');
    return { saved: await exportStems(p, r.args.groups ? 'groups' : 'tracks', !!r.args.loopOnly, signal), format };
  }
  if (format === 'midi') {
    const midi = required(lookup(p, clipId).clip.midiData, 'MIDI-клип');
    const url = URL.createObjectURL(
      new Blob([exportMidiFile(midi.notes, p.bpm, midi.name).buffer as ArrayBuffer], { type: 'audio/midi' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'BeatCut.mid';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return { requested: 'MIDI download' };
  }
  if (format === 'project') {
    return { saved: await bundleCurrentProject(r.args.originals === true), format };
  }
  if (format === 'visualizer') {
    const scene = required(p.visualizer, 'сцену');
    const result = await (
      await import('../visualizer/exportVideo')
    ).exportVisualizerVideo(
      p,
      scene,
      { quality: 720, fps: 30, loopOnly: !!r.args.loopOnly, useGpu: true },
      signal,
      () => {},
    );
    return { saved: !!result, format };
  }
  if (format === 'mp4') return { saved: await exportProjectVideoMp4(), format };
  const wav = await renderProjectToWav(p, { normalize: master ? 'lufs14' : 'peak', master: !!master });
  signal.throwIfAborted();
  const res = await (format === 'mp3' ? window.bcut.exportMp3 : window.bcut.exportWav)(wav, p.name);
  if (!res.ok) throw Error(res.error.code);
  return { saved: true, format };
}
