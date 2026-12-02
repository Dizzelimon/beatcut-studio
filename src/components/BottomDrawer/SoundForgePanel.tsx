import { PRO_BANK_LIBRARY } from '@shared/sound/soundBanks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dices, Download, Drum, Grid3x3, Piano, Play, Plus, Sparkles } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import {
  mutateSoundForgeParams,
  renderSoundForgeBuffer,
  isTransitionKind,
  SOUND_FORGE_DEFAULTS,
  SOUND_FORGE_LABELS,
  SOUND_FORGE_LIBRARY,
  type SoundForgeKind,
  type SoundForgeParams,
} from '@audio/dsp/SoundForgeEngine';
import { encodeWav16 } from '@audio/WavExporter';
import { createId } from '@shared/defaults';
import { useProjectStore } from '@store/useProjectStore';
import { toast, useUIStore } from '@store/useUIStore';
import { addAssetToTimeline, registerGeneratedBuffer } from '../../services/mediaService';
import { saveAudioExport } from '../../services/projectService';
import { stopAllJamPads } from '../../services/stage2Service';

const KINDS = Object.keys(SOUND_FORGE_LABELS) as SoundForgeKind[];
const LIBRARY = [...SOUND_FORGE_LIBRARY, ...PRO_BANK_LIBRARY];
const SOUND_FORGE_CATEGORIES = [...new Set(LIBRARY.map((item) => item.category))];

