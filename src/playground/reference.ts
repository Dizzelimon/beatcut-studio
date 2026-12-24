import ReferenceWorker from '../audio/dsp/reference.worker?worker&inline';
import {create} from 'zustand';
import {AudioEngine} from '@audio/AudioEngine';
import {compare,type Report} from '@audio/dsp/Reference';
import {useProjectStore as projects} from '@store/useProjectStore';
import type {Project} from '@shared/types/project';
import type {Client,Request} from '@shared/playground';
import {excerpt} from './analysis';
import {findTake} from './session';
import {drawReport} from './referencePlot';

type Source={name:string;owner:Client;audio:AudioBuffer;report:Report};
export const references=create<{source?:Source;share:boolean;busy:boolean}>(()=>({share:false,busy:false}));
let active:AbortController|undefined;
export function clearReference(){
  active?.abort();
  references.setState({source:undefined,share:false});
}
projects.subscribe((s,old)=>{if(s.session!==old.session)clearReference();});

export async function exclusive<T>(operation:(signal:AbortSignal)=>Promise<T>,outside?:AbortSignal){
  if(active)throw Error('Reference Studio busy');
  const controller=active=new AbortController();
  const cancel=()=>controller.abort();
  outside?.addEventListener('abort',cancel);
  references.setState({busy:true});
  try{
    outside?.throwIfAborted();
    const result=await operation(controller.signal);
    controller.signal.throwIfAborted();
    return result;
  }finally{
    outside?.removeEventListener('abort',cancel);
    active=undefined;
    references.setState({busy:false});
  }
}
function inspect(audio:AudioBuffer,signal:AbortSignal):Promise<Report>{
  signal.throwIfAborted();
  const w=new ReferenceWorker();
  let cleanup=()=>{};
  return new Promise<Report>((ok,fail)=>{
    const stop=()=>fail(Error('Analysis cancelled'));
    signal.addEventListener('abort',stop,{once:true});
    const timer=setTimeout(()=>fail(Error('Analysis timeout')),65000);
    w.onmessage=({data})=>data.error?fail(Error(data.error)):ok(data.report);
    w.onerror=e=>fail(Error(e.message||'Audio analysis worker failed'));
    const left=audio.getChannelData(0).slice(),right=audio.numberOfChannels>1?audio.getChannelData(1).slice():left;
    w.postMessage({left,right,sr:audio.sampleRate},left===right?[left.buffer]:[left.buffer,right.buffer]);
    cleanup=()=>{clearTimeout(timer);signal.removeEventListener('abort',stop);};
  }).finally(()=>{cleanup();w.terminate();});
}
export async function loadReference(name:string,owner:Client,bytes:Uint8Array,signal:AbortSignal){
  if(!bytes.length||bytes.length>64*1024*1024)throw Error('Limit: 64 MiB');
  const audio=await AudioEngine.instance.decode(bytes,44100);
  if(audio.numberOfChannels>2||audio.duration>300||audio.duration<.4)throw Error('Mono/stereo · 0.4–300 s');
  const report=await inspect(audio,signal);
  signal.throwIfAborted();
  references.setState({source:{name,owner,audio,report},share:false});
  return {name,duration:report.duration,channels:audio.numberOfChannels,sampleRate:audio.sampleRate};
}
export function renderVariant(p:Project,args:Request['args'],seconds?:number){
  const original=args.takeId?findTake(args.takeId).project:p;
  const project=args.dry?{...original,mixer:undefined,tracks:original.tracks.map(t=>({...t,
    effects:[],dsp:undefined,bypassProgramFX:true,eq:undefined,compressor:undefined,routing:undefined,
    automation:t.automation?.filter(l=>l.param==='volume'||l.param==='pan').map(l=>({...l,links:l.links?.filter(v=>v==='volume'||v==='pan')}))
  }))}:original;
  const beats=seconds===undefined?Number(args.beats??4):seconds*project.bpm/60;
  if(beats*60/project.bpm>300.001)throw Error('Render exceeds 300s');
  return excerpt(project,{...args,beats});
}
function slice(source:Source,start:number,seconds:number){
  const audio=source.audio,sr=audio.sampleRate;
  if(start<0||start+seconds>audio.duration+.001)throw Error('Reference range exceeds recording');
  if(start===0&&Math.abs(seconds-audio.duration)<.001)return {audio,report:source.report};
  const first=Math.round(start*sr),length=Math.min(Math.round(seconds*sr),audio.length-first);
  const out=new AudioBuffer({sampleRate:sr,numberOfChannels:audio.numberOfChannels,length});
  for(let i=0;i<out.numberOfChannels;i++)out.getChannelData(i).set(audio.getChannelData(i).subarray(first,first+length));
  return {audio:out,report:undefined};
}
function summary({spectrogram,trace,...rest}:Report){return rest;}
export async function pair(p:Project,args:Request['args'],signal:AbortSignal,source?:Source){
  const start=Number(args.referenceStart??0);
  const seconds=Number(args.seconds??(source?source.audio.duration-start:10));
  if(seconds<.4||seconds>300)throw Error('Invalid comparison length');
  const first=source?slice(source,start,seconds):{audio:await renderVariant(p,{...args,dry:true},seconds),report:undefined};
  const a=first.report??await inspect(first.audio,signal);
  signal.throwIfAborted();
  const audio=await renderVariant(p,args,seconds);
  const b=await inspect(audio,signal);
  if(projects.getState().project!==p)throw Error('Project changed');
  return {a,b,audioA:first.audio,audioB:audio,diff:compare(a,b)};
}
export async function referenceRequest(p:Project,r:Request,signal:AbortSignal){
  const {name,args,client}=r;
  return exclusive(async token=>{
    if(name==='load_reference'){
      const file=await window.bcut.studio.readAudio(client,String(args.relativePath));
      token.throwIfAborted();
      return loadReference(file.name,client,file.bytes,token);
    }
    const {source,share}=references.getState();
    const allowed=source&&(source.owner===client||share);
    const need=()=>{
      if(!allowed)throw Error('Load a reference for this client or enable sharing in Reference Studio');
      return source;
    };
    if(name==='analyze_reference'){
      const ref=need();
      const start=Number(args.referenceStart??0);
      const part=slice(ref,start,Number(args.seconds??ref.audio.duration-start));
      return {name:ref.name,start,...summary(part.report??await inspect(part.audio,token))};
    }
    if(name==='audio_visual'){
      const seconds=Number(args.seconds??10);
      const part=args.reference?slice(need(),Number(args.referenceStart??0),seconds)
        :{audio:await renderVariant(p,args,seconds),report:undefined};
      const data=part.report??await inspect(part.audio,token);
      const canvas=document.createElement('canvas');
      drawReport(canvas,data,String(args.view??'all'));
      return canvas.toDataURL('image/png').split(',')[1];
    }
    const processing=name==='compare_processing';
    const {a,b,diff}=await pair(p,processing?{...args,dry:false}:args,token,processing?undefined:need());
    const base={order:processing?'A = dry, B = processed':'A = reference, B = render',delta:'B minus A',seconds:a.duration};
    if(name==='compare_sections')return {...base,A:a.sections,B:b.sections,repeatFraction:[a.repeatFraction,b.repeatFraction]};
    if(name==='compare_spectrum')return {...base,A:a.bands,B:b.bands,...diff};
    if(name==='compare_stereo')return {...base,...diff,A:a.bands,B:b.bands,correlation:[a.correlation,b.correlation],widthPct:[a.widthPct,b.widthPct]};
    if(name==='compare_dynamics'){
      const pick=(v:Report)=>({integratedLufs:v.integratedLufs,shortTerm:v.shortTerm,truePeakDb:v.truePeakDb,crestDb:v.crestDb,rangeDb:v.rangeDb});
      return {...base,A:pick(a),B:pick(b),...diff};
    }
    return {...base,A:summary(a),B:summary(b),...diff};
  },signal);
}
