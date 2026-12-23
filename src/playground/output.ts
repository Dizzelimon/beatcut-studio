import type { Request } from '../shared/playground';
import type { Project } from '@shared/types/project';
import { lookup, required } from './editor';
import { exportMidiFile } from '@audio/MidiFileIO';
import { renderProjectToWav } from '@audio/WavExporter';
import { bundleCurrentProject, exportProjectVideoMp4 } from '../services/projectService';
export async function writeExport(p: Project, r: Request, signal: AbortSignal) {
  if (r.name === 'audio_excerpt') {
    const { encodeWav16 } = await import('@audio/WavExporter');
    const beats = r.args.seconds === undefined ? Math.min(Number(r.args.beats ?? 4), 6) : Number(r.args.seconds) * p.bpm / 60;
    const audio = await (
      await import('./analysis')
    ).excerpt(p, { ...r.args, beats });
    if (audio.duration > 30.001) throw Error('Audio excerpt exceeds 30 seconds');
    signal.throwIfAborted();
    const bytes = encodeWav16(audio, false);
    let text = '';
    for (let i = 0; i < bytes.length; i += 16000) text += String.fromCharCode(...bytes.slice(i, i + 16000));
    return btoa(text);
  }
  const { clipId, master } = r.args;
  const format = r.name === 'export_stems' ? 'stems' : r.args.format;
  if (r.name === 'export_audio') {
    const selected = r.args.trackId === undefined ? undefined : required(p.tracks.find(t => t.id === r.args.trackId), 'trackId');
    const source = selected ? { ...p, tracks: [{ ...selected, muted: false, solo: false }], masterVolume: 1 } : p;
    const startBeat = Number(r.args.beat ?? 0);
    const endBeat = r.args.beats === undefined
      ? source.tracks.reduce((end, t) => t.clips.reduce((last, c) => Math.max(last, c.startBeat + c.durationBeats), end), 0)
      : startBeat + Number(r.args.beats);
    if (endBeat <= startBeat || (endBeat - startBeat) * 60 / p.bpm > 600) throw Error('Select a nonempty export range up to ten minutes');
    const wav = await renderProjectToWav(source, {
      normalize: (r.args.normalize ?? 'off') as 'off' | 'peak' | 'lufs14', master: !!master,
      range: { startBeat, endBeat }, tailSeconds: r.args.beats === undefined ? 1.5 : 0,
    });
    signal.throwIfAborted();
    const res = await (format === 'mp3' ? window.bcut.exportMp3 : window.bcut.exportWav)(wav, p.name);
    if (!res.ok) throw Error(res.error.code);
    return { saved: true, format };
  }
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
