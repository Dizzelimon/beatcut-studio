import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { AudioLines, Download, Keyboard, Lock, Paintbrush, Play, Plus, Square, Upload } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import {
  INSTRUMENT_PRESETS,
  MAX_INSTRUMENT_BARS,
  STEPS_PER_BAR,
  initialSequence,
  renderInstrument,
} from '@audio/InstrumentEngine';
import { detectSampleRoot } from '@audio/SamplePitch';
import { InstrumentKeyboard } from './InstrumentKeyboard';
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

const WAVES = { sine: 'Синус', triangle: 'Треугольник', sawtooth: 'Пила', square: 'Квадрат', off: 'Выкл.' } as const;
const FILTERS = { lowpass: 'Низкие частоты', highpass: 'Высокие частоты', bandpass: 'Полоса' } as const;
const CONTROL = 'min-w-0 rounded-lg border border-line bg-bg px-2 py-1.5 text-xs text-ink';
const BUTTON = 'inline-flex items-center gap-1.5 rounded-lg bg-panel2 px-2.5 py-1.5 text-xs font-semibold hover:bg-line disabled:opacity-45';

const QWERTY_KEY_OFFSETS: Record<string, number> = {
  KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8, KeyN: 9, KeyJ: 10, KeyM: 11,
  KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19, Digit6: 20, KeyY: 21, Digit7: 22, KeyU: 23,
};

type PatchNumber = {
  [Key in keyof InstrumentPatch]-?: InstrumentPatch[Key] extends number ? Key : never;
}[keyof InstrumentPatch];

const PARAMETERS: readonly [PatchNumber, string, number, number, number][] = [
  ['attackMs', 'Атака · мс', 1, 600, 1], ['decayMs', 'Спад · мс', 4, 1000, 1],
  ['sustain', 'Удержание', 0, 1, .01], ['releaseMs', 'Затухание · мс', 8, 2000, 1],
  ['cutoffHz', 'Частота среза · Гц', 30, 18000, 10], ['resonance', 'Резонанс', 0, 18, .1],
  ['drive', 'Насыщение', 0, 1, .01], ['glideSemitones', 'Сдвиг · п/т', -24, 36, 1],
  ['volume', 'Уровень', 0, 1, .01],
];

interface PianoCell { midi: number; step: number }

