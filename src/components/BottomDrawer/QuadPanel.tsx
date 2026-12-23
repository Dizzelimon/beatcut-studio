import { useState } from 'react';
import { quadGroups, quadFields, type Quad, type Route } from '@shared/quad';
import { useLanguage } from '../../i18n';

const input='min-w-0 w-full rounded-md border border-line bg-bg px-1 py-1 text-[11px] text-ink';
const groupOrder=['Quad','OSC 1','OSC 2','OSC 3','OSC 4','Filter','Matrix','LFO 1','LFO 2','LFO 3','LFO 4','ENV 2','ENV 3','ENV 4','Distortion'];
export function QuadPanel({value,change,hasTable}:{value?:Quad;hasTable:boolean;change:(v?:Quad)=>void}){
  const [page,show]=useState('Quad');
  const [previous,remember]=useState<Quad>({});
  const lang=useLanguage();
  const tr=(ru:string,en:string,es:string)=>lang==='ru'?ru:lang==='es'?es:en;
  const routes=value?.routes??[];
  const set=(key:string,v:number|string|number[]|Route[])=>change({...value,[key]:v});
  const options=(values:string[])=>values.map(v=><option key={v}>{v}</option>);
  const routeFields=quadFields.routes.items!.properties!;
  const update=(i:number,patch:Partial<Route>)=>set('routes',routes.map((r,j)=>i===j?{...r,...patch}:r));
  return <section aria-label="Quad" className="space-y-2 rounded-lg border border-line bg-panel p-2 text-[11px]">
    <label className="flex items-center gap-2 font-semibold text-ink">
      <input className="accent-accent" type="checkbox" checked={!!value} onChange={e=>{
        if(value)remember(value);
        change(e.target.checked?previous:undefined);
      }}/> Quad · 4 OSC
    </label>
    {value && <>
      <select aria-label={tr('Модуль','Module','Módulo')} className={input} value={page} onChange={e=>show(e.target.value)}>
        {options(groupOrder)}
      </select>
      {page==='Matrix'?<div className="space-y-2">
        {routes.map((r,i)=><div key={i} className="grid gap-1">
          <div className="flex items-center gap-1">
            <select className={input} value={r.source} aria-label={tr('Источник','Source','Fuente')} onChange={e=>update(i,{source:e.target.value})}>{options(routeFields.source.enum!)}</select>
            →
            <select className={input} value={r.target} aria-label={tr('Назначение','Target','Destino')} onChange={e=>update(i,{target:e.target.value})}>{options(routeFields.target.enum!)}</select>
            <button aria-label={tr('Удалить','Remove','Eliminar')} onClick={()=>set('routes',routes.filter((_,j)=>i!==j))}>×</button>
          </div>
          <label className="flex gap-2"><input className="bc-range min-w-0 flex-1" aria-label="Depth" type="range" min={-1} max={1} step={.01} value={r.depth} onChange={e=>update(i,{depth:+e.target.value})}/>{r.depth.toFixed(2)}</label>
        </div>)}
        <button className="text-accent" disabled={routes.length>=16} onClick={()=>set('routes',[...routes,{source:'lfo1',target:'cutoff',depth:.2}])}>
          + {tr('Модуляция','Modulation','Modulación')}
        </button>
      </div>:<div className="grid grid-cols-2 gap-2">
        {Object.entries(quadGroups[page]).map(([key,f])=>{
          const v=value[key]??f.initial;
          const name=key.replace(/^(osc|env|lfo)\d/,'').replace(/([a-z])([A-Z])/g,'$1 $2');
          if(f.type==='array'){
            const mode=key==='transfer'?value.distortion:value[key.replace('Curve','Shape')];
            if(mode!=='curve')return null;
            const points=v as number[];
            return <div key={key} className="col-span-2 flex h-20 gap-px">
              {points.map((y,i)=><input key={i} type="range" aria-label={name+' '+(i+1)} min="-1" max="1" step=".01" value={y}
                style={{writingMode:'vertical-lr',direction:'rtl'}} className="min-w-0 flex-1 accent-accent"
                onChange={e=>set(key,points.map((n,j)=>i===j?+e.target.value:n))}/>)}
            </div>;
          }
          return <label className="grid min-w-0 gap-1 text-mute" key={key}>
            <span className="flex justify-between gap-1"><span className="truncate">{name}</span>{!f.enum&&<span className="text-ink">{String(v)}</span>}</span>
            {f.enum?<select className={input} value={String(v)} onChange={e=>set(key,e.target.value)}>{options(f.enum)}</select>:
              <input className="bc-range min-w-0 w-full" type="range" value={Number(v)} min={f.minimum} max={f.maximum} step={f.step} onChange={e=>set(key,+e.target.value)}/>}
          </label>;
        })}
      </div>}
      {!hasTable && [1,2,3,4].some(i=>value['osc'+i+'Wave']==='table') &&
        <p className="text-mute">{tr('Пока звучит синус. Выбери «Свои тембры и слои» → «Взять волну».','Using sine until you extract a cycle from a project sound.','Se usa una onda senoidal hasta extraer un ciclo del audio del proyecto.')}</p>}
      {page==='Filter'&&<p className="text-mute">{tr('Срез и резонанс A находятся рядом с огибающей громкости.','Filter A uses the cutoff and resonance by the amplitude envelope.','El corte y la resonancia A están junto a la envolvente de volumen.')}</p>}
      {page.startsWith('LFO')&&<p className="text-mute">{tr('Beats = 0 — частота в Гц. Для синхронизации задай длину цикла в долях.','Set Beats to 0 for Hz or choose a cycle length in beats.','Usa 0 para Hz o elige la duración en pulsos.')}</p>}
      {page==='Matrix'&&<p className="text-mute">{tr('ENV 1 управляет громкостью. Глубина от −1 до +1.','ENV 1 controls volume. Depth ranges from −1 to +1.','ENV 1 controla el volumen. Profundidad de −1 a +1.')}</p>}
    </>}
  </section>;
}
