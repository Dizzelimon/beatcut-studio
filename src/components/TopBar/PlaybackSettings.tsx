import { Activity, AudioLines, Cpu, RotateCw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { blockSizes, type Driver } from '@shared/player';
import { configurePlayer, controlNative, usePlayback } from '../../services/nativeTransport';
import { t, useLanguage } from '../../i18n';

const field = 'w-full min-w-0 rounded-lg border border-line bg-bg px-2 py-1.5 text-ink';
const btn = 'flex items-center justify-center gap-1 rounded-lg border border-line bg-panel2 px-2 py-1.5 hover:border-accent';

export function PlaybackSettings() {
  useLanguage();
  const {settings, effect, opened, streams, meter, wet, phase, progress, error} = usePlayback();
  const [devices, setDevices] = useState<string[]>([]);
  const [reload, refresh] = useState(0);
  const [message, report] = useState('');
  const [index, select] = useState(0);
  const api = window.bcut?.player;
  const {driver,device,enabled,buffer,exact} = settings;
  const param = opened?.params[index];
  useEffect(()=>{
    if (!enabled || !api) return;
    let active = true;
    report('');
    setDevices([]);
    void api.devices(driver).then(names=>{
      if (!active) return;
      setDevices(names);
      if (!names.length) report(t('Нет доступных выходов. Проверь драйвер или выбери другой.'));
    }).catch(e=>{ if (active) report(String(e)); });
    return ()=>{active=false;};
  },[enabled,driver,api,reload]);

  async function choose() {
    try {
      const file = await api?.chooseEffect();
      if (file) { select(0); configurePlayer({},file); }
    } catch (e) { report(String(e)); }
  }
  return <section className="grid gap-3 rounded-xl border border-line bg-panel2/40 p-3" aria-label={t('Движок таймлайна')}>
    <div className="flex items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 font-semibold"><AudioLines size={16} className="text-accent"/>{t('Движок таймлайна')}</h3>
      <div className="flex gap-1 rounded-lg bg-bg p-1">
        {[false,true].map(value=><button type="button" key={String(value)} aria-pressed={enabled===value}
          onClick={()=>configurePlayer({enabled:value})} disabled={value && !api}
          className={'rounded-md px-3 py-1.5 font-semibold disabled:opacity-40 '+(enabled===value?'bg-accent text-white':'text-mute hover:text-ink')}>
          {value?'JUCE · β':'Web Audio'}
        </button>)}
      </div>
    </div>
    {!enabled ? <p className="text-mute">{t('Для записи и редактирования. В режиме JUCE можно заранее просчитать тяжёлые партии.')}</p> : <>
      <div className="grid grid-cols-[1fr_2fr_1fr] gap-2">
        <label className="grid gap-1 text-mute">{t('Драйвер')}
          <select className={field} value={driver} onChange={e=>configurePlayer({driver:e.target.value as Driver,device:''})}>
            <option>WASAPI</option><option>ASIO</option>
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-mute">{t('Выход')}
          <span className="flex min-w-0 gap-1">
            <select className={field} value={device} onChange={e=>configurePlayer({device:e.target.value})}>
              <option value="">{t('По умолчанию')}</option>
              {device && !devices.includes(device) && <option>{device}</option>}
              {devices.map(name=><option key={name}>{name}</option>)}
            </select>
            <button type="button" className={btn} aria-label={t('Обновить выходы')} onClick={()=>refresh(reload+1)}><RotateCw size={13}/></button>
          </span>
        </label>
        <label className="grid gap-1 text-mute">{t('Буфер, сэмплы')}
          <select className={field} value={buffer} onChange={e=>configurePlayer({buffer:Number(e.target.value)})}>
            {blockSizes.map(n=><option key={n}>{n}</option>)}
          </select>
        </label>
      </div>
      <p className="text-mute">{t('Первый запуск готовит партии в памяти. Редактирование и метроном переключают на Web Audio. Смена выхода остановит воспроизведение.')}</p>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={exact} onChange={e=>configurePlayer({exact:e.target.checked})}/>
        {t('Сохранить мастер-цепочку проекта и передать готовый стереомикс')}
      </label>
      {!exact && <p className="text-mute">{t('JUCE суммирует партии со своим ограничителем. Звучание может отличаться от экспорта.')}</p>}
      <div className="grid gap-2 border-t border-line pt-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <strong>VST3 · {t('Мониторинг')}</strong>
            <p className="text-mute">{t('Один стереоэффект на выходе. Не попадает в экспорт.')}</p>
          </div>
          <div className="flex gap-1">
            <button className={btn+' max-w-[190px]'} type="button" onClick={()=>void choose()}>
              <span className="truncate">{effect ?? t('Выбрать VST3')}</span>
            </button>
            {effect && <button className={btn} type="button" aria-label={t('Убрать эффект')} onClick={()=>configurePlayer({},null)}><X size={14}/></button>}
          </div>
        </div>
        {effect && opened && phase!=='preparing' && <div className="grid grid-cols-2 gap-3">
          <label className="flex items-center gap-2">Wet
            <input className="bc-range min-w-0" type="range" min="0" max="1" step=".01" value={wet}
              onChange={e=>controlNative({op:'wet',value:e.target.valueAsNumber})}/>
            {Math.round(wet*100)}%
          </label>
          {param && <div className="grid gap-1">
            <select className={field} value={index} aria-label={t('Параметр VST3')} onChange={e=>select(Number(e.target.value))}>
              {opened.params.map((p,i)=><option key={i} value={i}>{p.name}</option>)}
            </select>
            <input className="bc-range" type="range" aria-label={param.name} min="0" max="1" step=".001" value={param.value}
              onChange={e=>controlNative({op:'param',index,value:e.target.valueAsNumber})}/>
          </div>}
        </div>}
      </div>
      {opened && <div className="grid gap-2 rounded-lg bg-bg p-2.5 font-mono">
        <span className="truncate">{opened.name} · {opened.rate} Hz · {opened.block} smp · {streams} PCM</span>
        <div className="flex items-center gap-2">
          <Activity size={14} className="text-accent"/>
          {phase==='preparing' ? t('Подготовка') : t('Нагрузка аудио')}
          <progress className="min-w-0 flex-1 accent-accent" value={phase==='preparing'?progress:meter?.load??0} max={1}/>
          {Math.round(100*(phase==='preparing'?progress:meter?.load??0))}%
        </div>
        {meter && <span className="text-mute">{t('Поздние блоки')} {meter.late} · XRUN {meter.xruns<0?'—':meter.xruns}</span>}
      </div>}
      {(message || error) && <p role="alert" className="break-words text-amber-300">{error || message}</p>}
    </>}
  </section>;
}

export function PlaybackIndicator() {
  useLanguage();
  const {phase, opened, meter, progress} = usePlayback();
  if (phase==='idle') return null;
  const preparing = phase==='preparing';
  const value = preparing ? progress : meter?.load ?? 0;
  return <div role="status" className="pointer-events-none fixed bottom-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2 text-xs text-ink shadow-lg">
    <Cpu size={15} className={value>.85 && !preparing?'text-amber-300':'text-accent'}/>
    <strong>JUCE</strong>
    {preparing ? t('Подготовка') : phase==='paused' ? t('Пауза') : t('Нагрузка аудио')}
    {phase!=='paused' && <span className="font-mono">{Math.round(value*100)}%</span>}
    {preparing && <progress className="w-24 accent-accent" value={progress} max={1}/>}
    {opened && <span className="text-mute">{opened.rate} Hz · {opened.block} smp</span>}
    {meter && meter.late>0 && <span className="text-amber-300">{t('Поздние блоки')} {meter.late}</span>}
  </div>;
}
