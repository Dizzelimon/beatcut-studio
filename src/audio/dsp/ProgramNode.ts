import {compileDSP, type DSPProgram} from '../../shared/dspProgram';
import type {InstrumentNote,InstrumentPatch} from '../../shared/types/instrument';
import type {StopVoice} from '../QuadEngine';

const tasks=new WeakMap<BaseAudioContext,Promise<void>>();
const ready=new WeakSet<BaseAudioContext>();
export function prepareProgram(ctx:BaseAudioContext){
  let pending=tasks.get(ctx);
  if(!pending){
    pending=ctx.audioWorklet.addModule(new URL('./program.worklet.js',import.meta.url).href)
      .then(()=>{ready.add(ctx);}).catch(e=>{tasks.delete(ctx);throw e;});
    tasks.set(ctx,pending);
  }
  return pending;
}
const frequency=(midi:number)=>440*2**((Math.max(0,Math.min(127,midi))-69)/12);
const identity=(program:DSPProgram)=>JSON.stringify([program.source,program.oversampling,program.parameters.map(p=>p.name)]);
export function scheduleProgram(ctx:BaseAudioContext,destination:AudioNode,note:InstrumentNote,patch:InstrumentPatch,
  start:number,gate:number,release:number,clipGain:number,bpm:number):StopVoice{
  const program=patch.program!;
  const code=compileDSP(program,'instrument');
  const key=identity(program);
  const node=new AudioWorkletNode(ctx,'beatcut-program',{
    numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],
    processorOptions:{code,start,gate,release,bpm,hz:frequency(note.midi),velocity:note.velocity,
      attack:patch.attackMs/1000,decay:patch.decayMs/1000,sustain:patch.sustain}
  });
  const volume=ctx.createGain();
  volume.gain.value=Math.min(4,Math.max(0,clipGain));
  node.connect(volume).connect(destination);
  const stop:StopVoice=(now,fade)=>{
    if(now>=start+gate+release)return 0;
    node.port.postMessage(now<=start?{dispose:true}:{stop:now,fade});
    return now<=start?0:Math.min(2,Math.max(.005,fade));
  };
  stop.retune=midi=>node.port.postMessage({hz:frequency(midi)});
  stop.adjust=p=>{
    if(p.program&&identity(p.program)===key)node.port.postMessage({values:compileDSP(p.program,'instrument').values});
  };
  return stop;
}

export class ProgramInsert {
  readonly input:GainNode;
  readonly output:GainNode;
  private node?:AudioWorkletNode;
  private key='';
  private pending?:DSPProgram;
  private bpm=120;
  private disposed=false;
  private clock={beat:0,time:0,active:false};
  sync(beat:number,time:number,active=true,reset=false){
    this.clock={beat,time,active};
    this.node?.port.postMessage({clock:this.clock,reset});
  }
  constructor(private ctx:BaseAudioContext){
    this.input=ctx.createGain();this.output=ctx.createGain();this.input.connect(this.output);
  }
  set(program:DSPProgram|undefined,bpm:number){
    if(this.disposed)return;
    if(this.bpm!==bpm){this.bpm=bpm;this.node?.port.postMessage({bpm});}
    if(this.pending===program&&(!program||this.node))return;
    this.pending=program;
    if(!program){this.bypass();return;}
    if(!ready.has(this.ctx)){
      void prepareProgram(this.ctx).then(()=>this.set(this.pending,this.bpm)).catch(console.error);
      return;
    }
    let code;
    try{code=compileDSP(program,'effect');}catch{this.bypass();return;}
    const key=identity(program);
    if(this.node&&key===this.key){
      this.node.port.postMessage({values:code.values});return;
    }
    const node=new AudioWorkletNode(this.ctx,'beatcut-program',{numberOfInputs:1,numberOfOutputs:1,
      channelCount:2,channelCountMode:'explicit',outputChannelCount:[2],
      processorOptions:{effect:true,code,bpm,clock:this.clock}});
    this.bypass();this.input.disconnect();
    this.input.connect(node).connect(this.output);this.node=node;this.key=key;
  }
  private bypass(){
    if(!this.node)return;
    this.node.port.postMessage({dispose:true});
    this.node.disconnect();this.node.port.close();this.node=undefined;
    this.input.disconnect();this.input.connect(this.output);
  }
  dispose(){
    this.disposed=true;this.bypass();this.input.disconnect();this.output.disconnect();
  }
}
