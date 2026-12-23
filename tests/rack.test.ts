import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { rackValues, type TrackDSP } from '../src/shared/trackDSP';

const sampleRate=48000;
let Processor:any;
const context={sampleRate,currentFrame:0,Math,Number,Float32Array,Float64Array,
  AudioWorkletProcessor:class{port={}},registerProcessor(id:string,ctor:any){
    assert.equal(id,'beatcut-track-rack');Processor=ctor;
  }};
runInNewContext(readFileSync('src/audio/dsp/rack.worklet.js','utf8'),context);

function processRack(q:TrackDSP,left:Float32Array,right=left,beat=0,lead=0){
  const node=new Processor({processorOptions:{settings:rackValues(q),clock:{time:0,bpm:120,beat}}});
  if(lead)node.port.onmessage({data:{reset:true,clock:{beat,bpm:120,time:lead/sampleRate}}});
  const a=new Float32Array(left.length),b=new Float32Array(left.length);
  for(let i=0;i<a.length;i+=128){
    context.currentFrame=i;
    const block=(x:Float32Array)=>x.subarray(i,i+128);
    assert(node.process([[block(left),block(right)]],[[block(a),block(b)]]));
  }
  assert(a.every(Number.isFinite)&&b.every(Number.isFinite));
  return a;
}
const tone=(hz=750,amp=.5)=>Float32Array.from({length:24000},(_,i)=>amp*Math.sin(i*2*Math.PI*hz/sampleRate));
function rms(x:Float32Array,start=12000,end=x.length){
  return Math.sqrt(x.subarray(start,end).reduce((s,v)=>s+v*v,0)/(end-start));
}

test('Neutral rack and summed multiband solos reconstruct a three-tone signal',()=>{
  const x=tone(90),m=tone(1100),h=tone(9500);
  const input=x.map((v,i)=>v+m[i]+h[i]);
  const unity={multiband:true,lowRatio:1,midRatio:1,highRatio:1};
  assert.deepEqual(processRack(unity,input),input);
  const [a,b,c]=['low','mid','high'].map(listen=>processRack({...unity,listen},input));
  assert(rms(input.map((v,i)=>v-a[i]-b[i]-c[i]))<1e-6);
  assert(rms(processRack({...unity,lowRatio:10,lowThreshold:-40,listen:'low'},x))<.035);
  assert.deepEqual(processRack({multiband:true,parallel:0},x),x);
});
test('Gate mutes, expansion attenuates and transient attack lifts the onset',()=>{
  const x=tone(750,.01);
  assert.equal(rms(processRack({gate:'gate',gateDb:-20},x)),0);
  const expanded=rms(processRack({gate:'expander',gateDb:-20},x));
  assert(expanded>0&&expanded<.001);
  const attack=processRack({transient:12,body:-6},x);
  assert(rms(attack,100,400)>rms(x)*1.8);
  assert(rms(attack)<rms(x)*.65);
});
test('Dynamic EQ only cuts above threshold in selected mid or side channel',()=>{
  const x=tone(),side=x.map(v=>-v);
  const q={eqMode:'side',eqHz:750,eqThreshold:-40,eqDepth:-12};
  assert.deepEqual(processRack(q,x),x);
  assert(rms(processRack(q,x,side))<rms(x)*.27);
  assert(rms(processRack({...q,eqMode:'mid'},x))<rms(x)*.27);
  assert.deepEqual(processRack({...q,eqMode:'stereo',eqThreshold:0},x),x);
  assert.equal(rms(processRack({width:0},x,side)),0);
});
test('Volume shaper uses range start beat, hard clip bounds peaks and corrupt fields fall back',()=>{
  const x=tone().fill(1);
  const y=processRack({shapeMix:1,shape:[0,1]},x,x,4.5);
  assert.equal(y[0],1);assert.equal(y[12000],0);
  assert(Math.abs(processRack({clipper:true,clipDb:-6},x)[0]-.501187)<1e-5);
  assert.deepEqual(rackValues({width:Infinity,eqMode:'invalid',shape:[3],gateRatio:NaN}),rackValues());
});
test('Grains delay audio deterministically and react to pitch and reverse',()=>{
  const x=tone(521);
  const q={grainDelay:100,grainMix:1,grainSpread:0,grainPitch:0,grainFeedback:0};
  const y=processRack(q,x);
  assert.equal(rms(y,0,4800),0);
  assert(rms(y)>.3);
  assert.deepEqual(processRack(q,x),y);
  for(const change of [{grainPitch:7},{grainReverse:true}]){
    const altered=processRack({...q,...change},x);
    assert(rms(altered)>.01&&rms(altered.map((v,i)=>v-y[i]))>.1);
  }
});
test('Spectral freeze holds 750 Hz through silence and releases, including a nonzero seek',()=>{
  const x=tone().fill(0,5760);
  const delayed=tone().fill(0,0,2880).fill(0,8400);
  const started=processRack({freezeBeat:4,freezeBeats:1,freezeMix:1},delayed,delayed,4.25,2880);
  assert(rms(started,11000,15000)>.25);
  for(const beat of [0,4.25]){
    const y=processRack({freezeBeat:beat?4:.16,freezeBeats:beat?1:.6,freezeMix:1},x,x,beat);
    assert(rms(y,9600,14400)>.25);
    let crossings=0;
    for(let i=9600;i<14400;i++)if(y[i-1]<0&&y[i]>=0)crossings++;
    assert(Math.abs(crossings-75)<=1);
    assert.equal(rms(y,20000),0);
  }
});

test('Frequency shifter moves both partials by the same Hz and rejects the opposite image',()=>{
  const a=tone(1100,.22),b=tone(2050,.22),x=a.map((v,i)=>v+b[i]);
  for(const shiftHz of [-120,120]){
    const y=processRack({shiftMix:1,shiftHz},x);
    const amplitude=(hz:number)=>{
      let re=0,im=0;
      for(let i=4800;i<y.length;i++){
        const theta=2*Math.PI*i*hz/sampleRate;
        re+=y[i]*Math.cos(theta);im+=y[i]*Math.sin(theta);
      }
      return 2*Math.hypot(re,im)/(y.length-4800);
    };
    for(const f of [1100,2050]){
      assert(amplitude(f+shiftHz)>.2);
      assert(amplitude(f-shiftHz)<.001);
    }
  }
});
test('Algorithmic room has a decaying diffuse tail and adjustable decay time',()=>{
  const impulse=new Float32Array(48000);impulse[0]=1;
  const room=(roomDecay:number)=>processRack({roomMix:1,roomDecay},impulse);
  const a=room(1),b=room(.25);
  assert.equal(rms(a,0,1400),0);
  assert(rms(a,1400,6000)>.001);
  assert(rms(a,34000)<rms(a,1400,6000)*.05);
  assert(rms(a,10000,16000)>rms(b,10000,16000)*10);
});
