import { useEffect, useRef } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { EQ_PRESETS, TrackChannelStrip } from '@audio/dsp/ParametricEq';
import { DEFAULT_TRACK_COMPRESSOR, DEFAULT_TRACK_EQ, TRACK_TYPE_META } from '@shared/defaults';
import { useProjectStore } from '@store/useProjectStore';
import { useUIStore } from '@store/useUIStore';
import { getScheduler } from '../../services/audioRuntime';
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

function TrackStripMeter({ trackId }: { trackId: string }) {
  const barRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    let raf = 0;
    let level = 0;
    const draw = (): void => {
      const peak = Math.min(1, getScheduler().getTrackPeak(trackId));
      level = Math.max(Math.sqrt(peak), level * 0.88);
      if (barRef.current) barRef.current.style.width = `${Math.round(level * 100)}%`;
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [trackId]);

  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-panel2">
      <div ref={barRef} className="h-full bg-gradient-to-r from-track-jam via-track-sfx to-red-400" style={{ width: '0%' }} />
    </div>
  );
}


function MasterChannelStrip() {
  const masterVolume = useProjectStore((s) => s.project.masterVolume ?? 1);
  const setMasterVolume = useProjectStore((s) => s.setMasterVolume);
  const barRef = useRef<HTMLDivElement | null>(null);
  const grRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let raf = 0;
    let level = 0;
    const draw = (): void => {
      const peak = Math.min(1.2, AudioEngine.instance.readMasterPeak());
      const gr = AudioEngine.instance.readLimiterReduction();
      level = Math.max(Math.sqrt(Math.min(1, peak)), level * 0.86);
      if (barRef.current) barRef.current.style.width = `${Math.round(level * 100)}%`;
      if (grRef.current) {
        grRef.current.textContent = gr < -0.5 ? `GR ${gr.toFixed(1)} дБ` : 'Чисто';
        grRef.current.style.color = gr < -4 ? '#f87171' : '#94a3b8';
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="flex w-36 shrink-0 flex-col justify-between gap-2 rounded-xl border border-accent/60 bg-accent/10 p-2">
      <div className="flex items-center justify-between gap-1">
        <span className="text-xs font-extrabold text-accent">МАСТЕР</span>
        <span ref={grRef} className="font-mono text-[10px] text-mute">Чисто</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-panel2">
        <div ref={barRef} className="h-full bg-gradient-to-r from-emerald-400 via-amber-300 to-red-500" style={{ width: '0%' }} />
      </div>
      <LabeledSlider
        label="Мастер"
        tip="Итоговая громкость микса"
        value={masterVolume}
        min={0}
        max={1.5}
        step={0.02}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={setMasterVolume}
      />
      <div className="rounded bg-bg/70 px-1.5 py-1 text-center text-[10px] text-mute">
        Лимитер · Soft-Clip
      </div>
    </div>
  );
}

export function MixerPanel() {
  const project = useProjectStore((s) => s.project);
  const updateTrack = useProjectStore((s) => s.updateTrack);
  const updateTrackEq = useProjectStore((s) => s.updateTrackEq);
  const updateTrackCompressor = useProjectStore((s) => s.updateTrackCompressor);
  const selectedTrackId = useUIStore((s) => s.selectedTrackId);
  const setSelectedTrack = useUIStore((s) => s.setSelectedTrack);

  const activeTrack = project.tracks.find((t) => t.id === selectedTrackId) ?? project.tracks[0] ?? null;
  if (!activeTrack) return null;

  const eq = activeTrack.eq ?? DEFAULT_TRACK_EQ;
  const comp = activeTrack.compressor ?? DEFAULT_TRACK_COMPRESSOR;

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
                if (preset) updateTrackEq(activeTrack.id, preset.settings);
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
          <div className="w-44">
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
          </div>
        </div>
      </div>
    </div>
  );
}
