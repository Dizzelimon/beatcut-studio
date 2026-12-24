import {useEffect,useRef,useState} from 'react';
import {AudioEngine} from '@audio/AudioEngine';
import type {Report} from '@audio/dsp/Reference';
import {useProjectStore} from '@store/useProjectStore';
import {useTransportStore} from '@store/useTransportStore';
import {transportPause} from '../../services/audioRuntime';
import {references,exclusive,clearReference,loadReference,pair} from '../../playground/reference';
import {drawReport} from '../../playground/referencePlot';
import {room} from '../../playground/session';
import {useLanguage} from '../../i18n';

type Result=Awaited<ReturnType<typeof pair>>;
const control='min-w-0 rounded-md border border-line bg-panel2 px-2 py-1.5 text-xs text-ink disabled:opacity-40';
const row='flex flex-wrap items-center gap-2';
function labels(lang:string){
  return (ru:string,en:string,es:string)=>lang==='ru'?ru:lang==='es'?es:en;
}

function Plot({data}:{data:Report}){
  const ref=useRef<HTMLCanvasElement>(null);
  useEffect(()=>drawReport(ref.current!,data),[data]);
  return <canvas className="w-full rounded-lg border border-line" ref={ref}/>;
}

function Audition({result}:{result:Result}){
  const [side,set]=useState(-1);
  const player=useRef<{sources:AudioBufferSourceNode[];gains:GainNode[]}>();
  const stop=()=>{
    if(player.current){
      for(const src of player.current.sources){src.onended=null;src.stop();src.disconnect();}
      for(const g of player.current.gains)g.disconnect();
      player.current=undefined;
    }
    set(-1);
  };
  useEffect(()=>{
    const off=useTransportStore.subscribe(s=>{if(s.status==='playing')stop();});
    return ()=>{off();stop();};
  },[result]);
  function listen(i:number){
    const engine=AudioEngine.instance,ctx=engine.context;
    if(!player.current){
      if(useTransportStore.getState().status==='playing')transportPause();
      engine.stopPreview();
      void engine.resume().catch(stop);
      const sources=[result.audioA,result.audioB].map(buffer=>{const s=ctx.createBufferSource();s.buffer=buffer;return s;});
      const gains=sources.map(s=>{const g=ctx.createGain();g.gain.value=0;s.connect(g).connect(ctx.destination);return g;});
      player.current={sources,gains};
      const now=ctx.currentTime+.03;
      sources[0].onended=stop;
      sources.forEach(s=>s.start(now));
    }
    player.current.gains.forEach((g,k)=>g.gain.setTargetAtTime(i===k?10**((k?result.diff.gainB:result.diff.gainA)/20):0,ctx.currentTime,.008));
    set(i);
  }
  return <div className={row}>
    {['A','B'].map((s,i)=><button key={s} data-audition={s} onClick={()=>listen(i)} className={control+(side===i?' ring-1 ring-track-jam':'')}>▶ {s}</button>)}
    <button className={control} onClick={stop}>■</button>
    <span>{result.diff.targetLufs} LUFS · A {result.diff.gainA} dB · B {result.diff.gainB} dB</span>
  </div>;
}

