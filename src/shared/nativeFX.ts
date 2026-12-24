export type PluginEntry={id:string;name:string;format:'CLAP'|'VST3'};
export type LanePoint={beat:number;value:number};
export type NativeParameter={id:number;name:string;value:number;locked:boolean;points?:LanePoint[]};
export type NativeFX=PluginEntry & {
  digest:string;params:NativeParameter[];state:{component?:string;controller?:string}
};
export type FXRequest=
  | {action:'scan';choose?:boolean}
  | {action:'inspect';id:string}
  | {action:'editor';fx:NativeFX}
  | {action:'render';fx:NativeFX;audio:Float32Array;bpm:number};
export type FXReply={plugins?:PluginEntry[];fx?:NativeFX;audio?:Float32Array};

export function orderedLane(points:LanePoint[]){
  if(!Array.isArray(points)||points.length>512)throw Error('Invalid automation lane');
  const sorted=[...points].sort((a,b)=>a.beat-b.beat);
  let prev=-1;
  for(const p of sorted){
    if(!Number.isFinite(p.beat)||p.beat<0||p.beat>100000||p.beat<=prev||
      !Number.isFinite(p.value)||p.value<0||p.value>1)throw Error('Expected distinct beats and values in [0,1]');
    prev=p.beat;
  }
  return sorted;
}
export function normalizedFX(fx:NativeFX):NativeFX {
  if(!fx||typeof fx.name!=='string'||!['CLAP','VST3'].includes(fx.format)||!/^[a-f0-9]{64}$/.test(fx.id)||
    !/^[a-f0-9]{64}$/.test(fx.digest)||!Array.isArray(fx.params)||fx.params.length>8192)throw Error('Invalid plug-in');
  const state:NativeFX['state']={};
  for(const key of ['component','controller'] as const){
    const value=fx.state?.[key];
    if(value===undefined)continue;
    if(typeof value!=='string'||value.length>8388608||value.length%2||/[^0-9a-f]/.test(value))throw Error('Invalid plug-in data');
    state[key]=value;
  }
  let count=0;
  const ids=new Set<number>();
  const params=fx.params.map(p=>{
    if(!Number.isInteger(p.id)||p.id<0||p.id>4294967295||ids.has(p.id)||typeof p.name!=='string'||
      !Number.isFinite(p.value)||p.value<0||p.value>1)throw Error('Invalid parameter');
    ids.add(p.id);
    const points=orderedLane(p.points??[]);
    if((count+=points.length)>32768)throw Error('Too many automation points');
    return {id:p.id,name:p.name.slice(0,256),locked:!!p.locked,value:p.value,...(points.length?{points}:{})};
  });
  return {id:fx.id,digest:fx.digest,format:fx.format,name:fx.name.slice(0,256),params,state};
}
