import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Download, Keyboard, Lock, Play, Plus, Square, Upload } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import {
  INSTRUMENT_PRESETS,
  MAX_INSTRUMENT_BARS,
  STEPS_PER_BAR,
  initialSequence,
  playLiveNote,
  renderInstrument,
} from '@audio/InstrumentEngine';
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

export function InstrumentPanel() {
  const project = useProjectStore((s) => s.project);
  const session = useProjectStore((s) => s.session);
  const selectedId = useUIStore((s) => s.selectedClipIds[0]);
  const selectedTrackId = useUIStore((s) => s.selectedTrackId);
  const drawerOpen = useUIStore((s) => s.drawerOpen);
  const drawerTab = useUIStore((s) => s.drawerTab);
  const selected = selectedId ? findClipInProject(project, selectedId) : null;
  const asset = project.assets.find(({ id }) => id === selected?.clip.assetId);

  const [sequence, setSequence] = useState<InstrumentSequence>(initialSequence);
  const [octave, setOctave] = useState(4);
  const [noteLength, setNoteLength] = useState(2);
  const [velocity, setVelocity] = useState(.78);
  const [scaleLock, setScaleLock] = useState(true);
  const [qwertyEnabled, setQwertyEnabled] = useState(true);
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
    return Array.from({ length: 12 }, (_, index) => (octave + 1) * 12 + 11 - index);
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

  const auditionLive = async (midi: number): Promise<void> => {
    try {
      await engine.resume();
      const sample = sequence.patch.sampleAssetId ? engine.getBuffer(sequence.patch.sampleAssetId) : undefined;
      playLiveNote(engine.context, engine.masterInput, midi, velocity, sequence.patch, 0.25, sample);
    } catch {
      /* ignore */
    }
  };

  // Игра мелодий с компьютерной клавиатуры (как FL Studio "Typing Keyboard to Piano")
  useEffect(() => {
    if (!qwertyEnabled || !drawerOpen || drawerTab !== 'instrument') return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
      const semitone = QWERTY_KEY_OFFSETS[e.code];
      if (semitone === undefined) return;
      const midi = clamp((octave + 1) * 12 + semitone, 12, 108);
      void auditionLive(midi);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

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
    <section className="flex h-full min-h-0 flex-col gap-2" aria-label="Синтезатор">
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
            <button
              type="button"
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
              title="Играть ноты клавишами Z-M и Q-U на клавиатуре (как в FL Studio)"
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold ${
                qwertyEnabled ? 'bg-accent/25 text-accent' : 'bg-panel2 text-mute'
              }`}
            >
              <Keyboard size={11} /> Клавиши ПК
            </button>
            <button className={BUTTON} onClick={() => { setSequence({ ...sequence, notes: [] }); setActiveNote(null); }}>Очистить</button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-line">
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
                          onClick={() => {
                            if (note) { setActiveNote({ midi, startStep: note.startStep }); void auditionLive(midi); return; }
                            const nextStart = sequence.notes.filter((item) => item.midi === midi && item.startStep > step)
                              .reduce((nearest, item) => Math.min(nearest, item.startStep), steps);
                            const newNote = { midi, startStep: step, lengthSteps: Math.min(noteLength, nextStart - step), velocity };
                            setSequence({ ...sequence, notes: [...sequence.notes, newNote] });
                            setActiveNote(newNote);
                            void auditionLive(midi);
                          }}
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
