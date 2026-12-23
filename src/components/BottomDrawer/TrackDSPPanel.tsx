import { useEffect, useRef, useState } from 'react';
import { rackGroups, rackValues, type TrackDSP } from '@shared/trackDSP';
import type { Track } from '@shared/types/project';
import { getScheduler } from '../../services/audioRuntime';
import { useLanguage } from '../../i18n';
import { useProjectStore } from '@store/useProjectStore';
import { LabeledSlider } from '../common/LabeledSlider';

const select='min-w-0 rounded-md border border-line bg-panel2 px-2 py-1 text-[11px] text-ink';
function Spectrum({id,compare}:{id:string;compare:string}){
  const canvas=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    const ctx=canvas.current?.getContext('2d');
    const scheduler=getScheduler(),taps=scheduler.tapSpectra(id);
    const other=compare?scheduler.tapSpectra(compare):undefined;
    if(!ctx||!taps){other?.dispose();taps?.dispose();return;}
    const nodes=other?[taps.before,taps.after,other.after]:[taps.before,taps.after];
    const bins=nodes.map(n=>new Float32Array(n.frequencyBinCount));
    const maxHz=Math.min(20000,nodes[0].context.sampleRate/2);
    const edges=Array.from({length:97},(_,i)=>Math.max(1,Math.round(30*(maxHz/30)**(i/96)*nodes[0].fftSize/nodes[0].context.sampleRate)));
    const paint=()=>{
      ctx.clearRect(0,0,576,98);
      nodes.forEach((n,j)=>n.getFloatFrequencyData(bins[j]));
      for(let i=0;i<96;i++){
        const levels=bins.map(data=>{
          let peak=-100;
          for(let k=edges[i];k<Math.max(edges[i]+1,edges[i+1])&&k<data.length;k++)peak=Math.max(peak,data[k]);
          return peak;
        });
        if(other&&Math.min(levels[1],levels[2])>-50&&Math.abs(levels[1]-levels[2])<9){
          ctx.fillStyle='rgba(255,157,72,.25)';ctx.fillRect(i*6,0,6,80);
        }
        levels.forEach((db,j)=>{
          ctx.fillStyle=['#9896ad','#57dbbd','#ffae61'][j];
          const h=Math.max(0,Math.min(80,db+80));
          ctx.fillRect(i*6+2*j,80-h,2,h);
        });
      }
      ctx.fillStyle='#b8b8cd';ctx.font='11px sans-serif';
      for(const f of [30,100,300,1000,3000,10000])ctx.fillText(f>=1000?f/1000+'k':String(f),Math.log(f/30)/Math.log(maxHz/30)*576,94);
    };
    paint();const timer=window.setInterval(paint,80);
    return ()=>{clearInterval(timer);taps.dispose();other?.dispose();};
  },[id,compare]);
  return <canvas className="w-full rounded-md bg-bg" ref={canvas} width="576" height="98" aria-label="Spectrum · Hz"/>;
}

export function TrackDSPPanel({track,tracks}:{track:Track;tracks:Track[]}){
  const [page,show]=useState('Multiband');
  const [compare,choose]=useState('');
  const [open,toggle]=useState(false);
  const update=useProjectStore(s=>s.updateTrack);
  const lang=useLanguage();
  const tr=(ru:string,en:string,es:string)=>lang==='ru'?ru:lang==='es'?es:en;
  const values=rackValues(track.dsp);
  const set=(change:TrackDSP)=>update(track.id,{dsp:{...track.dsp,enabled:true,...change}});
  return <details data-track-dsp={track.id} className="shrink-0 rounded-lg border border-line bg-panel p-2 text-xs" onToggle={e=>toggle(e.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">DSP · {tr('Динамика и спектр','Dynamics and spectrum','Dinámica y espectro')}</summary>
    {open&&<div className="mt-2 grid gap-2">
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1"><input className="accent-accent" type="checkbox" checked={track.dsp?.enabled===true} onChange={e=>set({enabled:e.target.checked})}/> DSP</label>
        <select className={select+' flex-1'} aria-label="DSP" value={page} onChange={e=>show(e.target.value)}>
          {Object.keys(rackGroups).map(k=><option key={k}>{k}</option>)}
        </select>
        <button className="text-mute" onClick={()=>update(track.id,{dsp:{enabled:false}})}>{tr('Сбросить DSP','Reset DSP','Restablecer DSP')}</button>
      </div>
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3">
        {Object.entries(rackGroups[page]).map(([key,f])=>{
          const v=values[key];
          if(typeof v==='number')return <LabeledSlider key={key} label={f.label} tip={key} min={f.minimum!} max={f.maximum!} value={v} step={f.step!} onChange={n=>set({[key]:n})}/>;
          if(typeof v==='boolean')return <label key={key} className="flex items-center gap-1"><input className="accent-accent" type="checkbox" checked={v} onChange={e=>set({[key]:e.target.checked})}/>{f.label}</label>;
          if(typeof v==='string')return <label key={key} className="grid gap-1 text-mute">{f.label}
            <select className={select} value={v} onChange={e=>set({[key]:e.target.value})}>{f.enum!.map(k=><option key={k}>{k}</option>)}</select></label>;
          return <div key={key} className="col-span-full flex h-16 gap-1">
            {v.map((y,i)=><input key={i} aria-label={'Volume '+(i+1)} className="min-w-0 flex-1 accent-accent" style={{writingMode:'vertical-lr',direction:'rtl'}}
              type="range" min={0} max={1} step={.01} value={y} onPointerDown={e=>useProjectStore.getState().beginEditGesture(e.pointerId)}
              onChange={e=>set({shape:v.map((n,j)=>i===j?Number(e.target.value):n)})}/>)}
          </div>;
        })}
      </div>
      <div className="flex items-center gap-2">
        <span className="text-mute">{tr('Вход','Input','Entrada')}</span>
        <span style={{color:'#57dbbd'}}>{tr('Выход','Output','Salida')}</span>
        <select className={select+' flex-1'} value={compare} onChange={e=>choose(e.target.value)} aria-label={tr('Сравнить','Compare','Comparar')}>
          <option value="">{tr('Сравнить с дорожкой…','Compare with track…','Comparar con pista…')}</option>
          {tracks.filter(t=>t.id!==track.id).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>
      <Spectrum id={track.id} compare={compare}/>
      {compare&&<span className="text-mute">{tr('Оранжевый фон — близкие уровни в одной полосе.','Orange shading indicates similar levels in the same band.','El fondo naranja indica niveles similares en la misma banda.')}</span>}
    </div>}
  </details>;
}
