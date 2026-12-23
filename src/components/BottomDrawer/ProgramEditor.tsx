import {useEffect,useState} from 'react';
import {compileDSP,programExamples,validDSP,type DSPProgram,type ProgramKind,type Dial} from '@shared/dspProgram';
import {useLanguage} from '../../i18n';
import {useProjectStore} from '@store/useProjectStore';

const input='min-w-0 rounded border border-line bg-bg px-1.5 py-1 text-ink';
const btn='rounded bg-panel2 px-2 py-1 hover:bg-line disabled:opacity-40';
interface Props{
  kind:ProgramKind;
  value?:DSPProgram;
  apply:(p?:DSPProgram)=>void;
  bypass?:boolean;
  toggle?:()=>void;
}
export function ProgramEditor({kind,value,apply,bypass,toggle}:Props){
  const lang=useLanguage();
  const t=(ru:string,en:string,es:string)=>lang==='ru'?ru:lang==='es'?es:en;
  const examples=programExamples[kind];
  const initial=validDSP(value,kind)?value:examples[0];
  const [draft,setDraft]=useState(initial);
  const [status,message]=useState('');
  useEffect(()=>{setDraft(initial);message('');},[initial]);
  const change=(fields:Partial<DSPProgram>)=>{setDraft({...draft,...fields});message('');};
  const param=(i:number,fields:Partial<Dial>)=>draft.parameters.map((p,j)=>i===j?{...p,...fields}:p);
  const active=!!value&&JSON.stringify(value)===JSON.stringify(draft);
  let cost=0,problem='';
  try{cost=compileDSP(draft,kind).cost;}catch(e){problem=(e as Error).message;}
  const file=async(save:boolean)=>{
    try{
      if(save){
        if(await window.bcut.studio.saveDSP({schema:'BeatCut.dsp.v1',kind,program:draft}))
          message(t('Пресет сохранён','Preset saved','Preajuste guardado'));
      }else{
        const preset=await window.bcut.studio.loadDSP();
        if(!preset)return;
        if(preset.kind!==kind)throw Error(t('Неверный тип пресета','Wrong preset type','Tipo de preajuste incorrecto'));
        setDraft(preset.program);message(t('Нажми «Применить»','Click Apply','Pulsa Aplicar'));
      }
    }catch(e){message(String(e));}
  };
  return <details data-program={kind} className="shrink-0 rounded-lg border border-line bg-panel p-2 text-[11px]">
    <summary className="cursor-pointer font-semibold text-accent">
      {kind==='instrument'?t('DSP · Свой синтезатор','DSP · Custom synth','DSP · Sintetizador propio'):t('DSP · Свой эффект','DSP · Custom effect','DSP · Efecto propio')}
      {value&&<span className="ml-2 text-mute">{bypass?'Bypass':initial.name}</span>}
    </summary>
    <div className="mt-2 grid min-w-0 gap-2" onKeyDown={e=>e.stopPropagation()}>
      <div className="flex flex-wrap gap-1">
        <select aria-label="DSP examples" className={input+' flex-1'} value="" onChange={e=>{setDraft(examples[Number(e.target.value)]);message('');}}>
          <option value="" disabled>{t('Примеры','Examples','Ejemplos')}</option>
          {examples.map((p,i)=><option key={i} value={i}>{p.name}</option>)}
        </select>
        <button className={btn} data-load onClick={()=>void file(false)}>{t('Открыть','Open','Abrir')}</button>
        <button className={btn} data-save disabled={!!problem} onClick={()=>void file(true)}>{t('Сохранить','Save','Guardar')}</button>
      </div>
      <div className="flex gap-1">
        <input aria-label="DSP name" className={input+' flex-1'} value={draft.name} maxLength={80} onChange={e=>change({name:e.target.value})}/>
        <select aria-label="Oversampling" className={input} value={draft.oversampling}
          onChange={e=>change({oversampling:Number(e.target.value) as 1|2|4})}>
          {[1,2,4].map(f=><option key={f} value={f}>{f}×</option>)}
        </select>
      </div>
      <textarea className={input+' w-full resize-y font-mono leading-5'} aria-label="DSP source" spellCheck={false} rows={4} maxLength={1024} value={draft.source}
        onChange={e=>change({source:e.target.value})}/>
      <details className="text-mute"><summary className="cursor-pointer">{t('Синтаксис','Syntax','Sintaxis')}</summary>
        <code className="block break-words leading-5">{kind==='effect'?'input · ':''}hz · velocity · time · bpm · pi · rate<br/>
        + − * / ( ) · sine(hz) · saw(hz) · tri(hz) · noise() · pulse(hz, duty) · decay(ms) · lp(x, Hz) · hp(x, Hz) · bp(x, Hz) · follow(x, ms) · abs · sin · tanh · sqrt · clip · fold · min · max</code>
      </details>
      {draft.parameters.map((p,i)=><label key={i} className="grid gap-1">
        <span className="flex justify-between"><span>{p.name}</span><b>{Number((p.value??p.default).toFixed(4))}</b></span>
        <input className="bc-range w-full" aria-label={'DSP '+p.name} type="range" min={p.min} max={p.max} step="any"
          value={p.value??p.default} disabled={!!problem}
          onPointerDown={e=>{if(kind==='effect')useProjectStore.getState().beginEditGesture(e.pointerId);}}
          onChange={e=>{
            const parameters=param(i,{value:Number(e.target.value)});
            change({parameters});if(active)apply({...draft,parameters});
          }}/>
      </label>)}
      <details><summary className="cursor-pointer text-mute">{t('Настроить регуляторы','Edit controls','Editar controles')} · {draft.parameters.length}/12</summary>
        {draft.parameters.map((p,i)=><div key={i} className="mt-1 grid grid-cols-3 gap-1">
          <input className={input+' col-span-2'} maxLength={24} aria-label="Parameter" value={p.name} onChange={e=>change({parameters:param(i,{name:e.target.value})})}/>
          <button className={btn} onClick={()=>change({parameters:draft.parameters.filter((_,k)=>k!==i)})}>×</button>
          {(['min','max','default'] as const).map(f=><label key={f} className="text-mute">{f}
            <input className={input+' w-full'} type="number" step="any" value={Number.isFinite(p[f])?p[f]:''}
              onChange={e=>change({parameters:param(i,{[f]:e.target.valueAsNumber,value:undefined})})}/></label>)}
        </div>)}
        <button className={btn+' mt-1'} disabled={draft.parameters.length>=12}
          onClick={()=>change({parameters:[...draft.parameters,{name:'p'+(draft.parameters.length+1),min:0,max:1,default:.5}]})}>
          + {t('Регулятор','Control','Control')}</button>
      </details>
      <span role="status" className={problem?'text-red-400':'text-mute'}>{problem||status||('DSP '+cost+'/320 · '+(active?t('Применено','Applied','Aplicado'):t('Черновик','Draft','Borrador')))}</span>
      <div className="flex flex-wrap gap-1">
        <button className={btn+' text-accent'} data-apply disabled={!!problem||active} onClick={()=>apply(draft)}>{t('Применить','Apply','Aplicar')}</button>
        {value&&toggle&&<button className={btn} onClick={toggle}>{bypass?t('Включить','Enable','Activar'):'Bypass'}</button>}
        {value&&<button className={btn} onClick={()=>apply()}>{t('Убрать DSP','Remove DSP','Quitar DSP')}</button>}
      </div>
    </div>
  </details>;
}
