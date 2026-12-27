// Run from the repository root with mobile's Playwright and a local Chromium.
// Optional --profile also sends real AutoComposer PCM to the C++ mixer core.
import {createRequire} from 'node:module';
import path from 'node:path';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {createServer} from 'vite';
const {chromium}=createRequire(process.cwd()+'/mobile/package.json')('playwright-core');
const profile=process.argv.includes('--profile');
const temp=mkdtempSync(path.join(tmpdir(),'beatcut-pcm-'));
const exe=path.join(temp,'profile');
if (profile) execFileSync('g++',['-std=c++20','-O3','native/player/profile.cpp','-o',exe]);
let audio=[];
const server=await createServer({configFile:false,plugins:[{name:'pcm',configureServer(s){s.middlewares.use('/bench-pcm',receive);}}],resolve:{alias:{
  '@shared':path.resolve('src/shared'),'@audio':path.resolve('src/audio'),'@store':path.resolve('src/store')}},
  server:{host:'127.0.0.1',port:0},esbuild:{jsx:'automatic'},logLevel:'error'});
function receive(req,res){
  if (!profile || req.method!=='POST') {res.writeHead(404).end();return;}
  req.on('data',data=>audio.push(data));
  req.on('end',()=>res.end());
}
await server.listen();
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/google-chrome',
  args:['--autoplay-policy=no-user-gesture-required']});
