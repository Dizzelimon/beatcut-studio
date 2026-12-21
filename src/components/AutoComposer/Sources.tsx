import { useRef, useState, useEffect } from 'react';
import { AudioEngine } from '@audio/AudioEngine';
import { parseMidiFile } from '@audio/MidiFileIO';
import { detectSampleRoot } from '@audio/SamplePitch';
import { midiToNoteName } from '@audio/dsp/MusicTheory';
import { listen, transcribe, tappedBeat } from '@audio/autocomposer/listen';
import type { CompositionConfig } from '@audio/autocomposer/types';
import type { SoundOverrides } from '@audio/autocomposer/engine';
import { GENRE_PROFILES } from '@audio/autocomposer/profiles';
import { clamp } from '@shared/defaults';
import { Mic, Music2, FileMusic, AudioLines, Fingerprint } from 'lucide-react';
export type SourceProps = {
  c: CompositionConfig;
  patch: (p: Partial<CompositionConfig>) => void;
  files: SoundOverrides;
  setFiles: (f: SoundOverrides) => void;
  example: boolean;
  busy: (b: boolean) => void;
  stop: () => void;
};
type Kind = 'groove' | 'tone' | 'form' | 'example' | 'hum' | 'midi' | 'sample';
export function Sources({ c, patch, files, setFiles, example, busy, stop: stopPreview }: SourceProps) {
  const [info, setInfo] = useState(''),
    [error, setError] = useState(''),
    [recording, setRecording] = useState(false);
  const timing = useRef<ReturnType<typeof listen>['timing']>();
  function adjustTempo(value: number) {
    const tempo = clamp(Math.round(value), 60, 200);
    patch({
      bpm: tempo,
      ...(c.reference && timing.current ? { reference: { ...c.reference, ...timing.current(tempo) } } : {}),
    });
  }
  const mounted = useRef(true),
    taps = useRef<number[]>([]),
    tempo = useRef<number[]>([]),
    rec = useRef<MediaRecorder>(),
    input = useRef<HTMLInputElement>(null),
    timer = useRef(0),
    mode = useRef<Kind>('example');
  const bpm = c.bpm === 'auto' ? GENRE_PROFILES[c.genre].defaultBpm : c.bpm;
  function stop() {
    window.clearTimeout(timer.current);
    const recorder = rec.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    recorder?.stream.getTracks().forEach((t) => t.stop());
    rec.current = undefined;
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stop();
    };
  }, []);
  async function read(file: Blob, kind: Kind, name: string) {
    busy(true);
    setError('');
    setInfo('Читаю запись…');
    try {
      if (file.size > 128 * 1024 * 1024) throw Error('Выбери фрагмент до 128 МБ.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!mounted.current) return;
      if (kind === 'midi') {
        const midi = parseMidiFile(bytes);
        if (!midi.notes.length) throw Error('В файле нет нот.');
        patch({
          guide: midi.notes,
          extend: false,
          rootNote: 'auto',
          scaleMode: 'auto',
          targetBars: Math.max(midi.bars, 4),
          bpm: clamp(Math.round(midi.bpm ?? bpm), 60, 200),
          noLead: false,
        });
        setInfo(name);
        return;
      }
      const buf = await AudioEngine.instance.decode(bytes);
      if (!mounted.current) return;
      if (kind === 'groove' || kind === 'form' || kind === 'tone') {
        const source = listen(buf, bpm);
        const old = c.reference ?? source.reference;
        const part =
          kind === 'tone'
            ? { air: source.reference.air, low: source.reference.low }
            : kind === 'form'
              ? { energy: source.reference.energy, density: source.reference.density, drop: source.reference.drop }
              : source.timing(bpm);
        if (kind === 'groove') timing.current = source.timing;
        patch({
          reference: { ...old, ...part },
          [kind === 'form' ? 'followForm' : kind === 'tone' ? 'followTone' : 'followGroove']: true,
        });
        setInfo({ tone: 'Окраска', form: 'Форма', groove: 'Ритм' }[kind] + ' · ' + name);
      } else if (kind === 'example') {
        const a = listen(buf, bpm);
        timing.current = a.timing;
        patch({
          ...(a.key ? { rootNote: a.key.root, scaleMode: a.key.mode } : {}),
          bpm: a.bpm,
          reference: a.reference,
          followTone: true,
          followForm: true,
          followGroove: true,
        });
        setInfo(
          name +
            ' · ' +
            (a.detected ? 'распознано ≈ ' + a.bpm + ' BPM' : 'темп не определён') +
            (a.key ? ' · ' + a.key.label : ''),
        );
      } else if (kind === 'hum') {
        const guide = transcribe(buf, bpm);
        patch({
          guide,
          extend: true,
          bpm,
          rootNote: 'auto',
          scaleMode: 'auto',
          noLead: false,
          targetBars: Math.min(256, Math.ceil((guide.at(-1)!.startStep + guide.at(-1)!.lengthSteps) / 16) + 8),
        });
        setInfo(
          name +
            ' · ' +
            guide
              .slice(0, 8)
              .map((n) => midiToNoteName(n.midi))
              .join(' '),
        );
      } else {
        if (buf.duration > 30) throw Error('Возьми одну ноту или короткий звук до 30 секунд.');
        const rootMidi = detectSampleRoot(buf) ?? 60;
        const sample = { buffer: buf, rootMidi, name };
        setFiles({ ...files, 'midi:lead': sample, 'midi:cowbell': sample });
        patch({ noLead: false, sourcePatch: undefined });
        setInfo(name + ' · основа ' + midiToNoteName(rootMidi));
      }
    } catch (e) {
      setInfo('');
      setError(e instanceof Error ? e.message : 'Не удалось разобрать файл.');
    } finally {
      if (mounted.current) busy(false);
    }
  }
  async function record() {
    if (recording) {
      stop();
      return;
    }
    stopPreview();
    setError('');
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current || rec.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const recorder = new MediaRecorder(stream),
        chunks: Blob[] = [];
      rec.current = recorder;
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = () => {
        recorder.stream.getTracks().forEach((t) => t.stop());
        if (mounted.current) {
          setRecording(false);
          void read(new Blob(chunks, { type: recorder.mimeType }), 'hum', 'Микрофон');
        }
      };
      recorder.start();
      setRecording(true);
      timer.current = window.setTimeout(stop, 20000);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      rec.current = undefined;
      setError('Микрофон недоступен. Проверь разрешение Windows или выбери файл.');
    }
  }
  function choose(k: Kind) {
    mode.current = k;
    if (input.current) {
      input.current.accept = k === 'midi' ? '.mid,.midi' : 'audio/*,.wav,.mp3,.ogg,.flac,.m4a,.webm';
      input.current.click();
    }
  }
  function tap(asTempo: boolean) {
    const list = asTempo ? tempo : taps,
      now = performance.now(),
      last = list.current.at(-1);
    if (!last || now - last > (asTempo ? 1500 : Math.min(4800, 240000 / bpm))) list.current = [];
    list.current.push(now);
    if (asTempo) {
      list.current = list.current.slice(-6);
      const a = list.current;
      if (a.length > 1) patch({ bpm: clamp(Math.round((60000 * (a.length - 1)) / (now - a[0])), 60, 200) });
      setInfo('Ударов темпа · ' + a.length);
    } else {
      patch({ sourceBeat: tappedBeat(list.current.slice(-32), bpm), bpm, noDrums: false });
      setInfo('Свой ритм · 1 такт');
    }
  }
  const ref = c.reference,
    pattern = c.sourceBeat;
  return (
    <details open={example || !!c.guide || !!pattern || !!ref || undefined} className="source">
      <summary>Своя музыка и звуки</summary>
      <p>Пример задаёт темп, акценты и характер. Файлы обрабатываются на этом компьютере.</p>
      <input
        hidden
        ref={input}
        type="file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void read(f, mode.current, f.name);
          e.target.value = '';
        }}
      />
      <div className="pair">
        <button onClick={() => choose('example')}>
          <AudioLines size={14} />
          Трек-пример
        </button>
        <button onClick={() => choose('midi')}>
          <FileMusic size={14} />
          MIDI
        </button>
        <button className={recording ? 'red' : ''} onClick={() => void record()}>
          <Mic size={14} />
          {recording ? 'Стоп' : 'Напеть'}
        </button>
        <button onClick={() => choose('hum')}>
          <Music2 size={14} />
          Запись голоса
        </button>
        <button onClick={() => choose('sample')}>
          <Fingerprint size={14} />
          Свой тембр
        </button>
        <button onClick={() => tap(true)}>Стучать темп</button>
      </div>
      <button className="wide" onClick={() => tap(false)}>
        Настучать ритм бочки · {bpm} BPM
      </button>
      {recording && <p>Пой одну мелодию до 20 секунд, затем нажми «Стоп».</p>}
      {info && <p>{info}</p>}
      {error && <p role="alert">{error}</p>}
      {ref && (
        <>
          <div className="mini-steps">
            {ref.rhythm.map((v, i) => (
              <button
                key={i}
                title={'Акцент ' + (i + 1)}
                style={{ background: 'rgba(128,101,255,' + (0.14 + 0.8 * v) + ')' }}
                onClick={() =>
                  patch({
                    reference: { ...ref, rhythm: ref.rhythm.map((n, j) => (i === j ? (n > 0.63 ? 0 : 1) : n)) },
                  })
                }
              />
            ))}
          </div>
          <div className="row">
            {(
              [
                ['followGroove', 'Ритм'],
                ['followForm', 'Энергия'],
                ['followTone', 'Окраска'],
              ] as const
            ).map(([k, label]) => (
              <button key={k} aria-pressed={c[k]} onClick={() => patch({ [k]: !c[k] })}>
                {label}
              </button>
            ))}
          </div>
          <details>
            <summary>Влияние примера и другие записи</summary>
            {(
              [
                ['grooveWeight', 'Ритм', 0.8],
                ['formWeight', 'Момент дропа', 1],
                ['energyWeight', 'Энергия', 0.55],
                ['densityWeight', 'Плотность ударов', 0.65],
                ['toneWeight', 'Окраска', 1],
              ] as const
            ).map(([id, label, initial]) => (
              <label key={id}>
                {label} · {Math.round((c[id] ?? initial) * 100)}%
                <input
                  type="range"
                  min="0"
                  max="1"
                  step=".05"
                  value={c[id] ?? initial}
                  onChange={(e) => patch({ [id]: +e.target.value })}
                />
              </label>
            ))}
            <p>Возьми один признак из другого файла. Темп и тональность останутся прежними.</p>
            <div className="row">
              <button onClick={() => choose('groove')}>Ритм</button>
              <button onClick={() => choose('form')}>Форма</button>
              <button onClick={() => choose('tone')}>Окраска</button>
            </div>
          </details>
          <p>Для трека выбрано {bpm} BPM. Если ритм вдвое медленнее или быстрее, поправь темп.</p>
          <div className="row">
            <button disabled={bpm < 120} onClick={() => adjustTempo(bpm / 2)}>
              ½ BPM
            </button>
            <button disabled={bpm > 100} onClick={() => adjustTempo(bpm * 2)}>
              ×2 BPM
            </button>
            <button
              onClick={() => {
                timing.current = undefined;
                patch({ reference: undefined });
                setInfo('');
              }}
            >
              Сбросить
            </button>
          </div>
        </>
      )}
      {pattern && (
        <>
          <p>
            {pattern.name} · {pattern.stepCount} шагов
          </p>
          {pattern.lanes.length === 1 && pattern.stepCount === 16 && (
            <div className="mini-steps">
              {pattern.lanes[0].steps.map((s, i) => (
                <button
                  key={i}
                  title={'Шаг ' + (i + 1)}
                  aria-pressed={s.active}
                  onClick={() => {
                    const copy = structuredClone(pattern);
                    copy.lanes[0].steps[i].active = !s.active;
                    patch({ sourceBeat: copy });
                  }}
                />
              ))}
            </div>
          )}
          <button
            onClick={() => {
              taps.current = [];
              patch({ sourceBeat: undefined });
              setFiles(Object.fromEntries(Object.entries(files).filter(([id]) => !id.startsWith('drum:'))));
              setInfo('');
            }}
          >
            Убрать ритм
          </button>
        </>
      )}
      {c.guide && (
        <div className="row">
          <label>
            <input type="checkbox" checked={!!c.extend} onChange={() => patch({ extend: !c.extend })} /> Продолжить
          </label>
          <button
            onClick={() => {
              patch({ guide: undefined, sourcePatch: undefined });
              setInfo('');
            }}
          >
            Убрать {c.guide.length} нот
          </button>
        </div>
      )}
      {files['midi:lead'] && (
        <button
          onClick={() => {
            const f = { ...files };
            delete f['midi:lead'];
            delete f['midi:cowbell'];
            setFiles(f);
            patch({ sourcePatch: undefined });
            setInfo('');
          }}
        >
          Убрать свой тембр
        </button>
      )}
    </details>
  );
}
