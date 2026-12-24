import {beatAt,checkGame,gameLayers,gameTiming,gainOf,type GameSettings,type GameState} from '@shared/gameAudio';
import type {Project} from '@shared/types/project';
import {soloStem} from './stems';
import {renderProjectToBuffer} from './WavExporter';

export function seam(x:Float32Array){
  const n=x.length,last=x[n-1];
  const jump=Math.abs(x[0]-last),slope=Math.abs(x[1]-x[0]-(last-x[n-2]));
  let sum=0;
  for(let i=1;i<n;i++)sum+=(x[i]-x[i-1])**2;
  const typical=Math.sqrt(sum/(n-1));
  return {jump,slope,stepRms:typical,warning:jump>Math.max(.001,typical*4)||slope>Math.max(.003,typical*6)};
}
export function wrapChannel(data:Float32Array,frames:number,rate:number,smoothMs:number){
  if(frames<4||data.length<frames)throw Error('Short render');
  const out=data.slice(0,frames);
  const taper=Math.min(Math.round(rate*.01),data.length-frames);
  for(let i=frames;i<data.length;i++){
    const left=data.length-1-i;
    const gain=left<taper?.5-.5*Math.cos(Math.PI*left/taper):1;
    out[i%frames]+=data[i]*gain;
  }
  // Match the endpoints with a raised-cosine correction. No samples are removed.
  const width=Math.min(Math.floor(frames/2),Math.round(smoothMs*rate/1000));
  const mid=(out[0]+out[frames-1])/2;
  const first=mid-out[0],last=mid-out[frames-1];
  for(let i=0;i<width;i++){
    const factor=.5+.5*Math.cos(Math.PI*i/width);
    out[i]+=first*factor;
    out[frames-1-i]+=last*factor;
  }
  if(width>2){
    // Balance the two local slopes too, without shifting the loop or flattening a transient.
    const delta=mid-(out[1]+out[frames-2])/2;
    const spread=Math.min(8,width);
    for(let i=1;i<spread;i++){
      const over=delta*(.5+.5*Math.cos(Math.PI*(i-1)/(spread-1)));
      out[i]+=over;
      out[frames-1-i]+=over;
    }
  }
  return out;
}
type Layer={id:string;name:string;audio:AudioBuffer;before:ReturnType<typeof seam>[]};
export type GameBank={config:GameSettings;layers:Layer[];trim:number;bpm:number;meter:number};
export function mixChannel(layers:Float32Array[],a:number[],b?:number[],fadeFrames=0){
  const out=new Float32Array(layers[0].length);
  for(let i=0;i<layers.length;i++){
    const data=layers[i],from=a[i],to=b?.[i]??from;
    for(let j=0;j<data.length;j++){
      const u=j<fadeFrames?j/Math.max(1,fadeFrames-1):1;
      out[j]+=data[j]*(from+(to-from)*u);
    }
  }
  return out;
}
export function stateBuffer(bank:GameBank,index:number,transition=false){
  const {layers,config:c,bpm,meter}=bank;
  const weights=(s:GameState)=>layers.map(l=>gainOf(s,l.id));
  const from=weights(c.states[index]),to=transition?weights(c.states[index+1]):undefined;
  const {length,fadeFrames}=gameTiming(c,bpm,meter);
  const audio=new AudioBuffer({numberOfChannels:2,length,sampleRate:c.sampleRate});
  for(let ch=0;ch<2;ch++)audio.getChannelData(ch).set(mixChannel(layers.map(l=>l.audio.getChannelData(ch)),from,to,fadeFrames));
  return audio;
}
export function describeGame(bank:GameBank){
  const {layers,config:c,bpm,meter,trim}=bank;
  const inspect=(b:AudioBuffer)=>[0,1].map(ch=>seam(b.getChannelData(ch)));
  return {config:c,bpm,beatsPerBar:meter,trim,...gameTiming(c,bpm,meter),
    stems:layers.map(l=>({id:l.id,name:l.name,before:l.before,after:inspect(l.audio)})),
    states:c.states.map((s,i)=>({name:s.name,seam:inspect(stateBuffer(bank,i))}))};
}
export async function renderGame(p:Project,settings:GameSettings,signal:AbortSignal,progress?:(s:string)=>void):Promise<GameBank>{
  const c=checkGame(settings,p),tracks=gameLayers(p,c),sr=c.sampleRate,n=c.endFrame-c.startFrame;
  if(!tracks.length)throw Error('No active clips in loop');
  if(tracks.length>64||n*8*(tracks.length+2)>512*1024**2)throw Error('Shorten loop or reduce active tracks (512 MiB / 64 tracks)');
  const layers:Layer[]=[];
  const range={startBeat:beatAt(c.startFrame,p.bpm,sr),endBeat:beatAt(c.endFrame,p.bpm,sr)};
  const bound=new Float32Array(n);
  let peak=0;
  for(const t of tracks){
    signal.throwIfAborted();progress?.(t.name);
    const raw=await renderProjectToBuffer(soloStem(p,[t.id]),{range,tailSeconds:c.tailSeconds,sampleRate:sr,normalize:'off'});
    signal.throwIfAborted();
    const audio=new AudioBuffer({numberOfChannels:2,sampleRate:sr,length:n});
    const before=[0,1].map(ch=>{
      const data=raw.getChannelData(ch);
      audio.getChannelData(ch).set(wrapChannel(data,n,sr,c.smoothMs));
      return seam(data.subarray(0,n));
    });
    layers.push({id:t.id,name:t.name,audio,before});
  }
  // A single conservative gain protects every combination of layers, including crossfades.
  for(let ch=0;ch<2;ch++){
    bound.fill(0);
    for(const {audio} of layers){
      const samples=audio.getChannelData(ch);
      for(let j=0;j<n;j++)bound[j]+=Math.abs(samples[j]);
    }
    for(const v of bound)peak=Math.max(peak,v);
  }
  if(!Number.isFinite(peak)||peak<1e-7)throw Error('Silent or invalid loop');
  const trim=Math.min(1,.89/peak);
  if(trim<1)for(const l of layers)for(let ch=0;ch<2;ch++){
    const x=l.audio.getChannelData(ch);
    for(let j=0;j<n;j++)x[j]*=trim;
  }
  return {config:c,bpm:p.bpm,meter:p.timeSignature[0],layers,trim};
}