try {
  const page=await browser.newPage();
  const cdp=await page.context().newCDPSession(page);
  let contextId;
  cdp.on('WebAudio.contextCreated',({context})=>{
    if(context.contextType==='realtime') contextId=context.contextId;
  });
  await cdp.send('WebAudio.enable');
  await page.exposeFunction('renderLoad',async()=>{
    return (await cdp.send('WebAudio.getRealtimeData',{contextId})).realtimeData.renderCapacity;
  });
  await page.exposeFunction('mixPCM',async(count,frames)=>{
    const data=Buffer.concat(audio);
    audio=[];
    assert.equal(data.length,count*frames*8);
    return Number(execFileSync(exe,[String(count),String(frames)],{input:data}).toString().trim());
  });
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/src/shared/mixer.ts');
  const results=await page.evaluate(async profile=>{
    window.bcut={readRecordedSound:async()=>null};
    const {AudioEngine}=await import('/src/audio/AudioEngine.ts');
    const {Scheduler}=await import('/src/audio/Scheduler.ts');
    const {createEmptyProject,createClipDefaults,createTrack}=await import('/src/shared/defaults.ts');
    const {INSTRUMENT_PRESETS}=await import('/src/audio/InstrumentEngine.ts');
    const {PlaybackCache,playbackPlan}=await import('/src/audio/playbackCache.ts');
    const {renderProjectToBuffer}=await import('/src/audio/WavExporter.ts');
    const engine=AudioEngine.instance;
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    const results={};
    const p=createEmptyProject();
    p.bpm=120;
    p.tracks=Array.from({length:10},(_,i)=>{
      const t=createTrack('melody');
      const c=createClipDefaults('midi','test',0,4);
      c.midiData={name:'test',bars:1,patch:INSTRUMENT_PRESETS[0].patch,notes:
        Array.from({length:i===9?1:4},(_,j)=>({startStep:0,lengthSteps:14,midi:60+j,velocity:.25}))};
      t.clips=[c];
      t.muted=i!==9;
      return t;
    });
    const target=p.tracks[9];
    const s=new Scheduler(engine,()=>p);
    await s.play(0);
    const sizes=[s.midiStoppers.size];
    const first=[...s.midiStoppers.keys()][0];
    for(const t of p.tracks) t.muted=false;
    s.syncProject();
    sizes.push(s.midiStoppers.size);
    target.solo=true;
    s.syncProject();
    sizes.push(s.midiStoppers.size);
    results.kept=s.midiStoppers.has(first);
    results.slots=sizes;
    s.stop();
    s.dispose();
    const cache=new PlaybackCache();
    const plan=playbackPlan(p,{enabled:false},44100,true);
    const raw=[];
    const sink={async append(id,index,frames,pcm){raw.push(pcm);}};
    const signal=new AbortController().signal;
    await cache.send(p,plan,sink,'test',signal,()=>{});
    const wav=await renderProjectToBuffer({...p,masterVolume:1},{tailSeconds:0,normalize:'off'});
    const ref=wav.getChannelData(0);
    results.maxError=ref.reduce((x,v,i)=>Math.max(x,Math.abs(v-raw[0][i*2])),0);
    results.peak=ref.reduce((x,v)=>Math.max(x,Math.abs(v)),0);
    const abort=new AbortController();
    abort.abort();
    await cache.send(p,plan,sink,'test',abort.signal,()=>{}).catch(e=>{results.aborted=e.name;});
    const native=await import('/src/services/nativeTransport.ts');
    const {useProjectStore}=await import('/src/store/useProjectStore.ts');
    const {useTransportStore}=await import('/src/store/useTransportStore.ts');
    useProjectStore.setState({project:p});
    let starts=0,closes=0,fallbacks=0,reads=0,position=100,ended=false;
    const opened={name:'device',block:480,rate:48000,params:[]};
    const recorded=[];
    window.bcut.player={
      open:async()=>opened,append:async()=>{},start:async()=>{starts++;},
      control:async(id,change)=>{
        if(change.op==='status')reads++;
        else recorded.push(change.op);
        if(change.op==='seek') position=change.frame;
        return {position,ended,peak:.5,reduction:0,load:.05,late:0,xruns:0};
      },
      close:async()=>{closes++;},
    };
    native.configurePlayer({enabled:true});
    const play=()=>native.playNative(0,()=>{fallbacks++;});
    await play();
    native.pauseNative();
    native.seekNative(2);
    await play();
    native.controlNative({op:'gain',value:.5});
    await wait(100);
    results.position=useTransportStore.getState().positionBeat;
    ended=true;
    await wait(100);
    results.ended=!native.nativeActive() && useTransportStore.getState().positionBeat===0;
    let unlock;
    window.bcut.player.open=()=>new Promise(r=>{unlock=r;});
    const opening=play();
    native.closeNative();
    unlock(opened);
    await opening;
    window.bcut.player.open=async()=>{throw Error('Disconnected');};
    await play();
    results.transport={starts,closes,fallbacks,recorded};
    if(!profile)return results;
    const {composeSongAsync,assembleProjectFromSong,releaseComposerPreview}=await import('/src/audio/autocomposer/engine.ts');
    const {defaultCompositionConfig}=await import('/src/audio/autocomposer/types.ts');
    const {midiWindow}=await import('/src/audio/midiWindow.ts');
    const config={targetBars:40,genre:'trance',seed:'perf-check',mode:'pro'};
    const source=await assembleProjectFromSong(await composeSongAsync(defaultCompositionConfig({
      ...config,intensity:1,complexity:1,melodyDensity:1,harmonicComplexity:1})));
    const extra=await assembleProjectFromSong(await composeSongAsync(defaultCompositionConfig({
      ...config,bpm:source.bpm,seed:'perf-check-second'})));
    // Keep the 6-second window used to reproduce the 36-voice cutoff.
    const all=[...source.tracks,...extra.tracks];
    const start=72,length=14;
    const trim=(t,i)=>{
      const track=structuredClone(t);
      const n=Math.floor(i/all.length);
      track.id+='-'+n;
      if(track.routing?.sidechainSourceTrackId) track.routing.sidechainSourceTrackId+='-'+n;
      track.clips=track.clips.filter(c=>c.startBeat<start+length && c.startBeat+c.durationBeats>start);
      for(const c of track.clips){
        c.id+='-'+n;
        c.startBeat-=start;
        c.durationBeats=Math.min(c.durationBeats,length-c.startBeat);
      }
      for(const lane of track.automation??[])for(const point of lane.points)point.beat-=start;
      return track;
    };
    results.profiles=[];
    for(const tracks of [16,28,32,64]) {
      const song={...source,assets:[...source.assets,...extra.assets],
        tracks:Array.from({length:tracks},(_,i)=>trim(all[i%all.length],i))};
      const schedule=new Scheduler(engine,()=>song);
      const original=schedule.scheduleRange.bind(schedule);
      let expected=0,played=0,peakSlots=0;
      schedule.scheduleRange=(from,to,anchor)=>{
        for(const t of song.tracks)for(const c of t.clips)if(c.midiData)
          for(const event of midiWindow(c,song.bpm,from,to,anchor.beat))expected++;
        const before=schedule.midiStoppers.size;
        original(from,to,anchor);
        played+=schedule.midiStoppers.size-before;
        peakSlots=Math.max(peakSlots,schedule.midiStoppers.size);
      };
      await schedule.play(0);
      const loads=[];
      const deadline=performance.now()+30000;
      while(schedule.currentStatus==='playing' && performance.now()<deadline) {
        await wait(100);
        loads.push(await window.renderLoad());
      }
      if (schedule.currentStatus==='playing') throw Error('Timeline did not reach end');
      schedule.stop();
      schedule.dispose();
      const plan=playbackPlan(song,{enabled:false},engine.context.sampleRate,false);
      const then=performance.now();
      await cache.send(song,plan,{async append(id,i,len,pcm){
        const res=await fetch('/bench-pcm',{method:'POST',body:pcm});
        if (!res.ok) throw Error('PCM upload failed');
      }},'profile',signal,()=>{});
      const preparedMs=Math.round(performance.now()-then);
      const mixingMs=await window.mixPCM(plan.groups.length,plan.frames);
      results.profiles.push({tracks,expected,played,peakSlots,streams:plan.groups.length,
        seconds:plan.frames/plan.rate,webLoad:loads.reduce((a,b)=>a+b)/loads.length,preparedMs,mixingMs});
    }
    releaseComposerPreview(source);
    releaseComposerPreview(extra);
    return results;
  },profile);
  console.log(results);
  assert.deepEqual(results.slots,[1,37,1]);
  assert.equal(results.kept,true);
  assert.ok(results.peak>.01 && results.maxError<.00001);
  assert.equal(results.aborted,'AbortError');
  assert.equal(results.position,2);
  assert.equal(results.ended,true);
  assert.deepEqual(results.transport,{starts:1,closes:3,fallbacks:1,recorded:['pause','seek','pause','gain']});
  for(const sample of results.profiles??[]){
    assert.ok(sample.played>0 && sample.mixingMs>0);
    assert.equal(sample.played,sample.expected);
  }
} finally {
  await browser.close();
  await server.close();
  rmSync(temp,{force:true,recursive:true});
}
