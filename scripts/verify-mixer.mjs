import {createRequire} from 'node:module';
import path from 'node:path';
import assert from 'node:assert/strict';
const {chromium}=createRequire(process.cwd()+'/mobile/package.json')('playwright-core');
const {createServer}=await import(path.resolve('node_modules/vite/dist/node/index.js'));
const server=await createServer({configFile:false,resolve:{alias:{'@shared':path.resolve('src/shared'),'@audio':path.resolve('src/audio'),'@store':path.resolve('src/store')}},
  server:{host:'127.0.0.1',port:0},logLevel:'error'});
await server.listen();
const b=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/google-chrome'});
try{
 const page=await b.newPage();
 page.on('pageerror',err=>console.log(err.message.slice(0,240)));
 await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/src/shared/mixer.ts');
 const tests=await page.evaluate(async()=>{
  const {createSendAndGroupBuses}=await import('/src/audio/AudioEngine.ts');
  const {EffectChain,registerEffectPreset}=await import('/src/audio/dsp/EffectChainPlaceholder.ts');
  const {latencyPlan}=await import('/src/shared/mixer.ts');
  registerEffectPreset('quarter',ctx=>{const input=ctx.createGain();input.gain.value=.25;return {input,output:input,setIntensity(){},setBypassed(){},dispose(){input.disconnect()}};});
  const result={};
  async function render(name,{group='master',mixer={},route={},volume=1,anti=false,r=48000,parallel=false,lanes=[],amp=.25,impulse=false}={}){
    const c=new OfflineAudioContext(2,r,r),bus=createSendAndGroupBuses(c,c.destination);
    bus.configure(mixer);
    const t={routing:{busGroup:group,...route}};
    const chain=new EffectChain(c,c.destination);
    chain.connectSendBuses(bus);chain.setAlignment(latencyPlan(mixer,[t],r).forTrack(t));
    chain.setVolume(volume,true);chain.setRouting(t.routing,true);
    chain.setChannelProcessing({enabled:false},{enabled:false});
    chain.setEffects(parallel?[{id:'p',branch:'B',presetId:'quarter',intensity:1,enabled:true}]:[]);
    if(lanes.length)chain.scheduleRange(lanes,0,2,b=>b/2);
    const buf=c.createBuffer(2,r,r);
    for(let i=0;i<r;i++){
      const v=impulse?(i===0?.1:0):amp*Math.sin(i*2*Math.PI*880/r);
      buf.getChannelData(0)[i]=v;buf.getChannelData(1)[i]=anti?-v:v;
    }
    const s=c.createBufferSource();s.buffer=buf;s.connect(chain.input);s.start();
    const out=(await c.startRendering()).getChannelData(0);
    const rms=(a,b)=>Math.sqrt(out.subarray(Math.floor(a*r),Math.floor(b*r)).reduce((acc,v)=>acc+v*v,0)/((b-a)*r));
    result[name]=[rms(.1,.2),rms(.7,.9),out.findIndex(x=>Math.abs(x)>1e-5)];
  }
  await render('base');
  await render('sub',{group:'bass',mixer:{buses:{bass:{parent:'drums',level:.5},drums:{level:.5}}}});
  await render('squash',{group:'drums',mixer:{buses:{drums:{compress:true,threshold:-38,ratio:15}}}});
  await render('quiet',{amp:.05,group:'drums',mixer:{buses:{drums:{compress:true,threshold:-38,ratio:15}}}});
  await render('mono',{mixer:{mono:true},anti:true});
  await render('pre',{route:{delayPre:true,delaySend:1},volume:0});
  await render('post',{route:{delayPre:false,delaySend:1},volume:0});
  await render('parallel',{parallel:true,route:{parallelMix:.5}});
  await render('curve',{lanes:[{param:'volume',enabled:true,points:[{beat:0,value:0,curve:'smooth'},{beat:.65,value:1},{beat:1,value:0}]}]});
  for(const r of [44100,48000,96000]){
    const mixer={buses:{drums:{compress:true,threshold:0,ratio:1}}};
    await render('align'+r,{group:'drums',mixer,r,impulse:true});await render('dry'+r,{mixer,r,impulse:true});
  }
  const {playGame}=await import('/src/audio/gamePlayer.ts');
  const sr=48000;
  const ctx=new OfflineAudioContext(2,2*sr,sr);
  const probe=ctx.createBuffer(2,sr,sr);
  probe.getChannelData(0).fill(.5);
  const bank={bpm:120,meter:4,layers:[{id:'one',audio:probe}],config:{
    startFrame:0,endFrame:sr,sampleRate:sr,fadeBeats:1,quantize:'beat',states:[{gains:[{trackId:'one',gain:0}]},{gains:[]}]
  }};
  playGame(ctx,bank,0);
  playGame(ctx,bank,.25);
  const move=playGame(ctx,bank,1);
  const data=(await ctx.startRendering()).getChannelData(0);
  const boundary=Math.round(move.inSeconds*sr);
  result.gridTransition=[boundary,data.findIndex(v=>v>0),data[boundary+12000],data[boundary+24000]];
  // Mastering schedules in batches on a single offline timeline. Compare the
  // result to the ordinary full render, including a sustain and boundary hits.
  const {renderProjectToBuffer} = await import('/src/audio/WavExporter.ts');
  const {createEmptyProject,createClipDefaults} = await import('/src/shared/defaults.ts');
  const {INSTRUMENT_PRESETS} = await import('/src/audio/InstrumentEngine.ts');
  const {AudioEngine} = await import('/src/audio/AudioEngine.ts');
  const project = createEmptyProject();
  project.bpm = 120;
  const midi = createClipDefaults('test-midi','test',0,24);
  midi.midiData = {
    name:'test',bars:6,patch:INSTRUMENT_PRESETS[0].patch,
    notes:[0,28,32,63,64,78].map(step=>({
      startStep:step,lengthSteps:step===28?10:4,midi:60,velocity:.65
    }))
  };
  project.tracks[0].clips = [midi];
  AudioEngine.instance.registerBuffer('test-audio',probe);
  project.tracks[1].clips = [createClipDefaults('test-audio','test',16,2)];
  const opts = {sampleRate:44100,tailSeconds:0,normalize:'off'};
  const ordinary = await renderProjectToBuffer(project,opts);
  const fractions = [];
  const queued = await renderProjectToBuffer(project,opts,{
    signal:new AbortController().signal,progress:f=>fractions.push(f)
  });
  let maxError = 0;
  for(let ch=0;ch<2;ch++){
    const a=ordinary.getChannelData(ch),b=queued.getChannelData(ch);
    for(let i=0;i<a.length;i++)maxError=Math.max(maxError,Math.abs(a[i]-b[i]));
  }
  result.mastering = {maxError,fractions};
  return result;
 });
 console.log(tests);
 assert(tests.mastering.maxError < 1e-5);
 assert.equal(tests.mastering.fractions.length,2);
 assert(tests.mastering.fractions[0] > 0 && tests.mastering.fractions[1] > tests.mastering.fractions[0]);
 assert.deepEqual(tests.gridTransition.slice(0,2),[26400,26401]);
 assert(Math.abs(tests.gridTransition[2]-.25)<1e-5&&Math.abs(tests.gridTransition[3]-.5)<1e-5);
 assert(tests.mono[1]===0&&tests.pre[1]>.005&&tests.post[1]===0);
 assert(Math.abs(tests.sub[1]/tests.base[1]-.25)<.001);
 assert(Math.abs(tests.parallel[1]/tests.base[1]-.625)<.001);
 assert(tests.squash[1]>tests.quiet[1]&&tests.squash[1]<tests.quiet[1]*1.5);
 assert(tests.curve[0]>.01&&tests.curve[1]<.0001);
 for(const r of [44100,48000,96000])assert.equal(tests['align'+r][2],tests['dry'+r][2]);
}finally{await b.close();await server.close();}

await import('./verify-playback.mjs');
