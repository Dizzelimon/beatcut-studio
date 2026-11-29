import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Lock, Play, Plus, Square, Upload } from 'lucide-react';
import { INSTRUMENT_PRESETS, initialSequence, MAX_INSTRUMENT_BARS, STEPS_PER_BAR } from '@audio/InstrumentEngine';
import { getScaleNotesInRange, getScalePitchClasses, midiToNoteName, scaleDegreeToMidi } from '@audio/dsp/MusicTheory';
import type { InstrumentNote, InstrumentPatch, OscillatorSettings } from '@shared/types/instrument';
import type { SessionSnapshot, MobileSession, AudioFormat } from '../core/session';
import { findClip } from '../core/projectEdits';
import { safeName } from '../core/projectArchive';
import { saveFile } from '../core/storage';
import { NumberField, Slider, type Operation } from './TimelineEditor';

const WAVES = { sine: 'Синус', triangle: 'Треугольник', sawtooth: 'Пила', square: 'Квадрат', off: 'Выключен' } as const;
const FILTERS = { lowpass: 'Низкие частоты', highpass: 'Высокие частоты', bandpass: 'Полоса' } as const;
const NOTE_LENGTHS = [1, 2, 3, 4, 6, 8, 12, 16] as const;
const MAX_NOTES = 512;
const PARAMETERS = [
  ['attackMs', 'Атака · мс', 1, 600, 1],
  ['decayMs', 'Спад · мс', 4, 1000, 1],
  ['releaseMs', 'Затухание · мс', 8, 2000, 1],
  ['cutoffHz', 'Частота среза · Гц', 30, 18000, 10],
  ['resonance', 'Резонанс', 0, 18, 0.1],
  ['glideSemitones', 'Начальный сдвиг · полутоны', -24, 36, 1],
] as const;

