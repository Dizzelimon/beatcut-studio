// The public MCP protocol is the only composition and rendering interface used here.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
module.exports=async function checkQuad({call,edit,confirm,dialog,work,report,project,targetTrack,js,waitFor}) {
  const render=async(options={})=>{
    const file=path.join(work,'insert.wav');
    dialog.showSaveDialog=async()=>({canceled:false,filePath:file});
    await confirm(call(0,'export_audio',{trackId:targetTrack,format:'wav',beat:4,beats:4,...options}));
    const wav=fs.readFileSync(file);
    assert.equal(wav.toString('ascii',0,4),'RIFF');
    return wav;
  };
  const clean=await render();
  const peak=wav=>{
    let max=0;
    for(let i=44;i<wav.length;i+=2)max=Math.max(max,Math.abs(wav.readInt16LE(i)));
    return 20*Math.log10(max/32768);
  };
  const limited=await render({normalize:'truepeak',ceilingDb:-12,limiterReleaseMs:75});
  assert(peak(limited)<=-11.99 && peak(limited)>-40);
  const analyze=()=>call(0,'analyze',{trackId:targetTrack,beat:4,beats:2});
  const reference=await analyze();
  assert(reference.truePeakDb>=reference.samplePeakDb);
  await edit('route',{trackId:targetTrack,filterCutoffHz:120});
  const filtered=await analyze();
  assert(filtered.lufs<reference.lufs-4,'Track LPF lost on insert rebuild');
  await edit('route',{trackId:targetTrack,filterCutoffHz:20000});
  report.push('True peak export PCM peak '+peak(limited).toFixed(2)+' dBFS, filter before/after '+reference.lufs+' / '+filtered.lufs+' LUFS.');
  await js(`(()=>{
    const connect=AudioWorkletNode.prototype.connect;
    AudioWorkletNode.prototype.connect=function(...args){
      if(this.context instanceof AudioContext && this.numberOfInputs===1){
        window.rackMeter=this.context.createAnalyser();
        connect.call(this,window.rackMeter);
      }
      return connect.apply(this,args);
    };
  })()`);
  const dsp=(args)=>edit('track_dsp',{trackId:targetTrack,...args});
  await dsp({settings:{multiband:true,lowRatio:1,midRatio:1,highRatio:1,
    lowGain:-10,midGain:-10,highGain:-10,eqMode:'mid',eqHz:440,eqDepth:-7,eqThreshold:-55}});
  const wet=await analyze();
  assert(wet.lufs<reference.lufs-5 && wet.lufs>-60,JSON.stringify({wet,reference}));
  await call(0,'playback',{action:'play',beat:4});
  await waitFor(()=>js(`(()=>{
    const m=window.rackMeter;
    if(!m)return false;
    const pcm=new Float32Array(m.fftSize);
    m.getFloatTimeDomainData(pcm);
    return pcm.some(v=>Math.abs(v)>.0005);
  })()`),3500);
  await call(0,'playback',{action:'stop'});
  await js('delete AudioWorkletNode.prototype.connect; delete window.rackMeter');
  await dsp({reset:true,settings:{grainMix:.4,grainDelay:115,freezeBeat:4.5,freezeBeats:2,freezeMix:.7}});
  const frozen=await render();
  assert(peak(frozen)>-55&&!frozen.equals(clean));
  await dsp({enabled:false});
  const restored=await analyze();
  assert(Math.abs(restored.lufs-reference.lufs)<.15);
  report.push('Rack DSP live signal, granular and spectral export, dry / wet / bypass LUFS '+[reference,wet,restored].map(v=>v.lufs).join(' / '));
  const results=[];
  for(const presetId of ['ping_pong','tape_echo','haas','phaser','flanger','reverse_hall','split_drive']){
    await edit('update_effect_chain',{trackId:targetTrack,effects:[{presetId,intensity:.67}]});
    const wav=await render();
    assert.equal(wav.length,clean.length);
    let delta=0,energy=0;
    for(let i=44;i<wav.length;i+=2){
      const x=wav.readInt16LE(i);
      energy+=x*x;
      delta+=(x-clean.readInt16LE(i))**2;
    }
    const diff=Math.sqrt(delta*2/(wav.length-44))/32768;
    assert(diff>.0003 && energy>1e8,presetId+' failed PCM check: '+diff);
    results.push(presetId+' '+diff.toFixed(5));
  }
  report.push('Stereo insert PCM RMS difference: '+results.join(', '));

  await confirm(edit('new_project',{name:'Quad — Cold Circuit'}));
  const {items}=await call(0,'catalog',{kind:'synth',query:'Quad'});
  const names=['Crunchy Electro Kick','Metallic Percussion','Industrial Reese','Acid Predator 303','French Electro Saw','VHS Nightmare Pad'];
  const tracks=(await project()).tracks;
  const steps=[{song_settings:{bpm:128,masterVolume:.78}}];
  for(let i=0;i<names.length;i++){
    const name=names[i],preset=items.find(p=>p.name===name)?.preset;
    assert(Number.isInteger(preset),name);
    const trackId=tracks[i]?.id??('$'+steps.length+'.trackId');
    if(!tracks[i])steps.push({new_track:{type:'melody',name}});
    steps.push({track:{trackId,name,volume:[.92,.56,.63,.52,.33,.32][i]}});
    const notes=[];
    for(let bar=0;bar<8;bar++){
      const n=(start,midi,lengthSteps,velocity)=>notes.push({startStep:bar*16+start,midi,lengthSteps,velocity});
      const root=[38,38,34,36,38,41,34,33][bar];
      if(i===0){
        for(const s of [0,4,8,12])if(bar!==7||s<12)n(s,50,1.8,s===0?1:.86);
        if(bar===3)n(14,50,1.2,.72);
      }else if(i===1){
        for(const s of [2,6,10,14])n(s,79,.64,s===6?.54:.38);
        for(const s of [4,12])n(s,54,1.6,.88);
        if(bar%2)n(15,77,.55,.3);
      }else if(i===2){
        for(const s of [2,5,7,10,13])n(s,root+(s===7?12:0),s===13?2.45:1.55,s===7?.64:.84);
      }else if(i===3 && bar>=2){
        const motif=bar%2?[0,12,7,0,12]:[12,7,12,15,12];
        [1,3,6,9,12].forEach((s,j)=>n(s,root+12+motif[j]+(bar===2&&j===3?1:0),j===0?2.2:1.3,.72));
      }else if(i===4 && bar>=4){
        for(const s of [0,6,11])for(const offset of [12,19,24])n(s,root+offset,1.55,s===0?.73:.51);
      }else if(i===5){
        for(const offset of [12,19])n(0,root+offset,14,.62);
      }
    }
    steps.push({create_instrument:{trackId,name,bars:8,notes,patch:{preset}}});
    const settings=[
      {transient:2.5,body:-.8},{gate:'expander',gateDb:-48,gateRatio:1.6,roomMix:.14,roomDecay:.72,shiftMix:.12,shiftHz:19},
      {multiband:true,lowThreshold:-14,lowRatio:2,parallel:.42,width:70,shapeMix:.56},
      {eqMode:'mid',eqThreshold:-34,eqHz:1650,eqDepth:-4},
      {grainMix:.18,grainDelay:234,grainPitch:7,grainSpread:12,grainReverse:true},
      {freezeMix:.63,freezeBeat:26,freezeBeats:4,width:115,shapeMix:.32}
    ][i];
    steps.push({track_dsp:{trackId,settings}});
    if(i===3)steps.push({create_effect_chain:{trackId,effects:[{presetId:'ping_pong',intensity:.24}]}});
  }
  await edit('batch',{steps});
  const save=async(ext,op)=>{
    const file=path.join(work,'Cold-Circuit.'+ext);
    dialog.showSaveDialog=async()=>({canceled:false,filePath:file});
    await confirm(op());
    return fs.readFileSync(file);
  };
  const doc=JSON.parse((await save('bcut',()=>edit('save_project_as',{}))).toString());
  assert.equal(doc.assets.length,0);
  assert.equal(doc.tracks.filter(t=>t.clips[0]?.midiData?.patch?.quad).length,6);
  assert.equal(doc.tracks.filter(t=>t.dsp?.enabled).length,6);
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[path.join(work,'Cold-Circuit.bcut')]});
  await confirm(edit('open_project',{}));
  const pad=await call(0,'inspect',{trackId:doc.tracks[5].id});
  assert.equal(pad.effectiveDSP.freezeBeat,26);
  assert(pad.dsp.enabled);
  const wav=await save('wav',()=>call(0,'export_audio',{format:'wav',normalize:'peak',master:true}));
  const rate=wav.readUInt32LE(24);
  for(let bar=0;bar<8;bar++){
    let power=0;
    for(let i=0;i<rate;i++)power+=wav.readInt16LE(44+4*(Math.floor(bar*rate*1.875)+i))**2;
    assert(Math.sqrt(power/rate)>100,'Silent demo bar '+bar);
  }
  await js(`[...document.querySelectorAll('[data-workspace-panel="tools"] button')].find(b=>b.textContent.trim()==='Микшер и EQ').click()`);
  await waitFor(()=>js(`!![...document.querySelectorAll('summary')].find(s=>s.textContent.includes('DSP'))`));
  await js(`[...document.querySelectorAll('summary')].find(s=>s.textContent.includes('DSP')).click()`);
  await waitFor(()=>js(`!!document.querySelector('select[aria-label="DSP"]')`));
  await js(`(()=>{
    const picker=document.querySelector('select[aria-label="DSP"]');
    picker.value='Space / Shift';
    picker.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await waitFor(()=>js(`!!document.querySelector('details[open] label[title="shiftHz"] input') && !!document.querySelector('canvas[aria-label="Spectrum · Hz"]')`));
  await js(`(()=>{
    const slider=document.querySelector('details[open] label[title="shiftHz"] input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(slider,'31');
    slider.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  let found=false;
  for(const t of doc.tracks){
    const checked=await call(0,'inspect',{trackId:t.id});
    if(checked.effectiveDSP.shiftHz===31){found=true;break;}
  }
  assert(found,'Mixer DSP slider did not reach MCP');
  report.push('Mixer DSP editor, spectrum canvas and slider to MCP round trip OK.');
  report.push('Cold Circuit: 8 bars at 128 BPM, 6 editable Quad clips, no external assets, all bars have audio.');
};
