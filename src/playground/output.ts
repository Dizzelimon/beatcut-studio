import type { Request } from '../shared/playground';
import type { Project } from '@shared/types/project';
import { lookup, required } from './editor';
import { exportMidiFile } from '@audio/MidiFileIO';
import { renderProjectToWav } from '@audio/WavExporter';
import { soloStem } from '@audio/stems';
import { portablePreset } from '../shared/instrumentPreset';
import { bundleCurrentProject, exportProjectVideoMp4 } from '../services/projectService';
export async function writeExport(p: Project, r: Request, signal: AbortSignal) {
  if(r.name==='export_game_audio')return (await import('../services/gameService')).runGame(p,'export',r.args,signal);
  if(r.name==='load_reference'||r.name==='audio_visual')
    return (await import('./reference')).referenceRequest(p,r,signal);
  if (r.name === 'audio_excerpt') {
    const { encodeWav16 } = await import('@audio/WavExporter');
    const audio=await (await import('./reference')).renderVariant(p,r.args,r.args.seconds as number|undefined);
    if (audio.duration > 30.001) throw Error('Audio excerpt exceeds 30 seconds');
    signal.throwIfAborted();
    const bytes = encodeWav16(audio, false);
    let text = '';
    for (let i = 0; i < bytes.length; i += 16000) text += String.fromCharCode(...bytes.slice(i, i + 16000));
    return btoa(text);
  }
  const { clipId, master } = r.args;
  if(r.name==='save_effect_chain'){
    const track=required(p.tracks.find(t=>t.id===r.args.trackId),'trackId');
    const preset=(await import('../shared/chainPreset')).saveChain(track,String(r.args.name||track.name));
    signal.throwIfAborted();
    if(!await window.bcut.studio.saveChain(preset))throw Error('Chain save cancelled');
    return {saved:true,name:preset.name};
  }
  if (r.name === 'save_instrument_preset') {
    const c = lookup(p, clipId).clip;
    const preset = portablePreset(String(r.args.name || c.name), required(c.midiData, 'MIDI clip').patch);
    signal.throwIfAborted();
    if (!(await window.bcut.studio.saveInstrumentPreset(preset))) throw Error('Preset save cancelled');
    return { saved: true, name: preset.name };
  }
  const format = r.name === 'export_stems' ? 'stems' : r.args.format;
  if (['export_audio', 'render_instrument', 'render_selection'].includes(r.name)) {
    const selected = r.args.trackId === undefined ? undefined : required(p.tracks.find(t => t.id === r.args.trackId), 'trackId');
    let source = selected ? { ...soloStem(p, [selected.id]), masterVolume: 1 } : p;
    let defaultStart = 0;
    if (r.name !== 'export_audio') {
      const ids = r.name === 'render_instrument' ? [String(clipId)] : r.args.clipIds as string[];
      if (!ids.length || new Set(ids).size !== ids.length) throw Error('Specify unique clip IDs');
      const clips = ids.map(id => lookup(p, id));
      if (r.name === 'render_instrument' && !clips[0].clip.midiData) throw Error('Select a MIDI instrument clip');
      const tracks = new Set(clips.map(c => c.track.id));
      const idsSet = new Set(ids);
      source = { ...soloStem(p, [...tracks]), masterVolume: 1 };
      source.tracks = source.tracks.map(t => tracks.has(t.id) ? { ...t, clips: t.clips.filter(c => idsSet.has(c.id)) } : t);
      defaultStart = clips.reduce((min, c) => Math.min(min, c.clip.startBeat), Infinity);
    }
    const anySolo = source.tracks.some(t => t.solo);
    const audible = source.tracks.filter(t => anySolo ? t.solo : !t.muted);
    const startBeat = Number(r.args.beat ?? defaultStart);
    const endBeat = r.args.beats === undefined
      ? audible.reduce((end, t) => t.clips.reduce((last, c) => c.muted ? last : Math.max(last, c.startBeat + c.durationBeats), end), 0)
      : startBeat + Number(r.args.beats);
    if (endBeat <= startBeat || (endBeat - startBeat) * 60 / p.bpm > 600) throw Error('Select a nonempty export range up to ten minutes');
    if(r.args.normalize!=='truepeak' && (r.args.ceilingDb!==undefined||r.args.limiterReleaseMs!==undefined))
      throw Error('Use normalize=truepeak for limiter controls');
    const wav = await renderProjectToWav(source, {
      ceilingDb:r.args.ceilingDb as number|undefined, limiterReleaseMs:r.args.limiterReleaseMs as number|undefined,
      normalize: (r.args.normalize ?? 'off') as 'off' | 'peak' | 'lufs14' | 'truepeak', master: !!master,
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
