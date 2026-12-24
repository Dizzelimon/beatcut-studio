import {useState} from 'react';
import {useLanguage} from '../../i18n';
import {useProjectStore} from '@store/useProjectStore';
import {useTransportStore} from '@store/useTransportStore';
import {createId} from '@shared/defaults';
import type {Track,TrackBusGroup,TrackEffect,AutomationPoint,AutomationParam} from '@shared/types/project';
import {busNames,busPath,busSettings,changeBus,cutoffHz,limits,params,ranges,sourceIds,type Bus,type Mixer} from '@shared/mixer';
import {applyChain,saveChain} from '@shared/chainPreset';
import {EFFECT_PRESETS} from '@audio/dsp/EffectPresets';
import {soloStem} from '@audio/stems';
import {measureBufferLufs} from '@audio/dsp/LufsMeter';
import {renderProjectToBuffer} from '@audio/WavExporter';
import {LabeledSlider} from '../common/LabeledSlider';
import {AutomationOverlay} from '../Timeline/AutomationOverlay';

const field='rounded border border-line bg-bg px-1 py-1 text-ink min-w-0';
const btn='rounded bg-panel2 px-2 py-1 hover:bg-line disabled:opacity-40';
const row='flex flex-wrap gap-2 items-center';
function useLabels(){
  const lang=useLanguage();
  return (ru:string,en:string,es:string)=>lang==='ru'?ru:lang==='es'?es:en;
}

function SignalGraph({track,mixer}:{track:Track,mixer?:Mixer}){
  const r=track.routing,groups=busPath(mixer,r?.busGroup??'master');
  const end=320+(groups.length-1)*86;
  const box=(x:number,y:number,title:string,color='#79daca')=><g key={x+'-'+y}>
    <rect x={x-35} y={y-11} width="70" height="22" rx="5" stroke={color} fill="#111722"/>
    <text x={x} y={y+4} fill={color} textAnchor="middle">{title.slice(0,10)}</text></g>;
  const mix=r?.parallelMix??0;
  return <svg className="w-full rounded bg-bg text-[11px]" viewBox={'0 0 '+(end+43)+' 142'}>
    <path d={'M40 43 H114 V21 H210 V43 H'+end+' M114 43 V65 H210 V43'} stroke="#79daca" fill="none"/>
    {(['reverb','delay'] as const).map((id,i)=>{
      const pre=r?.[id==='delay'?'delayPre':'reverbPre'],x=pre?40:235,y=98+i*28;
      const level=r?.[id==='delay'?'delaySend':'reverbSend']??0;
      const color=level?'#f7b478':'#8592a5';
      return <g key={id}><path d={'M'+x+' 54 V'+y+' H'+end+' V54'} stroke={color} strokeDasharray="4 3" fill="none"/>
        {box(276,y,id+' '+(pre?'pre':'post'),color)}
        <text x={132} y={y-4} fill={color}>{Math.round(level*100)}%</text></g>;
    })}
    {box(40,43,track.name)}{box(161,21,'A '+Math.round((1-mix)*100)+'%')}
    {box(161,65,'B '+Math.round(mix*100)+'%')}{box(235,43,'Pan')}
    {groups.map((id,i)=>box(320+i*86,43,id,busSettings(mixer,id).mute?'#fa7681':'#ac9bff'))}
    <text x="60" y="28" fill="#aaaec0">Fader</text>
  </svg>;
}

