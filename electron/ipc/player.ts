import { app, dialog, ipcMain, type BrowserWindow } from 'electron';
import { spawn } from 'node:child_process';
import { basename, extname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { frameNumber, level, maxPCMBytes, maxPacket, playerCommand, validDevice,
  type DeviceOptions, type Driver, type NativePlayer } from '../../src/shared/player';

function launch() {
  const root = app.isPackaged ? join(process.resourcesPath,'native') : join(process.cwd(),'native','runtime');
  const args = !app.isPackaged && process.env.BEATCUT_TEST_PROFILE ? ['--offline'] : [];
  const child = spawn(join(root,'BeatCutAudio.exe'),args,{
    windowsHide:true, cwd:root, stdio:['pipe','pipe','ignore'],
    env:Object.fromEntries(['SystemRoot','PATH','TEMP','TMP','APPDATA','LOCALAPPDATA','USERPROFILE',
      'ProgramFiles','CommonProgramFiles'].map(name=>[name,process.env[name]])),
  });
  const queue: {resolve:(value:any)=>void; reject:(reason:Error)=>void; timer:NodeJS.Timeout}[] = [];
  let done = false;
  function close(reason = new Error('Audio session closed')) {
    if (done) return;
    done = true;
    child.stdin.end();
    for (const item of queue.splice(0)) {
      clearTimeout(item.timer);
      item.reject(reason);
    }
    const kill = setTimeout(()=>{ if (child.exitCode == null) child.kill(); },1500);
    kill.unref();
    child.once('close',()=>clearTimeout(kill));
  }
  child.on('error',close);
  child.stdin.on('error',close);
  child.stdout.on('error',close);
  child.on('exit',()=>close(Error('BeatCutAudio stopped')));
  child.stdout.setEncoding('utf8');
  let buffer = '';
  child.stdout.on('data',(s:string)=>{
    buffer += s;
    if (buffer.length > 128*1024) return close(Error('Response too large'));
    let end;
    while ((end=buffer.indexOf('\n'))>=0) {
      const line = buffer.slice(0,end);
      buffer = buffer.slice(end+1);
      try {
        const response = JSON.parse(line);
        if (!queue.length || response.error) throw Error(String(response.error ?? 'Unexpected audio reply').slice(0,240));
        const item = queue.shift()!;
        clearTimeout(item.timer);
        item.resolve(response);
      } catch (e) { close(e instanceof Error ? e : Error('Invalid audio reply')); }
    }
  });
  function send<T>(request:object, pcm?:Float32Array) {
    return new Promise<T>((resolve,reject)=>{
      if (done || queue.length >= 128) return reject(Error('Audio session unavailable'));
      const timer = setTimeout(()=>close(Error('Audio driver timeout')),15000);
      queue.push({resolve,reject,timer});
      child.stdin.write(JSON.stringify(request)+'\n');
      if (pcm) child.stdin.write(Buffer.from(pcm.buffer,pcm.byteOffset,pcm.byteLength));
    });
  }
  return {send,close};
}

async function digest(path:string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export function attachPlayer(win:BrowserWindow, isEditor:(sender:Electron.WebContents)=>boolean) {
  let active: {id:string; pipe:ReturnType<typeof launch>; bytes:number} | undefined;
  let plugin: {path:string; hash:string} | undefined;
  function reset() {
    active?.pipe.close();
    active = undefined;
  }
  function session(id:string) {
    if (!active || id !== active.id) throw Error('Audio session expired');
    return active;
  }
  const api: NativePlayer = {
    async devices(driver:Driver) {
      if (driver !== 'ASIO' && driver !== 'WASAPI') throw Error('Unknown driver');
      const p = launch();
      try { return (await p.send<{devices:string[]}>({op:'devices',driver})).devices; }
      finally { p.close(); }
    },
    async chooseEffect() {
      const choice = await dialog.showOpenDialog(win,{
        title:'VST3 · Только доверенные эффекты / Trusted effects only / Solo efectos de confianza',
        filters:[{name:'Stereo VST3 x64',extensions:['vst3']}], properties:['openFile'],
      });
      const path = choice.filePaths[0];
      if (!path || extname(path).toLowerCase() !== '.vst3') return null;
      const hash = await digest(path);
      const answer = await dialog.showMessageBox(win,{type:'warning',message:
        'Запустить сторонний код? / Run external code? / ¿Ejecutar código externo?',
        detail:path, buttons:['Cancel','OK'],defaultId:0,cancelId:0});
      if (answer.response !== 1) return null;
      plugin = {path,hash};
      return basename(path);
    },
    async open(id:string, options:DeviceOptions, monitor:boolean) {
      if (!validDevice(options) || typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw Error('Invalid setup');
      reset();
      const p = launch();
      active = {id,pipe:p,bytes:0};
      try {
        const effect = monitor ? plugin : undefined;
        if (monitor && (!effect || effect.hash !== await digest(effect.path))) throw Error('Select VST3 again');
        const {driver,device,buffer} = options;
        return await p.send({op:'open',driver,device,buffer,plugin:effect?.path});
      } catch (e) { if (active?.pipe===p) reset(); throw e; }
    },
    async append(id,index,length,samples) {
      const s = session(id);
      if (!Number.isInteger(index) || index<0 || index>=64 || !(samples instanceof Float32Array)
          || !samples.length || samples.length%2 || samples.length>maxPacket*2
          || s.bytes+samples.byteLength>maxPCMBytes) throw Error('Invalid PCM');
      s.bytes+=samples.byteLength;
      await s.pipe.send({op:'append',index,length:frameNumber(length),frames:samples.length/2},samples);
    },
    async start(id,{frame,gain,a,b}) {
      await session(id).pipe.send({op:'start',frame:frameNumber(frame),gain:level(gain),a:frameNumber(a),b:frameNumber(b)});
    },
    control:(id,change)=>session(id).pipe.send(playerCommand(change)),
    async close(id) { if (active?.id===id) reset(); },
  };
  const names = Object.keys(api) as (keyof NativePlayer)[];
  for (const key of names) {
    ipcMain.handle('player:'+key,(event,...args)=>{
      if (!isEditor(event.sender) || event.senderFrame !== win.webContents.mainFrame) throw Error('Not the editor');
      return (api[key] as (...a:unknown[])=>unknown)(...args);
    });
  }
  win.webContents.on('render-process-gone',reset);
  win.webContents.on('did-start-navigation',(_e,_url,within,main)=>{
    if (main && !within) { reset(); plugin=undefined; }
  });
  win.once('closed',()=>{
    reset();
    for (const key of names) ipcMain.removeHandler('player:'+key);
  });
}
