import { ProgramInsert } from './ProgramNode';
import { rackValues, type TrackDSP } from '../../shared/trackDSP';

const loading=new WeakMap<BaseAudioContext,Promise<void>>();
const ready=new WeakSet<BaseAudioContext>();
export function prepareRack(ctx:BaseAudioContext){
  let task=loading.get(ctx);
  if(!task){
    task=ctx.audioWorklet.addModule(new URL('./rack.worklet.js',import.meta.url).href)
      .then(()=>{ready.add(ctx);}).catch(e=>{loading.delete(ctx);throw e;});
    loading.set(ctx,task);
  }
  return task;
}

export class TrackRack {
  readonly input:GainNode;
  readonly output:GainNode;
  readonly program:ProgramInsert;
  private node?:AudioWorkletNode;
  private settings?:TrackDSP;
  private clock={beat:0,time:0,bpm:120};
  private disposed=false;
  constructor(private ctx:BaseAudioContext){
    this.input=ctx.createGain();this.program=new ProgramInsert(ctx);this.output=this.program.output;
    this.input.connect(this.program.input);
  }
  sync(beat:number,time:number,bpm:number,reset=false,active=true){
    this.program.sync(beat,time,active,reset);
    this.clock={beat,time,bpm};
    this.node?.port.postMessage({clock:this.clock,reset});
  }
  set(config?:TrackDSP){
    if(this.disposed)return;
    if(this.settings===config&&(!config||this.node))return;
    this.settings=config;
    if(!config){
      if(this.node){this.disconnect();this.input.connect(this.program.input);}
      return;
    }
    if(!ready.has(this.ctx)){
      void prepareRack(this.ctx).then(()=>this.set(this.settings)).catch(console.error);
      return;
    }
    const settings=rackValues(config);
    if(this.node){this.node.port.postMessage({settings});return;}
    const node=new AudioWorkletNode(this.ctx,'beatcut-track-rack',{
      numberOfInputs:1,numberOfOutputs:1,channelCount:2,channelCountMode:'explicit',outputChannelCount:[2],
      processorOptions:{settings,clock:this.clock},
    });
    this.input.disconnect();
    this.input.connect(node).connect(this.program.input);
    this.node=node;
  }
  private disconnect(){
    this.input.disconnect();
    this.node?.port.postMessage({dispose:true});
    this.node?.disconnect();
    this.node?.port.close();
    this.node=undefined;
  }
  dispose(){
    this.disposed=true;this.disconnect();this.program.dispose();
  }
}
