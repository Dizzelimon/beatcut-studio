import {busNames,busPath,busSettings,type Mixer} from '../../shared/mixer';
import type {TrackBusGroup} from '../../shared/types/project';

export function setValue(ctx:BaseAudioContext,p:AudioParam,v:number){
  if('startRendering' in ctx||ctx.currentTime===0)p.value=v;
  else p.setTargetAtTime(v,ctx.currentTime,.012);
}
export function createBusMixer(ctx:BaseAudioContext,master:AudioNode){
  const groups=Object.fromEntries(busNames.map(k=>[k,ctx.createGain()])) as Record<TrackBusGroup,GainNode>;
  const strips=busNames.map(id=>{
    const input=groups[id],comp=ctx.createDynamicsCompressor(),out=ctx.createGain();
    const matrix=ctx.createGain();matrix.channelCountMode='explicit';matrix.channelCount=2;
    const split=ctx.createChannelSplitter(2),merge=ctx.createChannelMerger(2);
    matrix.connect(split);
    const gains=Array.from({length:4},(_,i)=>{
      const gain=ctx.createGain();
      split.connect(gain,i>>1);gain.connect(merge,0,i%2);
      return gain;
    });
    merge.connect(out);
    let compressed:boolean|undefined;
    return {id,out,apply(m?:Mixer){
      const b=busSettings(m,id);
      if(compressed!==b.compress){
        input.disconnect();comp.disconnect();
        if(b.compress)input.connect(comp).connect(matrix);else input.connect(matrix);
        compressed=b.compress;
      }
      comp.knee.value=6;
      setValue(ctx,comp.threshold,b.threshold);
      setValue(ctx,comp.ratio,b.ratio);
      setValue(ctx,comp.attack,b.attack/1000);
      setValue(ctx,comp.release,b.release/1000);
      setValue(ctx,out.gain,b.mute?0:b.level*(b.compress?10**(b.makeup/20):1));
      const w=id==='master'&&m?.mono?0:b.width/100;
      gains.forEach((g,i)=>setValue(ctx,g.gain,.5*(1+(i===0||i===3?w:-w))));
    },dispose(){for(const node of [input,comp,out,matrix,split,merge,...gains])node.disconnect();}};
  });
  let topology='';
  function apply(m?:Mixer){
    const parents=strips.map(({id})=>busSettings(m,id).parent);
    const signature=parents.join('/');
    if(topology!==signature){
      for(const id of busNames)busPath(m,id);
      for(const s of strips)s.out.disconnect();
      strips.forEach(({id,out},i)=>out.connect(id==='master'?master:groups[parents[i]]));
      topology=signature;
    }
    for(const s of strips)s.apply(m);
  }
  apply();
  return {groups,apply,dispose(){for(const s of strips)s.dispose();}};
}
