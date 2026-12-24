import type {Project} from './types/project';

export type GameFormat='wav'|'flac'|'ogg';
export type GameState={name:string;gains:{trackId:string;gain:number}[]};
export interface GameSettings{
  sampleRate:44100|48000;
  startFrame:number;
  endFrame:number; // exclusive
  tailSeconds:number;
  smoothMs:number;
  quantize:'now'|'beat'|'bar'|'loop';
  fadeBeats:number;
  states:GameState[];
}
export const gameFormats:GameFormat[]=['wav','flac','ogg'];
export function frameAt(beat:number,bpm:number,sr:number){return Math.round(beat*60*sr/bpm);}
export function beatAt(frame:number,bpm:number,sr:number){return frame*bpm/(sr*60);}
export function defaultGame(p:Project):GameSettings{
  const rate=48000;
  const end=p.tracks.reduce((t,x)=>x.clips.reduce((v,c)=>Math.max(v,c.startBeat+c.durationBeats),t),0);
  return {sampleRate:rate,startFrame:0,endFrame:frameAt(end||p.timeSignature[0]*4,p.bpm,rate),
    tailSeconds:2,smoothMs:4,quantize:'beat',fadeBeats:1,states:[{name:'Full',gains:[]}]};
}
export function gameLayers(p:Project,c:GameSettings){
  const solo=p.tracks.some(t=>t.solo);
  const from=beatAt(c.startFrame,p.bpm,c.sampleRate),to=beatAt(c.endFrame,p.bpm,c.sampleRate);
  return p.tracks.filter(t=>(solo?t.solo:!t.muted)&&t.clips.some(v=>
    !v.muted&&v.gain>0&&v.startBeat<to-1e-8&&v.startBeat+v.durationBeats>from+1e-8));
}
export function intensityStates(p:Project,c:GameSettings):GameState[]{
  const layers=gameLayers(p,c);
  return ['Exploration','Suspicion','Combat'].map((name,k)=>({name,gains:layers.map((t,i)=>{
    const rhythm=t.routing?.busGroup==='drums'||t.type==='beat';
    const value=layers.length===1?.4:rhythm?.12:i===0?.85:i%2?.28:.5;
    return {trackId:t.id,gain:[value,(1+value)/2,1][k]};
  })}));
}
export const gainOf=(s:GameState,id:string)=>s.gains.find(g=>g.trackId===id)?.gain??1;
export function checkGame(c:GameSettings,p?:Project){
  const range=(v:number,min:number,max:number)=>Number.isFinite(v)&&v>=min&&v<=max;
  if(!c||![44100,48000].includes(c.sampleRate)||!Number.isSafeInteger(c.startFrame)||!Number.isSafeInteger(c.endFrame)
    ||c.startFrame<0||!range(c.endFrame-c.startFrame,128,300*c.sampleRate)
    ||!range(c.tailSeconds,0,10)||!range(c.smoothMs,0,100)||!range(c.fadeBeats,0,32)
    ||!['now','beat','bar','loop'].includes(c.quantize))throw Error('Loop: 128 frames – 300 s, tail 0–10 s, smoothing 0–100 ms');
  if(!Array.isArray(c.states)||c.states.length<1||c.states.length>8)throw Error('Expected 1–8 states');
  const seen=new Set<string>();
  for(const s of c.states){
    if(typeof s?.name!=='string'||!s.name.trim()||s.name.length>48||seen.has(s.name.trim().toLowerCase())||
      !Array.isArray(s.gains)||s.gains.length>256)throw Error('Use distinct state names (1–48)');
    seen.add(s.name.trim().toLowerCase());
    const ids=new Set<string>();
    for(const g of s.gains){
      if(typeof g?.trackId!=='string'||!g.trackId||g.trackId.length>110||ids.has(g.trackId)||!range(g.gain,0,1)
        ||p&&!p.tracks.some(t=>t.id===g.trackId))throw Error('Invalid layer or gain');
      ids.add(g.trackId);
    }
  }
  return c;
}
export function gameSettings(p:Project){
  const c=p.gameAudio??defaultGame(p);
  return {...c,states:c.states.map(s=>({...s,gains:s.gains.filter(g=>p.tracks.some(t=>t.id===g.trackId))}))};
}
export function gameTiming(c:GameSettings,bpm:number,beatsPerBar:number){
  const length=c.endFrame-c.startFrame,framesPerBeat=c.sampleRate*60/bpm;
  const grid=c.quantize==='bar'?beatsPerBar:c.quantize==='beat'?1:0;
  const step=grid?framesPerBeat*grid:length;
  return {length,framesPerBeat,step,fadeFrames:Math.min(length,Math.round(c.fadeBeats*framesPerBeat))};
}
// Restart the quantization grid at each wrap, including fractional last bars.
export function nextBoundary(c:GameSettings,bpm:number,meter:number,elapsedFrames:number){
  const {step,length}=gameTiming(c,bpm,meter);
  const frame=Math.max(0,Math.ceil(elapsedFrames)),local=frame%length;
  if(c.quantize==='now')return frame;
  return frame-local+Math.min(length,Math.round(Math.ceil(local/step)*step));
}

export interface GamePackage{
  config:GameSettings;
  formats:GameFormat[];
  beatsPerBar:number;
  trim:number;
  layers:{id:string;name:string}[];
  includeStems:boolean;
  transitions:boolean;
}
export function gameEntries(g:GamePackage){
  const states=g.config.states;
  return [
    ...states.map((s,i)=>({kind:'state' as const,name:s.name,index:i})),
    ...(g.includeStems?g.layers.map((l,i)=>({kind:'stem' as const,name:l.name,index:i})):[]),
    ...(g.transitions?states.slice(1).map((s,i)=>({kind:'transition' as const,name:states[i].name+' to '+s.name,index:i})):[])
  ];
}
