import { quadDefaults } from '../shared/quad';
import type { InstrumentNote, InstrumentPatch } from '@shared/types/instrument';

const tasks = new WeakMap<BaseAudioContext, Promise<void>>();
export function prepareQuad(ctx: BaseAudioContext) {
  const cached=tasks.get(ctx);
  if(cached) return cached;
  if(!ctx.audioWorklet)return Promise.reject(Error("AudioWorklet unavailable"));
  const task=ctx.audioWorklet.addModule(new URL('./dsp/quad.worklet.js', import.meta.url).href)
    .catch(e=>{ tasks.delete(ctx); throw e; });
  tasks.set(ctx,task);
  return task;
}

type Change = {step:number; midi:number};
const transitions = new WeakMap<InstrumentNote, Change[]>();
export function monoNotes(notes: InstrumentNote[], mode: string) {
  if(mode==='poly') return notes;
  const result: InstrumentNote[]=[];
  for(const n of [...notes].sort((a,b)=>a.startStep-b.startStep)){
    const last=result.at(-1);
    if(last && last.startStep===n.startStep) result.pop();
    else if(last && last.startStep+last.lengthSteps>n.startStep){
      if(mode==='legato'){
        const changes=transitions.get(last)??[];
        changes.push({step:n.startStep-last.startStep,midi:n.midi});
        transitions.set(last,changes);
        last.lengthSteps=n.startStep+n.lengthSteps-last.startStep;
        last.slideTo=n.slideTo; last.slideMs=n.slideMs;
        continue;
      }
      last.lengthSteps=n.startStep-last.startStep;
    }
    result.push({...n});
  }
  return result;
}
export function quadChanges(note:InstrumentNote,shift=0,skip=0){
  return transitions.get(note)?.map(c=>({step:c.step-skip,midi:Math.max(0,Math.min(127,c.midi+shift))}));
}
export type LiveControls = {retune?:(midi:number)=>void; adjust?:(patch:InstrumentPatch)=>void};
export type StopVoice = ((now:number, fade:number)=>number) & LiveControls;
export function scheduleQuad(ctx:BaseAudioContext,mix:GainNode,note:InstrumentNote,p:InstrumentPatch,start:number,
  gate:number,release:number,previous:number|undefined,clipGain:number,bpm:number,stepSeconds:number,changes=quadChanges(note)):StopVoice {
  const q={...quadDefaults,...p.quad};
  const source=new AudioWorkletNode(ctx,'beatcut-quad',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],
    processorOptions:{p,q,start,gate,release,previous,bpm,note,stepSeconds,changes}});
  const gain=ctx.createGain();
  gain.gain.value=Math.min(4,Math.max(0,clipGain));
  source.connect(gain).connect(mix);
  const stop:StopVoice=(now,fade)=>{
    if(now>=start+gate+release)return 0;
    source.port.postMessage({stop:now,fade});
    const end=now+Math.max(.005,fade);
    gain.gain.setValueAtTime(now<=start?0:gain.gain.value,now);
    gain.gain.linearRampToValueAtTime(0,end);
    return end-now;
  };
  stop.retune=midi=>source.port.postMessage({midi});
  stop.adjust=patch=>{
    if(!patch.quad)return;
    const {cutoffHz,resonance,drive,subLevel=0,noiseLevel=0,filterEnv=0}=patch;
    const values={...quadDefaults,...patch.quad};
    const controls=Object.fromEntries(Object.entries(values).filter(([key,v])=>
      typeof v==='number' && /^(macro[1-4]|cutoffB|resonanceB|pre|post|width|drift|mix|osc[1-4](Tune|Level|Pan|Warp|Pulse|FM|AM|Ring|Sync|Ratio))$/.test(key)));
    source.port.postMessage({controls,base:{cutoffHz,resonance,drive,subLevel,noiseLevel,filterEnv}});
  };
  return stop;
}
