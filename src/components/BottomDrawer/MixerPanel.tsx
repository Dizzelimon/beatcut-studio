import { usePlayback } from '../../services/nativeTransport';
import {NativeFXPanel} from './NativeFXPanel';
import {MixerRouting} from './MixerRouting';
import { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { EQ_PRESETS, safeBands, TrackChannelStrip } from '@audio/dsp/ParametricEq';
import { DEFAULT_TRACK_COMPRESSOR, DEFAULT_TRACK_EQ, TRACK_TYPE_META } from '@shared/defaults';
import type { TrackBusGroup } from '@shared/types/project';
import { useProjectStore } from '@store/useProjectStore';
import { useUIStore } from '@store/useUIStore';
import { getScheduler } from '../../services/audioRuntime';
import {ProgramEditor} from './ProgramEditor';
import { TrackDSPPanel } from './TrackDSPPanel';
import { LabeledSlider } from '../common/LabeledSlider';

function EqCurveCanvas({ trackId }: { trackId: string }) {
  const track = useProjectStore((s) => s.project.tracks.find((t) => t.id === trackId));
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const eq = track?.eq ?? DEFAULT_TRACK_EQ;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Сетка 0 dB
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const freqs = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      freqs[x] = 20 * Math.pow(1000, x / (w - 1)); // 20 Hz .. 20 kHz логарифмически
    }
    const db = TrackChannelStrip.evaluateCurve(eq, freqs);

    ctx.strokeStyle = eq.enabled ? '#7C5CFF' : '#666';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x < w; x++) {
      const y = h / 2 - (db[x] / 16) * (h * 0.42);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = eq.enabled ? 'rgba(124,92,255,0.18)' : 'rgba(120,120,120,0.08)';
    ctx.lineTo(w, h / 2);
    ctx.lineTo(0, h / 2);
    ctx.closePath();
    ctx.fill();
  }, [eq]);

  return (
    <canvas
      ref={canvasRef}
      width={360}
      height={74}
      className="h-[74px] w-full rounded-lg border border-line bg-panel"
    />
  );
}

function TrackStripMeter({trackId}:{trackId:string}){
  const [values,set]=useState({left:0,right:0,rms:0,correlation:0});
  useEffect(()=>{
    const timer=setInterval(()=>{
      const sample=getScheduler().getLevels(trackId);
      if(sample)set(sample);
    },75);
    return ()=>clearInterval(timer);
  },[trackId]);
  const db=(v:number)=>v>1e-5?(20*Math.log10(v)).toFixed(1):'−∞';
  return <div className="space-y-0.5 font-mono text-[10px] text-mute">
    {[values.left,values.right].map((v,i)=><div key={i} className="flex items-center gap-1">
      {i?'R':'L'}<div className="h-1 grow overflow-hidden rounded bg-bg">
        <div className={v>=1?'h-full bg-red-400':'h-full bg-track-jam'} style={{width:Math.min(100,Math.max(0,100+33.33*Math.log10(v)))+'%'}}/>
      </div>{db(v)}</div>)}
    <div>RMS {db(values.rms)} dBFS</div><div>ρ {values.correlation.toFixed(2)}</div>
  </div>;
}


