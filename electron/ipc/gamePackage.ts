import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import ffmpeg from 'ffmpeg-static';
import {checkGame,gameEntries,gameFormats,gameTiming,gainOf,type GameFormat} from '../../src/shared/gameAudio';
import type {StemSetup} from '../../src/shared/types/ipc';

export function validGame(s:StemSetup){
  const g=s.game;
  if(g===undefined)return true;
  try{
    const c=checkGame(g.config);
    return s.tailSeconds===0&&c.sampleRate===s.sampleRate&&Number.isFinite(g.trim)&&g.trim>0&&g.trim<=1
      &&Number.isInteger(g.beatsPerBar)&&g.beatsPerBar>=1&&g.beatsPerBar<=64
      &&Array.isArray(g.formats)&&g.formats.length>=1&&new Set(g.formats).size===g.formats.length
      &&g.formats.every(f=>gameFormats.includes(f))&&typeof g.includeStems==='boolean'&&typeof g.transitions==='boolean'
      &&Array.isArray(g.layers)&&g.layers.length>=1&&g.layers.length<=64
      &&g.layers.every(l=>typeof l.id==='string'&&l.id.length<=110&&typeof l.name==='string'&&l.name.length<=256)
      &&s.count===gameEntries(g).length&&JSON.stringify(g).length<256000;
  }catch{return false;}
}

// The smpl chunk uses an inclusive end. Engine manifests and Vorbis tags use exclusive ends.
export function loopWave(pcm:Buffer,frames:number,rate:number){
  const chunk=Buffer.alloc(68);
  chunk.write('smpl');chunk.writeUInt32LE(60,4);
  chunk.writeUInt32LE(Math.round(1e9/rate),16);
  chunk.writeUInt32LE(60,20);
  chunk.writeUInt32LE(1,36);
  chunk.writeUInt32LE(frames-1,56);
  const out=Buffer.concat([pcm,chunk]);
  out.writeUInt32LE(out.length-8,4);
  return out;
}

export async function encodeGame(file:string,wav:Buffer,format:GameFormat,s:StemSetup,loop:boolean,signal:AbortSignal){
  const {sampleRate:rate,bpm}=s;
  const frames=(wav.length-44)/4;
  if(format==='wav'){
    await fs.writeFile(file,loop?loopWave(wav,frames,rate):wav,{flag:'wx',signal});
    return;
  }
  const bin=process.env.BEATCUT_FFMPEG||ffmpeg?.replace('app.asar','app.asar.unpacked');
  if(!bin)throw Error('Missing FFmpeg');
  const codec=format==='ogg'?['-c:a','libvorbis','-q:a','7']:['-c:a','flac','-compression_level','5'];
  const tags=loop?['LOOPSTART=0','LOOPEND='+frames,'LOOPLENGTH='+frames]:[];
  const args=['-nostdin','-v','error','-n','-f','wav','-i','pipe:0','-map','0:a:0',...codec,
    ...['BPM='+bpm,...tags].flatMap(v=>['-metadata',v]),'-f',format,file];
  signal.throwIfAborted();
  await new Promise<void>((ok,fail)=>{
    const child=spawn(bin,args,{windowsHide:true,signal,timeout:120000,stdio:['pipe','ignore','pipe']});
    let error='';
    child.stderr.on('data',v=>{error=(error+v).slice(-600);});
    child.once('error',fail);
    child.once('close',code=>code===0?ok():fail(Error(error||'Encoding failed')));
    child.stdin.on('error',()=>{ /* exit code reports encoder failures */ });
    child.stdin.end(wav);
  });
}

export function gameManifest(s:StemSetup,files:string[]){
  const g=s.game!,c=g.config;
  const {length,framesPerBeat,fadeFrames}=gameTiming(c,s.bpm,g.beatsPerBar);
  const entries=gameEntries(g).map(({kind,index,name},i)=>({
    kind,name,loop:kind!=='transition',files:Object.fromEntries(g.formats.map((f,k)=>[f,files[i*g.formats.length+k]])),
    ...(kind==='stem'?{layer:index}:kind==='state'?{gains:g.layers.map(l=>gainOf(c.states[index],l.id))}:
      {from:index,to:index+1,playAtFrame:0})
  }));
  return {schema:'BeatCut.game.v1',bpm:s.bpm,beatsPerBar:g.beatsPerBar,sampleRate:s.sampleRate,framesPerBeat,
    sourceStart:c.startFrame,sourceEndExclusive:c.endFrame,loopStart:0,loopEndExclusive:length,frames:length,
    trim:g.trim,tailSeconds:c.tailSeconds,smoothMs:c.smoothMs,quantize:c.quantize,fadeFrames,
    layers:g.layers.map(l=>l.name),entries};
}

export function engineFiles(s:StemSetup,files:string[]){
  const m=gameManifest(s,files);
  const json=(data:unknown)=>Buffer.from(JSON.stringify(data,null,2));
  const rows=m.entries.map((e,i)=>({
    id:'Cue_'+i,kind:e.kind,loop:e.loop,file:Object.values(e.files)[0],
    durationSeconds:m.frames/s.sampleRate,transitionSeconds:m.fadeFrames/s.sampleRate
  }));
  const common={bpm:s.bpm,sampleRate:s.sampleRate,quantize:m.quantize,beatsPerBar:m.beatsPerBar};
  const ms=1000*m.frames/s.sampleRate;
  const csv=['Name,File,Loop,BPM,SampleRate,Frames,FadeFrames',...rows.map(r=>
    [r.id,'"'+r.file.replace(/"/g,'""')+'"',r.loop,s.bpm,s.sampleRate,m.frames,m.fadeFrames].join(','))].join('\r\n');
  return {
    'GameAudio.json':json(m),
    'Unity.json':json({...common,cues:rows.map(r=>({...r,loopStartSample:0,endSampleExclusive:m.frames,fadeSamples:m.fadeFrames}))}),
    'Unreal.csv':Buffer.from(csv),
    'Godot.json':json({...common,streams:rows.map(r=>({...r,loop_offset:0,beat_count:m.frames/m.framesPerBeat}))}),
    'FMOD.json':json({...common,instruments:rows.map(r=>({...r,startMs:0,endMs:ms,fadeMs:r.transitionSeconds*1000}))}),
    'Wwise.json':json({...common,segments:rows.map(r=>({...r,entryCueMs:0,exitCueMs:ms,crossfadeMs:r.transitionSeconds*1000}))})
  };
}
