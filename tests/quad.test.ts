import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { INSTRUMENT_PRESETS, initialSequence, performanceNotes } from '../src/audio/InstrumentEngine';
import { quadChanges } from '../src/audio/QuadEngine';
import { checkTool } from '../src/shared/playground';
import { quadDefaults, validQuad, type Quad } from '../src/shared/quad';
import { isInstrumentSequence, type InstrumentPatch } from '../src/shared/types/instrument';
import { portablePreset, parseInstrumentPreset } from '../src/shared/instrumentPreset';

const rate=48000;
const context={sampleRate:rate,currentFrame:0,Math,Number,Float32Array,Float64Array,AudioWorkletProcessor:class{port={}},
  registerProcessor(_id:string,ctor:any){Voice=ctor;}};
let Voice:any;
runInNewContext(readFileSync('src/audio/dsp/quad.worklet.js','utf8'),context);
const plain={...initialSequence().patch,drive:0,attackMs:2,filterEnv:0,sustain:1};
function render(quad:Quad={},patch:Partial<InstrumentPatch>={},blocks=48,bpm=120,midi=69){
  context.currentFrame=0;
  const p={...plain,...patch};
  const voice=new Voice({processorOptions:{q:{...quadDefaults,filterA:'off',osc1Wave:'sine',...quad},p,bpm,
    start:0,gate:.25,release:.03,note:{velocity:.9,midi}}});
  const channels=[new Float32Array(128*blocks),new Float32Array(128*blocks)];
  for(let i=0;i<blocks;i++){
    context.currentFrame=i*128;
    voice.process([], [channels.map(c=>c.subarray(i*128,(i+1)*128))]);
  }
  for(const a of channels) assert(a.every(x=>Number.isFinite(x)&&Math.abs(x)<=1));
  return channels;
}
const rms=(a:Float32Array,b?:Float32Array)=>Math.sqrt(a.reduce((sum,v,i)=>sum+(v-(b?.[i]??0))**2,0)/a.length);
function tone(a:Float32Array,hz:number){
  let x=0,y=0;
  for(let i=0;i<4800;i++){const w=2*Math.PI*hz*i/rate;x+=a[i+512]*Math.sin(w);y+=a[i+512]*Math.cos(w);}
  return Math.hypot(x,y)/2400;
}
test('Quad: four independent fundamentals and release to exact silence',()=>{
  const [a]=render({osc2Level:.2,osc2Wave:'sine',osc2Tune:12,osc3Wave:'sine',osc3Level:.16,osc3Tune:24,
    osc4Tune:-12,osc4Level:.17,osc4Wave:'sine'}, {},120);
  for(const f of [220,440,880,1760])assert(tone(a,f)>.04);
  assert.equal(rms(a.slice(-1280)),0);
  assert.deepEqual(render(),render());
});
test('Quad: stereo width, unison, FM/AM/ring, PWM, sync, wavetable, phase distortion change PCM',()=>{
  const [l,r]=render({width:1},{unison:16});
  assert(rms(l,r)>.02);
  const mono=render({width:0},{unison:16});assert.deepEqual(mono[0],mono[1]);
  for(const k of ['FM','AM','Ring','Warp','Phase','Sync','Pulse']){
    const osc1Wave=k==='Pulse'?'pulse':'sine';
    assert(rms(render({osc1Wave,['osc1'+k]:k==='Sync'?2.4:.35})[0],render({osc1Wave})[0])>.01,k);
  }
  assert(rms(render({osc1Wave:'table'},{wavetable:Array.from({length:64},(_,i)=>i/32-1)})[0],render()[0])>.05);
});
test('Quad: clock sync and custom modulation, filter routing and nonlinear dry/wet',()=>{
  const q={routes:[{source:'lfo1',target:'volume',depth:.7}],lfo1Shape:'curve',lfo1Beats:.25};
  assert(rms(render(q,{},48,90)[0],render(q,{},48,180)[0])>.04);
  const f={filterA:'lowpass',filterB:'highpass',cutoffB:2500};
  assert(rms(render(f)[0],render({...f,routing:'parallel'})[0])>.06);
  const dry=render()[0];
  for(const distortion of ['soft','hard','tube','tape','diode','fold','curve','fuzz','crush','reduce']){
    assert(rms(dry,render({distortion,amount:.9})[0])>.003,distortion);
    assert.deepEqual(dry,render({distortion,mix:0})[0]);
  }
});
test('Quad: oversampling suppresses aliased third harmonic at 15 kHz for a clipped 11 kHz tone',()=>{
  const alias=(quality:string)=>tone(render({quality,distortion:'hard',amount:1},{},48,120,69+12*Math.log2(11000/440))[0],15000);
  const base=alias('1x');assert(base>.02);
  for(const k of ['2x','4x','8x'])assert(alias(k)<.05*base,k);
});
test('Quad: resonant filters stay finite and all factory patches render signal',()=>{
  for(const filterA of ['lowpass','highpass','bandpass','notch','svf','ladder','comb','acid','formant']){
    const a=render({filterA,pre:1,post:.35},{resonance:18,cutoffHz:16000},18)[0];
    assert(rms(a)>.0001,filterA);
  }
  for(const p of INSTRUMENT_PRESETS.filter(x=>x.patch.quad)){
    assert(rms(render(p.patch.quad,p.patch,32)[0])>.0001,p.name);
    assert.deepEqual(parseInstrumentPreset(JSON.parse(JSON.stringify(portablePreset(p.name,p.patch)))).patch,p.patch);
  }
});
test('Quad: mono and legato preserve source notes, invalid DSP fields rejected at boundaries',()=>{
  const seq=initialSequence();
  seq.notes=[60,64,67].map((midi,i)=>({midi,velocity:1,startStep:i*2,lengthSteps:4}));
  const notes=(mode:string)=>performanceNotes({...seq,patch:{...seq.patch,quad:{mode}}});
  assert.deepEqual(notes('mono').map(n=>n.lengthSteps),[2,2,4]);
  const leg=notes('legato');assert.equal(leg.length,1);assert.equal(leg[0].lengthSteps,8);
  assert.deepEqual(quadChanges(leg[0]),[{step:2,midi:64},{step:4,midi:67}]);
  assert.equal(seq.notes[0].lengthSteps,4);
  for(const quad of [{osc1FM:Infinity},{quality:'64x'},{routes:[{source:'env1',target:'untrusted',depth:1}]},{lfo1Curve:[2,3]}]){
    assert(!validQuad(quad));assert(!isInstrumentSequence({...seq,patch:{...seq.patch,quad}}));
    assert.throws(()=>checkTool('update_instrument',{revision:1,clipId:'a',quad},'auto'));
  }
});
test('Track EQ and compressor preserve legacy settings and constrain the manual mode',async()=>{
  const {safeBands,compressorValues,TrackChannelStrip}=await import('../src/audio/dsp/ParametricEq');
  const {DEFAULT_TRACK_EQ}=await import('../src/shared/defaults');
  const bands=Array.from({length:12},(_,i)=>({hz:440,q:3,gainDb:i===11?-12:0}));
  const eq={...DEFAULT_TRACK_EQ,enabled:true,bands};
  assert.equal(TrackChannelStrip.evaluateCurve(eq,new Float32Array([440]))[0],-12);
  assert.equal(safeBands({...eq,bands:[...bands,...bands]}).length,12);
  assert.equal(compressorValues({enabled:true,amount:.5}).ratio,4.75);
  assert.equal(compressorValues({enabled:true,manual:true,amount:.5,ratio:8}).ratio,8);
  assert.equal(compressorValues({enabled:false,manual:true,amount:1,ratio:8}).ratio,1);
  assert.throws(()=>checkTool('eq',{trackId:'id',revision:1,bands:[...bands,...bands]},'auto'));
  checkTool('compress',{trackId:'id',revision:1,manual:true,ratio:12,kneeDb:6,mix:.5},'auto');
});
test('Quad: held-note macro changes ramp without resetting phase or amplitude envelope',()=>{
  const q={...quadDefaults,filterA:'off',osc1Wave:'sine',routes:[{source:'macro1',target:'volume',depth:-1}]};
  const voice=new Voice({processorOptions:{q,p:{...plain},bpm:120,start:0,gate:.8,release:.08,note:{velocity:.85,midi:69}}});
  const audio=new Float32Array(6144);
  for(let i=0;i<48;i++){
    context.currentFrame=i*128;
    if(i===12)voice.port.onmessage({data:{controls:{macro1:1},base:{}}});
    voice.process([],[[audio.subarray(i*128,i*128+128),new Float32Array(128)]]);
  }
  assert(rms(audio.slice(512,1536))>.1);
  assert(rms(audio.slice(1536,1664))>.09);
  assert(rms(audio.slice(-512))<.001);
});
