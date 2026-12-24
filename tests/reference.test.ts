import test from 'node:test';
import assert from 'node:assert/strict';
import {compare,inspectPCM} from '../src/audio/dsp/Reference';
import {measureBufferLufs} from '../src/audio/dsp/LufsMeter';
const sr=48000;
const probe=(hz:number,seconds=5)=>Float32Array.from({length:seconds*sr},(_,i)=>.2*Math.sin(i*2*Math.PI*hz/sr));

test('Reference loudness matches the exporter, A/B gain cancels a 6 dB change and phase inversion survives spectral analysis',()=>{
  const x=probe(440),y=x.map(n=>-.5*n);
  const a=inspectPCM(x,x,sr),b=inspectPCM(y,y,sr),inv=inspectPCM(x,y.map(v=>2*v),sr);
  const old=measureBufferLufs({sampleRate:sr,numberOfChannels:2,length:x.length,getChannelData:()=>x} as AudioBuffer);
  assert(Math.abs(a.integratedLufs-old.integratedLufs)<.01);
  assert(Math.abs(a.shortTerm[0].lufs-a.integratedLufs)<.02);
  assert.equal(a.shortTerm[0].time,3);
  assert(Math.abs(a.crestDb-3.01)<.03);
  assert.equal(a.bands[3].correlation,1);
  assert.equal(inv.bands[3].correlation,-1);
  assert.equal(inv.widthPct,100);
  const cmp=compare(a,b);
  assert(Math.abs(cmp.gainA+6.02)<.02);
  assert(Math.abs(cmp.bands[3].matchedDb!)<.02);
  assert.equal(a.bpm,null);
});
test('Silence produces no guessed tempo, key, frequency or gain',()=>{
  const x=new Float32Array(sr*3),a=inspectPCM(x,x,sr);
  assert.deepEqual([a.key,a.bpm,a.kickHz,a.bassHz,a.correlation,a.widthPct],Array(6).fill(null));
  assert.throws(()=>compare(a,a),/silence/);
  assert.throws(()=>inspectPCM(x,x.slice(1),sr));
});
test('Stationary test pulses and a level step indicate tempo, low frequency, repeat and section',()=>{
  const x=probe(70,15);
  for(let i=0;i<x.length;i++)x[i]*=(i<sr*6?.08:1)*(i%22500<4800?1:.1);
  const a=inspectPCM(x,x,sr);
  assert(Math.abs(a.bpm!-128)<=1,String(a.bpm));
  assert(Math.abs(a.kickHz!-70)<6);
  assert(a.repeatFraction!>0);
  assert(a.sections.some(s=>s.drop&&Math.abs(s.start-6)<.7));
  assert(a.rangeDb>10);
});
test('Sustained low frequencies do not trigger kick or tempo, stereo correlation is frequency dependent',()=>{
  const bass=probe(65,3),tone=probe(1000,3);
  const a=inspectPCM(bass.map((v,i)=>tone[i]+v),bass.map((v,i)=>tone[i]-v),sr);
  assert.equal(a.kickHz,null);
  assert.equal(a.bpm,null);
  assert.equal(a.eventsPerSecond,0);
  assert(Math.abs(a.bassHz!-65)<6);
  assert.equal(a.bands[1].correlation,-1);
  assert.equal(a.bands[3].correlation,1);
});
