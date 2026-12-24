const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
module.exports=async function checkProgram({call,edit,confirm,dialog,work,report,project,js,waitFor}){
  await confirm(edit('new_project',{name:'Signal Glass'}));
  const file=name=>path.join(work,name);
  const saveAs=name=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file(name)});};
  const open=name=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file(name)]});};
  const trackId=(await project()).tracks[0].id;
  const param=(name,min,max,initial)=>({name,min,max,default:initial});
  const probe={source:'amp * sine(hz)',oversampling:4,parameters:[param('amp',0,1,.8)]};
  await call(0,'validate_dsp',{...probe,kind:'instrument'});
  await assert.rejects(call(0,'validate_dsp',{kind:'instrument',source:'unknown(1)'}));
  const added=await edit('create_dsp_instrument',{trackId,instrumentName:'Calibration',...probe,
    notes:[{midi:69,velocity:.9,startStep:0,lengthSteps:12}]});
  const clipId=added.result.clipId;
  const measure=()=>call(0,'analyze',{trackId,beat:0,beats:2});
  const before=await measure();
  assert(Math.abs(before.dominantHz-440)<16&&before.lufs>-50,JSON.stringify(before));
  await edit('update_dsp_program',{clipId,values:[{name:'amp',value:.2}]});
  const quiet=await measure();
  assert(Math.abs(before.lufs-quiet.lufs-12.04)<.5,JSON.stringify([before.lufs,quiet.lufs]));
  await edit('create_dsp_effect',{trackId,effectName:'Trim',source:'input * trim',parameters:[param('trim',0,1,.25)]});
  const wet=await measure();
  assert(Math.abs(quiet.lufs-wet.lufs-12.04)<.5);
  await edit('update_dsp_program',{trackId,enabled:false});
  assert(Math.abs((await measure()).lufs-quiet.lufs)<.1);
  // Probe actual running AudioContext separately from offline exports.
  await js(`(()=>{
    const connect=AudioWorkletNode.prototype.connect;
    AudioWorkletNode.prototype.connect=function(...args){
      if(this.context instanceof AudioContext && this.numberOfInputs===0){
        window.dspProbe=this.context.createAnalyser();
        window.dspProbe.fftSize=8192;
        connect.call(this,window.dspProbe);
      }
      return connect.apply(this,args);
    };
  })()`);
  await call(0,'playback',{action:'play',beat:0});
  const live=await waitFor(()=>js(`(()=>{
    const m=window.dspProbe;
    if(!m)return 0;
    const a=new Float32Array(m.frequencyBinCount);m.getFloatFrequencyData(a);
    const peak=Math.max(...a);
    return peak>-65?a.indexOf(peak)*m.context.sampleRate/m.fftSize:0;
  })()`),3500);
  await call(0,'playback',{action:'stop'});
  await js('delete AudioWorkletNode.prototype.connect; delete window.dspProbe');
  assert(Math.abs(live-440)<16,'DSP live Hz '+live);
  report.push('DSP probe live / offline Hz '+live+' / '+before.dominantHz+' and baseline / dial / insert LUFS '+[before,quiet,wet].map(v=>v.lufs).join(' / '));

  // Import the editor preset into a fresh draft after altering the original.
  const panel='details[data-program="instrument"]';
  await js(`document.querySelector('${panel} > summary').click()`);
  await waitFor(()=>js(`!!document.querySelector('${panel}[open] [data-apply]:enabled')`));
  await js(`document.querySelector('${panel} [data-apply]').click()`);
  await waitFor(()=>js(`document.querySelector('${panel} [data-apply]').disabled`));
  saveAs('Razor-Bass.bcdsp');
  await js(`document.querySelector('${panel} [data-save]').click()`);
  await waitFor(()=>fs.existsSync(file('Razor-Bass.bcdsp')));
  const preset=JSON.parse(fs.readFileSync(file('Razor-Bass.bcdsp'),'utf8'));
  assert.equal(preset.program.name,'Razor Bass');
  await js(`(()=>{
    const area=document.querySelector('${panel} textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(area,'unknown(1)');
    area.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  await waitFor(()=>js(`document.querySelector('${panel} [role=status]').textContent.includes('unknown')`));
  open('Razor-Bass.bcdsp');
  await js(`document.querySelector('${panel} [data-load]').click()`);
  await waitFor(()=>js(`document.querySelector('${panel} textarea').value.includes('lp(saw')`));
  report.push('DSP controls, invalid expression rejection and native preset round trip OK.');

  await confirm(edit('new_project',{name:'Signal Glass'}));
  const existing=(await project()).tracks;
  const patches=[
    {name:'Relay Kick',source:'tanh(1.7 * sine(hz * (1 + bend * decay(24)))) * decay(170) + 0.13 * noise() * decay(7)',parameters:[param('bend',0,8,4)]},
    preset.program,
    {name:'Brass Wire',source:'sin(2*pi*hz*time + depth*sine(hz*2.7)*decay(160))*decay(330)',parameters:[param('depth',0,5,2.1)]},
    {name:'Wire Drums',source:'hp(noise(),cut)*decay(45) + .22 * sine(hz) * decay(24)',parameters:[param('cut',300,12000,5700)]}
  ];
  const steps=[{song_settings:{bpm:128,masterVolume:.82}}];
  for(const [i,p] of patches.entries()){
    const id=existing[i]?.id??('$'+steps.length+'.trackId');
    if(!existing[i])steps.push({new_track:{type:'melody',name:p.name}});
    steps.push({track:{trackId:id,name:p.name,volume:[1,.8,.42,.53][i]}});
    const notes=[];
    for(let bar=0;bar<8;bar++){
      const n=(s,midi,lengthSteps,velocity)=>notes.push({startStep:bar*16+s,midi,lengthSteps,velocity});
      const root=[38,38,34,36,38,41,34,33][bar];
      if(i===0)for(const s of [0,4,8,12])n(s,31,2.9,s===0?1:.9);
      if(i===1)for(const s of [2,5,7,10,13])n(s,root+(s===7?12:0),s===13?2.45:1.55,.83);
      if(i===2&&bar>=1){
        const motif=bar%2?[0,7,12,15,12]:[12,7,3,7,0];
        [0,3,6,9,12].forEach((s,j)=>n(s,root+24+motif[j],j===4?3.5:2,.77));
      }
      if(i===3)for(const s of [2,4,6,10,12,14])n(s,s%4?77:54,1.25,s%4?.53:.9);
    }
    const ref='$'+steps.length+'.clipId';
    steps.push({create_dsp_instrument:{trackId:id,instrumentName:p.name,bars:8,notes,
      source:p.source,parameters:p.parameters,oversampling:p.oversampling??2}});
    if(i===2)steps.push({update_instrument:{clipId:ref,delay:.18,reverb:.23,releaseMs:220}});
    if(i===1)steps.push({create_dsp_effect:{trackId:id,effectName:'Parallel Heat',source:'input*(1-mix)+tanh(input*drive)*mix',
      oversampling:2,parameters:[param('drive',1,10,2.7),param('mix',0,1,.37)]}});
  }
  await edit('batch',{steps});
  const ids=(await project()).tracks.map(t=>t.id),low=ids[1];
  await edit('batch',{steps:[
    {route:{trackId:ids[0],busGroup:'drums'}},
    {route:{trackId:low,busGroup:'bass',sidechainSources:[ids[0],ids[3]],sidechainAmount:.23,parallelMix:.25}},
    {set_bus:{bus:'bass',parent:'drums',level:.88,width:85}},
    {set_bus:{bus:'drums',compress:true,threshold:-16,ratio:2,makeup:-2}},
    {create_effect_chain:{trackId:low,effects:[{presetId:'bass_boost',branch:'A',intensity:.12},{presetId:'phonk_drive',branch:'B',intensity:.22}]}},
    {automate:{trackId:low,param:'parallelMix',points:[{beat:0,value:.25,curve:'smooth'},{beat:16,value:.46,curve:'bezier',c1:.2,c2:.4},{beat:32,value:.25}]}}
  ]});
  saveAs('Bass-Parallel.bcchain');
  await confirm(edit('save_effect_chain',{trackId:low,name:'Bass Parallel'}));
  const savedChain=JSON.parse(fs.readFileSync(file('Bass-Parallel.bcchain'),'utf8'));
  assert.equal(savedChain.effects[1].branch,'B');
  await edit('update_effect_chain',{trackId:low,effects:[]});
  open('Bass-Parallel.bcchain');
  await edit('load_effect_chain',{trackId:low});
  assert.equal((await call(0,'mixer',{})).tracks[1].effects.length,2);
  saveAs('Signal-Glass.bcut');
  await confirm(edit('save_project_as',{}));
  const doc=JSON.parse(fs.readFileSync(file('Signal-Glass.bcut'),'utf8'));
  assert.equal(doc.tracks.filter(t=>t.clips[0]?.midiData?.patch?.program).length,4);
  assert.equal(doc.assets.length,0);
  open('Signal-Glass.bcut');await confirm(edit('open_project',{}));
  const bass=doc.tracks[1];
  const state=await call(0,'mixer',{sampleRate:48000});
  assert.equal(state.buses.bass.parent,'drums');
  assert.equal(state.tracks[1].sidechains.length,2);
  assert.equal(state.tracks[1].effects[1].branch,'B');
  assert.equal(bass.automation.find(l=>l.param==='parallelMix').points[1].curve,'bezier');
  await js(`[...document.querySelectorAll('[data-workspace-panel="tools"] button')].find(b=>b.textContent.trim()==='Микшер и EQ').click()`);
  await waitFor(()=>js(`!!document.querySelector('[data-mixer-routing] > summary')`));
  await js(`document.querySelector('[data-mixer-routing]').open=true;document.querySelector('[data-master-mono]').click()`);
  await waitFor(async()=>(await call(0,'mixer',{})).mono);
  await js(`document.querySelector('[data-master-mono]').click()`);
  await waitFor(async()=>!(await call(0,'mixer',{})).mono);
  report.push('Mixer: subgroup, parallel FX preset round trip, two triggers, automation, Master Mono UI and MCP OK.');
  assert.equal((await call(0,'inspect',{trackId:bass.id})).programFX.name,'Parallel Heat');
  saveAs('Razor-Bass.bcpreset');
  await confirm(edit('save_instrument_preset',{clipId:bass.clips[0].id,name:'Razor Bass'}));
  assert.equal(JSON.parse(fs.readFileSync(file('Razor-Bass.bcpreset'),'utf8')).patch.program.source,preset.program.source);
  saveAs('Signal-Glass.wav');
  await confirm(call(0,'export_audio',{format:'wav',normalize:'peak',master:true}));
  const wav=fs.readFileSync(file('Signal-Glass.wav')),sr=wav.readUInt32LE(24);
  for(let bar=0;bar<8;bar++){
    let power=0;
    for(let j=0;j<sr;j++)power+=wav.readInt16LE(44+4*(Math.floor(bar*sr*1.875)+j))**2;
    assert(Math.sqrt(power/sr)>100,'Silent bar '+bar);
  }
  report.push('Signal Glass: 8 bars at 128 BPM, 4 programmed synth clips, custom track effect, portable instrument, project reload, PCM validation OK.');
};
