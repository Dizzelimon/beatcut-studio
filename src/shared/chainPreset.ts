import type {Track,TrackEffect} from './types/project';

export interface ChainPreset {
  schema:'BeatCut.chain.v1';
  name:string;
  parallelMix:number;
  effects:Omit<TrackEffect,'id'>[];
}

export function readChainPreset(data:unknown):ChainPreset{
  const p=data as Partial<ChainPreset>;
  if(p?.schema!=='BeatCut.chain.v1'||typeof p.name!=='string'||!p.name.trim()||p.name.length>100||
     typeof p.parallelMix!=='number'||!Number.isFinite(p.parallelMix)||p.parallelMix<0||p.parallelMix>1||
     !Array.isArray(p.effects)||!p.effects.length||p.effects.length>32)throw Error('Invalid insert chain');
  const effects=p.effects.map(e=>{
    if(typeof e?.presetId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(e.presetId)||
       typeof e.enabled!=='boolean'||!Number.isFinite(e.intensity)||e.intensity<0||e.intensity>1||
       (e.branch!==undefined&&e.branch!=='A'&&e.branch!=='B'))throw Error('Invalid insert');
    return {presetId:e.presetId,intensity:e.intensity,enabled:e.enabled,branch:e.branch??'A'};
  });
  return {schema:p.schema,name:p.name.trim(),parallelMix:p.parallelMix,effects};
}
export function saveChain(t:Track,name=t.name){
  return readChainPreset({schema:'BeatCut.chain.v1',name:name.slice(0,100),effects:t.effects,parallelMix:t.routing?.parallelMix??0});
}
export function applyChain(t:Track,preset:ChainPreset,known:{id:string}[],makeId:()=>string):Partial<Track>{
  const p=readChainPreset(preset);
  const effects=p.effects.map(e=>{
    if(!known.some(f=>f.id===e.presetId))throw Error('Unknown effect: '+e.presetId);
    return {...e,id:makeId()};
  });
  return {effects,routing:{...(t.routing??{busGroup:'master',delaySend:0,reverbSend:0}),parallelMix:p.parallelMix}};
}