export function InstrumentPanel({ active }: { active: boolean }) {
  const root = useRef<HTMLElement>(null);
  const gesture = useRef<{ pointer: number; last: PianoCell; visited: Set<string> } | null>(null);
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
    if (!active || !qwertyEnabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey
        || document.querySelector('dialog[open]') || !root.current?.contains(document.activeElement)) return;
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

  function placeNotes(cells: PianoCell[]) {
    const existing = sequenceRef.current;
    const notes = [...existing.notes];
    let chosen: InstrumentNote | undefined;
    for (const { midi, step } of cells) {
      const present = notes.find((note) => note.midi === midi && step >= note.startStep && step < note.startStep + note.lengthSteps);
      if (present) { chosen = present; continue; }
      if (step < 0 || step >= steps || notes.length >= 512) continue;
      const next = notes.filter((note) => note.midi === midi && note.startStep > step)
        .reduce((nearest, note) => Math.min(nearest, note.startStep), steps);
      chosen = { midi, startStep: step, lengthSteps: Math.min(noteLength, next - step), velocity };
      notes.push(chosen);
    }
    if (existing.notes.length !== notes.length) {
      sequenceRef.current = { ...existing, notes };
      setSequence(sequenceRef.current);
    }
    if (chosen) {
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
    placeNotes([cell]);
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
    if (crossed.length) placeNotes(crossed);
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

  function assignSample(id: string | null) {
    releaseAll();
    if (!id) {
      const oscillators = initialSequence().patch.oscillators;
      setSequence((value) => ({ ...value, patch: {
        ...value.patch, sampleAssetId: null,
        oscillators: value.patch.oscillators.every((osc) => osc.wave === 'off') ? oscillators : value.patch.oscillators,
      } }));
      return;
    }
    const detected = tuneSample(id, true);
    setScaleLock(false);
    setSequence((value) => ({ ...value, patch: {
      ...value.patch, sampleAssetId: id, sampleRootMidi: detected ?? 60, sampleLevel: 1, sampleLoop: false,
      oscillators: [{ ...value.patch.oscillators[0], wave: 'off' }, { ...value.patch.oscillators[1], wave: 'off' }],
      attackMs: 3, sustain: 1, releaseMs: 95, filter: 'lowpass', cutoffHz: 18000, resonance: .4, drive: 0,
    } }));
  }

  const render = (value = sequence): Promise<AudioBuffer> => {
    const sample = value.patch.sampleAssetId ? engine.getBuffer(value.patch.sampleAssetId) : undefined;
    if (value.patch.sampleAssetId && !sample) throw new Error('Сэмпл для этого инструмента не загружен.');
    return renderInstrument(value, project.bpm, beatsPerBar, sample);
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

  const editNote = (changes: Partial<InstrumentNote>): void => {
    if (!selectedNote) return;
    const nextStart = sequence.notes.filter((note) => note.midi === selectedNote.midi && note.startStep > selectedNote.startStep)
      .reduce((nearest, note) => Math.min(nearest, note.startStep), steps);
    const lengthSteps = Math.min(changes.lengthSteps ?? selectedNote.lengthSteps, nextStart - selectedNote.startStep);
    setSequence({ ...sequence, notes: sequence.notes.map((note) => note === selectedNote ? { ...note, ...changes, lengthSteps } : note) });
  };

  return (
    <section ref={root} className="instrument-panel flex h-full min-h-0 flex-col gap-2" aria-label="Синтезатор"
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) releaseAll(); }}>
      <div className="flex flex-wrap items-center gap-1.5">
        <select aria-label="Пресет инструмента" value="" onChange={(e) => applyPreset(Number(e.target.value))} className={CONTROL}>
          <option value="" disabled>Выбрать пресет</option>
          {INSTRUMENT_PRESETS.map(({ name }, index) => <option key={name} value={index}>{name}</option>)}
        </select>
        <input aria-label="Название инструмента" className={CONTROL + ' w-32'} value={sequence.name}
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
        <button className={BUTTON} disabled={!sequence.notes.length} onClick={() => void saveAudioExport('wav',
          sequence.name, async () => encodeWav16(await render()))}><Download size={13} /> WAV</button>
      </div>

      <div className="instrument-body min-h-0 flex-1">
        <div className="flex min-h-0 flex-col gap-1.5 rounded-xl bg-bg p-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-mute">
            <label>Такты <select className={CONTROL} value={sequence.bars} onChange={(e) => {
              const bars = Number(e.target.value);
              setSequence({ ...sequence, bars, notes: sequence.notes.filter((note) => note.startStep < bars * 16)
                .map((note) => ({ ...note, lengthSteps: Math.min(note.lengthSteps, bars * 16 - note.startStep) })) });
            }}>{Array.from({ length: MAX_INSTRUMENT_BARS }, (_, index) => <option key={index}>{index + 1}</option>)}</select></label>
            <label>Октава <select className={CONTROL} value={octave} onChange={(e) => setOctave(Number(e.target.value))}>
              {[0, 1, 2, 3, 4, 5, 6, 7].map((oct) => <option key={oct}>{oct}</option>)}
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
              title="Играть клавишами Z–M и Q–U, когда фокус в синтезаторе"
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
            <button className={BUTTON} onClick={() => { setSequence({ ...sequence, notes: [] }); setActiveNote(null); }}>Очистить</button>
          </div>
          <InstrumentKeyboard baseMidi={baseMidi} allowed={scaleLock ? scalePitchClasses : null} pressed={pressed}
            press={(midi) => press('piano', midi)} release={() => release('piano')} audition={auditionLive} />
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
                      onClick={() => void auditionLive(midi)}
                      className={`sticky left-0 z-10 w-12 shrink-0 border-b border-line px-2 text-left text-[10px] font-semibold ${
                        inScale
                          ? 'bg-panel2 text-ink'
                          : noteName.includes('#')
                            ? 'bg-bg text-mute'
                            : 'bg-panel text-mute'
                      }`}
                    >
                      {noteName}
                    </button>
                    {Array.from({ length: steps }, (_, step) => {
                      const note = sequence.notes.find((item) => item.midi === midi && step >= item.startStep && step < item.startStep + item.lengthSteps);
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
                          title={`Шаг ${step + 1}`}
                          className={`w-[24px] shrink-0 border-b border-line/70 ${
                            step % 4 === 0 ? 'border-l border-l-mute/50' : 'border-l border-l-line/45'
                          } ${
                            isSelected
                              ? 'bg-track-melody'
                              : note
                                ? 'bg-accent/80'
                                : isPlayhead
                                  ? 'bg-white/20'
                                  : inScale
                                    ? step % 8 < 4 ? 'bg-panel/90 hover:bg-panel2' : 'bg-bg hover:bg-panel2'
                                    : 'bg-bg/40 opacity-70 hover:bg-panel2'
                          }`}
                          onClick={(event) => { if (event.detail === 0) placeNotes([{ midi, step }]); }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            if (note) setSequence({ ...sequence, notes: sequence.notes.filter((item) => item !== note) });
                          }}
                          onKeyDown={(e) => {
                            if (!note || e.key !== 'Delete') return;
                            e.stopPropagation();
                            setSequence({ ...sequence, notes: sequence.notes.filter((item) => item !== note) });
                          }}
                        />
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
          <div className="space-y-1 border-b border-line pb-2">
            <label className="grid gap-1 text-[11px] text-mute">Сэмпл на клавишах
              <select className={CONTROL} value={sequence.patch.sampleAssetId ?? ''} onChange={(e) => { sampleRequest.current++; assignSample(e.target.value || null); }}>
                <option value="">Без сэмпла</option>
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
