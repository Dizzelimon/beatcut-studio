import {busNames,busSettings,latencyPlan,sourceIds} from '../shared/mixer';
import {buildProgram,type ProgramKind} from '@shared/dspProgram';
import { rackValues } from '@shared/trackDSP';
import { quadDefaults } from '@shared/quad';
import { messaging } from './messages';
import { useProjectStore as projects } from '@store/useProjectStore';
import { useUIStore } from '@store/useUIStore';
import { useTransportStore } from '@store/useTransportStore';
import { referenceTools,checkTool, projectActions, switchingActions, type Request, type Reply } from '../shared/playground';
import { catalog } from './music';
import { approve, room, team, transaction, cooperate, play, findTake, listTakes, audition } from './session';
import { lookup, required } from './editor';
import { projectTransitionInProgress } from '../services/projectService';
import { projectAction, projectVersions } from './projects';
let rev = 1;
projects.subscribe((s, old) => {
  if (s.project !== old.project) rev++;
});
export const revision = () => rev;
export async function execute(r: Request, signal: AbortSignal): Promise<unknown> {
  const { name, args } = r;
  const tool = checkTool(name, args, r.mode);
  signal.throwIfAborted();
  if (projectTransitionInProgress()) throw Error('Project is switching; retry after the transition');
  const { project: p, session } = projects.getState();
  if(referenceTools.includes(name))return (await import('./reference')).referenceRequest(p,r,signal);
  if(name==='scan_plugins')return window.bcut.studio.plugins({action:'scan',choose:args.choose===true});
  if(name==='plugin_parameters'){
    const fx=required(p.tracks.find(t=>t.id===args.trackId)?.nativeFX,'VST3 / CLAP');
    const start=Number(args.offset??0);
    return {name:fx.name,format:fx.format,pluginId:fx.id,total:fx.params.length,
      hasState:!!(fx.state.component||fx.state.controller),params:fx.params.slice(start,start+100)};
  }
  if(name==='game_audio'){
    const {gameSettings,gameLayers}=await import('../shared/gameAudio');
    const config=gameSettings(p);
    return {config,bpm:p.bpm,beatsPerBar:p.timeSignature[0],layers:gameLayers(p,config).map(t=>({id:t.id,name:t.name}))};
  }
  if(name==='check_game_loop'||name==='preview_game'){
    const game=await import('../services/gameService');
    if(name==='preview_game'&&args.stop){game.cancelGame();return {stopped:true};}
    return game.runGame(p,name==='preview_game'?'preview':'analyze',args,signal);
  }
  if(name==='mixer'){
    const sampleRate=Number(args.sampleRate??44100),plan=latencyPlan(p.mixer,p.tracks,sampleRate);
    return {sampleRate,mono:!!p.mixer?.mono,reverbReturn:p.mixer?.reverbReturn??.65,delayReturn:p.mixer?.delayReturn??.55,
      buses:Object.fromEntries(busNames.map(k=>[k,busSettings(p.mixer,k)])),
      tracks:p.tracks.map(t=>({id:t.id,name:t.name,routing:t.routing,sidechains:sourceIds(t.routing),effects:t.effects,alignment:plan.forTrack(t)}))};
  }
  if(name==='validate_dsp')return buildProgram(args,args.kind as ProgramKind);
  if (name === 'project_versions') return projectVersions(Number(args.offset ?? 0));
  if (name === 'get_instrument_parameters') {
    const c = lookup(p, args.clipId).clip;
    const patch=required(c.midiData,'MIDI clip').patch;
    return {clipId:c.id,patch,...(patch.quad ? {effectiveQuad:{...quadDefaults,...patch.quad}}:{})};
  }
  if (name === 'get_audio_metadata') {
    const { id, name, durationSeconds, sampleRate, channels, sourceKind } = required(p.assets.find(a => a.id === args.assetId), 'assetId');
    return { id, name, durationSeconds, sampleRate, channels, sourceKind };
  }
  if (projectActions.some(action => action === name) || name === 'authorize_audio_folder')
    return projectAction(r, signal, revision);
  if (name === 'analyze' || name === 'analyze_asset') return (await import('./analysis')).analyze(p, r, signal);
  if (name === 'producer_inbox' || name === 'producer_reply') return messaging(r, signal);
  if (name === 'measure_take') {
    const { analyze } = await import('./analysis');
    const take = findTake(args.takeId);
    const before = await analyze(p, r, signal);
    signal.throwIfAborted();
    const after = await analyze(take.project, r, signal);
    if (projects.getState().project !== p) throw Error('Проект изменился во время сравнения');
    return { before, after };
  }
  if (name === 'takes') return listTakes(args.takeId);
  if (name === 'listen_take') {
    if (room.getState().busy) throw Error('Студия занята');
    room.setState({ busy: 'Прослушивание' });
    try {
      return {
        playing: await audition(
          args.takeId ? findTake(args.takeId).project : p,
          signal,
          Number(args.beat ?? 0),
          Number(args.beats ?? 12),
        ),
      };
    } finally {
      if (projects.getState().session === session) room.setState({ busy: undefined });
    }
  }
  if (name === 'scene_info') return (await import('./video')).describe(p.visualizer);
  if (name === 'highlight') return (await import('./video')).highlight(p, args, signal);
  if (name === 'catalog') return catalog(p, args);
  if (tool.access === 'save') {
    if (room.getState().busy) throw Error('Студия занята');
    if (args.revision !== undefined && args.revision !== revision()) throw Error('Project revision changed; call project');
    room.setState({ busy: 'Экспорт' });
    try {
      await approve(r, p, p, signal);
      if (projects.getState().project !== p) throw Error('Проект изменился');
      signal.throwIfAborted();
      return await (await import('./output')).writeExport(p, r, signal);
    } finally {
      if (projects.getState().session === session) room.setState({ busy: undefined });
    }
  }
  if (tool.access === 'edit') return transaction(r, signal, revision);
  if (name === 'team') return team();
  if (name === 'collaborate') return cooperate(r);
  if (name === 'playback') return play(r);
  if (name === 'inspect') {
    if (args.clipId) {
      const c = lookup(p, args.clipId).clip,
        n = Number(args.offset ?? 0);
      return { ...c, midiData: c.midiData && { ...c.midiData, notes: c.midiData.notes.slice(n, n + 256) } };
    }
    const { clips, nativeFX, ...track } = required(
      p.tracks.find((t) => t.id === args.trackId),
      'trackId',
    );
    return { ...track, nativeFX:nativeFX&&{name:nativeFX.name,format:nativeFX.format,id:nativeFX.id}, count: clips.length, effectiveDSP:rackValues(track.dsp) };
  }
  if (name === 'project')
    return {
      revision: rev,
      projectId: p.id,
      name: p.name,
      bpm: p.bpm,
      key: p.musicalScale,
      timeSignature: p.timeSignature,
      sections: p.sections,
      tracks: p.tracks.map(({ id, name, type, clips, volume, muted, solo, locked, pan }) => ({
        id,
        name,
        type,
        count: clips.length,
        volume,
        muted,
        solo,
        locked,
        pan,
      })),
      selection: useUIStore.getState().selectedClipIds,
    };
  if (name === 'clips') {
    const from = Number(args.offset ?? 0);
    return p.tracks
      .filter((t) => !args.trackId || t.id === args.trackId)
      .flatMap((t) =>
        t.clips.map(({ id, name, assetId, startBeat, durationBeats, midiData }) => ({
          trackId: t.id,
          id,
          name,
          assetId,
          startBeat,
          durationBeats,
          notes: midiData?.notes.length,
        })),
      )
      .slice(from, from + Number(args.limit ?? 50));
  }
  if (name === 'transport') {
    const { positionBeat, status, loop } = useTransportStore.getState();
    return { positionBeat, status, loop };
  }
  throw Error('Неизвестный инструмент');
}
export function installPlayground() {
  const calls = new Map<string, { controller: AbortController; switching: boolean }>();
  const unsubscribe = projects.subscribe((s, old) => {
    if (s.session === old.session) return;
    calls.forEach(c => { if (!c.switching) c.controller.abort(); });
    // Preserve credentials, address and the chosen access mode, but clear per-session data and audio grants.
    void window.bcut.studio?.revokeAudioFolders().catch(() => undefined);
  });
  const dispose = window.bcut.studio?.handle(
    async (req): Promise<Reply> => {
      const ac = new AbortController();
      const switching = switchingActions.some(action => action === req.name);
      calls.set(req.id, { controller: ac, switching });
      try {
        const data = await execute(req, ac.signal);
        ac.signal.throwIfAborted();
        return { ok: true, data };
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      } finally {
        calls.delete(req.id);
      }
    },
    (id) => calls.get(id)?.controller.abort(),
  );
  return () => {
    unsubscribe();
    dispose?.();
    calls.forEach(c => c.controller.abort());
  };
}
