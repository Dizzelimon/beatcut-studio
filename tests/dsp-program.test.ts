import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { compileDSP, programExamples, type DSPProgram } from '../src/shared/dspProgram';
const sampleRate=48000;
let Processor:any;
const context={sampleRate,currentFrame:0,Math,Number,Float32Array,Float64Array,AudioWorkletProcessor:class{port={}},
  registerProcessor(id:string,ctor:any){assert.equal(id,'beatcut-program');Processor=ctor;}};
runInNewContext(readFileSync('src/audio/dsp/program.worklet.js','utf8'),context);
const patch=(source:string):DSPProgram=>({source,name:'Test',parameters:[],oversampling:1});
function render(program:DSPProgram,effect=false,hz=440,change?:number[]){
  const code=compileDSP(program,effect?'effect':'instrument');
  const node=new Processor({processorOptions:{code,effect,start:0,hz,bpm:120,velocity:1,attack:.004,sustain:1,gate:.4,release:.04}});
  const a=new Float32Array(24000),b=a.slice(),tone=a.map((_,i)=>.3*Math.sin(2*Math.PI*hz*i/sampleRate));
  for(let i=0;i<a.length;i+=128){
    context.currentFrame=i;
    const block=(x:Float32Array)=>x.subarray(i,i+128);
    if(change&&i===8192)node.port.onmessage({data:{values:change}});
    if(!node.process(effect?[[block(tone),block(tone).map(v=>-v)]]:[],[[block(a),block(b)]]))break;
  }
  for(const s of [a,b])assert(s.every(v=>Number.isFinite(v)&&Math.abs(v)<.981));
  return {a,b};
}
const rms=(x:Float32Array,start=4800,end=16800)=>Math.sqrt(x.subarray(start,end).reduce((s,v)=>s+v*v,0)/(end-start));
test('Only bounded expressions with known operands and arities reach the audio thread',()=>{
  for(const s of ['','1; noise()','window.location','fetch(1)','x=0','sine()','noise(1)','sine(1,2)','unknown','1 2','input','1e99','100001',
    '('.repeat(18)+'0'+')'.repeat(18),'noise()+'.repeat(80)+'0','0'.repeat(1025)]){
    assert.throws(()=>compileDSP(patch(s),'instrument'),/DSP/);
  }
  assert.throws(()=>compileDSP(patch('sine(120)'),'effect'));
  const d={name:'level',min:0,max:1,default:.4};
  for(const parameters of [[d,d],[{...d,value:2}],[{...d,name:'constructor'}],[{...d,max:Infinity}],[{...d,name:'input'}]]){
    assert.throws(()=>compileDSP({...patch('1'),parameters},'instrument'));
  }
  assert.throws(()=>compileDSP({...patch('1'),ops:[1]} as DSPProgram,'instrument'));
  assert.throws(()=>compileDSP({...patch('sine(1)+'.repeat(14)+'1'),oversampling:4},'instrument'));
});
test('Custom synth follows note pitch across 1x, 2x, 4x, terminates after release, and smooths controls',()=>{
  for(const oversampling of [1,2,4] as const){
    const {a}=render({...patch('sine(hz)'),oversampling});
    let n=0;
    for(let i=4800;i<16800;i++)if(a[i-1]<0&&a[i]>=0)n++;
    assert(Math.abs(n-110)<=1);assert(rms(a)>.4);assert.equal(rms(a,22000,24000),0);
  }
  const {a}=render({...patch('amp * sine(hz)'),parameters:[{name:'amp',min:0,max:1,default:1}]},false,440,[.1]);
  assert(rms(a,12000,16000)<.12*rms(a,3000,7000));
});
test('Programmable filters act independently in stereo and reject high tones',()=>{
  const low=programExamples.effect[1];
  const {a,b}=render(low,true,240);
  assert(rms(a)>.18);assert(rms(a.map((v,i)=>v+b[i]))<1e-6);
  assert(rms(render(low,true,10000).a)<.01);
  assert(rms(render(patch('hp(input, 3000)'),true,200).a)<.005);
});
test('Examples produce audio, pathological arithmetic stays bounded and seeds are repeatable',()=>{
  for(const kind of ['instrument','effect'] as const)for(const program of programExamples[kind]){
    const {a}=render(program,kind==='effect');
    assert(rms(a,100,10000)>.002,program.name);
  }
  const stress=patch('clip(100000 * noise()) + sqrt(-1) + sine(hz) / 0');
  const {a}=render(stress);
  assert.deepEqual(render(stress).a,a);
  assert(a.every((v,i)=>!i||Math.abs(v-a[i-1])<=.3));
});
test('Track formulas stay silent at rest and use transport time after play, seek, loop and stop',()=>{
  const code=compileDSP(patch('input * 0 + 0.1 * time'),'effect');
  const node=new Processor({processorOptions:{code,effect:true,bpm:120,clock:{time:0,beat:0,active:false}}});
  function block(frame:number){
    context.currentFrame=frame;
    const a=new Float32Array(128);
    node.process([[]],[[a,a.slice()]]);return a;
  }
  assert.equal(rms(block(0),0),0);
  const sync=(time:number,beat:number,active=true,reset=true)=>node.port.onmessage({data:{clock:{time,beat,active},reset}});
  sync(1,4);
  assert.equal(rms(block(48000-128),0),0);
  assert(Math.abs(block(48000)[0]-.2)<1e-5);
  sync(2,2);
  assert(Math.abs(block(96000)[0]-.1)<1e-5);
  sync(2+192/sampleRate,0,true,false);
  const wrap=block(96128);
  assert(wrap[64]<wrap[63]-.095);
  sync(3,0,false);
  assert.equal(rms(block(144000),0),0);
});
