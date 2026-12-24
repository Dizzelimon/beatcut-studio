import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ffmpeg from 'ffmpeg-static';
import {unzipSync} from 'fflate';
import {checkGame,defaultGame,gameTiming,intensityStates,nextBoundary} from '../src/shared/gameAudio';
import {createEmptyProject,createClipDefaults} from '../src/shared/defaults';
import {mixChannel,seam,wrapChannel} from '../src/audio/gameLoop';
import {StemArchive} from '../electron/ipc/stemArchive';
import {encodeWav16} from '../src/audio/WavExporter';
import type {StemSetup} from '../src/shared/types/ipc';

test('Loop keeps frame count and wraps multiple tails. Smoothing removes the discontinuity without a time shift',()=>{
  const data=new Float32Array(2500);
  data[0]=.5;data[1000]=.1;data[2000]=.25;data[500]=.3;
  const raw=wrapChannel(data,1000,44100,0);
  assert(Math.abs(raw[0]-.85)<1e-5);
  assert(seam(raw).warning);
  const x=wrapChannel(data,1000,44100,5);
  assert.equal(x.length,1000);assert.equal(x[500],data[500]);
  assert(seam(x).jump<1e-6);
  assert.equal(data[0],.5);
});
test('Adaptive gain matrix, grid, one-shot transition and input validation',()=>{
  const p=createEmptyProject();
  p.tracks[0].clips.push(createClipDefaults('a','clip',0,4));
  const c=defaultGame(p);c.endFrame=96005;
  c.states=intensityStates(p,c);
  assert.equal(c.states.length,3);
  assert.equal(checkGame(c,p),c);
  assert.equal(nextBoundary(c,120,4,30000),48000);
  assert.equal(nextBoundary({...c,quantize:'bar'},120,4,96002),96005);
  assert.equal(nextBoundary({...c,quantize:'loop'},120,4,96006),192010);
  assert.equal(gameTiming(c,120,4).fadeFrames,24000);
  assert.throws(()=>checkGame({...c,endFrame:.4}));
  assert.throws(()=>checkGame({...c,states:[c.states[0],c.states[0]]}));
  const r=mixChannel([new Float32Array(5).fill(.5),new Float32Array(5).fill(-.5)],[1,0],[0,1],3);
  assert.deepEqual([...r],[.5,0,-.5,-.5,-.5]);
});

test('Game archive validates output, sample boundaries, files, loop tags, FFmpeg decode and engine manifests',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'bc-game-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const n=72013,sr=48000;
  const x=Float32Array.from({length:n},(_,i)=>.3*Math.sin(2*Math.PI*1000*i/sr));
  const wav=encodeWav16({length:n,numberOfChannels:2,sampleRate:sr,getChannelData:()=>x} as AudioBuffer,false);
  const config={...defaultGame(createEmptyProject()),startFrame:123,endFrame:123+n};
  const setup:StemSetup={name:'session',bpm:120,sampleRate:sr,count:1,startBeat:123/24000,endBeat:(123+n)/24000,mode:'tracks',tailSeconds:0,
    game:{config,formats:['wav','flac','ogg'],layers:[{id:'one',name:'test'}],beatsPerBar:4,trim:1,includeStems:false,transitions:false}};
  const file=path.join(dir,'out.zip');
  const job=await StemArchive.open(file,setup);
  await job.add('test',wav);
  assert.equal(await job.finish(),3);
  const zip=unzipSync(await fs.readFile(file));
  const data=JSON.parse(new TextDecoder().decode(zip['GameAudio.json']));
  assert.equal(data.loopEndExclusive,n);
  assert.equal(data.sourceStart,123);
  for(const name of ['Unity.json','Godot.json','Unreal.csv','Wwise.json','FMOD.json'])assert(zip[name].length>70);
  for(const ext of ['wav','ogg','flac']){
    const b=Buffer.from(zip[data.entries[0].files[ext]]);
    if(ext==='wav'){
      assert.equal(b.toString('ascii',wav.length,wav.length+4),'smpl');
      assert.equal(b.readUInt32LE(wav.length+56),n-1);
    }else{
      const meta=b.toString('latin1').toUpperCase();
      for(const field of ['LOOPSTART=0','LOOPEND='+n,'LOOPLENGTH='+n])assert(meta.includes(field),ext+' '+field);
    }
    const audio=path.join(dir,'file.'+ext);
    await fs.writeFile(audio,b);
    const raw=spawnSync(process.env.BEATCUT_FFMPEG||ffmpeg!,['-v','error','-i',audio,'-f','s16le','pipe:1']);
    assert.equal(raw.status,0,raw.stderr?.toString());
    assert.equal(raw.stdout.length/4,n,ext);
    if(ext!=='ogg')assert(raw.stdout.equals(wav.subarray(44)));
  }
});

import {useProjectStore as projects} from '../src/store/useProjectStore';
import {execute,revision} from '../src/playground/run';
import {layerGain} from '../src/audio/gamePlayer';
test('Adaptive settings round trip through MCP, changing rate preserves time, undo and redo restore layers',async()=>{
  projects.getState().newProject();
  const original=projects.getState().project;
  const trackId=original.tracks[0].id;
  const set=(args:Record<string,unknown>)=>execute({name:'set_game_audio',client:'Codex',mode:'auto',id:'game',args:{revision:revision(),...args}},new AbortController().signal);
  await assert.rejects(set({sampleRate:46000}));
  await assert.rejects(set({states:[{name:'bad',gains:[{trackId:'missing',gain:.5}]}]}));
  await set({states:[{name:'low',gains:[{trackId,gain:0}]},{name:'high',gains:[]}],startFrame:48000,endFrame:144000});
  const first=projects.getState().project;
  assert.equal(layerGain(first.gameAudio!,trackId,.35),.35);
  await set({sampleRate:44100});
  const next=projects.getState().project.gameAudio!;
  assert.equal(next.startFrame,44100);
  assert.equal(next.endFrame,132300);
  projects.getState().undo();
  assert.equal(projects.getState().project.gameAudio?.sampleRate,48000);
  projects.getState().redo();
  assert.deepEqual(projects.getState().project.gameAudio,next);
  projects.getState().loadProject(JSON.parse(JSON.stringify(original)),null);
  assert.equal(projects.getState().project.gameAudio,undefined);
});
