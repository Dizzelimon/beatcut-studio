import {create} from 'zustand';
import {useProjectStore as projects} from '@store/useProjectStore';
import {useTransportStore} from '@store/useTransportStore';
import {useUIStore} from '@store/useUIStore';
import {AudioEngine} from '@audio/AudioEngine';
import {renderGame,stateBuffer,describeGame,type GameBank} from '@audio/gameLoop';
import {playGame,stopGame} from '@audio/gamePlayer';
import {encodeWav16} from '@audio/WavExporter';
import {gameEntries,gameSettings,beatAt,gameFormats,type GameFormat,type GamePackage} from '@shared/gameAudio';
import type {Project} from '@shared/types/project';
import type {StemSetup} from '@shared/types/ipc';
import {transportPause} from './audioRuntime';

type Analysis=ReturnType<typeof describeGame>;
type Action='analyze'|'preview'|'export';
interface Request{
  intensity?:number;state?:number;formats?:GameFormat[];includeStems?:boolean;transitions?:boolean;
}
export const gameUI=create<{busy?:string;analysis?:Analysis;action?:Action}>(()=>({}));
let cache:GameBank|undefined;
let active:AbortController|undefined;
export function cancelGame(){
  active?.abort();
  stopGame();
}
projects.subscribe((s,old)=>{
  if(s.project!==old.project){
    cancelGame();cache=undefined;gameUI.setState({analysis:undefined});
  }
});
async function save(p:Project,bank:GameBank,opts:Request,signal:AbortSignal){
  const {config,bpm,trim,meter}=bank;
  const formats=opts.formats??['wav','ogg','flac'];
  if(!formats.length||formats.some(f=>!gameFormats.includes(f))||new Set(formats).size!==formats.length)
    throw Error('Choose WAV, FLAC or OGG once each');
  const game:GamePackage={config,formats,trim,beatsPerBar:meter,
    layers:bank.layers.map(l=>({id:l.id,name:l.name.slice(0,120)})),
    includeStems:opts.includeStems??true,transitions:opts.transitions??true};
  const items=gameEntries(game),sampleRate=config.sampleRate;
  const setup:StemSetup={game,name:p.name,sampleRate,bpm,mode:'tracks',tailSeconds:0,count:items.length,
    startBeat:beatAt(config.startFrame,bpm,sampleRate),endBeat:beatAt(config.endFrame,bpm,sampleRate)};
  const api=window.bcut.stems;
  const start=await api.start(setup);
  if(!start.ok)throw Error(start.error.message);
  const token=start.data;
  const cancel=()=>{void api.cancel(token).catch(()=>undefined);};
  signal.addEventListener('abort',cancel,{once:true});
  try{
    for(const [i,it] of items.entries()){
      signal.throwIfAborted();
      gameUI.setState({busy:(i+1)+' / '+items.length+' · '+it.name});
      const b=it.kind==='stem'?bank.layers[it.index].audio:stateBuffer(bank,it.index,it.kind==='transition');
      const added=await api.add(token,it.name,encodeWav16(b,false));
      if(!added.ok)throw Error(added.error.message);
    }
    signal.throwIfAborted();
    const finish=await api.finish(token);
    if(!finish.ok)throw Error(finish.error.message);
    return {saved:true,formats,files:finish.data,frames:config.endFrame-config.startFrame,sampleRate};
  }catch(error){await api.cancel(token).catch(()=>undefined);throw error;}
  finally{signal.removeEventListener('abort',cancel);}
}
export async function runGame(p:Project,action:Action,opts:Request={},outside?:AbortSignal){
  const ui=useUIStore.getState();
  if(active||ui.exporting)throw Error('Export or game render busy');
  if(projects.getState().project!==p)throw Error('Project changed');
  outside?.throwIfAborted();
  const controller=active=new AbortController(),signal=controller.signal;
  const abort=()=>controller.abort();
  outside?.addEventListener('abort',abort,{once:true});
  if(action==='export')ui.setExporting(true);
  gameUI.setState({busy:'Game Audio',action});
  try{
    if(!cache){
      const built=await renderGame(p,gameSettings(p),signal,busy=>gameUI.setState({busy}));
      signal.throwIfAborted();
      cache=built;
    }
    const bank=cache;
    if(action==='analyze'){
      const analysis=describeGame(bank);
      gameUI.setState({analysis});
      return analysis;
    }
    if(action==='preview'){
      const length=bank.config.states.length;
      if(opts.state!==undefined&&(opts.state>=length||opts.intensity!==undefined))throw Error('Select one state or intensity');
      const intensity=opts.intensity??(opts.state??0)/Math.max(1,length-1);
      const engine=AudioEngine.instance;
      if(useTransportStore.getState().status==='playing')transportPause();
      engine.stopPreview();
      await engine.resume();signal.throwIfAborted();
      return playGame(engine.context,bank,intensity);
    }
    return await save(p,bank,opts,signal);
  }finally{
    outside?.removeEventListener('abort',abort);
    active=undefined;
    gameUI.setState({busy:undefined,action:undefined});
    if(action==='export')ui.setExporting(false);
  }
}
