import type { AutomationParam,AutomationPoint,TrackAutomationLane,TrackBusGroup,Track,TrackRoutingSettings } from './types/project';

export const busNames=['master','drums','bass','vocal','synth'] as const;
export type Bus={
  parent?:TrackBusGroup; level?:number; mute?:boolean; width?:number;
  compress?:boolean; threshold?:number; ratio?:number; attack?:number; release?:number; makeup?:number;
};
export type Mixer={buses?:Partial<Record<TrackBusGroup,Bus>>;mono?:boolean;reverbReturn?:number;delayReturn?:number};
export const busDefaults:Required<Bus>={parent:'master',level:1,mute:false,width:100,compress:false,threshold:-20,ratio:3,attack:12,release:140,makeup:0};
export const ranges={level:[0,1.5],width:[0,200],threshold:[-80,0],ratio:[1,20],attack:[0,500],release:[5,1000],makeup:[-18,18]} as const;
export function isBus(id:unknown):id is TrackBusGroup{return busNames.some(n=>n===id);}
export function busSettings(m:Mixer|undefined,id:TrackBusGroup){
  const cfg=m?.buses?.[id],result={...busDefaults};
  for(const name of Object.keys(ranges) as (keyof typeof ranges)[]){
    const value=cfg?.[name], [min,max]=ranges[name];
    if(typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max)result[name]=value;
  }
  result.compress=cfg?.compress===true;result.mute=cfg?.mute===true;
  if(id!=='master'&&isBus(cfg?.parent))result.parent=cfg.parent;
  return result;
}
export function busPath(m:Mixer|undefined,id:TrackBusGroup){
  const path:TrackBusGroup[]=[];
  while(id!=='master'){
    if(path.includes(id))throw Error('Mixer routing cycle');
    path.push(id);id=busSettings(m,id).parent;
  }
  return [...path,'master' as const];
}
export function changeBus(m:Mixer|undefined,id:TrackBusGroup,patch:Bus):Mixer{
  if(!isBus(id)||id==='master'&&patch.parent!==undefined||patch.parent!==undefined&&!isBus(patch.parent))
    throw Error('Invalid mixer output');
  const next={...m,buses:{...m?.buses,[id]:{...m?.buses?.[id],...patch}}};
  busPath(next,id);
  return next;
}
export function sourceIds(route?:TrackRoutingSettings){
  const ids=Array.isArray(route?.sidechainSources)?route.sidechainSources.slice(0,8):[];
  if(route?.sidechainSourceTrackId)ids.unshift(route.sidechainSourceTrackId);
  return [...new Set(ids)];
}
export const params=['volume','pan','filterCutoff','reverbSend','delaySend','parallelMix'] as const;
export const limits:Record<AutomationParam,[number,number]>={volume:[0,1.5],pan:[-1,1],filterCutoff:[0,1],reverbSend:[0,1],delaySend:[0,1],parallelMix:[0,1]};
const clamp=(v:number,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v));
// Older editor lanes used 0..1. MCP saved absolute frequencies. Keep 0 at 150 Hz.
export const cutoffHz=(n:number)=>n>1?clamp(n,120,20000):Math.max(120,150*Math.pow(20000/150,clamp(n,-1,1)));
export const normalizedCutoff=(hz:number)=>Math.log(clamp(hz,120,20000)/150)/Math.log(20000/150);
export const controlValue=(param:AutomationParam,v:number)=>param==='filterCutoff'&&v>1?normalizedCutoff(v):v;
export function curveValue(a:AutomationPoint,t:number){
  if(a.curve==='smooth')return t*t*(3-2*t);
  if(a.curve==='exponential')return Math.expm1(4*t)/Math.expm1(4);
  if(a.curve==='bezier'){
    const u=1-t;
    return 3*u*u*t*clamp(a.c1??.25)+3*u*t*t*clamp(a.c2??.75)+t*t*t;
  }
  return t;
}
export function evaluateAutomationAtBeat(points:AutomationPoint[],beat:number,param:AutomationParam='volume'):number|null{
  if(!points?.length)return null;
  let lo=0,hi=points.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(points[mid].beat<=beat)lo=mid+1;else hi=mid;}
  const a=points[Math.max(0,lo-1)],b=points[lo],v=controlValue(param,a.value);
  if(!b||lo===0)return v;
  return v+(controlValue(param,b.value)-v)*curveValue(a,(beat-a.beat)/(b.beat-a.beat));
}
export function laneValues(lanes:TrackAutomationLane[],beat:number){
  const output=new Map<AutomationParam,number>();
  for(const lane of lanes){
    if(!lane.enabled||!params.includes(lane.param))continue;
    const value=evaluateAutomationAtBeat(lane.points,beat,lane.param);
    if(value===null||!Number.isFinite(value))continue;
    output.set(lane.param,value);
    const [min,max]=limits[lane.param],u=clamp((value-min)/(max-min));
    if(Array.isArray(lane.links))for(const target of lane.links){
      if(output.has(target)||!params.includes(target))continue;
      const [a,b]=limits[target];output.set(target,a+u*(b-a));
    }
  }
  return output;
}
export function automationBeats(lanes:TrackAutomationLane[],from:number,to:number){
  const times=new Set<number>([from,to]);
  for(const l of lanes){
    if(!l.enabled)continue;
    for(let i=0;i<l.points.length;i++){
      const p=l.points[i],end=l.points[i+1]?.beat;
      if(p.beat>to)break;
      if(p.beat>from)times.add(p.beat);
      if(!end||end<=from||!p.curve||p.curve==='linear')continue;
      const n=clamp(Math.ceil((end-p.beat)*32),16,512);
      for(let j=1;j<n;j++){
        const t=p.beat+(end-p.beat)*j/n;
        if(t>from&&t<to)times.add(t);
      }
    }
  }
  return [...times].sort((a,b)=>a-b);
}
export function latencyPlan(m:Mixer|undefined,tracks:Track[],rate:number){
  const shift=(t:Track)=>t.dsp?.enabled===true&&Number(t.dsp.shiftMix)>0&&t.dsp.shiftHz!==0?127:0;
  const maxShift=tracks.reduce((n,t)=>Math.max(n,shift(t)),0);
  const ahead=Math.floor(.006*rate);
  const busDelays=new Map<TrackBusGroup,number>();
  for(const id of busNames)busDelays.set(id,busPath(m,id).filter(k=>k!=='master'&&busSettings(m,k).compress).length*ahead);
  const longest=Math.max(...busDelays.values());
  return {longest,maxShift,forTrack(t:Track){
    const send=maxShift-shift(t)+longest;
    return {main:send-(busDelays.get(t.routing?.busGroup??'master')??0),send,pre:maxShift+longest+ahead};
  }};
}
