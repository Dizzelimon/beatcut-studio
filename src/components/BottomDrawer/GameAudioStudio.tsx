import {useEffect,useState} from 'react';
import {useProjectStore} from '@store/useProjectStore';
import {useTransportStore} from '@store/useTransportStore';
import {gamePlayback,stopGame} from '@audio/gamePlayer';
import {AudioEngine} from '@audio/AudioEngine';
import {beatAt,checkGame,defaultGame,frameAt,gainOf,gameFormats,gameLayers,gameSettings,intensityStates,
  type GameFormat,type GameSettings,type GameState} from '@shared/gameAudio';
import {cancelGame,gameUI,runGame} from '../../services/gameService';
import {useLanguage} from '../../i18n';

const row='flex flex-wrap items-center gap-2';
const field='rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-ink';
const btn='rounded-md bg-panel2 px-3 py-1.5 hover:bg-line disabled:opacity-40';
const panel='rounded-lg border border-line bg-panel p-3 space-y-3';
const db=(n:number)=>n<1e-7?'−∞':(20*Math.log10(n)).toFixed(1);
function Countdown(){
  const at=gamePlayback(s=>s.at);
  const [left,time]=useState(0);
  useEffect(()=>{
    const tick=()=>time(Math.max(0,at-AudioEngine.instance.context.currentTime));
    tick();const id=setInterval(tick,80);
    return ()=>clearInterval(id);
  },[at]);
  return <span className="font-mono text-track-jam">{left>0?'↦ '+left.toFixed(2)+' s':'●'}</span>;
}
export function GameAudioStudio(){
  const lang=useLanguage();
  const t=(ru:string,en:string,es:string)=>lang==='ru'?ru:lang==='es'?es:en;
  const p=useProjectStore(s=>s.project);
  const set=useProjectStore(s=>s.setGameAudio);
  const c=gameSettings(p),sr=c.sampleRate,n=c.endFrame-c.startFrame;
  const layers=gameLayers(p,c),loop=useTransportStore(s=>s.loop);
  const {playing,intensity}=gamePlayback();
  const {busy,analysis}=gameUI();
  const [message,report]=useState('');
  const [formats,select]=useState<GameFormat[]>(['wav','ogg','flac']);
  const [includeStems,stems]=useState(true),[transitions,bridges]=useState(true);
  useEffect(()=>()=>{if(gameUI.getState().action==='preview')cancelGame();else stopGame();},[]);
  const change=(patch:Partial<GameSettings>)=>{
    try{set(checkGame({...c,...patch},p));report('');return true;}
    catch(e){report(String(e));return false;}
  };
  const update=(i:number,patch:Partial<GameState>)=>change({states:c.states.map((s,k)=>k===i?{...s,...patch}:s)});
  const addState=()=>{
    let n=c.states.length+1;
    while(c.states.some(s=>s.name.trim().toLowerCase()==='state '+n))n++;
    change({states:[...c.states,{name:'State '+n,gains:[]}]});
  };
  const run=async(action:'analyze'|'preview'|'export',amount=0)=>{
    report('');
    try{
      const data=await runGame(p,action,{intensity:amount,formats,includeStems,transitions});
      if('saved' in data)report(t('Архив сохранён','Archive saved','Archivo guardado')+' · '+data.files);
    }catch(e){report(String(e));}
  };
  const number=(key:'startFrame'|'endFrame'|'tailSeconds'|'smoothMs'|'fadeBeats',name:string,step=1)=>
    <label className="flex flex-col gap-1 text-mute">{name}
      <input type="number" step={step} min="0" aria-label={key} className={field+' w-32'} key={key+c[key]} defaultValue={c[key]}
        onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}
        onBlur={e=>{if(e.target.valueAsNumber!==c[key]&&!change({[key]:e.target.valueAsNumber}))e.target.value=String(c[key]);}}/>
    </label>;
  const quant={now:t('Сразу','Now','Ahora'),beat:t('Доля','Beat','Pulso'),bar:t('Такт','Bar','Compás'),loop:t('Конец цикла','Loop end','Fin del bucle')};
  const summary=analysis&&[...analysis.stems.map(l=>({name:l.name,a:l.before,b:l.after})),
    ...analysis.states.map(s=>({name:'◆ '+s.name,a:undefined,b:s.seam}))];
  const beats=beatAt(n,p.bpm,sr);
  return <div data-game-studio className="h-full space-y-3 overflow-y-auto pr-2 text-xs text-ink">
    <div className={row}>
      <strong className="text-track-jam">Game Audio Studio</strong>
      <span>{p.bpm} BPM · {n} {t('сэмплов','samples','muestras')} · {(n/sr).toFixed(4)} s · {beats.toFixed(4)} ♩</span>
      {Math.abs(beats-Math.round(beats))>p.bpm/(sr*60)&&<span className="text-amber-300">{t('Неполная доля','Fractional beat','Pulso incompleto')}</span>}
      {busy&&<><span>{busy}</span><button className={btn} onClick={cancelGame}>{t('Отмена','Cancel','Cancelar')}</button></>}
      {message&&<span role="status" className="text-amber-300">{message}</span>}
    </div>
    <fieldset disabled={!!busy} className="space-y-3">
      <section className={panel}>
        <div className={row}>
          <label className="flex flex-col gap-1 text-mute">Hz
            <select className={field} value={sr} onChange={e=>{
              const sampleRate=+e.target.value as GameSettings['sampleRate'];
              change({sampleRate,startFrame:Math.round(c.startFrame*sampleRate/sr),endFrame:Math.round(c.endFrame*sampleRate/sr)});
            }}><option>44100</option><option>48000</option></select>
          </label>
          {number('startFrame','Loop Start')}{number('endFrame',t('Конец (искл.)','Loop End (excl.)','Fin (excl.)'))}
          {number('tailSeconds',t('Хвост','Tail','Cola')+' · s',.1)}
          {number('smoothMs',t('Сглаживание','Smoothing','Suavizado')+' · ms',.5)}
          <button className={btn} disabled={!loop.enabled} onClick={()=>change({startFrame:frameAt(loop.startBeat,p.bpm,sr),endFrame:frameAt(loop.endBeat,p.bpm,sr)})}>
            {t('Петля таймлайна','Use timeline loop','Bucle de la línea de tiempo')}</button>
          <button className={btn} onClick={()=>change({startFrame:0,endFrame:Math.round(defaultGame(p).endFrame*sr/48000)})}>
            {t('Весь проект','Entire project','Proyecto completo')}</button>
        </div>
        <div className={row}>
          <select className={field} aria-label="Quantize" value={c.quantize} onChange={e=>change({quantize:e.target.value as GameSettings['quantize']})}>
            {Object.entries(quant).map(([v,label])=><option key={v} value={v}>{label}</option>)}
          </select>
          {number('fadeBeats',t('Переход','Crossfade','Transición')+' · ♩',.125)}
          <button className={btn} data-check-game onClick={()=>run('analyze')}>{t('Проверить стык','Check seam','Comprobar unión')}</button>
          <button className={btn} disabled={c.states.length>=8} onClick={addState}>
            + {t('Состояние','State','Estado')}</button>
          <button className={btn} onClick={()=>change({states:intensityStates(p,c)})}>{t('Заменить на 3 уровня','Replace with 3 levels','Sustituir por 3 niveles')}</button>
        </div>
      </section>
      <section className={panel}>
        <div className={row}>
          <strong>{t('Интенсивность','Intensity','Intensidad')}</strong>
          <input className="bc-range w-52" aria-label="Intensity" disabled={c.states.length===1} type="range" min={0} max={1} step={.01}
            value={intensity} onChange={e=>run('preview',+e.target.value)}/>
          <span>{Math.round(intensity*100)}%</span>
          {c.states.map((s,i)=><button key={i} data-game-state={i} className={btn} onClick={()=>run('preview',i/Math.max(1,c.states.length-1))}>▶ {s.name}</button>)}
          <button className={btn} data-game-stop disabled={!playing} onClick={stopGame}>■</button>
          {playing&&<Countdown/>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead><tr><th>{t('Слой','Layer','Capa')}</th>
              {c.states.map((s,i)=><th className="whitespace-nowrap px-2" key={i}>
                <input className={field+' w-32'} key={s.name} maxLength={48} defaultValue={s.name} onBlur={e=>{
                  if(e.target.value!==s.name&&!update(i,{name:e.target.value.trim()}))e.target.value=s.name;
                }}/>
                <button className={btn} disabled={c.states.length===1} onClick={()=>change({states:c.states.filter((_,k)=>k!==i)})}>×</button>
              </th>)}</tr></thead>
            <tbody>{layers.map(l=><tr className="border-t border-line" key={l.id}>
              <td className="max-w-40 truncate py-2">{l.name}</td>
              {c.states.map((s,i)=><td key={i} className="whitespace-nowrap px-2">
                <input type="range" className="bc-range w-28" min="0" max="1" step=".01" value={gainOf(s,l.id)}
                  aria-label={l.name+' · '+s.name} onPointerDown={e=>useProjectStore.getState().beginEditGesture(e.pointerId)}
                  onChange={e=>update(i,{gains:[...s.gains.filter(g=>g.trackId!==l.id),{trackId:l.id,gain:+e.target.value}]})}/>
                <span className="ml-2 tabular-nums">{Math.round(gainOf(s,l.id)*100)}%</span>
              </td>)}</tr>)}</tbody>
          </table>
          {!layers.length&&<p>{t('Нет активных клипов в петле','No active clips in loop','No hay clips activos en el bucle')}</p>}
        </div>
      </section>
      <div className={row}>
        {gameFormats.map(f=><label key={f}><input type="checkbox" checked={formats.includes(f)}
          onChange={e=>select(e.target.checked?[...formats,f]:formats.filter(x=>x!==f))}/> {f.toUpperCase()}</label>)}
        <label><input type="checkbox" checked={includeStems} onChange={()=>stems(!includeStems)}/> {t('Стемы','Stems','Pistas')}</label>
        <label><input type="checkbox" checked={transitions} onChange={()=>bridges(!transitions)}/> {t('Переходы','Transitions','Transiciones')}</label>
        <button className={btn+' text-track-jam'} disabled={!formats.length||!layers.length} onClick={()=>run('export')}>
          {t('Экспорт ZIP','Export ZIP','Exportar ZIP')}</button>
        <span className="text-mute">Unity · Unreal · Godot · FMOD · Wwise</span>
      </div>
    </fieldset>
    {analysis&&summary&&<section data-seam-report className={panel}>
      <strong>{t('Скачок на стыке','Seam step','Salto en la unión')} · dBFS · {t('Общее усиление','Shared gain','Ganancia común')} {db(analysis.trim)} dB</strong>
      <table className="w-full text-left tabular-nums"><thead><tr><th/>{['L','R'].map(k=><th key={k}>{k} · {t('до → после','before → after','antes → después')}</th>)}<th>Δ slope L/R</th></tr></thead>
        <tbody>{summary.map((s,i)=><tr key={i} className="border-t border-line">
          <td className="py-1">{s.name}</td>{s.b.map((x,j)=><td key={j} className={x.warning?'text-amber-300':'text-track-jam'}>
            {s.a?db(s.a[j].jump)+' → ':''}{db(x.jump)} {x.warning?'⚠':''}</td>)}
          <td>{s.b.map(x=>x.slope.toFixed(5)).join(' / ')}</td>
        </tr>)}</tbody></table>
    </section>}
  </div>;
}