function MasterChannelStrip() {
  const masterVolume = useProjectStore((s) => s.project.masterVolume ?? 1);
  const setMasterVolume = useProjectStore((s) => s.setMasterVolume);
  const barRef = useRef<HTMLDivElement | null>(null);
  const grRef = useRef<HTMLSpanElement | null>(null);
  const lufsRef = useRef<HTMLSpanElement | null>(null);
  const tpRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let raf = 0;
    let level = 0;
    let frame = 0;
    const draw = (): void => {
      const player = usePlayback.getState();
      const native = player.phase !== 'idle';
      const meter = player.phase === 'playing' ? player.meter : undefined;
      const peak = native ? meter?.peak ?? 0 : Math.min(1.2, AudioEngine.instance.readMasterPeak());
      const gr = native ? meter?.reduction ?? 0 : AudioEngine.instance.readLimiterReduction();
      level = Math.max(Math.sqrt(Math.min(1, peak)), level * 0.86);
      if (barRef.current) barRef.current.style.width = `${Math.round(level * 100)}%`;
      if (grRef.current) {
        grRef.current.textContent = gr < -0.5 ? `GR ${gr.toFixed(1)}` : 'Чисто';
        grRef.current.style.color = gr < -4 ? '#f87171' : '#94a3b8';
      }
      if (native) {
        if (lufsRef.current) {
          lufsRef.current.textContent = 'JUCE';
          lufsRef.current.style.color = '#94a3b8';
        }
        if (tpRef.current) tpRef.current.textContent = meter ? Math.round(meter.load*100)+'%' : '—';
      } else if (++frame % 3 === 0) {
        const lufs = AudioEngine.instance.readMasterLufs();
        if (lufsRef.current) {
          lufsRef.current.textContent = lufs.shortTerm > -65 ? `${lufs.shortTerm.toFixed(1)} LUFS` : '-- LUFS';
          lufsRef.current.style.color = lufs.shortTerm > -7 ? '#f87171' : lufs.shortTerm > -14.5 ? '#34d399' : '#94a3b8';
        }
        if (tpRef.current) {
          tpRef.current.textContent = lufs.truePeakDb > -55 ? `TP ${lufs.truePeakDb.toFixed(1)}` : 'TP --';
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="flex w-40 shrink-0 flex-col justify-between gap-1.5 rounded-xl border border-accent/60 bg-accent/10 p-2">
      <div className="flex items-center justify-between gap-1">
        <span className="text-xs font-extrabold text-accent">МАСТЕР</span>
        <span ref={grRef} className="font-mono text-[10px] text-mute">Чисто</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-panel2">
        <div ref={barRef} className="h-full bg-gradient-to-r from-emerald-400 via-amber-300 to-red-500" style={{ width: '0%' }} />
      </div>
      <div className="flex items-center justify-between rounded bg-bg/80 px-1.5 py-0.5 font-mono text-[10px]">
        <span ref={lufsRef} className="font-bold text-mute">-- LUFS</span>
        <span ref={tpRef} className="text-mute">TP --</span>
        <button
          type="button"
          title="Сбросить замер LUFS"
          onClick={() => AudioEngine.instance.resetMasterLufs()}
          className="text-[9px] text-accent hover:underline"
        >
          ↺
        </button>
      </div>
      <LabeledSlider
        label="Мастер"
        tip="Итоговая громкость микса (-14 LUFS стриминг / -9 LUFS клуб)"
        value={masterVolume}
        min={0}
        max={1.5}
        step={0.02}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={setMasterVolume}
      />
      <div className="rounded bg-bg/70 px-1.5 py-0.5 text-center text-[9px] text-mute">
        Лимитер · ITU LUFS
      </div>
    </div>
  );
}

export function MixerPanel() {
  const [band,chooseBand]=useState(0);
  const project = useProjectStore((s) => s.project);
  const updateTrack = useProjectStore((s) => s.updateTrack);
  const updateTrackEq = useProjectStore((s) => s.updateTrackEq);
  const updateTrackCompressor = useProjectStore((s) => s.updateTrackCompressor);
  const updateTrackRouting = useProjectStore((s) => s.updateTrackRouting);
  const selectedTrackId = useUIStore((s) => s.selectedTrackId);
  const setSelectedTrack = useUIStore((s) => s.setSelectedTrack);

  const activeTrack = project.tracks.find((t) => t.id === selectedTrackId) ?? project.tracks[0] ?? null;
  if (!activeTrack) return null;

  const eq = activeTrack.eq ?? DEFAULT_TRACK_EQ;
  const comp = activeTrack.compressor ?? DEFAULT_TRACK_COMPRESSOR;
  const saved=safeBands(eq);
  const bands=[32,63,125,250,500,800,1200,2000,3500,6000,10000,16000].map((hz,i)=>saved[i]??{hz,q:1,gainDb:0});

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-3 lg:grid-cols-[1.25fr_1.5fr]">
      {/* Каналы микшера в стиле FL Studio */}
      <div className="flex gap-2 overflow-x-auto rounded-xl bg-bg p-2">
        <MasterChannelStrip />
        {project.tracks.map((track) => {
          const meta = TRACK_TYPE_META[track.type];
          const selected = track.id === activeTrack.id;
          return (
            <div
              key={track.id}
              onClick={() => setSelectedTrack(track.id)}
              className={[
                'flex w-32 shrink-0 cursor-pointer flex-col justify-between gap-2 rounded-xl border p-2 transition-colors',
                selected ? 'border-accent bg-panel2' : 'border-line bg-panel hover:bg-panel2/60',
              ].join(' ')}
            >
              <div className="flex items-center gap-1.5">
                <span style={{ backgroundColor: meta.color }} className="h-3 w-1 rounded-full" />
                <span className="truncate text-xs font-bold text-ink">{track.name}</span>
              </div>

              <TrackStripMeter trackId={track.id} />

              <LabeledSlider
                label="Громкость"
                tip="Уровень канала"
                value={track.volume}
                min={0}
                max={1.5}
                step={0.02}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(volume) => updateTrack(track.id, { volume })}
              />
              <LabeledSlider
                label="Баланс L/R"
                tip="Панорама влево или вправо"
                value={track.pan}
                min={-1}
                max={1}
                step={0.05}
                format={(v) => (v === 0 ? 'Центр' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`)}
                onChange={(pan) => updateTrack(track.id, { pan })}
              />

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); updateTrack(track.id, { muted: !track.muted }); }}
                  className={`flex-1 rounded py-1 text-[11px] font-bold ${track.muted ? 'bg-red-500 text-white' : 'bg-bg text-mute'}`}
                >
                  M
                </button>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); updateTrack(track.id, { solo: !track.solo }); }}
                  className={`flex-1 rounded py-1 text-[11px] font-bold ${track.solo ? 'bg-track-sfx text-[#121216]' : 'bg-bg text-mute'}`}
                >
                  S
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Параметрический 5-полосный EQ + Компрессор для выбранной дорожки */}
      <div className="flex min-h-0 flex-col gap-2 overflow-y-auto rounded-xl bg-bg p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal size={14} className="text-accent" />
            <span className="text-xs font-bold">Эквалайзер и компрессор: {activeTrack.name}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={eq.enabled}
                onChange={(e) => updateTrackEq(activeTrack.id, { enabled: e.target.checked })}
                className="accent-accent"
              />
              <span>EQ вкл</span>
            </label>
            <select
              aria-label="Пресет эквалайзера"
              value=""
              onChange={(e) => {
                const preset = EQ_PRESETS.find((p) => p.id === e.target.value);
                if (preset) updateTrackEq(activeTrack.id, {...preset.settings,bands:[]});
              }}
              className="rounded border border-line bg-panel2 px-2 py-1 text-xs text-ink"
            >
              <option value="" disabled>Пресеты EQ…</option>
              {EQ_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>{p.name} — {p.hint}</option>
              ))}
            </select>
          </div>
        </div>

        <NativeFXPanel key={"native-"+activeTrack.id} track={activeTrack}/>
        <MixerRouting key={"mix-"+activeTrack.id} track={activeTrack}/>
        <ProgramEditor key={'fx-'+activeTrack.id} kind="effect" value={activeTrack.programFX} bypass={activeTrack.bypassProgramFX}
          toggle={()=>updateTrack(activeTrack.id,{bypassProgramFX:!activeTrack.bypassProgramFX})}
          apply={programFX=>updateTrack(activeTrack.id,{programFX,bypassProgramFX:false})}/>
        <TrackDSPPanel key={activeTrack.id} track={activeTrack} tracks={project.tracks}/>
        <EqCurveCanvas trackId={activeTrack.id} />

        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          <LabeledSlider
            label="Срез низа"
            tip="Убирает лишний низкий гул (High-Pass)"
            value={eq.highPassHz}
            min={20}
            max={300}
            step={5}
            format={(v) => (v <= 22 ? 'Выкл' : `${v} Гц`)}
            onChange={(highPassHz) => updateTrackEq(activeTrack.id, { enabled: true, highPassHz })}
          />
          <LabeledSlider
            label="Бас (85)"
            tip="Низкие частоты (дБ)"
            value={eq.lowDb}
            min={-12}
            max={12}
            step={0.5}
            format={(v) => `${v > 0 ? '+' : ''}${v}`}
            onChange={(lowDb) => updateTrackEq(activeTrack.id, { enabled: true, lowDb })}
          />
          <LabeledSlider
            label="Тепло (300)"
            tip="Нижняя середина"
            value={eq.lowMidDb}
            min={-12}
            max={12}
            step={0.5}
            format={(v) => `${v > 0 ? '+' : ''}${v}`}
            onChange={(lowMidDb) => updateTrackEq(activeTrack.id, { enabled: true, lowMidDb })}
          />
          <LabeledSlider
            label="Тело (1.2k)"
            tip="Основная середина"
            value={eq.midDb}
            min={-12}
            max={12}
            step={0.5}
            format={(v) => `${v > 0 ? '+' : ''}${v}`}
            onChange={(midDb) => updateTrackEq(activeTrack.id, { enabled: true, midDb })}
          />
          <LabeledSlider
            label="Чёткость (4k)"
            tip="Присутствие голоса и щелчок"
            value={eq.highMidDb}
            min={-12}
            max={12}
            step={0.5}
            format={(v) => `${v > 0 ? '+' : ''}${v}`}
            onChange={(highMidDb) => updateTrackEq(activeTrack.id, { enabled: true, highMidDb })}
          />
          <LabeledSlider
            label="Воздух (10k)"
            tip="Верхние частоты"
            value={eq.highDb}
            min={-12}
            max={12}
            step={0.5}
            format={(v) => `${v > 0 ? '+' : ''}${v}`}
            onChange={(highDb) => updateTrackEq(activeTrack.id, { enabled: true, highDb })}
          />
        </div>

        <details className="border-t border-line pt-1.5">
          <summary className="cursor-pointer text-xs">Parametric EQ · 12</summary>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <select className="rounded-md bg-panel2 text-xs" aria-label="EQ" value={band} onChange={e=>chooseBand(+e.target.value)}>
              {bands.map((b,i)=><option key={i} value={i}>{i+1} · {b.hz} Hz · {b.gainDb} dB</option>)}
            </select>
            {([['hz','Hz',20,20000,1],['gainDb','dB',-18,18,.1],['q','Q',.1,24,.1]] as const).map(([key,label,min,max,step])=>
              <LabeledSlider key={key} label={label} tip={label} min={min} max={max} step={step} value={bands[band][key]}
                onChange={v=>updateTrackEq(activeTrack.id,{enabled:true,bands:bands.map((b,i)=>i===band?{...b,[key]:v}:b)})}/>)}
          </div>
        </details>

        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-1.5">
          <label className="flex items-center gap-1.5 text-xs font-semibold">
            <input
              type="checkbox"
              checked={comp.enabled}
              onChange={(e) => updateTrackCompressor(activeTrack.id, { enabled: e.target.checked })}
              className="accent-accent"
            />
            <span>Компрессор канала (выравнивает пики)</span>
          </label>
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={!!comp.manual}
            onChange={e=>updateTrackCompressor(activeTrack.id,{manual:e.target.checked,enabled:true})}/>Manual</label>
          {comp.manual?<div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4">
            {([['thresholdDb','Threshold · dB',-80,0,1,-18],['ratio','Ratio',1,20,.1,4],['attackMs','Attack · ms',0,1000,1,8],
              ['releaseMs','Release · ms',1,1000,1,140],['kneeDb','Knee · dB',0,40,1,6],['makeupDb','Makeup · dB',-18,18,.1,0],
              ['mix','Dry / Wet',0,1,.01,1]] as const).map(([key,label,min,max,step,initial])=>
                <LabeledSlider key={key} label={label} tip={label} min={min} max={max} step={step} value={comp[key]??initial}
                  onChange={v=>updateTrackCompressor(activeTrack.id,{enabled:true,[key]:v})}/>)}
          </div>:<div className="w-44">
            <LabeledSlider
              label="Сжатие"
              tip="Делает тихие места плотнее, а громкие мягче"
              value={comp.amount}
              min={0}
              max={1}
              step={0.05}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(amount) => updateTrackCompressor(activeTrack.id, { enabled: true, amount })}
            />
          </div>}
        </div>

        <div className="grid grid-cols-2 gap-2 border-t border-line pt-1.5 sm:grid-cols-5">
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-semibold text-mute">Шина (Bus)</span>
            <select
              value={activeTrack.routing?.busGroup ?? 'master'}
              onChange={(e) => updateTrackRouting(activeTrack.id, { busGroup: e.target.value as TrackBusGroup })}
              className="rounded-lg border border-line bg-panel2 px-1.5 py-1 text-[11px] font-semibold text-ink"
            >
              <option value="master">Master</option>
              <option value="drums">Drums Bus</option>
              <option value="bass">Bass Bus</option>
              <option value="vocal">Vocal Bus</option>
              <option value="synth">Synth Bus</option>
            </select>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-semibold text-mute">Sidechain от</span>
            <select
              value={activeTrack.routing?.sidechainSourceTrackId ?? ''}
              onChange={(e) => updateTrackRouting(activeTrack.id, {
                sidechainSourceTrackId: e.target.value || null,
                sidechainAmount: e.target.value || activeTrack.routing?.sidechainSources?.length ? (activeTrack.routing?.sidechainAmount || 0.65) : 0,
              })}
              className="rounded-lg border border-line bg-panel2 px-1.5 py-1 text-[11px] font-semibold text-ink"
            >
              <option value="">Выкл</option>
              {project.tracks.filter((t) => t.id !== activeTrack.id).map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          <LabeledSlider
            label="Sidechain"
            tip="Глубина просадки под удар кика/источника"
            value={activeTrack.routing?.sidechainAmount ?? 0}
            min={0}
            max={0.95}
            step={0.05}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(sidechainAmount) => updateTrackRouting(activeTrack.id, { sidechainAmount })}
          />
          <LabeledSlider
            label="Send Reverb"
            tip="Посыл на общий студийный реверб"
            value={activeTrack.routing?.reverbSend ?? 0}
            min={0}
            max={1}
            step={0.05}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(reverbSend) => updateTrackRouting(activeTrack.id, { reverbSend })}
          />
          <LabeledSlider
            label="Send Delay"
            tip="Посыл на общее эхо (Delay Bus)"
            value={activeTrack.routing?.delaySend ?? 0}
            min={0}
            max={1}
            step={0.05}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(delaySend) => updateTrackRouting(activeTrack.id, { delaySend })}
          />
        </div>
      </div>
    </div>
  );
}
