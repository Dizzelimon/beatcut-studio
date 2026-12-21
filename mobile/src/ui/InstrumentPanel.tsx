import { t as translate } from './language';
import type { EditorPreferences } from '../core/editorPreferences';
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { Download, Lock, Paintbrush, Play, Plus, Square, Upload } from 'lucide-react';
import { INSTRUMENT_PRESETS, initialSequence, STEPS_PER_BAR } from '@audio/InstrumentEngine';
import { parseMidiFile, exportMidiFile } from '@audio/MidiFileIO';
import { accompanyMelodyAsync, assembleProjectFromSong, releaseComposerPreview } from '@audio/autocomposer/engine';
import { defaultCompositionConfig } from '@audio/autocomposer/types';
import { getScaleNotesInRange, getScalePitchClasses, midiToNoteName, scaleDegreeToMidi } from '@audio/dsp/MusicTheory';
import type { InstrumentNote, InstrumentPatch, OscillatorSettings } from '@shared/types/instrument';
import type { SessionSnapshot, MobileSession, AudioFormat } from '../core/session';
import { findClip } from '../core/projectEdits';
import { safeName } from '../core/projectArchive';
import { saveFile } from '../core/storage';
import { SampleEditor } from './SampleEditor';
import { NumberField, Slider, type Operation } from './TimelineEditor';

const WAVES = { sine: 'Синус', triangle: 'Треугольник', sawtooth: 'Пила', square: 'Квадрат', off: 'Выключен' } as const;
const FILTERS = { lowpass: 'Низкие частоты', highpass: 'Высокие частоты', bandpass: 'Полоса' } as const;
const NOTE_LENGTHS = [1, 2, 3, 4, 6, 8, 12, 16] as const;
const MAX_NOTES = 8192;
const COMPUTER_KEYS = ['KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyV', 'KeyG', 'KeyB', 'KeyH', 'KeyN', 'KeyJ', 'KeyM',
  'KeyQ', 'Digit2', 'KeyW', 'Digit3', 'KeyE', 'KeyR', 'Digit5', 'KeyT', 'Digit6', 'KeyY', 'Digit7', 'KeyU'];
interface PianoPoint { midi: number; step: number }

function cellAt(target: Element | null): PianoPoint | null {
  const cell = target?.closest<HTMLElement>('[data-note-step]');
  return cell ? { midi: Number(cell.dataset.noteMidi), step: Number(cell.dataset.noteStep) } : null;
}
const PARAMETERS = [
  ['attackMs', 'Атака · мс', 1, 600, 1],
  ['decayMs', 'Спад · мс', 4, 1000, 1],
  ['releaseMs', 'Затухание · мс', 8, 2000, 1],
  ['cutoffHz', 'Частота среза · Гц', 30, 18000, 10],
  ['resonance', 'Резонанс', 0, 18, 0.1],
  ['glideSemitones', 'Начальный сдвиг · полутоны', -24, 36, 1],
] as const;