export function InstrumentPanel({
  session, state, disabled, selected, openRequest, importedId, format, onImport, onProject, run,
}: {
  session: MobileSession; state: SessionSnapshot; disabled: boolean; selected: string;
  openRequest: { id: string } | null; importedId: string | null; format: AudioFormat;
  onImport: () => void; onProject: (id: string) => void; run: Operation;
}) {
  const { project, previewId } = state;
  const [sequence, setSequence] = useState(initialSequence);
  const [octave, setOctave] = useState(4);
  const [bar, setBar] = useState(0);
  const [noteLength, setNoteLength] = useState(2);
  const [velocity, setVelocity] = useState(.8);
  const [scaleLock, setScaleLock] = useState(true);
  const [playheadStep, setPlayheadStep] = useState(-1);
  const playheadTimer = useRef<number | null>(null);
  const [active, setActive] = useState<Pick<InstrumentNote, 'midi' | 'startStep'> | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const clip = findClip(project, selected)?.clip;
  const selectedAsset = project.assets.find(({ id }) => id === clip?.assetId);
  const chosen = active && sequence.notes.find((note) => note.midi === active.midi && note.startStep === active.startStep);
  const scaleNotes = getScalePitchClasses(project.musicalScale);
  const rowsMidi = useMemo(() => {
    if (scaleLock) {
      const min = (octave + 1) * 12;
      return getScaleNotesInRange(project.musicalScale, min, min + 23).map((n) => n.midi).reverse();
    }
    return Array.from({ length: 12 }, (_, index) => (octave + 1) * 12 + 11 - index);
  }, [scaleLock, octave, project.musicalScale]);
  const barStart = bar * STEPS_PER_BAR;

  useEffect(() => {
    if (previewId !== 'instrument') {
      if (playheadTimer.current) { window.clearInterval(playheadTimer.current); playheadTimer.current = null; }
      setPlayheadStep(-1);
      return;
    }
    const beatsPerBar = project.timeSignature[0] || 4;
    const stepMs = ((beatsPerBar / STEPS_PER_BAR) * 60_000) / project.bpm;
    const started = performance.now();
    const total = sequence.bars * STEPS_PER_BAR;
    playheadTimer.current = window.setInterval(() => {
      const idx = Math.floor((performance.now() - started) / stepMs);
      setPlayheadStep(idx < total ? idx : -1);
    }, 30);
    return () => {
      if (playheadTimer.current) { window.clearInterval(playheadTimer.current); playheadTimer.current = null; }
      setPlayheadStep(-1);
    };
  }, [previewId, project.bpm, project.timeSignature, sequence.bars]);
  const notesByMidi = new Map<number, InstrumentNote[]>();
  for (const note of sequence.notes) {
    if (!notesByMidi.has(note.midi)) notesByMidi.set(note.midi, []);
    notesByMidi.get(note.midi)!.push(note);
  }

  const updatePatch = (patch: Partial<InstrumentPatch>) => setSequence((current) => ({
    ...current, patch: { ...current.patch, ...patch },
  }));

  const reopen = (clipId: string) => {
    const item = findClip(session.getSnapshot().project, clipId)?.clip;
    const instrument = session.getSnapshot().project.assets.find(({ id }) => id === item?.assetId)?.instrument;
    if (!instrument) return;
    setSequence(structuredClone(instrument));
    setEditing(clipId);
    const first = instrument.notes[0];
    setBar(first ? Math.floor(first.startStep / STEPS_PER_BAR) : 0);
    setOctave(first ? Math.min(7, Math.max(0, Math.floor(first.midi / 12) - 1)) : 4);
    setActive(null);
  };

  useEffect(() => {
    if (openRequest) reopen(openRequest.id);
  }, [openRequest]);

  useEffect(() => {
    if (importedId) updatePatch({ sampleAssetId: importedId });
  }, [importedId]);

  const setPreset = (index: number) => {
    const preset = INSTRUMENT_PRESETS[index];
    if (!preset) return;
    setSequence(({ patch, ...current }) => ({
      ...current, name: preset.name,
      patch: { ...structuredClone(preset.patch), sampleAssetId: patch.sampleAssetId,
        sampleRootMidi: patch.sampleRootMidi, sampleLevel: patch.sampleLevel, sampleLoop: patch.sampleLoop },
    }));
  };

  const example = () => {
    const bass = /808|бас|саб/i.test(sequence.name);
    const targetOctave = bass ? 2 : 4;
    const degrees = bass ? [0, 0, 3, 4] : [0, 2, 4, 2, 3, 4, 2, 0];
    setSequence({ ...sequence, bars: 1, notes: degrees.map((degree, index) => ({
      midi: scaleDegreeToMidi(project.musicalScale, degree, targetOctave),
      startStep: index * (bass ? 4 : 2), lengthSteps: bass ? 3 : 2, velocity: index % 2 ? .7 : .87,
    })) });
    setBar(0);
    setOctave(targetOctave);
    setActive(null);
  };

  const stampChords = (kind: 'triad' | 'seventh' | 'arp') => {
    const prog = [0, 3, 4, 2];
    const notes: InstrumentNote[] = [];
    prog.forEach((rootDeg, idx) => {
      const baseStep = idx * 4;
      const chordDegs = kind === 'seventh' ? [rootDeg, rootDeg + 2, rootDeg + 4, rootDeg + 6] : [rootDeg, rootDeg + 2, rootDeg + 4];
      chordDegs.forEach((deg, voiceIdx) => {
        const midi = scaleDegreeToMidi(project.musicalScale, deg, octave);
        notes.push(kind === 'arp'
          ? { midi, startStep: baseStep + voiceIdx, lengthSteps: 1, velocity: 0.82 }
          : { midi, startStep: baseStep, lengthSteps: 4, velocity: 0.72 });
      });
    });
    setSequence({ ...sequence, bars: 1, notes });
    setBar(0);
    setActive(null);
  };

  const endOfNote = (midi: number, at: number) => (notesByMidi.get(midi) ?? [])
    .filter((note) => note.startStep > at)
    .reduce((end, note) => Math.min(end, note.startStep), sequence.bars * STEPS_PER_BAR);
  const updateNote = (changes: Partial<InstrumentNote>) => {
    if (!chosen) return;
    const lengthSteps = Math.min(changes.lengthSteps ?? chosen.lengthSteps, endOfNote(chosen.midi, chosen.startStep) - chosen.startStep);
    setSequence({ ...sequence, notes: sequence.notes.map((note) => note === chosen ? { ...note, ...changes, lengthSteps } : note) });
  };
  const removeNote = () => {
    if (!chosen) return;
    setSequence({ ...sequence, notes: sequence.notes.filter((note) => note !== chosen) });
    setActive(null);
  };
  const addToTrack = (replace?: string) => void run(async () => {
    const id = await session.addInstrument(sequence, replace);
    setEditing(id);
    onProject(id);
    return replace ? 'Ноты и звук клипа обновлены.' : 'Инструмент добавлен на таймлайн.';
  });

  return <>
    <section className="panel project-panel" aria-label="Инструмент">
      <div className="fields">
        <label>Пресет<select aria-label="Пресет инструмента" value="" disabled={disabled} onChange={(e) => setPreset(Number(e.target.value))}>
          <option value="" disabled>Выбрать тембр</option>
          {INSTRUMENT_PRESETS.map(({ name }, index) => <option key={name} value={index}>{name}</option>)}
        </select></label>
        <label>Название<input value={sequence.name} disabled={disabled} maxLength={80}
          onChange={(e) => setSequence({ ...sequence, name: e.target.value })} /></label>
      </div>
      <div className="toolbar">
        <button className="secondary" disabled={disabled} onClick={example}>Пример</button>
        <label style={{ minWidth: 130 }}><select aria-label="Штамп аккордов" value="" disabled={disabled}
          onChange={(e) => stampChords(e.target.value as 'triad' | 'seventh' | 'arp')}>
          <option value="" disabled>Штамп аккордов…</option>
          <option value="triad">Аккорды</option>
          <option value="seventh">Септаккорды (лоу-фай)</option>
          <option value="arp">Арпеджио</option>
        </select></label>
        <button type="button" className="secondary" aria-pressed={scaleLock}
          onClick={() => setScaleLock((v) => !v)}><Lock size={15} /> Только в тон</button>
        <button className="primary" disabled={disabled || !sequence.notes.length}
          onClick={() => void run(() => session.previewInstrument(sequence))}>
          {previewId === 'instrument' ? <Square size={16} /> : <Play size={16} />}
          {previewId === 'instrument' ? 'Стоп' : 'Слушать мелодию'}
        </button>
        <button className="secondary" disabled={disabled || !sequence.notes.length} onClick={() => addToTrack()}><Plus size={16} /> В проект</button>
        {selectedAsset?.instrument && <button className="secondary" disabled={disabled} onClick={() => reopen(selected)}>Открыть ноты клипа</button>}
        {editing && findClip(project, editing) && <button className="secondary" disabled={disabled || !sequence.notes.length}
          onClick={() => addToTrack(editing)}>Обновить клип</button>}
        <button className="secondary" aria-label={`Экспорт мелодии ${format.toUpperCase()}`} disabled={disabled || !sequence.notes.length}
          onClick={() => void run(async () => saveFile(`${safeName(sequence.name)}.${format}`,
            format === 'mp3' ? 'audio/mpeg' : 'audio/wav', await session.exportInstrument(sequence, format)))}>
          <Download size={16} /> {format.toUpperCase()}
        </button>
      </div>
    </section>

    <section className="panel project-panel" aria-label="Редактор нот">
      <h2>Ноты</h2>
      <p className="muted">Коснись клетки, чтобы поставить или выбрать ноту. Клавиша слева проигрывает её.</p>
      <div className="fields">
        <label>Октава<select value={octave} onChange={(e) => setOctave(Number(e.target.value))}>
          {Array.from({ length: 8 }, (_, index) => <option key={index} value={index}>{index}</option>)}
        </select></label>
        <label>Тактов в мелодии<select value={sequence.bars} onChange={(e) => {
          const bars = Number(e.target.value);
          const end = bars * STEPS_PER_BAR;
          setBar(Math.min(bar, bars - 1));
          setSequence({ ...sequence, bars, notes: sequence.notes.filter((note) => note.startStep < end)
            .map((note) => ({ ...note, lengthSteps: Math.min(note.lengthSteps, end - note.startStep) })) });
        }}>{Array.from({ length: MAX_INSTRUMENT_BARS }, (_, index) => <option key={index}>{index + 1}</option>)}</select></label>
      </div>
      {sequence.bars > 1 && <div className="toolbar" aria-label="Такт редактора">
        {Array.from({ length: sequence.bars }, (_, index) => <button key={index} className="secondary"
          aria-pressed={bar === index} onClick={() => setBar(index)}>Такт {index + 1}</button>)}
      </div>}
      <div className="piano-scroll" aria-label="Сетка нот">
        <div className="piano-board">
          <div className="piano-row piano-header"><span />{Array.from({ length: STEPS_PER_BAR }, (_, index) =>
            <span key={index}>{index + 1}</span>)}</div>
          {rowsMidi.map((midi) =>
            <div className="piano-row" key={midi}>
              <button className={`piano-key ${scaleNotes.has(midi % 12) ? 'in-scale' : ''}`} disabled={disabled}
                onClick={() => void session.playLiveSynth(midi, sequence.patch, velocity)}>{midiToNoteName(midi)}</button>
              {Array.from({ length: STEPS_PER_BAR }, (_, step) => {
                const absolute = barStart + step;
                const item = notesByMidi.get(midi)?.find(({ startStep, lengthSteps }) =>
                  absolute >= startStep && absolute < startStep + lengthSteps);
                return <button key={step}
                  className={`piano-cell ${item ? 'placed' : ''} ${item && item === chosen ? 'chosen' : ''} ${playheadStep === absolute ? 'playing-col' : ''}`}
                  aria-label={`${midiToNoteName(midi)}, шаг ${absolute + 1}`} aria-pressed={!!item} disabled={disabled}
                  onClick={() => {
                    if (item) { setActive(item); return; }
                    if (sequence.notes.length >= MAX_NOTES) return;
                    const note = { midi, startStep: absolute, lengthSteps: Math.min(noteLength, endOfNote(midi, absolute) - absolute), velocity };
                    setSequence({ ...sequence, notes: [...sequence.notes, note] });
                    setActive(note);
                    void session.playLiveSynth(midi, sequence.patch, velocity);
                  }} />;
              })}
            </div>)}
        </div>
      </div>
      <fieldset disabled={disabled}>
        <div className="fields">
          <label>Длина ноты<select value={chosen?.lengthSteps ?? noteLength} onChange={(e) => {
            const lengthSteps = Number(e.target.value);
            setNoteLength(lengthSteps);
            updateNote({ lengthSteps });
          }}>{[...new Set([...NOTE_LENGTHS, chosen?.lengthSteps ?? noteLength])].sort((a, b) => a - b)
            .map((length) => <option value={length} key={length}>{length} шаг.</option>)}</select></label>
          <Slider label="Сила ноты" min={0.05} value={chosen?.velocity ?? velocity} onValue={(value) => {
            setVelocity(value);
            updateNote({ velocity: value });
          }} />
        </div>
        <div className="toolbar">
          {chosen && <button className="secondary" onClick={removeNote}>Удалить ноту</button>}
          <button className="secondary" disabled={!sequence.notes.length} onClick={() => {
            setSequence({ ...sequence, notes: [] }); setActive(null);
          }}>Очистить сетку</button>
        </div>
      </fieldset>
    </section>

    <details className="panel project-panel">
      <summary>Свой сэмпл и тембр</summary>
      <fieldset disabled={disabled}>
        <label>Слой сэмпла<select value={sequence.patch.sampleAssetId ?? ''} onChange={(e) =>
          updatePatch({ sampleAssetId: e.target.value || null })}>
          <option value="">Без сэмпла</option>
          {project.assets.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <button className="secondary" onClick={onImport}><Upload size={16} /> Добавить свой звук</button>
        {sequence.patch.sampleAssetId && <>
          <div className="fields">
            <NumberField label="Нота сэмпла · MIDI" value={sequence.patch.sampleRootMidi} min={12} max={108} step={1}
              onValue={(sampleRootMidi) => updatePatch({ sampleRootMidi: Math.round(sampleRootMidi) })} />
            <Slider label="Уровень слоя" value={sequence.patch.sampleLevel} onValue={(sampleLevel) => updatePatch({ sampleLevel })} />
          </div>
          <label className="check-line"><input type="checkbox" checked={sequence.patch.sampleLoop}
            onChange={(e) => updatePatch({ sampleLoop: e.target.checked })} /> Повторять сэмпл внутри ноты</label>
        </>}
        {sequence.patch.oscillators.map((osc, index) => <Oscillator key={index} index={index} osc={osc} set={(patch) => {
          const oscillators: InstrumentPatch['oscillators'] = [...sequence.patch.oscillators];
          oscillators[index] = { ...osc, ...patch };
          updatePatch({ oscillators });
        }} />)}
        <label>Фильтр<select value={sequence.patch.filter} onChange={(e) => updatePatch({ filter: e.target.value as InstrumentPatch['filter'] })}>
          {Object.entries(FILTERS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <div className="fields">{PARAMETERS.map(([id, label, min, max, step]) =>
          <NumberField key={id} label={label} value={sequence.patch[id]} min={min} max={max} step={step}
            onValue={(value) => updatePatch({ [id]: value })} />)}</div>
        <Slider label="Удержание" value={sequence.patch.sustain} onValue={(sustain) => updatePatch({ sustain })} />
        <Slider label="Насыщение" value={sequence.patch.drive} onValue={(drive) => updatePatch({ drive })} />
        <Slider label="Громкость инструмента" value={sequence.patch.volume} onValue={(volume) => updatePatch({ volume })} />
      </fieldset>
    </details>
  </>;
}

function Oscillator({ index, osc, set }: { index: number; osc: OscillatorSettings; set: (patch: Partial<OscillatorSettings>) => void }) {
  return <div className="panel project-panel">
    <label>Генератор {index + 1}<select value={osc.wave} onChange={(e) => set({ wave: e.target.value as OscillatorSettings['wave'] })}>
      {Object.entries(WAVES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select></label>
    <div className="fields">
      <NumberField label="Октава генератора" value={osc.octave} min={-3} max={3} step={1} onValue={(octave) => set({ octave: Math.round(octave) })} />
      <NumberField label="Расстройка · центы" value={osc.detune} min={-100} max={100} step={1} onValue={(detune) => set({ detune })} />
    </div>
    <Slider label="Уровень генератора" value={osc.level} onValue={(level) => set({ level })} />
  </div>;
}