function Curves({track}:{track:Track}){
  const t=useLabels();
  const [param,choose]=useState<AutomationParam>('volume');
  const lane=track.automation?.find(l=>l.param===param),points=lane?.points??[],links=lane?.links??[];
  const enabled=lane?.enabled??true;
  const set=useProjectStore(s=>s.setTrackAutomation);
  const write=(next=points,on=enabled,targets=links)=>set(track.id,param,next,on,targets);
  const hz=param==='filterCutoff';
  const [min,max]=hz?[120,20000]:limits[param];
  const end=points.at(-1)?.beat??-1;
  const labels={volume:t('Громкость','Volume','Volumen'),pan:t('Панорама','Pan','Panorama'),filterCutoff:'LPF Hz',
    reverbSend:'Reverb',delaySend:'Delay',parallelMix:'A/B'};
  const names={linear:t('Линия','Linear','Lineal'),smooth:'S',exponential:t('Экспонента','Exponential','Exponencial'),bezier:'Bézier'};
  const [width,resize]=useState(0);
  const [watch]=useState(()=>{let observer:ResizeObserver|undefined;return (el:HTMLDivElement|null)=>{
    observer?.disconnect();
    if(el){observer=new ResizeObserver(([e])=>resize(e.contentRect.width));observer.observe(el);}
  };});
  return <section className="space-y-2 border-t border-line pt-2">
    <div className={row}>
      <strong>{t('Автоматизация','Automation','Automatización')}</strong>
      <select className={field} value={param} onChange={e=>choose(e.target.value as AutomationParam)}>
        {params.map(p=><option key={p} value={p}>{labels[p]}</option>)}
      </select>
      <label><input type="checkbox" checked={enabled} onChange={()=>write(points,!enabled)}/> {t('Вкл','On','Activar')}</label>
      <button className={btn} onClick={()=>write([...points,{beat:end+1,value:points.at(-1)?.value??(hz?20000:param==='volume'?1:0)}],true)}>
        + {t('Точка','Point','Punto')}</button>
    </div>
    <div className="relative h-20 overflow-hidden rounded" ref={watch}>
      {width>0&&<AutomationOverlay track={track} param={param} height={80} totalWidth={width} zoom={width/Math.max(8,Math.ceil(end+1))}/>}
    </div>
    <div className={row}>{t('Связать с','Link to','Vincular a')}
      {params.filter(p=>p!==param).map(p=><label key={p}><input type="checkbox" checked={links.includes(p)}
        onChange={e=>write(points,enabled,e.target.checked?[...links,p]:links.filter(x=>x!==p))}/> {labels[p]}</label>)}
    </div>
    <div className="max-h-44 space-y-1 overflow-y-auto">{points.map((p,i)=>{
      const patch=(v:Partial<AutomationPoint>)=>write(points.map((x,j)=>j===i?{...x,...v}:x));
      return <div key={param+'-'+i} className={row}>
        {t('Доля','Beat','Pulso')} <input className={field+' w-20'} type="number" step=".125" min="0"
          key={'b'+p.beat} defaultValue={p.beat} onBlur={e=>{
            const beat=e.target.valueAsNumber;
            if(beat>=0&&!points.some(q=>q.beat===beat))patch({beat});else e.target.value=String(p.beat);
          }}/>
        <input aria-label={labels[param]} className={field+' w-20'} type="number" min={min} max={max} step={hz?1:.01}
          key={'v'+p.value} defaultValue={hz?Math.round(cutoffHz(p.value)):Number(p.value.toFixed(4))}
          onBlur={e=>{const value=e.target.valueAsNumber;
            if(value>=min&&value<=max&&e.target.value!==e.target.defaultValue)patch({value});else e.target.value=e.target.defaultValue;}}/>
        {i<points.length-1&&<select className={field} value={p.curve??'linear'} onChange={e=>patch({curve:e.target.value as AutomationPoint['curve']})}>
          {Object.entries(names).map(([v,n])=><option value={v} key={v}>{n}</option>)}</select>}
        {i<points.length-1&&p.curve==='bezier'&&(['c1','c2'] as const).map(k=><label key={k}>{k}
          <input type="range" className="w-16" min={0} step={.01} max={1} value={p[k]??(k==='c1'?.25:.75)} onChange={e=>patch({[k]:+e.target.value})}/></label>)}
        <button className={btn} onClick={()=>write(points.filter(q=>q!==p))}>×</button>
      </div>;
    })}</div>
  </section>;
}