export function InstrumentPanel({
  session, state, disabled, selected, openRequest, importedId, format, visible, preferences, onImport, onProject, run,
}: {
  session: MobileSession; state: SessionSnapshot; disabled: boolean; selected: string;
  openRequest: { id: string } | null; importedId: string | null; format: AudioFormat;
  visible: boolean; preferences: EditorPreferences;
  onImport: () => void; onProject: (id: string) => void; run: Operation;
}) {
  const { project, previewId } = state;
  const midiFile = useRef<HTMLInputElement>(null);
  const [sequence, setSequence] = useState(initialSequence);
  const [octave, setOctave] = useState(4);
  const [bar, setBar] = useState(0);
  const [noteLength, setNoteLength] = useState(2);
  const [velocity, setVelocity] = useState(.8);
  const [scaleLock, setScaleLock] = useState(false);
  const [tool, setTool] = useState<'draw' | 'brush' | 'select'>('draw');
  const brush = tool === 'brush';
  const [marked, setMarked] = useState<Set<InstrumentNote>>(new Set());
  const selectedNotes = useMemo(() => new Set(sequence.notes.filter(n => marked.has(n))), [marked, sequence.notes]);
  const editedClip = useRef<ReturnType<typeof findClip>>(undefined);
  function switchTool(next: typeof tool) {
    setTool(next);
    setMarked(new Set());
    setActive(null);
  }
  const [pitchHint, setPitchHint] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const sequenceRef = useRef(sequence);
  sequenceRef.current = sequence;
  const paintRef = useRef<{ pointer: number; last: PianoPoint; visited: Set<string> } | null>(null);
  const notesPlaying = useRef(new Map<string, { midi: number; stop?: () => void }>());
  const [pressed, setPressed] = useState<ReadonlySet<number>>(new Set());
  const [playheadStep, setPlayheadStep] = useState(-1);
  const playheadTimer = useRef<number | null>(null);
  const [active, setActive] = useState<Pick<InstrumentNote, 'midi' | 'startStep'> | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const clip = findClip(project, selected)?.clip;
  const selectedAsset = project.assets.find(({ id }) => id === clip?.assetId);
  const chosen = active && sequence.notes.find((note) => note.midi === active.midi && note.startStep === active.startStep);
  const scaleNotes = getScalePitchClasses(project.musicalScale);
  const baseMidi = (octave + 1) * 12;
  useEffect(() => { if (!preferences.keyboardPiano) releaseAll(); }, [preferences.keyboardPiano]);
  const keyboardLength = Math.min(128 - baseMidi, preferences.pianoOctaves * 12);
  const rowsMidi = useMemo(() => {
    if (scaleLock) {
      const min = (octave + 1) * 12;
      return getScaleNotesInRange(project.musicalScale, min, min + keyboardLength - 1).map((n) => n.midi).reverse();
    }
    return Array.from({ length: keyboardLength }, (_, index) => (octave + 1) * 12 + keyboardLength - 1 - index);
  }, [scaleLock, octave, project.musicalScale, keyboardLength]);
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
    const instrument = item?.midiData ?? session.getSnapshot().project.assets.find(({ id }) => id === item?.assetId)?.instrument;
    if (!instrument) return;
    switchTool('draw');
    editedClip.current = findClip(session.getSnapshot().project, clipId);
    setSequence(structuredClone(instrument));
    if (instrument.patch.sampleAssetId || instrument.notes.some(({ midi }) => !scaleNotes.has(midi % 12))) setScaleLock(false);
    setEditing(clipId);
    const first = instrument.notes[0];
    setBar(first ? Math.floor(first.startStep / STEPS_PER_BAR) : 0);
    setOctave(first ? Math.min(9, Math.max(-1, Math.floor(first.midi / 12) - 1)) : 4);
    setActive(null);
  };

  useEffect(() => {
    if (openRequest) reopen(openRequest.id);
  }, [openRequest]);

  function assignSample(id: string | null) {
    releaseAll();
    if (!id) {
      const patch = sequenceRef.current.patch;
      updatePatch({ sampleAssetId: null, ...(patch.oscillators.every((osc) => osc.wave === 'off')
        ? { oscillators: initialSequence().patch.oscillators } : {}) });
      setPitchHint('');
      return;
    }
    const midi = session.tuneSample(id);
    const [first, second] = sequenceRef.current.patch.oscillators;
    updatePatch({
      sampleAssetId: id, sampleRootMidi: midi ?? 60, sampleLevel: 1, sampleLoop: false,
      oscillators: [{ ...first, wave: 'off' }, { ...second, wave: 'off' }],
      attackMs: 3, sustain: 1, releaseMs: 95, filter: 'lowpass', cutoffHz: 18000, resonance: .4, drive: 0,
    });
    setScaleLock(false);
    if (midi !== null) setOctave(Math.min(9, Math.max(-1, Math.floor(midi / 12) - 1)));
    setPitchHint(midi === null ? 'Основную ноту можно указать вручную.' : `Основная нота — ${midiToNoteName(midi)}.`);
  }

  useEffect(() => {
    if (importedId) assignSample(importedId);
  }, [importedId]);

  const audiblePatch = () => ({ ...sequenceRef.current.patch, volume: sequenceRef.current.patch.volume * preferences.pianoGain });
  const audition = (midi: number) => {
    if (!disabled) void session.playLiveSynth(midi, audiblePatch(), velocity).catch(() => undefined);
  };
  function refreshVoices() {
    setPressed(new Set([...notesPlaying.current.values()].map(({ midi }) => midi)));
  }
  function release(id: string) {
    notesPlaying.current.get(id)?.stop?.();
    notesPlaying.current.delete(id);
    refreshVoices();
  }
  function releaseAll() {
    for (const voice of notesPlaying.current.values()) voice.stop?.();
    notesPlaying.current.clear();
    refreshVoices();
  }
  function press(id: string, midi: number) {
    if (disabled) return;
    release(id);
    const voice: { midi: number; stop?: () => void } = { midi };
    notesPlaying.current.set(id, voice);
    refreshVoices();
    void session.playLiveSynth(midi, audiblePatch(), velocity, 15).then((stop) => {
      if (notesPlaying.current.get(id) === voice) voice.stop = stop;
      else stop();
    }).catch(() => { if (notesPlaying.current.get(id) === voice) release(id); });
  }

  useEffect(() => {
    if (!visible || disabled) { releaseAll(); return; }
    const hide = () => releaseAll();
    window.addEventListener('blur', hide);
    window.addEventListener('beatcut-background', hide);
    return () => {
      window.removeEventListener('blur', hide);
      window.removeEventListener('beatcut-background', hide);
      hide();
    };
  }, [visible, disabled]);

  useEffect(() => {
    if (!visible || !preferences.keyboardPiano || disabled) return;
    const down = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || !root.current?.contains(document.activeElement)
        || e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable="true"]')) return;
      const offset = COMPUTER_KEYS.indexOf(e.code);
      if (offset < 0 || offset >= keyboardLength) return;
      e.preventDefault();
      if (!e.repeat && (!scaleLock || scaleNotes.has((baseMidi + offset) % 12))) press(e.code, baseMidi + offset);
    };
    const up = (e: KeyboardEvent) => { if (notesPlaying.current.has(e.code)) release(e.code); };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
    };
  });

  function placeNotes(cells: PianoPoint[]) {
    if (disabled) return;
    const original = sequenceRef.current;
    const notes = [...original.notes];
    let chosen: InstrumentNote | undefined;
    for (const { midi, step } of cells) {
      const previous = notes.find((note) => note.midi === midi && step >= note.startStep && step < note.startStep + note.lengthSteps);
      if (previous) { chosen = previous; continue; }
      if (notes.length >= MAX_NOTES || step < 0 || step >= original.bars * STEPS_PER_BAR) continue;
      const end = notes.filter((note) => note.midi === midi && note.startStep > step)
        .reduce((limit, note) => Math.min(limit, note.startStep), original.bars * STEPS_PER_BAR);
      chosen = { midi, startStep: step, lengthSteps: Math.min(noteLength, end - step), velocity };
      notes.push(chosen);
    }
    if (original.notes.length !== notes.length) {
      sequenceRef.current = { ...original, notes };
      setSequence(sequenceRef.current);
    }
    if (chosen) { setActive(chosen); if (preferences.previewNotes) audition(chosen.midi); }
  }

  function beginPaint(event: PointerEvent<HTMLDivElement>) {
    if (!brush || paintRef.current || event.button !== 0 || disabled) return;
    const cell = cellAt(event.target as Element);
    if (!cell) return;
    paintRef.current = { pointer: event.pointerId, last: cell, visited: new Set([`${cell.midi}:${cell.step}`]) };
    event.currentTarget.setPointerCapture(event.pointerId);
    placeNotes([cell]);
  }

  function movePaint(event: PointerEvent<HTMLDivElement>) {
    const gesture = paintRef.current;
    if (!gesture || gesture.pointer !== event.pointerId) return;
    const target = document.elementFromPoint(event.clientX, event.clientY);
    const cell = event.currentTarget.contains(target) ? cellAt(target) : null;
    if (!cell) return;
    const row = rowsMidi.indexOf(gesture.last.midi);
    const dy = rowsMidi.indexOf(cell.midi) - row;
    const dx = cell.step - gesture.last.step;
    const length = Math.max(Math.abs(dx), Math.abs(dy));
    const crossed: PianoPoint[] = [];
    for (let i = 1; i <= length; i++) {
      const midi = rowsMidi[row + Math.round(dy * i / length)];
      const step = gesture.last.step + Math.round(dx * i / length);
      const key = `${midi}:${step}`;
      if (!gesture.visited.has(key)) { crossed.push({ midi, step }); gesture.visited.add(key); }
    }
    gesture.last = cell;
    if (crossed.length) placeNotes(crossed);
  }

  function endPaint(event: PointerEvent<HTMLDivElement>) {
    if (paintRef.current?.pointer === event.pointerId) paintRef.current = null;
  }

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
        if (midi > 127) return;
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
    if (replace && findClip(session.getSnapshot().project, replace)?.clip !== editedClip.current?.clip)
      throw Error('Клип изменился. Открой его ноты заново или добавь копию.');
    const id = await session.addInstrument(sequence, replace);
    editedClip.current = findClip(session.getSnapshot().project, id);
    setEditing(id);
    onProject(id);
    return replace ? 'Ноты и звук клипа обновлены.' : 'Инструмент добавлен на таймлайн.';
  });

  return <div className="mobile-instrument-content" ref={root}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) releaseAll(); }}>
    <section className="panel project-panel" aria-label={translate("Инструмент")}>
      <div className="fields">
        <label>{translate("Пресет")}<select aria-label={translate("Пресет инструмента")} value="" disabled={disabled} onChange={(e) => setPreset(Number(e.target.value))}>
          <option value="" disabled>{translate("Выбрать тембр")}</option>
          {INSTRUMENT_PRESETS.map(({ name }, index) => <option key={name} value={index}>{name}</option>)}
        </select></label>
        <label>{translate("Название")}<input value={sequence.name} disabled={disabled} maxLength={80}
          onChange={(e) => setSequence({ ...sequence, name: e.target.value })} /></label>
      </div>
      <div className="toolbar">
        <input hidden ref={midiFile} type="file" accept=".mid,.midi,audio/midi,audio/x-midi" aria-label={translate("Файл MIDI")}
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (!file) return;
            void run(async () => {
              if (file.size > 4 * 1024 * 1024) throw Error('Выбери MIDI до 4 МБ.');
              const { notes, bars, bpm } = parseMidiFile(new Uint8Array(await file.arrayBuffer()));
              if (!notes.length) throw Error('В файле нет доступных нот.');
              if (sequence.notes.length && !confirm('Заменить ноты в редакторе импортированными?')) return;
              setSequence({ ...sequence, name: file.name.replace(/\.midi?$/i, ''), notes, bars, stepBeats: .25 });
              switchTool('draw');
              setEditing(null); setBar(Math.floor(notes[0].startStep / STEPS_PER_BAR)); setScaleLock(false);
              setOctave(Math.min(9, Math.max(-1, Math.floor(notes[0].midi / 12) - 1)));
              return `Импортировано нот: ${notes.length}. ${bpm ? 'Темп файла ' + bpm + ' BPM. ' : ''}Темп проекта сохранён.`;
            });
          }} />
        <button className="secondary" disabled={disabled} onClick={() => midiFile.current?.click()}>{translate('Импорт MIDI')}</button>
        <button className="secondary" disabled={disabled} onClick={example}>{translate("Пример")}</button>
        <label style={{ minWidth: 130 }}><select aria-label={translate("Штамп аккордов")} value="" disabled={disabled}
          onChange={(e) => stampChords(e.target.value as 'triad' | 'seventh' | 'arp')}>
          <option value="" disabled>{translate("Штамп аккордов…")}</option>
          <option value="triad">{translate("Аккорды")}</option>
          <option value="seventh">{translate("Септаккорды (лоу-фай)")}</option>
          <option value="arp">{translate("Арпеджио")}</option>
        </select></label>
        <button type="button" className="secondary" aria-pressed={scaleLock}
          onClick={() => setScaleLock((v) => !v)}><Lock size={15} /> {translate("Только в тон")}</button>
        <button className="primary" disabled={disabled || !sequence.notes.length}
          onClick={() => void run(() => session.previewInstrument(sequence))}>
          {previewId === 'instrument' ? <Square size={16} /> : <Play size={16} />}
          {previewId === 'instrument' ? translate('Стоп') : translate('Слушать мелодию')}
        </button>
        <button className="secondary" disabled={disabled || !sequence.notes.length} onClick={() => addToTrack()}><Plus size={16} /> {translate("В проект")}</button>
        {(clip?.midiData || selectedAsset?.instrument) && <button className="secondary" disabled={disabled} onClick={() => reopen(selected)}>{translate('Открыть ноты клипа')}</button>}
        {editing && findClip(project, editing) && <button className="secondary" disabled={disabled || !sequence.notes.length}
          onClick={() => addToTrack(editing)}>{translate('Обновить клип')}</button>}
        <button className="secondary" aria-label={`Экспорт мелодии ${format.toUpperCase()}`} disabled={disabled || !sequence.notes.length}
          onClick={() => void run(async () => saveFile(`${safeName(sequence.name)}.${format}`,
            format === 'mp3' ? 'audio/mpeg' : 'audio/wav', await session.exportInstrument(sequence, format)))}>
          <Download size={16} /> {format.toUpperCase()}
        </button>
      </div>
    </section>

    <section className="panel project-panel" aria-label={translate("Редактор нот")}>
      <h2>{translate("Ноты")}</h2>
      <p className="muted">{translate("Проведи пальцем по клавишам. Чтобы записать ноты, коснись сетки или включи кисть.")}</p>
      <div className="toolbar">
        <button type="button" className="secondary" aria-pressed={tool === 'draw'} disabled={disabled}
          onClick={() => switchTool('draw')}>{translate('Рисовать ноты')}</button>
        <button type="button" className="secondary" aria-pressed={brush} disabled={disabled}
          onClick={() => switchTool('brush')}><Paintbrush size={15} /> {translate('Кисть')}</button>
        <button type="button" className="secondary" aria-pressed={tool === 'select'} disabled={disabled}
          onClick={() => switchTool('select')}>{translate('Выделение нот')}</button>
        <button type="button" className="secondary" disabled={disabled} onClick={onImport}><Upload size={15} /> {translate("Добавить свой звук")}</button>
      </div>
      {tool === 'select' && <fieldset disabled={disabled}>
        <p className="muted" role="status">{translate('Выбрано нот')} · {selectedNotes.size}</p>
        <div className="toolbar">
          <button className="secondary" onClick={() => setMarked(new Set(sequence.notes.filter(n =>
            n.startStep < barStart + STEPS_PER_BAR && n.startStep + n.lengthSteps > barStart)))}>{translate('Выбрать такт')}</button>
          <button className="secondary" onClick={() => setMarked(new Set())}>{translate('Снять выделение нот')}</button>
          <button className="danger" disabled={!selectedNotes.size} onClick={() => {
            setSequence({ ...sequence, notes: sequence.notes.filter(n => !selectedNotes.has(n)) });
            setMarked(new Set());
          }}>{translate('Удалить выбранные ноты')}</button>
        </div>
      </fieldset>}
      {pitchHint && <p className="muted" role="status">{pitchHint}</p>}

      <div className="fields">
        <label>{translate('Октава')}<select value={octave} onChange={(e) => setOctave(Number(e.target.value))}>
          {Array.from({ length: 11 }, (_, i) => <option key={i} value={i - 1}>{i - 1}</option>)}
        </select></label>
        <label>{translate('Тактов в мелодии')}<select value={sequence.bars} onChange={(e) => {
          const bars = Number(e.target.value);
          const end = bars * STEPS_PER_BAR;
          setBar(Math.min(bar, bars - 1));
          setSequence({ ...sequence, bars, notes: sequence.notes.filter((note) => note.startStep < end)
            .map((note) => ({ ...note, lengthSteps: Math.min(note.lengthSteps, end - note.startStep) })) });
        }}>{[...new Set([1, 2, 4, 8, 16, 32, 64, sequence.bars])].sort((a, b) => a - b).map((b) => <option key={b} value={b}>{b}</option>)}</select></label>
      </div>
      {sequence.bars > 1 && <div className="toolbar" aria-label={translate("Такт редактора")}>
        <button type="button" className="secondary" disabled={bar <= 0} onClick={() => setBar((b) => Math.max(0, b - 1))}>{translate("« Пред.")}</button>
        <span style={{ fontSize: '.82rem', fontWeight: 700, padding: '0 .4rem' }}>{translate("Такт")} {bar + 1} / {sequence.bars}</span>
        <button type="button" className="secondary" disabled={bar >= sequence.bars - 1} onClick={() => setBar((b) => Math.min(sequence.bars - 1, b + 1))}>{translate("След. »")}</button>
      </div>}
      <div className={`piano-scroll ${brush ? 'piano-paint' : ''}`} aria-label={translate("Сетка нот")}
        onPointerDown={beginPaint} onPointerMove={movePaint} onPointerUp={endPaint} onPointerCancel={endPaint} onLostPointerCapture={endPaint}>
        <div className="piano-board">
          <div className="piano-row piano-header"><span />{Array.from({ length: STEPS_PER_BAR }, (_, index) =>
            <span key={index}>{index + 1}</span>)}</div>
          {rowsMidi.map((midi) =>
            <div className="piano-row" key={midi}>
              <button
                type="button"
                className={`piano-key ${scaleNotes.has(midi % 12) ? 'in-scale' : ''}`}
                disabled={disabled}
                style={{
                  background: pressed.has(midi)
                    ? '#8a70ff'
                    : midiToNoteName(midi).includes('#')
                      ? '#1c1a28'
                      : '#ececf4',
                  color: pressed.has(midi)
                    ? '#ffffff'
                    : midiToNoteName(midi).includes('#')
                      ? '#d5d2e4'
                      : '#14131c',
                  fontWeight: 700,
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  press('touch', midi);
                  const stop = () => {
                    release('touch');
                    window.removeEventListener('pointerup', stop);
                    window.removeEventListener('pointercancel', stop);
                  };
                  window.addEventListener('pointerup', stop);
                  window.addEventListener('pointercancel', stop);
                }}
                onPointerEnter={(e) => {
                  if (e.buttons === 1) press('touch', midi);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  release('touch');
                }}
                onPointerCancel={() => release('touch')}
              >{midiToNoteName(midi)}</button>
              {Array.from({ length: STEPS_PER_BAR }, (_, step) => {
                const absolute = barStart + step;
                const item = notesByMidi.get(midi)?.find(({ startStep, lengthSteps }) =>
                  absolute >= startStep && absolute < startStep + lengthSteps);
                return <button key={step}
                  className={`piano-cell ${item ? 'placed' : ''} ${item && (item === chosen || selectedNotes.has(item)) ? 'chosen' : ''} ${playheadStep === absolute ? 'playing-col' : ''}`}
                  aria-label={`${midiToNoteName(midi)}, шаг ${absolute + 1}`} aria-pressed={!!item} disabled={disabled}
                  data-note-midi={midi} data-note-step={absolute}
                  onClick={(event) => {
                    if (tool === 'select') {
                      if (!item) return;
                      const next = new Set(selectedNotes);
                      if (next.has(item)) next.delete(item);
                      else next.add(item);
                      setMarked(next);
                      return;
                    }
                    if (!brush || event.detail === 0) placeNotes([{ midi, step: absolute }]);
                  }} />;
              })}
            </div>)}
        </div>
      </div>
      <fieldset disabled={disabled}>
        <div className="fields">
          <label>{translate("Длина ноты")}<select value={chosen?.lengthSteps ?? noteLength} onChange={(e) => {
            const lengthSteps = Number(e.target.value);
            setNoteLength(lengthSteps);
            updateNote({ lengthSteps });
          }}>{[...new Set([...NOTE_LENGTHS, chosen?.lengthSteps ?? noteLength])].sort((a, b) => a - b)
            .map((length) => <option value={length} key={length}>{length} {translate("шаг.")}</option>)}</select></label>
          <Slider label={translate("Сила ноты")} min={0.05} value={chosen?.velocity ?? velocity} onValue={(value) => {
            setVelocity(value);
            if (tool === 'select' && selectedNotes.size) {
              const next = new Set<InstrumentNote>();
              const notes = sequence.notes.map(n => {
                if (!selectedNotes.has(n)) return n;
                const changed = { ...n, velocity: value };
                next.add(changed);
                return changed;
              });
              setSequence({ ...sequence, notes });
              setMarked(next);
            } else updateNote({ velocity: value });
          }} />
        </div>
        <div className="toolbar">
          {chosen && <button type="button" className="secondary" aria-pressed={chosen.slideTo !== undefined}
            onClick={() => updateNote(chosen.slideTo === undefined
              ? { slideTo: Math.min(127, chosen.midi + 7), slideMs: 120 }
              : { slideTo: undefined, slideMs: undefined })}>{translate('Слайд 808')}</button>}
          {chosen?.slideTo !== undefined && <>
            <NumberField label={translate("До ноты MIDI")} min={0} max={127} step={1} value={chosen.slideTo}
              onValue={value => updateNote({ slideTo: Math.round(value) })} />
            <NumberField label={translate("Слайд · мс")} min={10} max={2000} step={10} value={chosen.slideMs ?? 120}
              onValue={slideMs => updateNote({ slideMs })} />
          </>}
          {chosen && <button className="secondary" onClick={removeNote}>{translate("Удалить ноту")}</button>}
          <button type="button" className="secondary" disabled={!sequence.notes.length} onClick={() => {
            setSequence({ ...sequence, notes: sequence.notes.map((n) => ({ ...n, startStep: Math.round(n.startStep), lengthSteps: Math.max(1, Math.round(n.lengthSteps)) })) });
          }}>Quantize</button>
          <button type="button" className="secondary" disabled={!sequence.notes.length} onClick={() => {
            setSequence({ ...sequence, notes: sequence.notes.map((n, i) => ({ ...n, velocity: Math.max(0.25, Math.min(1, n.velocity + (((i * 37) % 11) - 5) * 0.03)) })) });
          }}>Humanize</button>
          <button type="button" className="secondary" disabled={!sequence.notes.length} onClick={() => {
            const sorted = [...sequence.notes].sort((a, b) => a.startStep - b.startStep);
            const total = sequence.bars * STEPS_PER_BAR;
            setSequence({ ...sequence, notes: sorted.map((n, i) => {
              const nxt = sorted.slice(i + 1).find((o) => o.startStep > n.startStep);
              return { ...n, lengthSteps: Math.min(total - n.startStep, nxt ? Math.max(1, nxt.startStep - n.startStep) : 4) };
            }) });
          }}>Legato</button>
          <button type="button" className="primary" disabled={!sequence.notes.length} onClick={() => {
            void run(async () => onProject(session.insertLiveMidiClip(sequence)));
          }}>{translate('+ Живой MIDI')}</button>
          <button type="button" className="secondary" disabled={!sequence.notes.length} onClick={() => void run(async () => {
            const bytes = exportMidiFile(sequence.notes, project.bpm, sequence.name || 'BeatCut');
            await saveFile(`${safeName(sequence.name || 'melody')}.mid`, 'application/octet-stream', bytes);
            return 'MIDI (.mid) сохранён!';
          })}>.MID ↓</button>
          <button type="button" className="secondary" disabled={!sequence.notes.length} onClick={() => void run(async () => {
            const cfg = defaultCompositionConfig({ title: `${sequence.name || 'Мелодия'} (AI)`, bpm: project.bpm, genre: 'melodic_dubstep', mode: 'balanced' });
            const { song, detectedScales } = await accompanyMelodyAsync(sequence.notes, cfg);
            const proj = await assembleProjectFromSong(song);
            if (session.getSnapshot().revision !== state.revision) {
              releaseComposerPreview(proj);
              throw Error('Проект изменился. Пересчитай сопровождение.');
            }
            session.loadGeneratedProject(proj);
            const top = detectedScales[0];
            return `Сопровождение готово! (${top.root} ${top.mode})`;
          })}>{translate("AI Сопровождение")}</button>
          <button className="secondary" disabled={!sequence.notes.length} onClick={() => {
            setSequence({ ...sequence, notes: [] }); setActive(null);
          }}>{translate("Очистить сетку")}</button>
        </div>
      </fieldset>
    </section>

    <details className="panel project-panel">
      <summary>{translate("Свой сэмпл и тембр")}</summary>
      <fieldset disabled={disabled}>
        <label>{translate("Слой сэмпла")}<select value={sequence.patch.sampleAssetId ?? ''} onChange={(e) => assignSample(e.target.value || null)}>
          <option value="">{translate("Без сэмпла")}</option>
          {project.assets.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        {sequence.patch.sampleAssetId && <>
          <div className="fields">
            <label>{translate("Основная нота сэмпла")}<select value={Math.round(sequence.patch.sampleRootMidi)}
              onChange={(e) => updatePatch({ sampleRootMidi: Number(e.target.value) })}>
              {Array.from({ length: 97 }, (_, i) => i + 12).map((midi) => <option key={midi} value={midi}>{midiToNoteName(midi)}</option>)}
            </select></label>
            <NumberField label={translate("Подстройка · центы")} min={-49} max={49} step={1}
              value={Math.round((sequence.patch.sampleRootMidi - Math.round(sequence.patch.sampleRootMidi)) * 100)}
              onValue={(cents) => updatePatch({ sampleRootMidi: Math.round(sequence.patch.sampleRootMidi) + cents / 100 })} />
            <Slider label={translate("Уровень слоя")} value={sequence.patch.sampleLevel} onValue={(sampleLevel) => updatePatch({ sampleLevel })} />
          </div>
          <button type="button" className="secondary" onClick={() => {
            const id = sequence.patch.sampleAssetId;
            const midi = id ? session.tuneSample(id) : null;
            if (midi === null) setPitchHint('Основную ноту можно указать вручную.');
            else {
              updatePatch({ sampleRootMidi: midi });
              setPitchHint(`Основная нота — ${midiToNoteName(midi)}.`);
            }
          }}>{translate("Определить ноту")}</button>
          <label className="check-line"><input type="checkbox" checked={sequence.patch.sampleLoop}
            onChange={(e) => updatePatch({ sampleLoop: e.target.checked })} /> {translate("Повторять сэмпл внутри ноты")}</label>
        </>}
        <SampleEditor patch={sequence.patch} update={updatePatch} session={session} run={run} />
        {sequence.patch.oscillators.map((osc, index) => <Oscillator key={index} index={index} osc={osc} set={(patch) => {
          const oscillators: InstrumentPatch['oscillators'] = [...sequence.patch.oscillators];
          oscillators[index] = { ...osc, ...patch };
          updatePatch({ oscillators });
        }} />)}
        <label>{translate("Фильтр")}<select value={sequence.patch.filter} onChange={(e) => updatePatch({ filter: e.target.value as InstrumentPatch['filter'] })}>
          {Object.entries(FILTERS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <div className="fields">{PARAMETERS.map(([id, label, min, max, step]) =>
          <NumberField key={id} label={label} value={sequence.patch[id]} min={min} max={max} step={step}
            onValue={(value) => updatePatch({ [id]: value })} />)}</div>
        <Slider label={translate("Удержание")} value={sequence.patch.sustain} onValue={(sustain) => updatePatch({ sustain })} />
        <Slider label={translate("Насыщение")} value={sequence.patch.drive} onValue={(drive) => updatePatch({ drive })} />
        <Slider label={translate("Громкость инструмента")} value={sequence.patch.volume} onValue={(volume) => updatePatch({ volume })} />
      </fieldset>
    </details>
  </div>;
}

function Oscillator({ index, osc, set }: { index: number; osc: OscillatorSettings; set: (patch: Partial<OscillatorSettings>) => void }) {
  return <div className="panel project-panel">
    <label>{translate("Генератор")} {index + 1}<select value={osc.wave} onChange={(e) => set({ wave: e.target.value as OscillatorSettings['wave'] })}>
      {Object.entries(WAVES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select></label>
    <div className="fields">
      <NumberField label={translate("Октава генератора")} value={osc.octave} min={-3} max={3} step={1} onValue={(octave) => set({ octave: Math.round(octave) })} />
      <NumberField label={translate("Расстройка · центы")} value={osc.detune} min={-100} max={100} step={1} onValue={(detune) => set({ detune })} />
    </div>
    <Slider label={translate("Уровень генератора")} value={osc.level} onValue={(level) => set({ level })} />
  </div>;
}
