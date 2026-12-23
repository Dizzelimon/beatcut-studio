import type { Schema } from './playground';

export type TrackDSP = Record<string,number|string|number[]|boolean>;
type Field = Schema & { initial: TrackDSP[string]; step?:number; label:string };
const slider=(label:string,minimum:number,maximum:number,initial:number,step=1):Field=>
  ({label,type:'number',minimum,maximum,initial,step});
const menu=(label:string,...values:string[]):Field=>({type:'string',enum:values,initial:values[0],label});
const toggle=(label:string):Field=>({label,type:'boolean',initial:false});
const mix=(label:string,initial:number)=>slider(label,0,1,initial,.01);
const db=(label:string,initial:number)=>slider(label+' · dB',-80,0,initial);
const band=(name:string,threshold:number)=>({
  [name+'Threshold']:db(name+' threshold',threshold),
  [name+'Ratio']:slider(name+' ratio',1,20,3,.1),
  [name+'Gain']:slider(name+' · dB',-12,12,0,.1)
});
export const rackGroups:Record<string,Record<string,Field>>={
  'Gate / Transient':{
    gate:menu('Mode','off','gate','expander'),gateDb:db('Threshold',-44),
    gateRatio:slider('Ratio',1,10,2,.1),gateHold:slider('Hold · ms',0,300,30),
    gateAttack:slider('Attack · ms',.1,100,2,.1),gateRelease:slider('Release · ms',5,1000,90),
    transient:slider('Attack · dB',-15,15,0,.1),body:slider('Sustain · dB',-12,12,0,.1),
  },
  'Multiband':{
    multiband:toggle('Multiband'),lowHz:slider('Low · Hz',40,600,160),highHz:slider('High · Hz',800,16000,3400),
    listen:menu('Solo','off','low','mid','high'),attackMs:slider('Attack · ms',.1,200,12,.1),
    releaseMs:slider('Release · ms',5,1500,130),parallel:mix('Dry / Wet',1),
    ...band('low',-22),...band('mid',-19),...band('high',-24),
  },
  'Dynamic EQ':{
    eqMode:menu('Channel','off','stereo','mid','side'),eqHz:slider('Hz',30,18000,3200),
    eqQ:slider('Q',.2,15,1.5,.1),eqGain:slider('Gain · dB',-15,15,0,.1),
    eqThreshold:db('Threshold',-25),eqDepth:slider('Range · dB',-18,12,-5,.1),
    eqAttack:slider('Attack · ms',.1,200,6,.1),eqRelease:slider('Release · ms',5,1200,125),
    width:slider('Stereo · %',0,200,100),
  },
  'Volume Shaper':{
    shapeMix:mix('Dry / Wet',0),shapeBeats:slider('Beats',.125,8,1,.125),
    shape:{type:'array',maxItems:32,items:{type:'number',minimum:0,maximum:1},initial:[0,.22,.52,.79,.93,1,1,1],label:'Volume'},
    clipper:toggle('Clipper'),clipDb:slider('Ceiling · dB',-24,0,-3,.1),
  },
  'Space / Shift':{
    roomMix:mix('Room · Dry / Wet',0),roomDecay:slider('Decay · s',.15,8,1.8,.05),
    roomDamping:slider('Damping · Hz',300,18000,6500,50),
    shiftMix:mix('Shift · Dry / Wet',0),shiftHz:slider('Offset · Hz',-1500,1500,40,.5),
  },
  'Granular Delay':{
    grainMix:mix('Dry / Wet',0),grainMs:slider('Grain · ms',12,180,70),grainDelay:slider('Delay · ms',10,1300,270),
    grainPitch:slider('Pitch · st',-12,12,7,.1),grainSpread:slider('Spread · ms',0,200,25),
    grainFeedback:slider('Feedback',0,.82,.22,.01),grainReverse:toggle('Reverse'),
  },
  'Spectral Freeze':{
    freezeMix:mix('Dry / Wet',0),freezeBeat:slider('Capture · beat',0,100000,.5,.125),
    freezeBeats:slider('Hold · beats',.125,64,2,.125),
  },
};
export const rackFields:Record<string,Field>=Object.assign({},...Object.values(rackGroups));
export const rackSchema:Schema={type:'object',additionalProperties:false,properties:Object.fromEntries(
  Object.entries(rackFields).map(([k,{label,initial,step,...schema}])=>[k,{...schema,description:label}]))};
export function rackValues(config?:TrackDSP):TrackDSP{
  const result:TrackDSP={};
  for(const [key,f] of Object.entries(rackFields)){
    const v=config?.[key];
    const valid=f.type==='array'?Array.isArray(v)&&v.length>=2&&v.length<=32&&v.every(n=>Number.isFinite(n)&&n>=0&&n<=1):
      f.type==='boolean'?typeof v==='boolean':f.enum?typeof v==='string'&&f.enum.includes(v):
      typeof v==='number'&&Number.isFinite(v)&&v>=f.minimum!&&v<=f.maximum!;
    result[key]=valid?v!:f.initial;
  }
  return result;
}