export function SoundForgePanel() {
  const [params, setParams] = useState<SoundForgeParams>(SOUND_FORGE_DEFAULTS.kick);
  const [libCategory, setLibCategory] = useState<string>(SOUND_FORGE_CATEGORIES[0]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const latestBufferRef = useRef<AudioBuffer | null>(null);

  const libItems = useMemo(
    () => LIBRARY.filter((item) => item.category === libCategory && item.params.name.toLowerCase().includes(query.toLowerCase())),
    [libCategory, query],
  );

  const drawPreviewWave = (buffer: AudioBuffer): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const data = buffer.getChannelData(0);
    const step = Math.max(1, Math.floor(data.length / w));
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let x = 0; x < w; x++) {
      let min = 1;
      let max = -1;
      const base = x * step;
      for (let i = 0; i < step && base + i < data.length; i++) {
        const v = data[base + i];
        if (v < min) min = v;
        if (v > max) max = v;
      }
      const y1 = h / 2 - max * (h * 0.44);
      const y2 = h / 2 - min * (h * 0.44);
      ctx.moveTo(x, y1);
      ctx.lineTo(x, y2);
    }
    ctx.stroke();
  };

  useEffect(() => {
    let cancelled = false;
    void renderSoundForgeBuffer(params).then((buf) => {
      if (cancelled) return;
      latestBufferRef.current = buf;
      drawPreviewWave(buf);
    });
    return () => { cancelled = true; };
  }, [params]);

  const previewSound = async (override?: SoundForgeParams): Promise<void> => {
    setBusy(true);
    try {
      await AudioEngine.instance.resume();
      const buf = override ? await renderSoundForgeBuffer(override) : (latestBufferRef.current ?? await renderSoundForgeBuffer(params));
      latestBufferRef.current = buf;
      drawPreviewWave(buf);
      await AudioEngine.instance.previewAudio(buf);
    } catch {
      toast.error('Не удалось воспроизвести звук.');
    } finally {
      setBusy(false);
    }
  };

  const mutate = (): void => {
    const next = mutateSoundForgeParams(params.kind);
    setParams(next);
    void previewSound(next);
  };

  const sendToTimeline = async (): Promise<void> => {
    setBusy(true);
    try {
      const buf = await renderSoundForgeBuffer(params);
      const asset = registerGeneratedBuffer(params.name || 'Уникальный звук', buf);
      addAssetToTimeline(asset.id);
      toast.success(`Звук «${asset.name}» добавлен на таймлайн!`);
    } catch {
      toast.error('Не удалось добавить звук на таймлайн.');
    } finally {
      setBusy(false);
    }
  };

  const sendToBeatMaker = async (): Promise<void> => {
    setBusy(true);
    try {
      const buf = await renderSoundForgeBuffer(params);
      const asset = registerGeneratedBuffer(params.name || 'Уникальный звук', buf);
      const store = useProjectStore.getState();
      const ui = useUIStore.getState();
      const patIdx = Math.min(ui.activeBeatPatternIndex, Math.max(0, store.project.beatPatterns.length - 1));
      const pattern = store.project.beatPatterns[patIdx];
      if (!pattern) return;
      store.updateBeatPattern(pattern.id, (pat) => ({
        ...pat,
        lanes: [
          ...pat.lanes,
          {
            id: createId('ln'),
            name: asset.name.slice(0, 24),
            assetId: asset.id,
            steps: Array.from({ length: pat.stepCount }, (_, i) => ({
              active: params.kind === 'kick' ? i % 4 === 0 : params.kind === 'snare' || params.kind === 'clap' ? i === 4 || i === 12 : i % 2 === 0,
              velocity: 0.9,
            })),
            gain: 0.95,
            muted: false,
          },
        ],
      }));
      ui.setDrawerTab('beat');
      toast.success(`«${asset.name}» добавлен новой строкой в Бит-машину!`);
    } catch {
      toast.error('Не удалось отправить звук в Бит-машину.');
    } finally {
      setBusy(false);
    }
  };

  const sendToJamPads = async (): Promise<void> => {
    setBusy(true);
    try {
      const buf = await renderSoundForgeBuffer(params);
      const asset = registerGeneratedBuffer(params.name || 'Уникальный звук', buf);
      const store = useProjectStore.getState();
      const pads = store.project.jamPads;
      const targetPad = pads.find((p) => !p.assetId) ?? pads[pads.length - 1];
      if (!targetPad) return;
      stopAllJamPads();
      store.addStarterAssets(
        [],
        pads.map((slot) => (slot.id === targetPad.id ? { ...slot, label: asset.name.slice(0, 22), assetId: asset.id, loopBars: 1 } : slot)),
      );
      useUIStore.getState().setDrawerTab('pads');
      toast.success(`«${asset.name}» загружен в Jam Pads!`);
    } catch {
      toast.error('Не удалось отправить звук в Jam Pads.');
    } finally {
      setBusy(false);
    }
  };

  const sendToSynth = async (): Promise<void> => {
    setBusy(true);
    try {
      const buf = await renderSoundForgeBuffer(params);
      const asset = registerGeneratedBuffer(params.name || 'Уникальный звук', buf);
      useUIStore.getState().setDrawerTab('instrument');
      toast.success(`«${asset.name}» добавлен в проект — выбери его в «Сэмпл из проекта» в Синтезаторе!`);
    } catch {
      toast.error('Не удалось отправить звук в Синтезатор.');
    } finally {
      setBusy(false);
    }
  };

  const update = (patch: Partial<SoundForgeParams>) => setParams((p) => ({ ...p, ...patch }));

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-y-auto pr-1 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div className="flex flex-wrap items-center gap-1">
          <Sparkles size={15} className="mr-1 text-sky-400" />
          {KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => {
                const next = { ...SOUND_FORGE_DEFAULTS[kind] };
                setParams(next);
                void previewSound(next);
              }}
              className={`rounded-lg px-2 py-1 text-[11px] font-semibold ${
                params.kind === kind ? 'bg-sky-500 text-white' : 'bg-bg text-mute hover:bg-panel2 hover:text-ink'
              }`}
            >
              {SOUND_FORGE_LABELS[kind]}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={mutate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-bold text-white hover:opacity-90"
        >
          <Dices size={14} /> Мутация (уникальный звук)
        </button>
      </div>

      {/* Готовая библиотека 45 студийных звуков */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-bg/70 px-2.5 py-1.5">
        <span className="text-[11px] font-bold text-ink">Готовые звуки ({SOUND_FORGE_LIBRARY.length}):</span>
        <select
          aria-label="Категория готовых звуков"
          value={libCategory}
          onChange={(e) => setLibCategory(e.target.value)}
          className="rounded-lg border border-line bg-panel2 px-2 py-1 text-[11px] font-semibold text-ink"
        >
          <input aria-label="Поиск пресета" placeholder="Поиск пресета" value={query} onChange={(event) => setQuery(event.target.value)} />
          {SOUND_FORGE_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>{cat}</option>
          ))}
        </select>
        <div className="flex flex-1 flex-wrap gap-1">
          {libItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                const next = { ...item.params };
                setParams(next);
                void previewSound(next);
              }}
              className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-colors ${
                params.name === item.params.name
                  ? 'bg-accent text-white'
                  : 'bg-panel2 text-ink hover:bg-line'
              }`}
            >
              {item.params.name}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[1.2fr_1.55fr]">
        <div className="flex flex-col justify-between gap-2 rounded-xl border border-line bg-bg p-3">
          <label className="grid gap-1 text-[11px] text-mute">
            Название звука
            <input
              type="text"
              value={params.name}
              maxLength={48}
              onChange={(e) => update({ name: e.target.value })}
              className="rounded-lg border border-line bg-panel2 px-2 py-1 text-xs font-semibold text-ink"
            />
          </label>
          <canvas
            ref={canvasRef}
            width={420}
            height={72}
            className="h-[72px] w-full rounded-lg border border-line bg-panel"
          />
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void previewSound()}
              className="inline-flex items-center gap-1 rounded-lg bg-panel2 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-line"
            >
              <Play size={12} /> Слушать
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void sendToBeatMaker()}
              className="inline-flex items-center gap-1 rounded-lg bg-track-beat/25 px-2.5 py-1.5 text-[11px] font-bold text-track-beat hover:bg-track-beat/35"
            >
              <Drum size={12} /> В Бит
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void sendToJamPads()}
              className="inline-flex items-center gap-1 rounded-lg bg-track-jam/25 px-2.5 py-1.5 text-[11px] font-bold text-track-jam hover:bg-track-jam/35"
            >
              <Grid3x3 size={12} /> В Jam Pads
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void sendToSynth()}
              className="inline-flex items-center gap-1 rounded-lg bg-track-melody/25 px-2.5 py-1.5 text-[11px] font-bold text-track-melody hover:bg-track-melody/35"
            >
              <Piano size={12} /> В Синт
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void sendToTimeline()}
              className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1.5 text-[11px] font-bold text-white hover:opacity-90"
            >
              <Plus size={12} /> На таймлайн
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void saveAudioExport('wav', params.name, async () => encodeWav16(await renderSoundForgeBuffer(params)))}
              className="ml-auto inline-flex items-center gap-1 rounded-lg bg-panel2 px-2 py-1.5 text-[11px] font-semibold hover:bg-line"
            >
              <Download size={12} /> WAV
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-xl border border-line bg-bg p-3 sm:grid-cols-3">
          <SliderField label="Тон · Гц" value={params.baseHz} min={28} max={1500} step={1} onChange={(baseHz) => update({ baseHz })} />
          <SliderField label="Спад питча · п/т" value={params.pitchDropSemi} min={-36} max={36} step={1} onChange={(pitchDropSemi) => update({ pitchDropSemi })} />
          <SliderField label="Время спада · мс" value={params.pitchDropMs} min={5} max={280} step={1} onChange={(pitchDropMs) => update({ pitchDropMs })} />
          <SliderField label="Хвост · мс" value={params.decayMs} min={40} max={isTransitionKind(params.kind) ? 8000 : 2400} step={10} onChange={(decayMs) => update({ decayMs })} />
          <SliderField label="Панч / Щелчок" value={params.punch} min={0} max={1} step={0.02} pct onChange={(punch) => update({ punch })} />
          <SliderField label="Шум / Песок" value={params.noise} min={0} max={1} step={0.02} pct onChange={(noise) => update({ noise })} />
          <SliderField label="Металл (FM)" value={params.fmAmount} min={0} max={1} step={0.02} pct onChange={(fmAmount) => update({ fmAmount })} />
          <SliderField label="Фильтр · Гц" value={params.cutoffHz} min={120} max={18000} step={20} onChange={(cutoffHz) => update({ cutoffHz })} />
          <SliderField label="Резонанс" value={params.resonance} min={0.5} max={16} step={0.2} onChange={(resonance) => update({ resonance })} />
          <SliderField label="Перегруз (Drive)" value={params.drive} min={0} max={1} step={0.02} pct onChange={(drive) => update({ drive })} />
          <SliderField label="Bitcrush (Lo-Fi)" value={params.bitcrush} min={0} max={1} step={0.02} pct onChange={(bitcrush) => update({ bitcrush })} />
        </div>
      </div>
    </div>
  );
}

function SliderField({
  label, value, min, max, step, pct, onChange,
}: {
  label: string; value: number; min: number; max: number; step: number; pct?: boolean; onChange: (n: number) => void;
}) {
  return (
    <label className="grid gap-0.5">
      <span className="flex justify-between text-[10px] text-mute">
        <span>{label}</span>
        <strong className="font-mono text-ink">{pct ? `${Math.round(value * 100)}%` : Math.round(value * 10) / 10}</strong>
      </span>
      <input
        type="range"
        className="bc-range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}
