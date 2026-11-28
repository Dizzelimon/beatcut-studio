import { useEffect, useRef, useState } from 'react';
import { AudioLines, Download, Play, Plus, Square, Upload } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { INSTRUMENT_PRESETS, initialSequence, MAX_INSTRUMENT_BARS, renderInstrument, STEPS_PER_BAR } from '@audio/InstrumentEngine';
import { encodeWav16 } from '@audio/WavExporter';
import { midiToNoteName, scaleDegreeToMidi } from '@audio/dsp/MusicTheory';
import { clamp, createClipDefaults } from '@shared/defaults';
import type { InstrumentNote, InstrumentPatch, InstrumentSequence, OscillatorSettings } from '@shared/types/instrument';
import { findClipInProject, useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { toast, useUIStore } from '@store/useUIStore';
import { importFromDialog, registerGeneratedBuffer } from '../../services/mediaService';
import { saveAudioExport } from '../../services/projectService';
import { transportStop } from '../../services/audioRuntime';

const WAVES = { sine: 'Синус', triangle: 'Треугольник', sawtooth: 'Пила', square: 'Квадрат', off: 'Выкл.' } as const;
const FILTERS = { lowpass: 'Низкие частоты', highpass: 'Высокие частоты', bandpass: 'Полоса' } as const;
const CONTROL = 'min-w-0 rounded-lg border border-line bg-bg px-2 py-1.5 text-xs text-ink';
const BUTTON = 'inline-flex items-center gap-1.5 rounded-lg bg-panel2 px-2.5 py-1.5 text-xs font-semibold hover:bg-line disabled:opacity-45';

type PatchNumber = {
  [Key in keyof InstrumentPatch]-?: InstrumentPatch[Key] extends number ? Key : never;
}[keyof InstrumentPatch];

const PARAMETERS: readonly [PatchNumber, string, number, number, number][] = [
  ['attackMs', 'Атака · мс', 1, 600, 1], ['decayMs', 'Спад · мс', 4, 1000, 1],
  ['sustain', 'Удержание', 0, 1, .01], ['releaseMs', 'Затухание · мс', 8, 2000, 1],
  ['cutoffHz', 'Частота среза · Гц', 30, 18000, 10], ['resonance', 'Резонанс', 0, 18, .1],
  ['drive', 'Насыщение', 0, 1, .01], ['glideSemitones', 'Начальный сдвиг · п/т', -24, 36, 1],
  ['volume', 'Уровень инструмента', 0, 1, .01],
];

export function InstrumentPanel() {
  const project = useProjectStore((s) => s.project);
  const session = useProjectStore((s) => s.session);
  const selectedId = useUIStore((s) => s.selectedClipIds[0]);
  const selectedTrackId = useUIStore((s) => s.selectedTrackId);
  const selected = selectedId ? findClipInProject(project, selectedId) : null;
  const asset = project.assets.find(({ id }) => id === selected?.clip.assetId);
  const [sequence, setSequence] = useState<InstrumentSequence>(initialSequence);
  const [octave, setOctave] = useState(4);
  const [noteLength, setNoteLength] = useState(2);
  const [velocity, setVelocity] = useState(.78);
  const [activeNote, setActiveNote] = useState<{ midi: number; startStep: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const request = useRef(0);
  const engine = AudioEngine.instance;
  const beatsPerBar = project.timeSignature[0] || 4;
  const steps = sequence.bars * STEPS_PER_BAR;
  const selectedNote = activeNote && sequence.notes.find((note) => note.midi === activeNote.midi && note.startStep === activeNote.startStep);

  useEffect(() => {
    setSequence(initialSequence());
    setEditingId(null);
    setActiveNote(null);
    setOctave(4);
    return () => { request.current++; engine.stopPreview(); };
  }, [session, engine]);

  const changePatch = (fields: Partial<InstrumentPatch>): void => {
    setSequence((current) => ({ ...current, patch: { ...current.patch, ...fields } }));
  };

  const render = (value = sequence): Promise<AudioBuffer> => {
    const sample = value.patch.sampleAssetId ? engine.getBuffer(value.patch.sampleAssetId) : undefined;
    if (value.patch.sampleAssetId && !sample) throw new Error('Сэмпл для этого инструмента не загружен.');
    return renderInstrument(value, project.bpm, beatsPerBar, sample);
  };

  const audition = async (note?: number): Promise<void> => {
    const ticket = ++request.current;
    engine.stopPreview();
    if (note === undefined && previewing) { setPreviewing(false); return; }
    if (note === undefined && sequence.notes.length === 0) { toast.info('Поставь ноты в сетке или нажми «Пример».'); return; }
    try {
      transportStop();
      await engine.resume();
      const preview = note === undefined ? sequence : { ...sequence, bars: 1, notes: [{ midi: note, startStep: 0, lengthSteps: 3, velocity }] };
      const buffer = await render(preview);
      if (ticket !== request.current) return;
      setPreviewing(note === undefined);
      const duration = note === undefined ? buffer.duration : Math.min(buffer.duration, 3 * beatsPerBar * 60 / (16 * project.bpm) + sequence.patch.releaseMs / 1000);
      await engine.previewAudio(buffer, () => { if (ticket === request.current) setPreviewing(false); }, { offset: 0, duration });
    } catch (error) {
      if (ticket === request.current) {
        setPreviewing(false);
        toast.error(error instanceof Error ? error.message : 'Не получилось воспроизвести инструмент.');
      }
    }
  };

  const applyPreset = (index: number): void => {
    const preset = INSTRUMENT_PRESETS[index];
    if (!preset) return;
    setSequence((current) => ({ ...current, name: preset.name, patch: {
      ...structuredClone(preset.patch),
      sampleAssetId: current.patch.sampleAssetId, sampleRootMidi: current.patch.sampleRootMidi,
      sampleLevel: current.patch.sampleLevel, sampleLoop: current.patch.sampleLoop,
    } }));
  };

  const demo = (): void => {
    const bass = sequence.name.includes('808') || /бас|саб/i.test(sequence.name);
    const targetOctave = bass ? 2 : 4;
    const phrase = bass ? [0, 0, 3, 4] : [0, 2, 4, 2, 3, 4, 2, 0];
    const notes = phrase.map((degree, index) => ({
      midi: scaleDegreeToMidi(project.musicalScale, degree, targetOctave),
      startStep: index * (bass ? 4 : 2), lengthSteps: bass ? 3 : 2, velocity: index % 2 ? .69 : .85,
    }));
    setSequence({ ...sequence, bars: 1, notes });
    setActiveNote(null);
    setOctave(targetOctave);
  };

  const insert = async (replace: boolean): Promise<void> => {
    if (busy || !sequence.notes.length) return;
    const position = useTransportStore.getState().positionBeat;
    setBusy(true);
    try {
      const buffer = await render();
      const store = useProjectStore.getState();
      if (store.session !== session || store.project.bpm !== project.bpm) return;
      const existing = replace && editingId ? findClipInProject(store.project, editingId) : null;
      if (replace && (!existing || !store.project.assets.some((sound) => sound.id === existing.clip.assetId && sound.instrument))) {
        toast.info('Клип изменился. Выбери инструментальный клип заново.');
        return;
      }
      store.batchEdits(() => {
        const generated = registerGeneratedBuffer(sequence.name || 'Синтезатор', buffer, undefined, structuredClone(sequence));
        const clipDuration = buffer.duration * project.bpm / 60;
        if (existing) {
          store.replaceClipAsset(existing.clip.id, generated.id, generated.name);
          const maxOffset = Math.max(0, buffer.duration - .001);
          const offsetSeconds = Math.min(existing.clip.offsetSeconds, maxOffset);
          const oldAsset = store.project.assets.find(({ id }) => id === existing.clip.assetId);
          const timedLength = (oldAsset?.durationSeconds ?? 0) * project.bpm / 60;
          const durationBeats = Math.abs(existing.clip.durationBeats - timedLength) < .01 && offsetSeconds === 0
            ? clipDuration : Math.min(existing.clip.durationBeats, clipDuration - offsetSeconds * project.bpm / 60);
          store.updateClip(existing.clip.id, {
            offsetSeconds, durationBeats: existing.clip.loop ? existing.clip.durationBeats : durationBeats,
          });
        } else {
          const track = store.project.tracks.find(({ id }) => id === selectedTrackId)
            ?? store.project.tracks.find(({ type }) => type === 'melody');
          const trackId = track?.id ?? store.addTrack('melody');
          const clip = createClipDefaults(generated.id, generated.name, position, clipDuration);
          store.addClip(trackId, clip);
          useUIStore.getState().setSelection([clip.id]);
          useUIStore.getState().setSelectedTrack(trackId);
          setEditingId(clip.id);
        }
      });
      useUIStore.getState().setWelcomeOpen(false);
      toast.success(existing ? 'Ноты и звук клипа обновлены.' : 'Инструмент добавлен на таймлайн.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось собрать инструмент.');
    } finally {
      setBusy(false);
    }
  };

  const editNote = (changes: Partial<InstrumentNote>): void => {
    if (!selectedNote) return;
    const nextStart = sequence.notes.filter((note) => note.midi === selectedNote.midi && note.startStep > selectedNote.startStep)
      .reduce((nearest, note) => Math.min(nearest, note.startStep), steps);
    const lengthSteps = Math.min(changes.lengthSteps ?? selectedNote.lengthSteps, nextStart - selectedNote.startStep);
    setSequence({ ...sequence, notes: sequence.notes.map((note) => note === selectedNote ? { ...note, ...changes, lengthSteps } : note) });
  };

  return (
    <section className="flex h-full min-h-0 flex-col gap-2" aria-label="Синтезатор">
      <div className="flex flex-wrap items-center gap-1.5">
        <select aria-label="Пресет инструмента" value="" onChange={(e) => applyPreset(Number(e.target.value))} className={CONTROL}>
          <option value="" disabled>Выбрать пресет</option>
          {INSTRUMENT_PRESETS.map(({ name }, index) => <option key={name} value={index}>{name}</option>)}
        </select>
        <input aria-label="Название инструмента" className={CONTROL + ' w-36'} value={sequence.name}
          maxLength={70} onChange={(e) => setSequence({ ...sequence, name: e.target.value })} />
        <button className={BUTTON} onClick={demo}>Пример</button>
        <button className={BUTTON} onClick={() => void audition()}>{previewing ? <Square size={13} /> : <Play size={13} />}{previewing ? 'Стоп' : 'Слушать'}</button>
        <button className={BUTTON + ' bg-accent text-white'} disabled={busy || !sequence.notes.length} onClick={() => void insert(false)}><Plus size={13} /> В дорожку</button>
        {asset?.instrument && <button className={BUTTON} onClick={() => {
          if (!selected) return;
          setSequence(structuredClone(asset.instrument!));
          setActiveNote(null);
          setOctave(Math.floor((asset.instrument!.notes[0]?.midi ?? 60) / 12) - 1);
          setEditingId(selected.clip.id);
        }}>Открыть ноты клипа</button>}
        {editingId && <button className={BUTTON} disabled={busy || !sequence.notes.length} onClick={() => void insert(true)}>Обновить клип</button>}
        <button className={BUTTON} disabled={!sequence.notes.length} onClick={() => void saveAudioExport('wav',
          sequence.name, async () => encodeWav16(await render()))}><Download size={13} /> WAV</button>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_260px] gap-2">
        <div className="flex min-h-0 flex-col gap-1.5 rounded-xl bg-bg p-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-mute">
            <label>Такты <select className={CONTROL} value={sequence.bars} onChange={(e) => {
              const bars = Number(e.target.value);
              setSequence({ ...sequence, bars, notes: sequence.notes.filter((note) => note.startStep < bars * 16)
                .map((note) => ({ ...note, lengthSteps: Math.min(note.lengthSteps, bars * 16 - note.startStep) })) });
            }}>{Array.from({ length: MAX_INSTRUMENT_BARS }, (_, index) => <option key={index}>{index + 1}</option>)}</select></label>
            <label>Октава <select className={CONTROL} value={octave} onChange={(e) => setOctave(Number(e.target.value))}>
              {[1, 2, 3, 4, 5, 6, 7].map((oct) => <option key={oct}>{oct}</option>)}
            </select></label>
            <label>Длина <select className={CONTROL} value={selectedNote?.lengthSteps ?? noteLength} onChange={(e) => {
              const length = Number(e.target.value);
              if (selectedNote) editNote({ lengthSteps: Math.min(length, steps - selectedNote.startStep) });
              setNoteLength(length);
            }}>
              {[...new Set([1, 2, 3, 4, 6, 8, 12, 16, selectedNote?.lengthSteps ?? noteLength])].sort((a, b) => a - b)
                .map((length) => <option key={length} value={length}>{length} шаг.</option>)}
            </select></label>
            <label className="flex items-center gap-1">Сила <input aria-label="Сила ноты" type="range" min=".1" max="1" step=".05"
              value={selectedNote?.velocity ?? velocity} onChange={(e) => {
                const value = Number(e.target.value);
                if (selectedNote) editNote({ velocity: value });
                setVelocity(value);
              }} className="w-16 accent-accent" /></label>
            <button className={BUTTON} onClick={() => { setSequence({ ...sequence, notes: [] }); setActiveNote(null); }}>Очистить</button>
          </div>
          <p className="text-[11px] text-mute">Клик по сетке ставит или выбирает ноту. Правый клик удаляет её. Клавиши слева дают попробовать звук.</p>
          <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-line">
            <div className="min-w-max select-none">
              {Array.from({ length: 12 }, (_, index) => (octave + 1) * 12 + 11 - index).map((midi) => (
                <div key={midi} className="flex h-[21px] items-stretch">
                  <button onClick={() => void audition(midi)} className={`sticky left-0 z-10 w-12 shrink-0 border-b border-line px-2 text-left text-[10px] ${midiToNoteName(midi).includes('#') ? 'bg-bg text-mute' : 'bg-panel2 text-white'}`}>
                    {midiToNoteName(midi)}
                  </button>
                  {Array.from({ length: steps }, (_, step) => {
                    const note = sequence.notes.find((item) => item.midi === midi && step >= item.startStep && step < item.startStep + item.lengthSteps);
                    const isSelected = !!note && note === selectedNote;
                    return <button key={step} type="button" aria-label={`${midiToNoteName(midi)}, шаг ${step + 1}`}
                      aria-pressed={!!note} title={`Шаг ${step + 1}`}
                      className={`w-[24px] shrink-0 border-b border-line/70 ${step % 4 === 0 ? 'border-l border-l-mute/50' : 'border-l border-l-line/45'} ${isSelected ? 'bg-track-melody' : note ? 'bg-accent/70' : step % 8 < 4 ? 'bg-panel/80 hover:bg-panel2' : 'bg-bg hover:bg-panel2'}`}
                      onClick={() => {
                        if (note) { setActiveNote({ midi, startStep: note.startStep }); return; }
                        const nextStart = sequence.notes.filter((item) => item.midi === midi && item.startStep > step)
                          .reduce((nearest, item) => Math.min(nearest, item.startStep), steps);
                        const newNote = { midi, startStep: step, lengthSteps: Math.min(noteLength, nextStart - step), velocity };
                        setSequence({ ...sequence, notes: [...sequence.notes, newNote] });
                        setActiveNote(newNote);
                      }}
                      onContextMenu={(e) => { e.preventDefault(); if (note) setSequence({ ...sequence, notes: sequence.notes.filter((item) => item !== note) }); }}
                      onKeyDown={(e) => {
                        if (!note || e.key !== 'Delete') return;
                        e.stopPropagation();
                        setSequence({ ...sequence, notes: sequence.notes.filter((item) => item !== note) });
                      }}
                    />;
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>

        <aside className="min-h-0 space-y-2 overflow-y-auto rounded-xl bg-bg p-2">
          <div className="flex items-center gap-1.5 text-xs font-bold"><AudioLines size={14} /> Настройки тембра</div>
          {sequence.patch.oscillators.map((osc, index) => (
            <OscillatorPanel key={index} index={index} osc={osc} update={(settings) => {
              const oscillators: InstrumentPatch['oscillators'] = [...sequence.patch.oscillators];
              oscillators[index] = { ...osc, ...settings };
              changePatch({ oscillators });
            }} />
          ))}
          <label className="grid gap-1 text-[11px] text-mute">Фильтр
            <select className={CONTROL} value={sequence.patch.filter} onChange={(e) => changePatch({ filter: e.target.value as InstrumentPatch['filter'] })}>
              {Object.entries(FILTERS).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-1">
            {PARAMETERS.map(([id, label, min, max, step]) => (
              <InstrumentNumber key={id} label={label} min={min} max={max} step={step} value={sequence.patch[id]}
                onChange={(value) => changePatch({ [id]: value })} />
            ))}
          </div>
          <div className="space-y-1 border-t border-line pt-2">
            <label className="grid gap-1 text-[11px] text-mute">Слой сэмпла
              <select className={CONTROL} value={sequence.patch.sampleAssetId ?? ''} onChange={(e) => changePatch({ sampleAssetId: e.target.value || null })}>
                <option value="">Без сэмпла</option>
                {project.assets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <button className={BUTTON} onClick={async () => {
              const [loaded] = await importFromDialog(false);
              if (loaded && useProjectStore.getState().session === session) changePatch({ sampleAssetId: loaded.id });
            }}><Upload size={13} /> Добавить свой звук</button>
            {sequence.patch.sampleAssetId && <>
              <div className="grid grid-cols-2 gap-1">
                <InstrumentNumber label="Основная нота MIDI" value={sequence.patch.sampleRootMidi} min={12} max={108} step={1}
                  onChange={(sampleRootMidi) => changePatch({ sampleRootMidi })} />
                <InstrumentNumber label="Уровень слоя" value={sequence.patch.sampleLevel} min={0} max={1} step={.01}
                  onChange={(sampleLevel) => changePatch({ sampleLevel })} />
              </div>
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={sequence.patch.sampleLoop}
                onChange={(e) => changePatch({ sampleLoop: e.target.checked })} className="accent-accent" /> Повторять сэмпл в ноте</label>
            </>}
          </div>
        </aside>
      </div>
    </section>
  );
}

function InstrumentNumber({ label, value, min, max, step, onChange }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void;
}) {
  return <label className="grid gap-1 text-[10px] text-mute">{label}
    <input className={CONTROL + ' w-full'} type="number" min={min} max={max} step={step} key={value} defaultValue={value}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      onBlur={(e) => {
        const next = e.currentTarget.valueAsNumber;
        e.currentTarget.value = String(value);
        if (Number.isFinite(next) && next !== value) onChange(clamp(next, min, max));
      }} />
  </label>;
}

function OscillatorPanel({ index, osc, update }: { index: number; osc: OscillatorSettings; update: (value: Partial<OscillatorSettings>) => void }) {
  return <div className="space-y-1 rounded-lg bg-panel p-1.5">
    <label className="grid gap-1 text-[11px] text-mute">Генератор {index + 1}
      <select className={CONTROL} value={osc.wave} onChange={(e) => update({ wave: e.target.value as OscillatorSettings['wave'] })}>
        {Object.entries(WAVES).map(([wave, label]) => <option key={wave} value={wave}>{label}</option>)}
      </select>
    </label>
    <div className="grid grid-cols-3 gap-1">
      <InstrumentNumber label="Уровень" value={osc.level} min={0} max={1} step={.01} onChange={(level) => update({ level })} />
      <InstrumentNumber label="Октава" value={osc.octave} min={-3} max={3} step={1} onChange={(octave) => update({ octave: Math.round(octave) })} />
      <InstrumentNumber label="Центы" value={osc.detune} min={-100} max={100} step={1} onChange={(detune) => update({ detune })} />
    </div>
  </div>;
}
