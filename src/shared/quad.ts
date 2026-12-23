import type { Schema } from './playground';


type Field = Schema & { initial: number | string | number[]; step?: number };
const range = (minimum: number, maximum: number, initial: number, step = .01): Field =>
  ({ type: step === 1 ? 'integer' : 'number', minimum, maximum, initial, step });
const choice = (...options: string[]): Field => ({ type: 'string', enum: options, initial: options[0] });
const curve = (initial: number[]): Field => ({ type: 'array', items: range(-1,1,0), maxItems: 64, initial });
const unit = (v = 0) => range(0, 1, v);
const filters = ['lowpass','highpass','bandpass','notch','comb','ladder','svf','acid','formant','off'];
const sources = ['velocity','key','lfo1','lfo2','lfo3','lfo4','env1','env2','env3','env4','macro1','macro2','macro3','macro4'];
export const destinations = ['cutoff','pitch','volume','resonance','cutoffB','resonanceB','drive','width','sub','noise','mix','pan','drift','pre','post'];
export const quadGroups: Record<string, Record<string, Field>> = {
  Quad: { mode: choice('poly','mono','legato'), quality: choice('1x','2x','4x','8x'), width: unit(.75), drift: range(0,25,0,.1),
    macro1: unit(), macro2: unit(), macro3: unit(), macro4: unit() },
};
for (let i=1;i<=4;i++) {
  const osc = 'osc'+i, lfo = 'lfo'+i, env = 'env'+i;
  quadGroups['OSC '+i] = {
    [osc+'Wave']: choice('sawtooth','sine','triangle','pulse','table','off'),
    [osc+'Level']: unit(i===1 ? .75 : 0), [osc+'Tune']: range(-36,36,0,.1),
    [osc+'Cents']: range(-100,100,0,1), [osc+'Phase']: unit(), [osc+'Pan']: range(-1,1,0),
    [osc+'Pulse']: range(.02,.98,.5), [osc+'Warp']: range(-.95,.95,0),
    [osc+'FM']: unit(), [osc+'AM']: unit(), [osc+'Ring']: unit(),
    [osc+'Ratio']: range(.125,16,2,.125), [osc+'Sync']: range(1,12,1,.05),
  };
  for (const suffix of ['Level','Tune','Pan','Pulse','Warp','FM','AM','Ring','Ratio','Sync']) destinations.push(osc+suffix);
  quadGroups['LFO '+i] = {
    [lfo+'Shape']: choice('sine','triangle','saw','square','hold','random','curve'),
    [lfo+'Hz']: range(.01,40,2), [lfo+'Beats']: range(0,16,0,.0625),
    [lfo+'Curve']: curve([0,.5,1,.5,0,-.5,-1,-.5]),
  };
  if(i>1) quadGroups['ENV '+i] = {
    [env+'Attack']: range(1,3000,5,1), [env+'Decay']: range(1,4000,260,1),
    [env+'Sustain']: unit(.1), [env+'Release']: range(5,5000,180,1),
  };
}
quadGroups.Filter = {
  filterA: choice(...filters), filterB: choice('off', ...filters.slice(0,-1)),
  routing: choice('serial','parallel'), cutoffB: range(30,18000,1800,1), resonanceB: range(0,18,1,.1),
  pre: unit(), post: unit(),
};
quadGroups.Distortion = {
  distortion: choice('off','soft','hard','tube','tape','diode','fold','curve','fuzz','crush','reduce'),
  amount: unit(.4), mix: unit(1), protectHz: range(0,500,0,1), compensate: choice('on','off'),
  transfer: curve([-1,-.95,-.8,-.4,0,.4,.8,.95,1]),
};
quadGroups.Matrix = {
  routes: { type:'array', maxItems:16, initial:[], items:{type:'object',additionalProperties:false,
    required:['source','target','depth'],properties:{source:choice(...sources),target:choice(...destinations),depth:range(-1,1,0)} } },
};
export type Route = { source:string; target:string; depth:number };
export type Quad = {routes?: Route[]; [k:string]: number|string|number[]|Route[]|undefined};
export const quadFields = Object.assign({}, ...Object.values(quadGroups)) as Record<string, Field>;
export const quadDefaults = Object.fromEntries(Object.entries(quadFields).map(([k,v])=>[k,v.initial]));
export const quadSchema: Schema = { type:'object', additionalProperties:false, properties: Object.fromEntries(
  Object.entries(quadFields).map(([k,{initial,step,...schema}])=>[k,schema])) };
export function validQuad(value: unknown): value is Quad {
  if(!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value).every(([key,v])=>{
    if(!Object.hasOwn(quadFields,key)) return false;
    const field=quadFields[key];
    if(field.enum) return field.enum.includes(v);
    if(key==='routes') return Array.isArray(v) && v.length<=16 && v.every(r=>r && Object.keys(r).length===3 &&
      sources.includes(r.source) && destinations.includes(r.target) && Number.isFinite(r.depth) && Math.abs(r.depth)<=1);
    if(field.type==='array') return Array.isArray(v) && v.length>=2 && v.length<=64 && v.every(n=>Number.isFinite(n)&&Math.abs(n)<=1);
    return Number.isFinite(v) && v>=field.minimum! && v<=field.maximum! && (field.type!=='integer'||Number.isInteger(v));
  });
}
