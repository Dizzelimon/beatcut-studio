import {ProgramEditor} from './ProgramEditor';
import { QuadPanel } from './QuadPanel';
import { openComposer } from '@store/composer';
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { AudioLines, Download, Keyboard, Lock, Paintbrush, Play, Plus, Redo2, Square, Undo2, Upload } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { exportMidiFile, parseMidiFile } from '@audio/MidiFileIO';
import { webMidiController, type MidiDeviceInfo } from '@audio/WebMidiController';
import {
  INSTRUMENT_PRESETS,
  MAX_INSTRUMENT_BARS,
  STEPS_PER_BAR,
  initialSequence,
  renderInstrument,
} from '@audio/InstrumentEngine';
import { RECORDED_SOUNDS, SOUND_CATEGORIES } from '@audio/recordedCatalog';
import { detectSampleRoot } from '@audio/SamplePitch';
import { InstrumentLab } from './InstrumentLab';
import { useInstrumentVoices } from './useInstrumentVoices';
import { encodeWav16 } from '@audio/WavExporter';
import { getScaleNotesInRange, getScalePitchClasses, midiToNoteName, scaleDegreeToMidi } from '@audio/dsp/MusicTheory';
import { clamp, createClipDefaults } from '@shared/defaults';
import type { InstrumentNote, InstrumentPatch, InstrumentSequence, OscillatorSettings } from '@shared/types/instrument';
import { findClipInProject, useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { toast, useUIStore } from '@store/useUIStore';
import { transportStop } from '../../services/audioRuntime';
import { importFromDialog, registerGeneratedBuffer } from '../../services/mediaService';
import { saveAudioExport } from '../../services/projectService';
import { loadRecordedSoundAsAsset } from '../../services/recordedSoundService';

const WAVES = { sine: 'Синус', triangle: 'Треугольник', sawtooth: 'Пила', square: 'Квадрат', off: 'Выкл.' } as const;
const FILTERS = { lowpass: 'Низкие частоты', highpass: 'Высокие частоты', bandpass: 'Полоса' } as const;
const CONTROL = 'min-w-0 rounded-lg border border-line bg-bg px-2 py-1.5 text-xs text-ink';
const BUTTON = 'inline-flex items-center gap-1.5 rounded-lg bg-panel2 px-2.5 py-1.5 text-xs font-semibold hover:bg-line disabled:opacity-45';

const QWERTY_KEY_OFFSETS: Record<string, number> = {
  KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8, KeyN: 9, KeyJ: 10, KeyM: 11,
  KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19, Digit6: 20, KeyY: 21, Digit7: 22, KeyU: 23,
};

type PatchNumber = {
  [Key in keyof InstrumentPatch]-?: NonNullable<InstrumentPatch[Key]> extends number ? Key : never;
}[keyof InstrumentPatch];

const PARAMETERS: readonly [PatchNumber, string, number, number, number, number][] = [
  ['attackMs', 'Атака · мс', 1, 600, 1, 12],
  ['decayMs', 'Спад · мс', 4, 1000, 1, 180],
  ['sustain', 'Удержание', 0, 1, .01, .64],
  ['releaseMs', 'Затухание · мс', 8, 2000, 1, 165],
  ['cutoffHz', 'Срез фильтра · Гц', 30, 18000, 10, 3100],
  ['resonance', 'Резонанс', 0, 18, .1, .55],
  ['filterEnv', 'Огибающая фильтра', -1, 1, .02, 0],
  ['drive', 'Насыщение', 0, 1, .01, .12],
  ['glideSemitones', 'Сдвиг · п/т', -24, 36, 1, 0],
  ['volume', 'Уровень', 0, 1, .01, .75],
];

const PRO_DSP_PARAMETERS: readonly [PatchNumber, string, number, number, number, number][] = [
  ['unison', 'Унисон (голоса)', 1, 16, 1, 1],
  ['unisonDetune', 'Разброс · центы', 0, 50, 1, 12],
  ['subLevel', 'Саб-генератор', 0, 1, .02, 0],
  ['noiseLevel', 'Шум / дыхание', 0, .6, .01, 0],
  ['fmAmount', 'FM-модуляция', 0, 1, .02, 0],
  ['fmRatio', 'FM-множитель', .5, 8, .5, 2],
  ['chorus', 'Хорус', 0, .85, .02, 0],
  ['delay', 'Дилей (Эхо)', 0, .75, .02, 0],
  ['reverb', 'Реверберация', 0, .85, .02, 0],
  ['portamentoMs', 'Глайд (Моно) · мс', 0, 400, 5, 0],
  ['lfoRateHz', 'LFO Частота · Гц', 0, 16, .5, 0],
  ['lfoDepth', 'LFO Глубина', 0, 1, .02, 0],
];

const PRESET_CATEGORIES = Array.from(new Set(INSTRUMENT_PRESETS.map((p) => p.category)));

interface PianoCell { midi: number; step: number }

export function InstrumentPanel({ active }: { active: boolean }) {
  const root = useRef<HTMLElement>(null);
  const gesture = useRef<{ pointer: number; last: PianoCell; visited: Set<string> } | null>(null);
  const resizeRef = useRef<{ pointer: number; note: InstrumentNote; startX: number; origLen: number; maxLen: number } | null>(null);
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
  const [scaleLock, setScaleLock] = useState(false);
  const [brush, setBrush] = useState(false);
  const [pastNotes, setPastNotes] = useState<InstrumentNote[][]>([]);
  const [futureNotes, setFutureNotes] = useState<InstrumentNote[][]>([]);
  const [cc0Category, setCc0Category] = useState<string>('keys');
  const [loadingCc0, setLoadingCc0] = useState(false);
  const [midiDevices, setMidiDevices] = useState<MidiDeviceInfo[]>([]);
  const [midiConnected, setMidiConnected] = useState(false);
  const [viewStartBar, setViewStartBar] = useState(0);
  const [ghostNotesOn, setGhostNotesOn] = useState(true);
  const [loopStartBar, setLoopStartBar] = useState(1);
  const [loopEndBar, setLoopEndBar] = useState(4);
  const midiInputRef = useRef<HTMLInputElement | null>(null);
  const qwertyEnabled = useUIStore((s) => s.instrumentKeyboard);
  const setQwertyEnabled = useUIStore((s) => s.setInstrumentKeyboard);
  const previewNotes = useUIStore((s) => s.instrumentPreviewNotes);
  const previewGain = useUIStore((s) => s.instrumentPreviewGain);
  const sampleRequest = useRef(0);
  const sequenceRef = useRef(sequence);
  sequenceRef.current = sequence;
  const baseMidi = (octave + 1) * 12;
  const { press, release, releaseAll, pressed } = useInstrumentVoices(sequence.patch, velocity, previewGain, active, session);
  const [activeNote, setActiveNote] = useState<{ midi: number; startStep: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [playheadStep, setPlayheadStep] = useState(-1);
  const [editingId, setEditingId] = useState<string | null>(null);
  const request = useRef(0);
  const previewTimer = useRef<number | null>(null);
  const engine = AudioEngine.instance;
  const beatsPerBar = project.timeSignature[0] || 4;
  const steps = sequence.bars * STEPS_PER_BAR;
  const selectedNote = activeNote && sequence.notes.find((note) => note.midi === activeNote.midi && note.startStep === activeNote.startStep);
  const scalePitchClasses = useMemo(() => getScalePitchClasses(project.musicalScale), [project.musicalScale]);

  const cc0SoundsInCategory = useMemo(
    () => RECORDED_SOUNDS.filter((s) => s.category === cc0Category),
    [cc0Category],
  );

  const rowsMidi = useMemo(() => {
    if (scaleLock) {
      const min = (octave + 1) * 12;
      const max = min + 23;
      return getScaleNotesInRange(project.musicalScale, min, max).map((n) => n.midi).reverse();
    }
    return Array.from({ length: 24 }, (_, index) => (octave + 1) * 12 + 23 - index);
  }, [scaleLock, octave, project.musicalScale]);

  useEffect(() => {
    setSequence(initialSequence());
    setEditingId(null);
    setActiveNote(null);
    setOctave(4);
    return () => {
      request.current++;
      if (previewTimer.current) clearInterval(previewTimer.current);
      engine.stopPreview();
    };
  }, [session, engine]);

  const changePatch = (fields: Partial<InstrumentPatch>): void => {
    setSequence((current) => ({ ...current, patch: { ...current.patch, ...fields } }));
  };

  const commitNotes = (nextNotes: InstrumentNote[]): void => {
    setPastNotes((prev) => [...prev.slice(-29), sequenceRef.current.notes]);
    setFutureNotes([]);
    sequenceRef.current = { ...sequenceRef.current, notes: nextNotes };
    setSequence(sequenceRef.current);
  };

  const undoNotes = (): void => {
    if (!pastNotes.length) return;
    const prev = pastNotes[pastNotes.length - 1];
    setPastNotes((list) => list.slice(0, -1));
    setFutureNotes((list) => [...list.slice(-29), sequenceRef.current.notes]);
    sequenceRef.current = { ...sequenceRef.current, notes: prev };
    setSequence(sequenceRef.current);
    setActiveNote(null);
  };

  const redoNotes = (): void => {
    if (!futureNotes.length) return;
    const next = futureNotes[futureNotes.length - 1];
    setFutureNotes((list) => list.slice(0, -1));
    setPastNotes((list) => [...list.slice(-29), sequenceRef.current.notes]);
    sequenceRef.current = { ...sequenceRef.current, notes: next };
    setSequence(sequenceRef.current);
    setActiveNote(null);
  };

  const transposeNotes = (semitones: number): void => {
    if (!sequenceRef.current.notes.length) return;
    const shifted = sequenceRef.current.notes.map((n) => ({ ...n, midi: clamp(n.midi + semitones, 12, 108) }));
    commitNotes(shifted);
    toast.info(`Транспонировано: ${semitones > 0 ? '+' : ''}${semitones} п/т`);
  };

  const startNoteResize = (event: PointerEvent<HTMLSpanElement>, note: InstrumentNote): void => {
    event.stopPropagation();
    event.preventDefault();
    const nextStart = sequenceRef.current.notes
      .filter((n) => n.midi === note.midi && n.startStep > note.startStep)
      .reduce((nearest, n) => Math.min(nearest, n.startStep), steps);
    const maxLen = Math.max(1, nextStart - note.startStep);
    const prevSnapshot = sequenceRef.current.notes;
    const startX = event.clientX;
    const origLen = note.lengthSteps;
    const pointerId = event.pointerId;
    resizeRef.current = { pointer: pointerId, note, startX, origLen, maxLen };

    const onMove = (ev: globalThis.PointerEvent): void => {
      if (ev.pointerId !== pointerId) return;
      const deltaSteps = Math.round((ev.clientX - startX) / 24);
      const nextLen = clamp(origLen + deltaSteps, 1, maxLen);
      const updated = sequenceRef.current.notes.map((n) =>
        n.midi === note.midi && n.startStep === note.startStep ? { ...n, lengthSteps: nextLen } : n,
      );
      sequenceRef.current = { ...sequenceRef.current, notes: updated };
      setSequence(sequenceRef.current);
    };
    const onEnd = (ev: globalThis.PointerEvent): void => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      resizeRef.current = null;
      setPastNotes((list) => [...list.slice(-29), prevSnapshot]);
      setFutureNotes([]);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  };

  const auditionLive = (midi: number) => press('preview', midi);

  useEffect(() => {
    if (!active) {
      request.current++;
      if (previewTimer.current !== null) {
        clearInterval(previewTimer.current);
        previewTimer.current = null;
        engine.stopPreview();
      }
      setPreviewing(false);
      setPlayheadStep(-1);
    }
  }, [active, engine]);

  useEffect(() => {
    if (selected?.clip.midiData && selected.clip.id !== editingId) {
      setSequence(structuredClone(selected.clip.midiData));
      setEditingId(selected.clip.id);
      setActiveNote(null);
      setOctave(clamp(Math.floor((selected.clip.midiData.notes[0]?.midi ?? 60) / 12) - 1, 0, 7));
    }
  }, [selected?.clip.id, selected?.clip.midiData, editingId]);

  useEffect(() => {
    if (!midiConnected) return;
    const unsubDev = webMidiController.onDevicesChange(setMidiDevices);
    const unsubNotes = webMidiController.subscribe((ev) => {
      if (!active) return;
      if (ev.type === 'noteon') {
        press(`midi-${ev.midi}`, ev.midi, ev.velocity);
      } else {
        release(`midi-${ev.midi}`);
      }
    });
    return () => {
      unsubDev();
      unsubNotes();
    };
  }, [active, midiConnected, press, release]);

  // Fixed QWERTY handler: works immediately whenever Synthesizer tab is active & QWERTY is enabled (no focus trap)
  useEffect(() => {
    if (!active || !qwertyEnabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey
        || document.querySelector('dialog[open]')) return;
      if (event.target instanceof HTMLElement && event.target.closest('input,textarea,select,[contenteditable=true]')) return;
      const offset = QWERTY_KEY_OFFSETS[event.code];
      if (offset === undefined) return;
      event.preventDefault();
      if (!event.repeat && (!scaleLock || scalePitchClasses.has((baseMidi + offset) % 12))) press(event.code, baseMidi + offset);
    };
    const onKeyUp = (event: KeyboardEvent) => { if (event.code in QWERTY_KEY_OFFSETS) release(event.code); };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      releaseAll();
    };
  }, [active, baseMidi, press, qwertyEnabled, release, releaseAll, scaleLock, scalePitchClasses]);

  function placeNotes(cells: PianoCell[], allowToggleRemove = false) {
    const existing = sequenceRef.current;
    let notes = [...existing.notes];
    let chosen: InstrumentNote | undefined;
    let removed = false;
    for (const { midi, step } of cells) {
      const present = notes.find((note) => note.midi === midi && step >= note.startStep && step < note.startStep + note.lengthSteps);
      if (present) {
        if (allowToggleRemove && cells.length === 1) {
          notes = notes.filter((n) => n !== present);
          removed = true;
          continue;
        }
        chosen = present;
        continue;
      }
      if (step < 0 || step >= steps || notes.length >= 512) continue;
      const next = notes.filter((note) => note.midi === midi && note.startStep > step)
        .reduce((nearest, note) => Math.min(nearest, note.startStep), steps);
      chosen = { midi, startStep: step, lengthSteps: Math.min(noteLength, next - step), velocity };
      notes.push(chosen);
    }
    if (existing.notes.length !== notes.length || removed) {
      commitNotes(notes);
    }
    if (removed) {
      setActiveNote(null);
    } else if (chosen) {
      setActiveNote(chosen);
      if (previewNotes) auditionLive(chosen.midi);
    }
  }

  function pianoCell(target: Element | null): PianoCell | null {
    const item = target?.closest<HTMLElement>('[data-roll-step]');
    return item ? { midi: Number(item.dataset.rollMidi), step: Number(item.dataset.rollStep) } : null;
  }

  function startBrush(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || gesture.current) return;
    const target = event.target as HTMLElement;
    const cell = pianoCell(target);
    if (!cell) return;
    event.preventDefault();
    target.closest('button')?.focus({ preventScroll: true });
    placeNotes([cell], !brush);
    if (!brush) return;
    gesture.current = { pointer: event.pointerId, last: cell, visited: new Set([`${cell.midi}:${cell.step}`]) };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveBrush(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    if (!current || current.pointer !== event.pointerId) return;
    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (!event.currentTarget.contains(target)) return;
    const cell = pianoCell(target);
    if (!cell) return;
    const first = rowsMidi.indexOf(current.last.midi);
    const vertical = rowsMidi.indexOf(cell.midi) - first;
    const horizontal = cell.step - current.last.step;
    const intervals = Math.max(Math.abs(vertical), Math.abs(horizontal));
    const crossed: PianoCell[] = [];
    for (let i = 1; i <= intervals; i++) {
      const midi = rowsMidi[first + Math.round(vertical * i / intervals)];
      const step = current.last.step + Math.round(horizontal * i / intervals);
      const key = `${midi}:${step}`;
      if (current.visited.has(key)) continue;
      current.visited.add(key);
      crossed.push({ midi, step });
    }
    if (crossed.length) placeNotes(crossed, false);
    current.last = cell;
  }

  function finishBrush(event: PointerEvent<HTMLDivElement>) {
    if (gesture.current?.pointer === event.pointerId) gesture.current = null;
  }

  function tuneSample(id: string, changeOctave: boolean): number | null {
    const buffer = engine.getBuffer(id);
    const midi = buffer ? detectSampleRoot(buffer) : null;
    if (midi !== null) {
      toast.success(`Основная нота — ${midiToNoteName(midi)}.`);
      if (changeOctave) setOctave(clamp(Math.floor(midi / 12) - 1, 0, 7));
    } else toast.info('Основная нота не определилась. Её можно задать вручную.');
    return midi;
  }

  function assignSample(id: string | null, knownRootMidi?: number, displayName?: string) {
    releaseAll();
    if (!id) {
      const oscillators = initialSequence().patch.oscillators;
      setSequence((value) => ({ ...value, patch: {
        ...value.patch, sampleAssetId: null, zones: undefined, wavetable: undefined,
        oscillators: value.patch.oscillators.every((osc) => osc.wave === 'off') ? oscillators : value.patch.oscillators,
      } }));
      return;
    }
    const detected = knownRootMidi ?? tuneSample(id, true);
    if (knownRootMidi !== undefined) {
      setOctave(clamp(Math.floor(knownRootMidi / 12) - 1, 0, 7));
    }
    setScaleLock(false);
    setSequence((value) => ({
      ...value,
      name: displayName ? displayName.slice(0, 70) : value.name,
      patch: {
        ...value.patch, sampleAssetId: id, zones: undefined, wavetable: undefined, sampleRootMidi: detected ?? 60, sampleLevel: 1, sampleLoop: false,
        oscillators: [{ ...value.patch.oscillators[0], wave: 'off' }, { ...value.patch.oscillators[1], wave: 'off' }],
        attackMs: 3, sustain: 1, releaseMs: 140, filter: 'lowpass', cutoffHz: 18000, resonance: .4, drive: 0,
        filterEnv: 0, unison: 1, subLevel: 0, noiseLevel: 0, fmAmount: 0,
      },
    }));
  }

  async function loadCc0Sample(soundId: string) {
    if (!soundId || loadingCc0) return;
    const ticket = ++sampleRequest.current;
    setLoadingCc0(true);
    try {
      const loaded = await loadRecordedSoundAsAsset(soundId);
      if (loaded && ticket === sampleRequest.current && useProjectStore.getState().session === session) {
        assignSample(loaded.assetId, loaded.rootMidi, loaded.name);
        toast.success(`Загружен CC0-звук: ${loaded.name}`);
      }
    } catch {
      toast.error('Не удалось загрузить звук из встроенной коллекции CC0.');
    } finally {
      setLoadingCc0(false);
    }
  }

  const render = (value = sequence): Promise<AudioBuffer> => {
    const sample = value.patch.sampleAssetId ? engine.getBuffer(value.patch.sampleAssetId) : undefined;
    if (value.patch.sampleAssetId && !sample) throw new Error('Сэмпл для этого инструмента не загружен.');
    return renderInstrument(value, project.bpm, beatsPerBar, sample, id => engine.getBuffer(id));
  };

  const auditionLoop = async (): Promise<void> => {
    const ticket = ++request.current;
    if (previewTimer.current) {
      clearInterval(previewTimer.current);
      previewTimer.current = null;
    }
    setPlayheadStep(-1);
    engine.stopPreview();
    if (previewing) {
      setPreviewing(false);
      return;
    }
    if (sequence.notes.length === 0) {
      toast.info('Поставь ноты в сетке, нажми «Пример» или «Аккорд».');
      return;
    }
    try {
      transportStop();
      await engine.resume();
      const buffer = await render(sequence);
      if (ticket !== request.current) return;
      setPreviewing(true);
      const startedAt = performance.now();
      const stepMs = ((beatsPerBar / STEPS_PER_BAR) * 60_000) / project.bpm;
      previewTimer.current = window.setInterval(() => {
        const s = Math.floor((performance.now() - startedAt) / stepMs);
        if (s < steps) setPlayheadStep(s);
        else setPlayheadStep(-1);
      }, 30);
      await engine.previewAudio(buffer, () => {
        if (ticket === request.current) {
          setPreviewing(false);
          setPlayheadStep(-1);
          if (previewTimer.current) {
            clearInterval(previewTimer.current);
            previewTimer.current = null;
          }
        }
      });
    } catch (error) {
      if (ticket === request.current) {
        setPreviewing(false);
        setPlayheadStep(-1);
        toast.error(error instanceof Error ? error.message : 'Не получилось воспроизвести инструмент.');
      }
    }
  };

  const applyPreset = (index: number): void => {
    const preset = INSTRUMENT_PRESETS[index];
    if (!preset) return;
    releaseAll();
    setSequence((current) => ({
      ...current,
      name: preset.name,
      patch: {
        ...structuredClone(preset.patch),
        sampleAssetId: null,
      },
    }));
  };

  const demo = (): void => {
    const bass = sequence.name.includes('808') || /бас|саб|Bass|Reese|303/i.test(sequence.name);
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

  /** Штамп аккордов и арпеджио в текущей тональности (в стиле FL Studio Stamp tool). */
  const stampChordProgression = (kind: 'triad' | 'seventh' | 'arp'): void => {
    const prog = [0, 3, 4, 2]; // I - IV - V - III в ладу
    const notes: InstrumentNote[] = [];
    prog.forEach((rootDeg, idx) => {
      const baseStep = idx * 4;
      const chordDegs = kind === 'seventh' ? [rootDeg, rootDeg + 2, rootDeg + 4, rootDeg + 6] : [rootDeg, rootDeg + 2, rootDeg + 4];
      chordDegs.forEach((deg, voiceIdx) => {
        const midi = scaleDegreeToMidi(project.musicalScale, deg, octave);
        if (kind === 'arp') {
          notes.push({ midi, startStep: baseStep + voiceIdx, lengthSteps: 1, velocity: 0.82 });
        } else {
          notes.push({ midi, startStep: baseStep, lengthSteps: 4, velocity: 0.72 });
        }
      });
    });
    setSequence({ ...sequence, bars: 1, notes });
    setActiveNote(null);
    toast.success(`Построено по настроению «${project.musicalScale.label}»!`);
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

  const insertLiveMidiClip = (): void => {
    if (!sequence.notes.length) return;
    const store = useProjectStore.getState();
    const position = useTransportStore.getState().positionBeat;
    const durationBeats = sequence.bars * (store.project.timeSignature[0] || 4);
    const existingMidiClip = editingId
      ? store.project.tracks.flatMap((t) => t.clips).find((c) => c.id === editingId && Boolean(c.midiData))
      : undefined;

    if (existingMidiClip) {
      store.updateClip(existingMidiClip.id, {
        name: sequence.name || 'MIDI',
        durationBeats,
        midiData: structuredClone(sequence),
      });
      toast.success('Живой MIDI-клип обновлён на таймлайне!');
      return;
    }

    store.batchEdits(() => {
      let targetTrack = store.project.tracks.find((t) => t.type === 'melody');
      const trackId = targetTrack ? targetTrack.id : store.addTrack('melody', 'MIDI Синтезатор');
      const clip = createClipDefaults('midi-virtual', sequence.name || 'MIDI Паттерн', position, durationBeats);
      clip.midiData = structuredClone(sequence);
      store.addClip(trackId, clip);
      useUIStore.getState().setSelection([clip.id]);
      setEditingId(clip.id);
    });
    toast.success('Живой MIDI-клип добавлен! Двойной клик откроет ноты без перерендера.');
  };

  const handleMidiExport = (): void => {
    if (!sequence.notes.length) return;
    const bytes = exportMidiFile(sequence.notes, project.bpm, sequence.name || 'BeatCut');
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/midi' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(sequence.name || 'melody').replace(/[^a-zA-Zа-яА-Я0-9_-]+/g, '_')}.mid`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('MIDI-файл (.mid) сохранён!');
  };

  const handleMidiImport = async (file: File): Promise<void> => {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const parsed = parseMidiFile(bytes);
      if (!parsed.notes.length) {
        toast.info('В MIDI-файле не найдено нот.');
        return;
      }
      setSequence((cur) => ({
        ...cur,
        name: file.name.replace(/\.midi?$/i, '') || cur.name,
        bars: parsed.bars,
        notes: parsed.notes,
      }));
      setScaleLock(false);
      setOctave(clamp(Math.floor((parsed.notes[0]?.midi ?? 60) / 12) - 1, 0, 7));
      toast.success(`Импортировано ${parsed.notes.length} нот (${parsed.bars} такт.)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Не удалось прочитать MIDI-файл.');
    }
  };

  const visibleBars = Math.min(4, sequence.bars);
  const safeViewBar = clamp(viewStartBar, 0, Math.max(0, sequence.bars - visibleBars));
  const viewStepOffset = safeViewBar * 16;
  const visibleStepCount = visibleBars * 16;

  const ghostNoteSet = useMemo(() => {
    const set = new Set<string>();
    if (!ghostNotesOn) return set;
    for (const tr of project.tracks) {
      for (const cl of tr.clips) {
        if (!cl.midiData || cl.id === editingId) continue;
        for (const n of cl.midiData.notes) {
          for (let s = n.startStep; s < n.startStep + n.lengthSteps; s++) {
            set.add(`${n.midi}:${s}`);
          }
        }
      }
    }
    return set;
  }, [ghostNotesOn, project.tracks, editingId]);

  const quantizeNotes = (): void => {
    if (!sequence.notes.length) return;
    commitNotes(sequence.notes.map((n) => ({
      ...n,
      startStep: Math.max(0, Math.min(steps - 1, Math.round(n.startStep))),
      lengthSteps: Math.max(1, Math.round(n.lengthSteps)),
    })));
    toast.success('Ноты выровнены по сетке (Quantize)');
  };

  const humanizeNotes = (): void => {
    if (!sequence.notes.length) return;
    commitNotes(sequence.notes.map((n, idx) => ({
      ...n,
      velocity: clamp(n.velocity + (((idx * 37) % 11) - 5) * 0.03, 0.25, 1),
    })));
    toast.success('Добавлена живость силы нажатия (Humanize)');
  };

  const legatoNotes = (): void => {
    if (!sequence.notes.length) return;
    const sorted = [...sequence.notes].sort((a, b) => a.startStep - b.startStep);
    const next = sorted.map((n, i) => {
      const following = sorted.slice(i + 1).find((o) => o.startStep > n.startStep);
      const targetLen = following ? Math.max(1, following.startStep - n.startStep) : Math.min(4, steps - n.startStep);
      return { ...n, lengthSteps: Math.min(targetLen, steps - n.startStep) };
    });
    commitNotes(next);
    toast.success('Ноты продлены до следующей (Legato)');
  };

  const strumChords = (): void => {
    if (!sequence.notes.length) return;
    const byStep = new Map<number, InstrumentNote[]>();
    for (const n of sequence.notes) {
      const arr = byStep.get(n.startStep) ?? [];
      arr.push(n);
      byStep.set(n.startStep, arr);
    }
    const out: InstrumentNote[] = [];
    for (const group of byStep.values()) {
      group.sort((a, b) => a.midi - b.midi);
      group.forEach((n, idx) => {
        const shift = Math.min(idx, Math.max(0, steps - 1 - n.startStep));
        out.push({ ...n, startStep: n.startStep + shift, lengthSteps: Math.max(1, n.lengthSteps - shift) });
      });
    }
    commitNotes(out);
    toast.success('Применён перебор аккордов (Strum)');
  };

  const compose = (extend: boolean): void => openComposer({
    kind: 'melody', sequence: structuredClone(sequence), extend,
    accept: (notes, bars) => { setSequence({...sequence, notes, bars}); setActiveNote(null); },
  });

  const editNote = (changes: Partial<InstrumentNote>): void => {
    if (!selectedNote) return;
    const nextStart = sequence.notes.filter((note) => note.midi === selectedNote.midi && note.startStep > selectedNote.startStep)
      .reduce((nearest, note) => Math.min(nearest, note.startStep), steps);
    const lengthSteps = Math.min(changes.lengthSteps ?? selectedNote.lengthSteps, nextStart - selectedNote.startStep);
    setSequence({ ...sequence, notes: sequence.notes.map((note) => note === selectedNote ? { ...note, ...changes, lengthSteps } : note) });
  };

  return (
    <section ref={root} tabIndex={-1} className="instrument-panel flex h-full min-h-0 flex-col gap-2 outline-none" aria-label="Синтезатор">
      <div className="flex flex-wrap items-center gap-1.5">
        <select aria-label="Пресет инструмента" value="" onChange={(e) => applyPreset(Number(e.target.value))} className={CONTROL}>
          <option value="" disabled>Пресеты ({INSTRUMENT_PRESETS.length})…</option>
          {PRESET_CATEGORIES.map((category) => (
            <optgroup key={category} label={category}>
              {INSTRUMENT_PRESETS.map((preset, index) =>
                preset.category === category ? <option key={preset.name} value={index}>{preset.name}</option> : null,
              )}
            </optgroup>
          ))}
        </select>
        <input aria-label="Название инструмента" className={CONTROL + ' w-36'} value={sequence.name}
          maxLength={70} onChange={(e) => setSequence({ ...sequence, name: e.target.value })} />
        <button className={BUTTON} onClick={demo}>Пример</button>
        <select
          aria-label="Штамп аккордов"
          value=""
          onChange={(e) => {
            stampChordProgression(e.target.value as 'triad' | 'seventh' | 'arp');
          }}
          className={CONTROL}
        >
          <option value="" disabled>Штамп аккордов…</option>
          <option value="triad">Аккорды (трезвучия)</option>
          <option value="seventh">Септаккорды (джаз/лоу-фай)</option>
          <option value="arp">Арпеджио</option>
        </select>
        <button className={BUTTON} onClick={() => void auditionLoop()}>
          {previewing ? <Square size={13} /> : <Play size={13} />}{previewing ? 'Стоп' : 'Слушать'}
        </button>
        <button className={BUTTON + ' bg-accent text-white'} disabled={busy || !sequence.notes.length} onClick={() => void insert(false)}>
          <Plus size={13} /> В дорожку
        </button>
        {asset?.instrument && <button className={BUTTON} onClick={() => {
          if (!selected || !asset.instrument) return;
          setSequence(structuredClone(asset.instrument));
          if (asset.instrument.patch.sampleAssetId || asset.instrument.notes.some(({ midi }) => !scalePitchClasses.has(midi % 12))) setScaleLock(false);
          setActiveNote(null);
          setOctave(clamp(Math.floor((asset.instrument.notes[0]?.midi ?? 60) / 12) - 1, 0, 7));
          setEditingId(selected.clip.id);
        }}>Открыть ноты клипа</button>}
        {editingId && <button className={BUTTON} disabled={busy || !sequence.notes.length} onClick={() => void insert(true)}>Обновить клип</button>}
        <button
          className={BUTTON + ' bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'}
          disabled={!sequence.notes.length}
          title="Поставить на таймлайн как живой MIDI-клип (редактируется напрямую без перерендера в WAV)"
          onClick={insertLiveMidiClip}
        >
          <Plus size={13} /> Живой MIDI
        </button>
        <button className={BUTTON} disabled={!sequence.notes.length} onClick={() => void saveAudioExport('wav',
          sequence.name, async () => encodeWav16(await render()))}><Download size={13} /> WAV</button>
        <button className={BUTTON} disabled={!sequence.notes.length} title="Экспортировать партию в .mid" onClick={handleMidiExport}>
          .MID ↓
        </button>
        <button className={BUTTON} title="Импортировать стандартный MIDI-файл (.mid)" onClick={() => midiInputRef.current?.click()}>
          .MID ↑
        </button>
        <input
          ref={midiInputRef}
          type="file"
          accept=".mid,.midi"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void handleMidiImport(f);
          }}
        />
        <button
          className={[
            BUTTON,
            midiConnected ? 'bg-accent/25 text-accent border border-accent/40' : '',
          ].join(' ')}
          title={midiConnected
            ? (midiDevices.length ? `Подключено: ${midiDevices.map((d) => d.name).join(', ')}` : 'Web MIDI активен (подключите USB-клавиатуру)')
            : 'Подключить USB MIDI-клавиатуру / контроллер'}
          onClick={async () => {
            const ok = await webMidiController.connect();
            if (ok) {
              setMidiConnected(true);
              const list = webMidiController.getDevices();
              setMidiDevices(list);
              toast.success(list.length ? `MIDI подключён: ${list[0].name}` : 'Web MIDI включён — подключите USB-клавиатуру.');
            } else {
              toast.error('Web MIDI недоступен или доступ отклонён.');
            }
          }}
        >
          {midiConnected ? `MIDI (${midiDevices.length})` : 'USB MIDI'}
        </button>
      </div>

      <div className="instrument-body min-h-0 flex-1">
        <div className="flex min-h-0 flex-col gap-1.5 rounded-xl bg-bg p-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-mute">
            <label>Такты <select className={CONTROL} value={sequence.bars} onChange={(e) => {
              const bars = Number(e.target.value);
              setSequence({ ...sequence, bars, notes: sequence.notes.filter((note) => note.startStep < bars * 16)
                .map((note) => ({ ...note, lengthSteps: Math.min(note.lengthSteps, bars * 16 - note.startStep) })) });
              setViewStartBar(0);
              setLoopEndBar((cur) => Math.min(bars, Math.max(loopStartBar, cur)));
            }}>{[...new Set([1, 2, 4, 8, 16, 32, 64, 128, 256, sequence.bars])].sort((a, b) => a - b).map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}</select></label>
            {sequence.bars > 4 && (
              <div className="flex items-center gap-1 rounded-lg bg-panel px-1.5 py-0.5">
                <button type="button" className="px-1 font-bold hover:text-ink" disabled={safeViewBar === 0}
                  onClick={() => setViewStartBar((v) => Math.max(0, v - 4))}>«</button>
                <span className="font-mono text-[10px] text-ink">Такты {safeViewBar + 1}–{safeViewBar + visibleBars}</span>
                <button type="button" className="px-1 font-bold hover:text-ink" disabled={safeViewBar + visibleBars >= sequence.bars}
                  onClick={() => setViewStartBar((v) => Math.min(sequence.bars - visibleBars, v + 4))}>»</button>
              </div>
            )}
            <div className="flex items-center gap-1 rounded-lg bg-panel px-1.5 py-0.5" title="Цикл (Loop) по диапазону тактов на таймлайне">
              <span className="text-[10px] font-bold text-accent">Loop</span>
              <input type="number" min={1} max={sequence.bars} value={loopStartBar}
                onChange={(e) => setLoopStartBar(clamp(Number(e.target.value) || 1, 1, sequence.bars))}
                className="w-10 rounded bg-bg px-1 text-center text-[10px] text-ink" />
              <span>–</span>
              <input type="number" min={loopStartBar} max={sequence.bars} value={loopEndBar}
                onChange={(e) => setLoopEndBar(clamp(Number(e.target.value) || loopStartBar, loopStartBar, sequence.bars))}
                className="w-10 rounded bg-bg px-1 text-center text-[10px] text-ink" />
              <button type="button" className="rounded bg-accent/20 px-1.5 py-0.5 text-[10px] font-bold text-accent hover:bg-accent/30"
                onClick={() => {
                  const bpb = project.timeSignature[0] || 4;
                  useTransportStore.getState().setLoop({
                    enabled: true,
                    startBeat: (loopStartBar - 1) * bpb,
                    endBeat: loopEndBar * bpb,
                  });
                  toast.success(`Loop включён: такты ${loopStartBar}–${loopEndBar}`);
                }}>Вкл</button>
            </div>
            <label>Октава <select className={CONTROL} value={octave} onChange={(e) => setOctave(Number(e.target.value))}>
              {[0, 1, 2, 3, 4, 5, 6, 7].map((oct) => <option key={oct}>{oct}</option>)}
            </select></label>
            {selectedNote && <>
              <label>Слайд к <select className={CONTROL} value={selectedNote.slideTo ?? ''} onChange={(e) => editNote({ slideTo: e.target.value === '' ? undefined : Number(e.target.value), slideMs: selectedNote.slideMs ?? 115 })}>
                <option value="">Выкл</option>
                {Array.from({ length: 97 }, (_, i) => <option key={i} value={i + 12}>{midiToNoteName(i + 12)}</option>)}
              </select></label>
              {selectedNote.slideTo !== undefined && <label>Переход <input className="w-16 accent-accent" type="range" min={10} max={700} step={5} value={selectedNote.slideMs ?? 115} onChange={e => editNote({slideMs: Number(e.target.value)})} /> {selectedNote.slideMs ?? 115} мс</label>}
            </>}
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
            <button
              type="button"
              aria-pressed={scaleLock}
              onClick={() => setScaleLock(!scaleLock)}
              title="Оставить только ноты текущей тональности — невозможно сфальшивить!"
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold ${
                scaleLock ? 'bg-track-melody/25 text-track-melody' : 'bg-panel2 text-mute'
              }`}
            >
              <Lock size={11} /> Только в тон
            </button>
            <button
              type="button"
              onClick={() => setQwertyEnabled(!qwertyEnabled)}
              title="Играть клавишами Z–M и Q–U прямо с клавиатуры ПК"
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold ${
                qwertyEnabled ? 'bg-accent/25 text-accent' : 'bg-panel2 text-mute'
              }`}
            >
              <Keyboard size={11} /> Клавиши ПК
            </button>
            <button type="button" aria-pressed={brush} onClick={() => setBrush(!brush)}
              title="Зажми кнопку мыши и проведи по сетке" className={BUTTON + (brush ? ' bg-accent/25 text-accent' : '')}>
              <Paintbrush size={12} /> Кисть
            </button>
            <button type="button" className={BUTTON} disabled={!pastNotes.length} onClick={undoNotes} title="Отменить правку нот"><Undo2 size={12} /></button>
            <button type="button" className={BUTTON} disabled={!futureNotes.length} onClick={redoNotes} title="Повторить правку нот"><Redo2 size={12} /></button>
            <button type="button" className={BUTTON} disabled={!sequence.notes.length} onClick={() => transposeNotes(-12)} title="На октаву ниже">-Окт</button>
            <button type="button" className={BUTTON} disabled={!sequence.notes.length} onClick={() => transposeNotes(-1)} title="На полутон ниже">-1</button>
            <button type="button" className={BUTTON} disabled={!sequence.notes.length} onClick={() => transposeNotes(1)} title="На полутон выше">+1</button>
            <button type="button" className={BUTTON} disabled={!sequence.notes.length} onClick={() => transposeNotes(12)} title="На октаву выше">+Окт</button>
            <button type="button" className={BUTTON} disabled={!sequence.notes.length} onClick={quantizeNotes} title="Выровнять ноты по сетке">Quantize</button>
            <button type="button" className={BUTTON} disabled={!sequence.notes.length} onClick={humanizeNotes} title="Добавить живость Velocity">Humanize</button>
            <button type="button" className={BUTTON} disabled={!sequence.notes.length} onClick={legatoNotes} title="Продлить ноты до следующей">Legato</button>
            <button type="button" className={BUTTON} disabled={!sequence.notes.length} onClick={strumChords} title="Перебор аккордов">Strum</button>
            <button type="button" className={BUTTON + (ghostNotesOn ? ' text-accent' : '')} onClick={() => setGhostNotesOn((v) => !v)} title="Полупрозрачные ноты других дорожек">Ghost</button>
            <button type="button" className={BUTTON} disabled={!sequence.notes.length} onClick={() => compose(true)} title="Продолжить текущую мелодию с сохранением мотива">Продолжить</button>
            <button type="button" className={BUTTON + ' bg-accent/20 text-accent'} disabled={!sequence.notes.length} onClick={() => compose(false)} title="Автоматически создать аккорды, бас и ударные под твою мелодию">
              Сопровождение
            </button>
            <button className={BUTTON} onClick={() => { commitNotes([]); setActiveNote(null); }}>Очистить</button>
          </div>
          <div className="min-h-0 flex-1 touch-none overflow-auto rounded-lg border border-line"
            onPointerDown={startBrush} onPointerMove={moveBrush} onPointerUp={finishBrush}
            onPointerCancel={finishBrush} onLostPointerCapture={finishBrush}>
            <div className="min-w-max select-none">
              {rowsMidi.map((midi) => {
                const inScale = scalePitchClasses.has(((midi % 12) + 12) % 12);
                const noteName = midiToNoteName(midi);
                return (
                  <div key={midi} className="flex h-[21px] items-stretch">
                    <button
                      type="button"
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        press('piano', midi);
                        const stopPiano = () => {
                          release('piano');
                          window.removeEventListener('pointerup', stopPiano);
                          window.removeEventListener('pointercancel', stopPiano);
                        };
                        window.addEventListener('pointerup', stopPiano);
                        window.addEventListener('pointercancel', stopPiano);
                      }}
                      onPointerEnter={(e) => {
                        if (e.buttons === 1) press('piano', midi);
                      }}
                      onPointerUp={(e) => {
                        e.stopPropagation();
                        release('piano');
                      }}
                      onPointerCancel={() => release('piano')}
                      className={`sticky left-0 z-10 flex w-14 shrink-0 items-center justify-between border-b border-r px-1.5 text-left text-[10px] font-bold transition-colors ${
                        pressed.has(midi)
                          ? 'border-accent bg-accent text-white'
                          : noteName.includes('#')
                            ? 'border-line/70 bg-[#1e1b2a] text-[#cfcce0] hover:bg-[#3e3463]'
                            : 'border-black/20 bg-[#e4e4f0] text-[#17151f] hover:bg-[#c5b9f5]'
                      } ${!inScale && scaleLock ? 'opacity-45' : ''}`}
                    >
                      <span>{noteName}</span>
                      {noteName.includes('#') && <span className="h-2.5 w-2 rounded-sm bg-black/50" aria-hidden="true" />}
                    </button>
                    {Array.from({ length: visibleStepCount }, (_, idx) => {
                      const step = viewStepOffset + idx;
                      const note = sequence.notes.find((item) => item.midi === midi && step >= item.startStep && step < item.startStep + item.lengthSteps);
                      const isGhost = !note && ghostNoteSet.has(`${midi}:${step}`);
                      const isSelected = !!note && note === selectedNote;
                      const isPlayhead = step === playheadStep;
                      return (
                        <button
                          key={step}
                          type="button"
                          data-roll-midi={midi}
                          data-roll-step={step}
                          aria-label={`${noteName}, шаг ${step + 1}`}
                          aria-pressed={!!note}
                          title={`Шаг ${step + 1} (клик — поставить/убрать, ПКМ — удалить)`}
                          className={`w-[24px] shrink-0 border-b border-line/70 ${
                            step % 4 === 0 ? 'border-l border-l-mute/50' : 'border-l border-l-line/45'
                          } ${
                            isSelected
                              ? 'bg-track-melody'
                              : note
                                ? 'bg-accent/80'
                                : isGhost
                                  ? 'bg-emerald-400/25'
                                  : isPlayhead
                                    ? 'bg-white/20'
                                  : inScale
                                    ? step % 8 < 4 ? 'bg-panel/90 hover:bg-panel2' : 'bg-bg hover:bg-panel2'
                                    : 'bg-bg/40 opacity-70 hover:bg-panel2'
                          }`}
                          onClick={(event) => { if (event.detail === 0) placeNotes([{ midi, step }], true); }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            if (note) setSequence({ ...sequence, notes: sequence.notes.filter((item) => item !== note) });
                          }}
                          onKeyDown={(e) => {
                            if (!note || e.key !== 'Delete') return;
                            e.stopPropagation();
                            commitNotes(sequence.notes.filter((item) => item !== note));
                          }}
                        >
                          {note && step === Math.floor(note.startStep + note.lengthSteps - 1) && (
                            <span
                              onPointerDown={(e) => startNoteResize(e, note)}
                              title="Потяни край, чтобы изменить длину ноты"
                              className="float-right block h-full w-1.5 cursor-ew-resize bg-white/40 hover:bg-white"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <aside className="min-h-0 space-y-2 overflow-y-auto rounded-xl bg-bg p-2">
          <div className="flex items-center gap-1.5 text-xs font-bold"><AudioLines size={14} /> Настройки тембра</div>
          <ProgramEditor kind="instrument" key={'synth-'+session+'-'+editingId} value={sequence.patch.program}
            apply={program=>{
              if(!program||program.source!==sequence.patch.program?.source)releaseAll();
              changePatch({program,...(program?{quad:undefined}:{})});
            }}/>
          {!sequence.patch.program&&<>
          <div className="space-y-1.5 border-b border-line pb-2">
            <label className="grid gap-1 text-[11px] text-mute">Коллекция звуков CC0 ({RECORDED_SOUNDS.length})
              <select className={CONTROL} value={cc0Category} onChange={(e) => setCc0Category(e.target.value)}>
                {SOUND_CATEGORIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <select
              aria-label="Выбрать CC0 звук для синтезатора"
              className={CONTROL + ' w-full'}
              disabled={loadingCc0}
              value=""
              onChange={(e) => void loadCc0Sample(e.target.value)}
            >
              <option value="" disabled>{loadingCc0 ? 'Загрузка…' : `Загрузить звук (${cc0SoundsInCategory.length})…`}</option>
              {cc0SoundsInCategory.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <label className="grid gap-1 text-[11px] text-mute">Сэмпл из проекта
              <select className={CONTROL} value={sequence.patch.sampleAssetId ?? ''} onChange={(e) => { sampleRequest.current++; assignSample(e.target.value || null); }}>
                <option value="">Без сэмпла (синтез)</option>
                {project.assets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <button className={BUTTON} onClick={async () => {
              const ticket = ++sampleRequest.current;
              const [loaded] = await importFromDialog(false);
              if (loaded && ticket === sampleRequest.current && useProjectStore.getState().session === session) assignSample(loaded.id);
            }}><Upload size={13} /> Добавить свой звук</button>
            {sequence.patch.sampleAssetId && <>
              <button type="button" className={BUTTON} onClick={() => {
                const midi = tuneSample(sequence.patch.sampleAssetId!, false);
                if (midi !== null) changePatch({ sampleRootMidi: midi });
              }}>Определить ноту</button>
              <div className="grid grid-cols-2 gap-1">
                <label className="grid gap-1 text-[10px] text-mute">Основная нота
                  <select className={CONTROL} value={Math.round(sequence.patch.sampleRootMidi)}
                    onChange={(e) => changePatch({ sampleRootMidi: Number(e.target.value) })}>
                    {Array.from({ length: 97 }, (_, index) => index + 12).map((midi) => <option key={midi} value={midi}>{midiToNoteName(midi)}</option>)}
                  </select>
                </label>
                <InstrumentNumber label="Подстройка · центы" min={-49} max={49} step={1}
                  value={Math.round((sequence.patch.sampleRootMidi - Math.round(sequence.patch.sampleRootMidi)) * 100)}
                  onChange={(cents) => changePatch({ sampleRootMidi: Math.round(sequence.patch.sampleRootMidi) + cents / 100 })} />
                <InstrumentNumber label="Уровень слоя" value={sequence.patch.sampleLevel} min={0} max={1} step={.01}
                  onChange={(sampleLevel) => changePatch({ sampleLevel })} />
              </div>
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={sequence.patch.sampleLoop}
                onChange={(e) => changePatch({ sampleLoop: e.target.checked })} className="accent-accent" /> Повторять сэмпл в ноте</label>
            </>}
          </div>
          <InstrumentLab patch={sequence.patch} assets={project.assets} change={changePatch}
            keys={() => { setOctave(4); setScaleLock(false); }} />
          <QuadPanel hasTable={!!sequence.patch.wavetable} key={session+"-"+(editingId??sequence.name)} value={sequence.patch.quad} change={quad=>changePatch({quad})}/>
          {!sequence.patch.quad && <>{sequence.patch.oscillators.map((osc, index) => (
            <OscillatorPanel key={index} index={index} osc={osc} update={(settings) => {
              const oscillators: InstrumentPatch['oscillators'] = [...sequence.patch.oscillators];
              oscillators[index] = { ...osc, ...settings };
              changePatch({ oscillators, ...(index === 0 && settings.wave ? { wavetable: undefined } : {}) });
            }} />
          ))}
          <label className="grid gap-1 text-[11px] text-mute">Фильтр
            <select className={CONTROL} value={sequence.patch.filter} onChange={(e) => changePatch({ filter: e.target.value as InstrumentPatch['filter'] })}>
              {Object.entries(FILTERS).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
            </select>
          </label>
          </>}
          </>}
          <div className="grid grid-cols-2 gap-1">
            {PARAMETERS.filter(([k])=>!sequence.patch.program||['attackMs','decayMs','sustain','releaseMs','drive','volume'].includes(k)).map(([id, label, min, max, step, fallback]) => (
              <InstrumentNumber key={id} label={label} min={min} max={max} step={step} value={(sequence.patch[id] as number | undefined) ?? fallback}
                onChange={(value) => changePatch({ [id]: value })} />
            ))}
          </div>
          <details className="rounded-lg border border-line bg-panel p-1.5">
            <summary className="cursor-pointer text-[11px] font-bold text-ink">Pro DSP: Унисон, FM, LFO, Арп</summary>
            <div className="mt-1.5 grid grid-cols-2 gap-1">
              <label className="grid gap-1 text-[10px] text-mute">Арпеджиатор
                <select className={CONTROL} value={sequence.patch.arpMode ?? 'off'}
                  onChange={(e) => changePatch({ arpMode: e.target.value as InstrumentPatch['arpMode'] })}>
                  <option value="off">Выкл.</option>
                  <option value="up">Вверх ↑</option>
                  <option value="down">Вниз ↓</option>
                  <option value="updown">Вверх-Вниз ↕</option>
                </select>
              </label>
              <label className="grid gap-1 text-[10px] text-mute">Шаг арпеджио
                <select className={CONTROL} value={sequence.patch.arpRate ?? 1}
                  onChange={(e) => changePatch({ arpRate: Number(e.target.value) })}>
                  <option value={0.5}>1/32 (быстро)</option>
                  <option value={1}>1/16</option>
                  <option value={2}>1/8</option>
                  <option value={4}>1/4</option>
                </select>
              </label>
              {!sequence.patch.program&&!sequence.patch.quad && <label className="col-span-2 grid gap-1 text-[10px] text-mute">Цель LFO
                <select className={CONTROL} value={sequence.patch.lfoTarget ?? 'filter'}
                  onChange={(e) => changePatch({ lfoTarget: e.target.value as InstrumentPatch['lfoTarget'] })}>
                  <option value="filter">Фильтр (Вау / Воббл)</option>
                  <option value="pitch">Высота (Вибрато)</option>
                  <option value="volume">Громкость (Тремоло)</option>
                </select>
              </label>}
              {PRO_DSP_PARAMETERS.filter(([k])=>sequence.patch.program?["chorus","delay","reverb"].includes(k):!sequence.patch.quad||!/^fm|^lfo/.test(k)).map(([id, label, min, max, step, fallback]) => (
                <InstrumentNumber key={id} label={label} min={min} max={max} step={step} value={(sequence.patch[id] as number | undefined) ?? fallback}
                  onChange={(value) => changePatch({ [id]: value })} />
              ))}
            </div>
          </details>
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
