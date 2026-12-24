import {app,dialog,type BrowserWindow} from 'electron';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import fs from 'node:fs/promises';
import {join,basename,extname} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {normalizedFX,type FXRequest,type FXReply,type PluginEntry} from '../../src/shared/nativeFX';

const run=promisify(execFile);
async function digest(file:string){
  const hash=createHash('sha256');
  for await(const buf of createReadStream(file))hash.update(buf);
  return hash.digest('hex');
}
export function pluginHost(win:BrowserWindow){
  const modules=new Map<string,{entry:PluginEntry;file:string}>();
  const roots=new Set<string>();
  const trusted=new Set<string>();
  let busy=false;
  for(const base of [process.env.CommonProgramFiles,join(app.getPath('home'),'AppData','Local','Programs','Common')]){
    if(base)for(const ext of ['VST3','CLAP'])roots.add(join(base,ext));
  }
  async function scan(){
    modules.clear();
    let remaining=24000;
    async function walk(dir:string,depth=0){
      if(depth>10||remaining<=0||modules.size>=1024)return;
      const files=await fs.readdir(dir,{withFileTypes:true}).catch(()=>[]);
      for(const f of files){
        if(--remaining<=0||modules.size>=1024)break;
        const file=join(dir,f.name);
        if(f.isSymbolicLink())continue;
        if(f.isDirectory()){await walk(file,depth+1);continue;}
        const suffix=extname(file),format=suffix.slice(1).toUpperCase();
        if(!f.isFile()||(format!=='CLAP'&&format!=='VST3'))continue;
        const id=createHash('sha256').update(file.toLowerCase()).digest('hex');
        modules.set(id,{entry:{id,name:basename(file,suffix),format},file});
      }
    }
    for(const dir of roots)await walk(dir);
    return [...modules.values()].map(m=>m.entry);
  }
  async function invoke(request:FXRequest):Promise<FXReply>{
    if(request.action==='scan'){
      if(request.choose){
        const choice=await dialog.showOpenDialog(win,{title:'VST3 / CLAP',properties:['openDirectory']});
        if(!choice.canceled&&choice.filePaths[0])roots.add(choice.filePaths[0]);
      }
      return {plugins:await scan()};
    }
    if(!['inspect','render','editor'].includes(request.action))throw Error('Unknown action');
    const fx=request.action==='inspect'?undefined:normalizedFX(request.fx);
    const id=request.action==='inspect'?request.id:request.fx.id;
    if(!modules.has(id))await scan();
    const m=modules.get(id);
    if(!m)throw Error('Plug-in not found. Scan its folder again.');
    const {entry,file}=m;
    const hash=await digest(file);
    if(fx&&hash!==fx.digest)throw Error('Plug-in binary changed. Select it again to reset its state.');
    const key=id+hash;
    if(!trusted.has(key)){
      const answer=await dialog.showMessageBox(win,{type:'warning',title:'BeatCut Studio · VST3 / CLAP',
        message:'Запустить сторонний код? / Run external code? / ¿Ejecutar código externo?',
        detail:file+'\n\nТолько для доверенных плагинов и проектов.\nOnly trust known plug-ins and projects.\nSolo para proyectos y plugins de confianza.',
        buttons:['Cancel','OK'],defaultId:0,cancelId:0});
      if(answer.response!==1)throw Error('Cancelled');
      trusted.add(key);
    }
    const root=app.isPackaged?join(process.resourcesPath,'native'):join(process.cwd(),'native','runtime');
    const dir=await fs.mkdtemp(join(app.getPath('temp'),'beatcut-fx-'));
    try{
      const bpm=request.action==='render'?request.bpm:120;
      if(!Number.isFinite(bpm)||bpm<10||bpm>1000)throw Error('Invalid tempo');
      const params=fx?.params.filter(p=>!p.locked).map(p=>({id:p.id,value:p.value,
        points:p.points?.map(pt=>[Math.round(pt.beat*60*44100/bpm),pt.value])??[]}))??[];
      if(request.action==='render'){
        const data=request.audio;
        if(!(data instanceof Float32Array)||data.length%2||data.length>44100*2*245)throw Error('Invalid audio');
        await fs.writeFile(join(dir,'input.f32'),data);
      }
      await fs.writeFile(join(dir,'request.json'),JSON.stringify({path:file,format:entry.format,
        action:request.action,state:fx?.state??{},params}));
      if(await digest(file)!==hash)throw Error('Module changed');
      try{
        await run(join(root,'BeatCutHost.exe'),[],{cwd:dir,windowsHide:true,timeout:request.action==='editor'?900000:90000,
          env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:process.env.TEMP,TMP:process.env.TMP,
            APPDATA:process.env.APPDATA,LOCALAPPDATA:process.env.LOCALAPPDATA,USERPROFILE:process.env.USERPROFILE,
            ProgramFiles:process.env.ProgramFiles,CommonProgramFiles:process.env.CommonProgramFiles,
            ...(!app.isPackaged&&process.env.BEATCUT_TEST_PROFILE?{BEATCUT_CI_CLOSE_EDITOR:'1'}:{})}});
      }catch{throw Error('Windows plug-in host failed or timed out');}
      const path=join(dir,'response.json');
      if((await fs.stat(path)).size>24000000)throw Error('Plug-in response too large');
      const res=JSON.parse(await fs.readFile(path,'utf8'));
      if(res.error)throw Error(String(res.error).slice(0,200));
      if(request.action==='render'){
        const out=join(dir,'output.f32');
        if((await fs.stat(out)).size!==request.audio.byteLength)throw Error('Invalid output length');
        const buf=await fs.readFile(out);
        const audio=new Float32Array(buf.buffer,buf.byteOffset,buf.length/4);
        if(!audio.every(Number.isFinite))throw Error('Invalid output');
        return {audio};
      }
      const updated=normalizedFX({...entry,digest:hash,params:res.params,state:res.state});
      const lanes=new Map(fx?.params.map(p=>[p.id,p.points]));
      for(const p of updated.params)if(lanes.get(p.id))p.points=lanes.get(p.id);
      return {fx:updated};
    }finally{await fs.rm(dir,{recursive:true,force:true,maxRetries:3}).catch(()=>{});}
  }
  return async(request:FXRequest)=>{
    if(busy)throw Error('A plug-in is already running');
    busy=true;
    try{return await invoke(request);}finally{busy=false;}
  };
}