export function MixerRouting({track}:{track:Track}){
  const t=useLabels();
  const project=useProjectStore(s=>s.project);
  const {setMixer,updateTrackRouting,updateTrack,addTrackEffect}=useProjectStore.getState();
  const m=project.mixer,r=track.routing,group=r?.busGroup??'master';
  const [bus,select]=useState<TrackBusGroup>(group);
  const b=busSettings(m,bus);
  const change=(patch:Bus)=>setMixer(changeBus(m,bus,patch));
  const route=(patch:Partial<NonNullable<Track['routing']>>)=>updateTrackRouting(track.id,patch);
  const [message,report]=useState('');
  const [busy,lock]=useState(false);
  async function action(kind:'save'|'load'|'measure'){
    lock(true);report('');
    try{
      if(kind==='save'){
        if(await window.bcut.studio.saveChain(saveChain(track)))report(t('Сохранено','Saved','Guardado'));
      }else if(kind==='load'){
        const preset=await window.bcut.studio.loadChain();
        if(preset&&project===useProjectStore.getState().project){
          updateTrack(track.id,applyChain(track,preset,EFFECT_PRESETS,()=>createId('fx')));
          report(preset.name);
        }
      }else{
        const startBeat=useTransportStore.getState().positionBeat;
        const buffer=await renderProjectToBuffer(soloStem(project,[track.id]),{
          normalize:'off',tailSeconds:0,master:false,range:{startBeat,endBeat:startBeat+8}
        });
        const {integratedLufs,truePeakDb}=measureBufferLufs(buffer);
        report('Solo → Master · '+startBeat.toFixed(2)+'–'+(startBeat+8).toFixed(2)+' · '+integratedLufs.toFixed(1)+' LUFS · '+truePeakDb.toFixed(1)+' dBTP');
      }
    }catch(e){report(String(e));}finally{lock(false);}
  }
  const sources=r?.sidechainSources??[];
  const save=(effects:TrackEffect[])=>updateTrack(track.id,{effects});
  const names={level:t('Уровень','Level','Nivel'),width:'M/S %',threshold:'Threshold dB',ratio:'Ratio',attack:'Attack ms',release:'Release ms',makeup:'Gain dB'};
  return <details data-mixer-routing className="shrink-0 rounded-lg border border-line bg-panel p-2 text-xs text-ink">
    <summary className="cursor-pointer font-bold">{t('Маршрутизация, шины и автоматизация','Routing, buses & automation','Rutas, buses y automatización')}</summary>
    <div className="mt-2 space-y-3">
      <SignalGraph track={track} mixer={m}/>
      <div className={row}>{track.name} →
        <select className={field} value={group} onChange={e=>{const busGroup=e.target.value as TrackBusGroup;route({busGroup});select(busGroup);}}>
          {busNames.map(id=><option key={id}>{id}</option>)}
        </select>
        <label><input data-master-mono type="checkbox" checked={!!m?.mono} onChange={()=>setMixer({...m,mono:!m?.mono})}/> Master Mono</label>
        <button className={btn} disabled={busy} onClick={()=>action('measure')}>LUFS · {t('8 долей от курсора','8 beats from cursor','8 pulsos desde el cursor')}</button>
      </div>
      {message&&<output className="block text-track-jam">{message}</output>}
      <div className={row}><strong>{t('Шина','Bus','Bus')}</strong>
        <select className={field} value={bus} onChange={e=>select(e.target.value as TrackBusGroup)}>
          {busNames.map(id=><option key={id}>{id}</option>)}
        </select>
        {bus!=='master'&&<>→ <select className={field} value={b.parent} onChange={e=>change({parent:e.target.value as TrackBusGroup})}>
          {busNames.filter(id=>!busPath(m,id).includes(bus)).map(id=><option key={id}>{id}</option>)}
        </select></>}
        <label><input type="checkbox" checked={b.mute} onChange={()=>change({mute:!b.mute})}/> Mute</label>
        <label><input type="checkbox" checked={b.compress} onChange={()=>change({compress:!b.compress})}/> {t('Компрессор','Compressor','Compresor')}</label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {(Object.keys(ranges) as (keyof typeof ranges)[]).filter(k=>b.compress||k==='level'||k==='width').map(k=>
          <LabeledSlider key={k} label={names[k]} tip={names[k]} min={ranges[k][0]} max={ranges[k][1]} step={k==='level'?.01:k==='ratio'?.1:1}
            value={b[k]} onChange={v=>change({[k]:v})}/>)}
        {(['reverb','delay'] as const).map(id=>{
          const pre=id==='delay'?'delayPre':'reverbPre',ret=id==='delay'?'delayReturn':'reverbReturn';
          return <div key={id} className="space-y-2">
            <label>{id} <select className={field} value={r?.[pre]?'pre':'post'} onChange={e=>route({[pre]:e.target.value==='pre'})}>
              <option value="pre">Pre-fader</option><option value="post">Post-fader</option></select></label>
            <LabeledSlider label={id+' Return'} tip={ret} min={0} max={1.5} step={.01} value={m?.[ret]??(id==='delay'?.55:.65)} onChange={v=>setMixer({...m,[ret]:v})}/>
          </div>;
        })}
      </div>
      <div className={row}>Sidechain ({sourceIds(r).length})
        {project.tracks.filter(o=>o!==track).map(o=>{
          const primary=r?.sidechainSourceTrackId===o.id;
          return <label key={o.id}><input type="checkbox" checked={primary||sources.includes(o.id)}
            disabled={!sources.includes(o.id)&&!primary&&sources.length>=8}
            onChange={e=>route({sidechainSources:e.target.checked?[...sources,o.id]:sources.filter(id=>id!==o.id),
              ...(primary?{sidechainSourceTrackId:null}:{}),sidechainAmount:r?.sidechainAmount||.65})}/> {o.name}</label>;
        })}
      </div>
      <div className={row}>
        <select className={field} value="" disabled={track.effects.length>=32} onChange={e=>{
          const fx=EFFECT_PRESETS.find(f=>f.id===e.target.value);
          if(fx)addTrackEffect(track.id,fx.id,fx.defaultIntensity);
        }}><option disabled value="">+ Insert FX</option>{EFFECT_PRESETS.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select>
        <button className={btn} disabled={busy||!track.effects.length} onClick={()=>action('save')}>{t('Сохранить','Save','Guardar')} .bcchain</button>
        <button className={btn} disabled={busy} onClick={()=>action('load')}>{t('Загрузить','Load','Cargar')} .bcchain</button>
      </div>
      {track.effects.map((fx,i)=>{
        const patch=(p:Partial<TrackEffect>)=>save(track.effects.map(f=>f===fx?{...f,...p}:f));
        const move=(j:number)=>{const a=[...track.effects];[a[i],a[j]]=[a[j],a[i]];save(a);};
        return <div key={fx.id} className={row}>
          <label><input type="checkbox" checked={fx.enabled} onChange={()=>patch({enabled:!fx.enabled})}/> {fx.presetId}</label>
          <select className={field} value={fx.branch??'A'} onChange={e=>patch({branch:e.target.value as 'A'|'B'})}><option>A</option><option>B</option></select>
          <input type="range" min={0} max={1} step={.01} value={fx.intensity} onChange={e=>patch({intensity:+e.target.value})}/>
          <button className={btn} disabled={!i} onClick={()=>move(i-1)}>↑</button>
          <button className={btn} disabled={i===track.effects.length-1} onClick={()=>move(i+1)}>↓</button>
          <button className={btn} onClick={()=>save(track.effects.filter(f=>f!==fx))}>×</button>
        </div>;
      })}
      <LabeledSlider label="FX A ↔ B" tip="0 = A · 1 = B" min={0} max={1} step={.01} value={r?.parallelMix??0} onChange={parallelMix=>route({parallelMix})}/>
      <Curves track={track}/>
    </div>
  </details>;
}