function Metrics({a,b,diff}:{a:Report;b?:Report;diff?:Result['diff']}){
  const t=labels(useLanguage());
  const fmt=(n:string|number|null|undefined)=>n??'—';
  const lines=[
    ['BPM',a.bpm,b?.bpm],
    [t('Тональность','Key','Tonalidad'),a.key,b?.key],
    [t('Уверенность','Confidence','Confianza'),a.keyConfidence,b?.keyConfidence],
    ['LUFS I',a.integratedLufs,b?.integratedLufs,diff?.lufsDelta],
    ['LUFS S · max',a.shortTerm.length?Math.max(...a.shortTerm.map(s=>s.lufs)):null,b?.shortTerm.length?Math.max(...b.shortTerm.map(s=>s.lufs)):null],
    ['True Peak · dBTP',a.truePeakDb,b?.truePeakDb],
    ['Crest · dB',a.crestDb,b?.crestDb,diff?.crestDelta],
    [t('Динамика','Range','Rango')+' · dB',a.rangeDb,b?.rangeDb,diff?.rangeDelta],
    ['Side %',a.widthPct,b?.widthPct,diff?.widthDeltaPctPoints],
    ['ρ',a.correlation,b?.correlation,diff?.correlationDelta],
    [t('Бас','Bass','Bajo')+' Hz',a.bassHz,b?.bassHz],
    [t('Бочка','Kick','Bombo')+' Hz',a.kickHz,b?.kickHz],
    [t('Атаки/с','Onsets/s','Ataques/s'),a.eventsPerSecond,b?.eventsPerSecond],
    [t('Повторы','Repetition','Repetición'),a.repeatFraction,b?.repeatFraction]
  ];
  return <div className="space-y-3">
    <table className="w-full text-right tabular-nums"><thead><tr><th/><th>A</th>{b&&<><th>B</th><th>B − A</th></>}</tr></thead>
      <tbody>{lines.map(([key,x,y,z])=><tr key={key} className="border-t border-line"><td className="py-1 text-left text-mute">{key}</td>
        <td className="text-track-jam">{fmt(x)}</td>{b&&<><td className="text-sky-300">{fmt(y)}</td><td>{fmt(z)}</td></>}</tr>)}</tbody></table>
    <table className="w-full text-right tabular-nums"><thead><tr><th className="text-left">Hz</th><th>A dB / % / ρ</th>{b&&<><th>B dB / % / ρ</th><th>Δ dB*</th></>}</tr></thead>
      <tbody>{a.bands.map((v,i)=><tr className="border-t border-line" key={v.hz}>
        <td className="py-1 text-left">{v.hz}</td>{(b?[v,b.bands[i]]:[v]).map((x,k)=><td key={k}>{x.db} / {fmt(x.widthPct)} / {fmt(x.correlation)}</td>)}
        {diff&&<td className="text-amber-300">{fmt(diff.bands[i].matchedDb)}</td>}</tr>)}</tbody></table>
    {diff&&<p>* {t('После выравнивания LUFS','After LUFS matching','Tras igualar LUFS')}</p>}
  </div>;
}
export function ReferenceStudio(){
  const t=labels(useLanguage()),p=useProjectStore(s=>s.project);
  const {source,busy,share}=references();
  const takes=room(s=>s.takes);
  const [beat,start]=useState(0),[offset,seek]=useState(0),[seconds,length]=useState(10);
  const [track,solo]=useState(''),[take,draft]=useState(''),[dry,bypass]=useState(false);
  const [result,display]=useState<Result>(),[error,report]=useState('');
  const picker=useRef<HTMLInputElement>(null);
  useEffect(()=>{display(undefined);report('');},[p,source,beat,offset,seconds,track,take,dry,takes]);
  useEffect(()=>{seek(0);if(source)length(Math.min(30,Math.floor(source.audio.duration*100)/100));},[source]);
  const tracks=take?takes.find(x=>x.id===take)?.project.tracks??[]:p.tracks;
  const run=async(file?:File)=>{
    report('');display(undefined);
    try{
      if(file){
        if(file.size>64*1024*1024)throw Error('64 MiB max');
        await exclusive(async signal=>loadReference(file.name,'Local',new Uint8Array(await file.arrayBuffer()),signal));
      }else{
        display(await exclusive(signal=>pair(p,{beat,referenceStart:offset,seconds,trackId:track||undefined,takeId:take||undefined},signal,dry?undefined:source)));
      }
    }catch(e){report(String(e));}
  };
  const a=result?.a??source?.report,b=result?.b;
  return <div data-reference-studio className="h-full space-y-3 overflow-y-auto pr-2 text-xs text-ink">
    <div className={row}>
      <input ref={picker} type="file" hidden accept="audio/*,.wav,.mp3,.flac,.ogg" onChange={e=>{
        const file=e.target.files?.[0];e.target.value='';if(file)void run(file);
      }}/>
      <button className={control} disabled={busy} onClick={()=>picker.current?.click()}>{t('Открыть референс','Open reference','Abrir referencia')}</button>
      {source?<><strong className="max-w-72 truncate">{source.name}</strong> {source.report.duration} s · {source.owner}
        <label><input disabled={busy} type="checkbox" checked={share} onChange={()=>references.setState({share:!share})}/> {t('Анализ для всех MCP-клиентов','Share analysis with all MCP clients','Compartir análisis con todos los clientes MCP')}</label>
        <button className={control} disabled={busy} onClick={clearReference}>×</button></>:<span>WAV · MP3 · FLAC · OGG · ≤ 300 s · 64 MiB</span>}
      {busy&&<span>{t('Анализ…','Analyzing…','Analizando…')}</span>}
    </div>
    <fieldset disabled={busy} className={row}>
      <select className={control} value={dry?'dry':'ref'} onChange={e=>bypass(e.target.value==='dry')}>
        <option value="ref">A · Reference</option><option value="dry">A · Dry</option>
      </select>
      {!dry&&<label> A · s <input type="number" className={control+' w-20'} step=".1" value={offset} min={0} max={300} onChange={e=>seek(Math.max(0,+e.target.value))}/></label>}
      <select className={control} value={take} onChange={e=>{draft(e.target.value);solo('');}}>
        <option value="">B · {t('Проект','Project','Proyecto')}</option>
        {takes.map(x=><option key={x.id} value={x.id}>B · {x.name}</option>)}
      </select>
      <select className={control} value={track} onChange={e=>solo(e.target.value)}><option value="">Master</option>
        {tracks.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>
      <label>♩ <input type="number" className={control+' w-20'} value={beat} min={0} onChange={e=>start(Math.max(0,+e.target.value))}/></label>
      <button className={control} onClick={()=>start(useTransportStore.getState().positionBeat)}>{t('От курсора','From cursor','Desde el cursor')}</button>
      <label>{t('Длина','Length','Duración')} · s <input type="number" className={control+' w-20'} value={seconds} min={.4} step=".1" max={300} onChange={e=>length(+e.target.value)}/></label>
      <button data-compare className={control+' text-track-jam'} disabled={!dry&&!source} onClick={()=>run()}>{t('Сравнить','Compare','Comparar')}</button>
    </fieldset>
    {error&&<p role="alert" className="text-red-300">{error}</p>}
    {result&&<Audition result={result}/>}
    {a&&<div className="grid gap-4 xl:grid-cols-[minmax(410px,1fr)_1.45fr]">
      <Metrics a={a} b={b} diff={result?.diff}/>
      <div className="min-w-0 space-y-3">
        {[a,b].map((r,i)=>r&&<section key={i} className="space-y-2">
          <strong>{i?'B':'A'} · {r.duration} s</strong>
          <Plot data={r}/>
          <div className={row}>{t('Оценка секций','Estimated sections','Secciones estimadas')}
            {r.sections.map(s=><span key={s.start} className="rounded bg-panel2 p-1">{s.start}–{s.end} s {s.drop?'↓ Drop?':''}</span>)}</div>
          <div className="flex gap-2 overflow-x-auto">{r.shortTerm.map(x=><span key={x.time} className="shrink-0 text-mute">{x.time}s · {x.lufs} LUFS</span>)}</div>
        </section>)}
      </div>
    </div>}
  </div>;
}
