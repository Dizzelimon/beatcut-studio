import {useEffect,useState} from 'react';
import {useLanguage} from '../../i18n';
import type {Track} from '@shared/types/project';
import type {LanePoint,PluginEntry} from '@shared/nativeFX';
import {useProjectStore} from '@store/useProjectStore';
import {execute,revision} from '../../playground/run';

const row='flex flex-wrap gap-2 items-center';
const btn='rounded bg-panel2 border border-line px-2 py-1 hover:border-accent disabled:opacity-40';
const field='rounded border border-line bg-bg px-1 py-1 text-ink min-w-0 max-w-full';

export function NativeFXPanel({track}:{track:Track}){
  const language=useLanguage();
  const t=(ru:string,en:string,es:string)=>language==='ru'?ru:language==='es'?es:en;
  const [list,setList]=useState<PluginEntry[]>([]);
  const [plugin,setPlugin]=useState(''),[selected,setSelected]=useState(-1);
  const [value,setValue]=useState(0),[beat,setBeat]=useState(0);
  const [busy,setBusy]=useState(false),[message,status]=useState('');
  const frozen=useProjectStore(s=>s.project.tracks.find(x=>x.frozenSource?.id===track.id));
  const fx=track.nativeFX;
  const param=fx?.params?.find(p=>p.id===selected)??fx?.params?.[0];
  const points=param?.points??[];
  useEffect(()=>{setValue(param?.value??0);},[param]);
  async function run(name:string,args:Record<string,unknown>={}){
    status('');setBusy(true);
    try{
      if(name==='scan_plugins'){
        const {plugins=[]}=await window.bcut.studio.plugins({action:'scan',choose:!!args.choose});
        setList(plugins);setPlugin(plugins[0]?.id??'');
        if(!plugins.length)status(t('Плагины не найдены','No plug-ins found','No se encontraron plugins'));
      }else{
        await execute({id:crypto.randomUUID(),client:'Local',name,mode:'auto',
          args:{revision:revision(),trackId:track.id,...args}},new AbortController().signal);
      }
    }catch(e){status(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
  }
  function lane(points:LanePoint[]){void run('automate_plugin',{paramId:param?.id,points});}
  const thaw=track.frozenSource?track:frozen;
  return <details className="rounded-lg border border-line bg-panel p-2 text-xs" open={!!fx||!!thaw}>
    <summary className="cursor-pointer">VST3 · CLAP · {fx?.name??t('Стереоэффекты','Stereo effects','Efectos estéreo')}</summary>
    <fieldset disabled={busy||track.locked} className="mt-2 grid min-w-0 gap-2">
      {thaw?<div className={row}>
        <button className={btn} onClick={()=>void run('thaw',{trackId:thaw.id})}>{t('Разморозить','Thaw','Descongelar')}</button>
      </div>:<>
        <p>{t('Для прослушивания и экспорта заморозь результат на отдельной дорожке. Исходник сохранится.',
          'Freeze to a separate track for playback and export. The source stays in the project.',
          'Congela en otra pista para escuchar y exportar. Se conserva el original.')}</p>
        <div className={row}>
          <button className={btn} onClick={()=>void run('scan_plugins')}>{t('Сканировать','Scan','Buscar')}</button>
          <button className={btn} onClick={()=>void run('scan_plugins',{choose:true})}>+ {t('Папка','Folder','Carpeta')}</button>
          {!!list.length&&<>
            <select className={field} value={plugin} onChange={e=>setPlugin(e.target.value)}>
              {list.map(p=><option key={p.id} value={p.id}>{p.name} · {p.format}</option>)}
            </select>
            <button className={btn} onClick={()=>void run('load_plugin',{pluginId:plugin})}>
              {fx?t('Заменить','Replace','Reemplazar'):t('Загрузить','Load','Cargar')}</button>
          </>}
        </div>
        {fx&&<>
          <div className={row}>
            <button className={btn} onClick={()=>void run('open_plugin_editor')}>{t('Открыть окно','Open editor','Abrir editor')}</button>
            <button className={btn} onClick={()=>void run('remove_plugin')}>{t('Убрать эффект','Remove effect','Quitar efecto')}</button>
            <button className={btn+' border-accent'} onClick={()=>void run('render_plugin')}>{t('Применить и заморозить','Apply and freeze','Aplicar y congelar')}</button>
          </div>
          {param&&<>
            <div className={row}>
              <select className={field} value={param.id} onChange={e=>setSelected(Number(e.target.value))}>
                {fx.params.map(p=><option key={p.id} value={p.id}>{p.name} {p.points?.length?'◆':''}</option>)}
              </select>
              <input aria-label={param.name} type="range" min={0} max={1} step={.001} value={value}
                disabled={param.locked} onChange={e=>setValue(e.target.valueAsNumber)}/>
              <span>{(value*100).toFixed(1)}%</span>
              <button disabled={param.locked} className={btn} onClick={()=>void run('set_plugin_parameter',{paramId:param.id,value})}>{t('Задать','Set','Fijar')}</button>
            </div>
            {!param.locked&&<div className={row}>
              <label>{t('Доля','Beat','Pulso')} <input className={field+' w-20'} type="number" min={0} step={.25} value={beat}
                onChange={e=>setBeat(Number(e.target.value))}/></label>
              <button className={btn} onClick={()=>lane([...points.filter(p=>p.beat!==beat),{beat,value}])}>
                + {t('Точка','Point','Punto')}</button>
              {points.map(p=><button key={p.beat} className={btn} title={t('Удалить','Delete','Eliminar')}
                onClick={()=>lane(points.filter(pt=>pt!==p))}>{p.beat} · {(p.value*100).toFixed(1)}% ×</button>)}
            </div>}
          </>}
        </>}
      </>}
    </fieldset>
    {busy&&<p role="status">{t('Ожидание плагина…','Waiting for plug-in…','Esperando al plugin…')}</p>}
    {message&&<p role="alert" className="text-amber-300">{message}</p>}
  </details>;
}
