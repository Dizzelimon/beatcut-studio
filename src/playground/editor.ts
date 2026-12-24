import {checkGame,gameSettings,intensityStates,type GameSettings} from '../shared/gameAudio';
import {changeBus,type Bus} from '../shared/mixer';
import { createProjectStore, findClipInProject } from '@store/useProjectStore';
import { createClipDefaults, createId } from '@shared/defaults';
import type {
  Project,
  AutomationParam,
  AutomationPoint,
  TrackType,
  TrackRoutingSettings,
  MediaAsset,
} from '@shared/types/project';
import { AudioEngine } from '@audio/AudioEngine';
import { EFFECT_PRESETS } from '@audio/dsp/EffectPresets';
import { checkTool, type Request } from '../shared/playground';
import { resolveBatchArgs } from '../shared/batch';
export type Draft = ReturnType<typeof createProjectStore>;
export function required<T>(v: T | undefined | null, label: string): T {
  if (v === undefined || v === null || v === '') throw Error('Проверь ' + label);
  return v;
}
export function lookup(p: Project, id: unknown) {
  return required(findClipInProject(p, String(id)), 'clipId');
}
export function buffer(p: Project, id: unknown, cap = 180) {
  const asset = required(
    p.assets.find((a) => a.id === id),
    'assetId',
  );
  if (asset.durationSeconds > cap) throw Error('Выбери звук до ' + cap + ' с');
  return required(AudioEngine.instance.getBuffer(asset.id), 'доступность звука');
}
export function place(d: Draft, a: MediaAsset, trackId: string, beat = 0) {
  const s = d.getState(),
    c = createClipDefaults(a.id, a.name, beat, (a.durationSeconds * s.project.bpm) / 60);
  if (a.sourceKind === 'video') c.video = { enabled: true };
  s.addClip(trackId, c);
  return c;
}
export async function makeEdit(draft: Draft, r: Request, signal: AbortSignal) {
  const s = draft.getState(),
    p = s.project;
  const { revision, previewOnly, clipId, trackId, assetId, action, presetId, effectId, beat, ...props } = r.args;
  const pos = Number(beat ?? 0),
    t = p.tracks.find((t) => t.id === trackId);
  if (trackId !== undefined) required(t, 'trackId');
  const tid = trackId as string;
  switch (r.name) {
    case 'batch': {
      const results: unknown[] = [];
      for (const entry of r.args.steps as Record<string, Record<string, unknown>>[]) {
        signal.throwIfAborted();
        const [name, rawArgs] = Object.entries(entry)[0];
        const args = resolveBatchArgs(rawArgs, results);
        checkTool(name, { ...args, revision: r.args.revision }, r.mode);
        results.push(await makeEdit(draft, { ...r, name, args }, signal));
        if (results.length % 50 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
      return { results };
    }
    case 'load_plugin':
    case 'remove_plugin':
    case 'open_plugin_editor':
    case 'set_plugin_parameter':
    case 'automate_plugin': {
      const track=required(t,'trackId');
      if(track.locked||track.frozenSource||p.tracks.some(x=>x.frozenSource?.id===tid))throw Error('Unlock or thaw the track first');
      if(r.name==='remove_plugin'){
        s.updateTrack(tid,{nativeFX:undefined});
        return {trackId:tid};
      }
      const {normalizedFX,orderedLane}=await import('../shared/nativeFX');
      const fx=r.name==='load_plugin'
        ? required((await window.bcut.studio.plugins({action:'inspect',id:String(props.pluginId)})).fx,'VST3 / CLAP')
        : normalizedFX(required(track.nativeFX,'VST3 / CLAP'));
      if(r.name==='set_plugin_parameter'||r.name==='automate_plugin'){
        const param=required(fx.params.find(p=>p.id===props.paramId&&!p.locked),'paramId');
        if(r.name==='set_plugin_parameter')param.value=Number(props.value);
        else param.points=orderedLane(props.points as import('../shared/nativeFX').LanePoint[]);
      }
      const nativeFX=r.name==='open_plugin_editor'
        ? required((await window.bcut.studio.plugins({action:'editor',fx})).fx,'VST3 / CLAP')
        : normalizedFX(fx);
      signal.throwIfAborted();
      s.updateTrack(tid,{nativeFX});
      return {trackId:tid,pluginId:nativeFX.id,name:nativeFX.name,count:nativeFX.params.length};
    }
    case 'import_audio':
    case 'import_generated_audio':
    case 'import_audio_batch':
      return (await import('./files')).importAudio(draft, r, signal);
    case 'create_effect_chain':
    case 'update_effect_chain': {
      const track = required(t, 'trackId');
      const list = (props.effects as { presetId: string; intensity?: number; enabled?: boolean;branch?:'A'|'B' }[]).map(input => {
        const preset = required(EFFECT_PRESETS.find(f => f.id === input.presetId), 'presetId');
        return { id: createId('fx'), presetId: preset.id, ...(input.branch?{branch:input.branch}:{}), intensity: input.intensity ?? preset.defaultIntensity, enabled: input.enabled !== false };
      });
      if (r.name === 'create_effect_chain' && !list.length) throw Error('Specify at least one effect');
      const effects = r.name === 'create_effect_chain' ? [...track.effects, ...list] : list;
      if (effects.length > 32) throw Error('Effect chain exceeds 32 inserts');
      s.updateTrack(tid, { effects });
      return { effectIds: list.map(e => e.id) };
    }
    case 'load_effect_chain': {
      const track=required(t,'trackId');
      const preset=await window.bcut.studio.loadChain();
      signal.throwIfAborted();
      if(!preset)throw Error('Chain selection cancelled');
      const {applyChain}=await import('../shared/chainPreset');
      s.updateTrack(tid,applyChain(track,preset,EFFECT_PRESETS,()=>createId('fx')));
      return {trackId:tid,name:preset.name};
    }
    case 'load_instrument_preset': {
      const clip = lookup(p, clipId).clip;
      const midiData = required(clip.midiData, 'MIDI clip');
      const preset = await window.bcut.studio.loadInstrumentPreset();
      signal.throwIfAborted();
      if (!preset) throw Error('Preset selection cancelled');
      s.updateClip(clip.id, { midiData: { ...midiData, patch: preset.patch } });
      return { clipId: clip.id, name: preset.name };
    }
    case 'replace_audio': {
      const c = lookup(p, clipId).clip;
      const a = required(p.assets.find(x => x.id === assetId), 'assetId');
      if (c.midiData || c.video?.enabled || a.sourceKind === 'video' || !AudioEngine.instance.getBuffer(a.id))
        throw Error('Replace requires an audio clip and a loaded audio asset');
      s.replaceClipAsset(c.id, a.id, a.name);
      return { clipId: c.id, assetId: a.id };
    }
    case 'range_edit': {
      const from = Number(props.from),
        to = Number(props.to);
      const ids = props.clipIds as string[] | undefined;
      const amount = Number(props.amount);
      const operation = props.operation;
      if (to <= from || (!tid && !ids?.length)) throw Error('Выбери дорожку или клипы и укажи границы фрагмента');
      if ((operation === 'gain' || operation === 'pitch') && !Number.isFinite(amount))
        throw Error('Укажи величину изменения');
      const clips = p.tracks
        .filter((t) => !tid || t.id === tid)
        .flatMap((t) => t.clips)
        .filter((c) => (!ids || ids.includes(c.id)) && c.startBeat < to && c.startBeat + c.durationBeats > from);
      if (!clips.length) throw Error('На этом участке нет выбранных клипов');
      const modified: string[] = [];
      for (const c of clips) {
        let id = c.id;
        if (c.startBeat < from) id = required(s.splitClip(id, from), 'начало фрагмента')[1];
        if (c.startBeat + c.durationBeats > to) required(s.splitClip(id, to), 'конец фрагмента');
        s.updateClip(
          id,
          operation === 'gain'
            ? { gain: Math.min(4, c.gain * 10 ** (amount / 20)) }
            : operation === 'pitch'
              ? { pitchSemitones: Math.max(-24, Math.min(24, (c.pitchSemitones ?? 0) + amount)) }
              : { muted: operation === 'mute' },
        );
        modified.push(id);
      }
      return { clipIds: modified };
    }
    case 'song_settings':
      if (props.name) s.setProjectName(String(props.name));
      if (props.bpm) s.setBpm(Number(props.bpm));
      if (props.masterVolume !== undefined) s.setMasterVolume(Number(props.masterVolume));
      break;
    case 'new_track':
      return { trackId: s.addTrack(props.type as TrackType, props.name as string | undefined) };
    case 'track':
      s.updateTrack(tid, props);
      break;
    case 'eq':
      s.updateTrackEq(tid, { enabled: true, ...props });
      break;
    case 'track_dsp': {
      const current=required(t,'trackId').dsp;
      const settings=props.settings as import('@shared/trackDSP').TrackDSP|undefined;
      if(settings?.shape && Array.isArray(settings.shape) && settings.shape.length<2)throw Error('Volume curve requires at least two points');
      if(!settings && !props.reset && props.enabled===undefined)throw Error('Specify settings, enabled or reset');
      const dsp={...(props.reset?{}:current),...settings,enabled:props.enabled!==false};
      s.updateTrack(tid,{dsp});
      return {trackId:tid,dsp};
    }
    case 'compress':
      s.updateTrackCompressor(tid, { enabled: true, ...props });
      break;
    case 'set_game_audio':{
      const {autoStates,...changes}=props;
      if(autoStates&&changes.states)throw Error('Specify states or autoStates');
      const old=gameSettings(p),c={...old,...changes} as GameSettings;
      if(old.sampleRate!==c.sampleRate){
        for(const k of ['startFrame','endFrame'] as const)if(changes[k]===undefined)c[k]=Math.round(old[k]*c.sampleRate/old.sampleRate);
      }
      if(autoStates)c.states=intensityStates(p,c);
      s.setGameAudio(checkGame(c,p));
      return c;
    }
    case 'set_bus':{
      const {bus,...patch}=props;
      const m=changeBus(p.mixer,bus as TrackRoutingSettings['busGroup'],patch as Bus);
      s.setMixer(m);return {bus};
    }
    case 'set_returns':{
      const {mono,reverbReturn,delayReturn}=props;
      s.setMixer({...p.mixer,...(typeof mono==='boolean'?{mono}:{}),...(typeof delayReturn==='number'?{delayReturn}:{}),
        ...(typeof reverbReturn==='number'?{reverbReturn}:{})});
      break;
    }
    case 'route': {
      const routing = props as Partial<TrackRoutingSettings>;
      if (routing.sidechainSourceTrackId !== undefined) {
        if (routing.sidechainSourceTrackId)
          required(
            p.tracks.find((x) => x.id === routing.sidechainSourceTrackId && x !== t),
            'sidechainSourceTrackId',
          );
        routing.sidechainSourceTrackId = routing.sidechainSourceTrackId || null;
      }
      if(routing.sidechainSources){
        for(const source of routing.sidechainSources)required(p.tracks.find(x=>x.id===source&&x!==t),'sidechainSources');
        routing.sidechainSources=[...new Set(routing.sidechainSources)];
      }
      s.updateTrackRouting(tid, routing);
      break;
    }
    case 'automate': {
      const param = props.param as AutomationParam,
        points = props.points as AutomationPoint[];
      const [lo, hi] = { pan: [-1, 1], volume: [0, 1.5], filterCutoff: [120, 20000], reverbSend: [0, 1],delaySend:[0,1],parallelMix:[0,1] }[param];
      if (points.some((x) => x.value < lo || x.value > hi)) throw Error('Значение вне диапазона ' + lo + '…' + hi);
      const links=props.links as AutomationParam[]|undefined;
      if(links&&(links.includes(param)||new Set(links).size!==links.length))throw Error('Invalid automation links');
      s.setTrackAutomation(tid, param, points, props.enabled !== false,links);
      break;
    }
    case 'effect': {
      if (action === 'add') {
        const fx = required(
          EFFECT_PRESETS.find((f) => f.id === presetId),
          'presetId',
        );
        return { effectId: s.addTrackEffect(tid, fx.id, Number(props.intensity ?? fx.defaultIntensity)) };
      }
      required(
        t?.effects.find((x) => x.id === effectId),
        'effectId',
      );
      if (action === 'remove') s.removeTrackEffect(tid, String(effectId));
      else s.updateTrackEffect(tid, String(effectId), props);
      break;
    }
    case 'put_sample':
      return {
        clipId: place(
          draft,
          required(
            p.assets.find((x) => x.id === assetId),
            'assetId',
          ),
          tid,
          pos,
        ).id,
      };
    case 'clip': {
      const c = lookup(p, clipId).clip;
      if (tid) s.moveClips([{ clipId: c.id, trackId: tid, startBeat: c.startBeat }]);
      s.updateClip(c.id, props);
      break;
    }
    case 'cut': {
      const c = lookup(p, clipId).clip;
      if (action === 'remove') s.removeClips([c.id]);
      else if (action === 'duplicate') return { clipIds: s.duplicateClips([c.id]) };
      else {
        const b = Number(required(beat, 'beat'));
        if (b <= c.startBeat || b >= c.startBeat + c.durationBeats) throw Error('Поставь точку внутри клипа');
        if (action === 'split') return { clipIds: required(s.splitClip(c.id, b), 'точку разреза') };
        if (action === 'left') s.trimClipLeft(c.id, b);
        else s.trimClipRight(c.id, b);
      }
      break;
    }
    default:
      signal.throwIfAborted();
      return (await import('./music')).makeMusic(draft, r, signal);
  }
  return {};
}
