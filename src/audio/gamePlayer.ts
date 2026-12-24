import {create} from 'zustand';
import {gameTiming,gainOf,nextBoundary,type GameSettings} from '@shared/gameAudio';
import type {GameBank} from './gameLoop';

export const gamePlayback=create<{playing:boolean;intensity:number;at:number}>(()=>({playing:false,intensity:0,at:0}));
let session:{bank:GameBank;ctx:AudioContext;epoch:number;nodes:{src:AudioBufferSourceNode;gain:GainNode}[]}|undefined;
export function stopGame(){
  if(!session)return;
  const {nodes,ctx}=session;
  session=undefined;
  const now=ctx.currentTime;
  for(const {src,gain} of nodes){
    gain.gain.cancelAndHoldAtTime(now);
    gain.gain.linearRampToValueAtTime(0,now+.01);
    src.onended=()=>{src.disconnect();gain.disconnect();};
    src.stop(now+.012);
  }
  gamePlayback.setState({playing:false,at:0});
}
export function layerGain(c:GameSettings,id:string,intensity:number){
  const pos=(c.states.length-1)*intensity,lo=Math.floor(pos),hi=Math.ceil(pos);
  const a=gainOf(c.states[lo],id);
  return a+(gainOf(c.states[hi],id)-a)*(pos-lo);
}
export function playGame(ctx:AudioContext,bank:GameBank,intensity:number){
  if(!(intensity>=0&&intensity<=1))throw Error('Intensity 0–1');
  const {config:c,bpm,meter}=bank;
  const {length,fadeFrames}=gameTiming(c,bpm,meter);
  let frame=0;
  if(session?.bank!==bank){
    stopGame();
    const nodes=bank.layers.map(l=>{
      const src=ctx.createBufferSource(),gain=ctx.createGain();
      src.buffer=l.audio;src.loop=true;src.loopStart=0;src.loopEnd=length/c.sampleRate;
      gain.gain.value=layerGain(c,l.id,intensity);
      src.connect(gain).connect(ctx.destination);
      return {src,gain};
    });
    const epoch=ctx.currentTime+.05;
    for(const n of nodes)n.src.start(epoch);
    session={bank,ctx,nodes,epoch};
  }else{
    const {epoch,nodes}=session;
    frame=nextBoundary(c,bpm,meter,Math.max(1,(ctx.currentTime+.02-epoch)*c.sampleRate));
    const at=epoch+frame/c.sampleRate;
    nodes.forEach(({gain},i)=>{
      const value=layerGain(c,bank.layers[i].id,intensity);
      gain.gain.cancelAndHoldAtTime(at);
      if(fadeFrames)gain.gain.linearRampToValueAtTime(value,at+fadeFrames/c.sampleRate);
      else gain.gain.setValueAtTime(value,at);
    });
  }
  const at=session.epoch+frame/c.sampleRate;
  gamePlayback.setState({playing:true,intensity,at});
  return {intensity,frame:frame%length,inSeconds:Math.max(0,at-ctx.currentTime),fadeFrames:frame?fadeFrames:0};
}
