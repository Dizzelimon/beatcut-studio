export type ProgramKind='instrument'|'effect';
export interface Dial {name:string;min:number;max:number;default:number;value?:number}
export interface DSPProgram {
  name:string;
  source:string;
  parameters:Dial[];
  oversampling:1|2|4;
}
export interface DSPCode { ops:number[]; args:number[]; values:number[]; factor:number; cost:number }
const signals=['hz','velocity','time','bpm','input','pi','rate'];
// Indices 20+ are shared with the fixed worklet. No executable source is passed to the audio thread.
const functions=['sine','saw','tri','pulse','noise','decay','lp','hp','bp','follow','abs','tanh','sin','clip','fold','min','max','sqrt'];
const arities=[1,1,1,2,0,1,2,2,2,2,1,1,1,1,1,2,2,1];
const reserved=new Set([...signals,...functions,'constructor','prototype','this','globalThis','window','eval','function','return','new']);
const validNumber=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=100000;
function fields(value:unknown,keys:string[]){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))
    throw Error('DSP · invalid field');
}
export function compileDSP(program:DSPProgram,kind:ProgramKind):DSPCode {
  fields(program,['name','source','parameters','oversampling']);
  const {name,source,parameters,oversampling:factor}=program;
  if(typeof name!=='string'||!name.trim()||name.length>80||typeof source!=='string'||source.length>1024||
    !Array.isArray(parameters)||parameters.length>12||![1,2,4].includes(factor))throw Error('DSP · invalid program or size');
  const index=new Map<string,number>(),values:number[]=[];
  for(const p of parameters){
    fields(p,['name','min','max','default','value']);
    if(typeof p.name!=='string'||!/^[a-zA-Z][a-zA-Z0-9_]{0,23}$/.test(p.name)||index.has(p.name)||reserved.has(p.name)||
      ![p.min,p.max,p.default].every(validNumber)||p.min>=p.max||p.default<p.min||p.default>p.max||
      (p.value!==undefined&&(!validNumber(p.value)||p.value<p.min||p.value>p.max)))throw Error('DSP · invalid or duplicate parameter');
    index.set(p.name,values.length);values.push(p.value??p.default);
  }
  const ops:number[]=[],args:number[]=[];
  let pos=0,token='',cost=0,hasInput=false;
  function fail(message:string):never {throw Error('DSP · '+message+' @ '+(1+pos-token.length));}
  const scan=/\s+|[A-Za-z][A-Za-z0-9_]*|(?:\d+(?:\.\d*)?|\.\d+)|[()+*,/\-]/y;
  function next(){
    token='';
    while(pos<source.length){
      scan.lastIndex=pos;
      const match=scan.exec(source);
      if(!match)fail('unexpected character');
      pos=scan.lastIndex;
      if(!/\s/.test(match[0])){token=match[0];return;}
    }
  }
  function take(s:string){if(token!==s)fail('expected '+s);next();}
  function emit(op:number,arg=0){
    cost+=op>=20?4:1;
    if(ops.length>=80||cost*factor>320)fail('operation budget exceeded');
    ops.push(op);args.push(arg);
  }
  function expression(depth=0,min=0){
    if(depth>16)fail('nesting limit');
    const t=token;next();
    if(t==='('){expression(depth+1);take(')');}
    else if(t==='-'){expression(depth+1,3);emit(13);}
    else if(/^[0-9.]/.test(t)){
      const n=Number(t);if(!validNumber(n))fail('number out of range');emit(0,n);
    }else if(index.has(t))emit(1,index.get(t));
    else if(signals.includes(t)){
      if(t==='input'){if(kind!=='effect')fail('input is for track effects');hasInput=true;}
      emit(2+signals.indexOf(t));
    }else{
      const k=functions.indexOf(t);
      if(k<0)fail('unknown symbol '+t.slice(0,24));
      take('(');
      for(let j=0;j<arities[k];j++){if(j)take(',');expression(depth+1);}
      take(')');emit(20+k);
    }
    while(token&&'+-*/'.includes(token)){
      const op='+-*/'.indexOf(token),priority=op<2?1:2;
      if(priority<min)break;
      next();expression(depth+1,priority+1);emit(9+op);
    }
  }
  next();expression();if(token)fail('unexpected token');
  if(kind==='effect'&&!hasInput)fail('effect requires input');
  return {ops,args,values,factor,cost:cost*factor};
}
export function validDSP(value:unknown,kind:ProgramKind):value is DSPProgram{
  try{compileDSP(value as DSPProgram,kind);return true;}catch{return false;}
}
const dial=(name:string,min:number,max:number,initial:number):Dial=>({name,min,max,default:initial});
export const programExamples:Record<ProgramKind,DSPProgram[]>={
  instrument:[
    {name:'Razor Bass',oversampling:2,parameters:[dial('drive',1,10,3.8),dial('cutoff',60,6000,700)],
      source:'0.66 * tanh(drive * lp(saw(hz) + 0.44 * saw(hz * 1.008), cutoff + 2100 * decay(105))) + 0.22 * sine(hz / 2)'},
    {name:'Pulse Kick',oversampling:2,parameters:[dial('bend',0,8,4),dial('tail',60,600,190)],
      source:'tanh(1.7 * sine(hz * (1 + bend * decay(24)))) * decay(tail) + 0.15 * noise() * decay(7)'},
    {name:'Wire Bell',oversampling:2,parameters:[dial('ratio',1,6,2.7),dial('depth',0,5,2.2)],
      source:'sin(2 * pi * hz * time + depth * sine(hz * ratio) * decay(220)) * decay(850)'}
  ],
  effect:[
    {name:'Parallel Heat',oversampling:2,parameters:[dial('drive',1,10,3),dial('mix',0,1,.4)],
      source:'input * (1 - mix) + tanh(input * drive) * mix'},
    {name:'Air Cut',oversampling:1,parameters:[dial('cutoff',50,16000,2200)],source:'lp(lp(input, cutoff), cutoff)'},
    {name:'Soft Level',oversampling:1,parameters:[dial('threshold',.03,.8,.24),dial('release',10,500,130)],
      source:'input * min(1, threshold / max(0.001, follow(input, release)))'}
  ],
};

export function buildProgram(args:Record<string,unknown>,kind:ProgramKind,base?:DSPProgram){
  const program:DSPProgram={
    name:(args.instrumentName??args.effectName??args.name??base?.name??'DSP') as string,
    source:(args.source??base?.source) as string,
    parameters:(args.parameters??base?.parameters??[]) as Dial[],
    oversampling:(args.oversampling??base?.oversampling??1) as DSPProgram['oversampling'],
  };
  if(Array.isArray(args.values)){
    const map=new Map(program.parameters.map(p=>[p.name,{...p}]));
    for(const {name,value} of args.values){
      const dial=map.get(name);
      if(!dial)throw Error('DSP · unknown parameter '+name);
      dial.value=value;
    }
    program.parameters=Array.from(map.values());
  }
  const code=compileDSP(program,kind);
  return {program,cost:code.cost};
}
export interface ProgramPreset {schema:'BeatCut.dsp.v1';kind:ProgramKind;program:DSPProgram}
export function readProgramPreset(raw:unknown):ProgramPreset{
  fields(raw,['schema','kind','program']);
  const preset=raw as ProgramPreset;
  if(preset.schema!=='BeatCut.dsp.v1'||!['instrument','effect'].includes(preset.kind))throw Error('Invalid DSP preset');
  compileDSP(preset.program,preset.kind);
  return preset;
}
