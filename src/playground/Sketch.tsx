import { useEffect, useRef, useState } from 'react';
import { Mic, Music2, Play, Square } from 'lucide-react';
import { VoiceRecorder } from '../components/Start/VoiceRecorder';
import { useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { useUIStore } from '@store/useUIStore';
import { AudioEngine } from '@audio/AudioEngine';
import { INSTRUMENT_PRESETS, renderInstrument } from '@audio/InstrumentEngine';
import { midiToNoteName } from '@audio/dsp/MusicTheory';
import { voiceNotes, knockPattern, tapPattern } from '@audio/VoiceSketch';
import { createDefaultBeatPattern, renderBeatPatternToBuffer } from '@audio/BeatMakerEngine';
import type { InstrumentNote } from '@shared/types/instrument';
import { createClipDefaults } from '@shared/defaults';
import { runLocal } from './Desk';

export function Sketch({ compare, close }: { compare: () => void; close: () => void }) {
  const p = useProjectStore((s) => s.project);
  const [mode, set] = useState<'melody' | 'rhythm'>('melody'),
    [recording, record] = useState(false),
    [take, save] = useState<AudioBuffer>(),
    [file, choose] = useState(''),
    [offset, seek] = useState(0);
  const [notes, write] = useState<InstrumentNote[]>([]),
    [lane, hit] = useState<number[]>(Array(16).fill(0)),
    [preset, patch] = useState(0);
  const [grid, snap] = useState(0.5),
    [scale, lock] = useState(true),
    [prompt, ask] = useState(''),
    [busy, wait] = useState(false),
    [text, say] = useState('');
  const audio = take ?? AudioEngine.instance.getBuffer(file);
  const taps = useRef<{ seconds: number; strength: number }[]>([]);
  const token = useRef(new AbortController());
  useEffect(
    () => () => {
      token.current.abort();
      AudioEngine.instance.stopPreview();
    },
    [],
  );
  const bars = Math.max(1, Math.ceil(notes.reduce((n, k) => Math.max(n, k.startStep + k.lengthSteps), 0) / 16));
  const seq = { notes, bars, name: 'Мой напев', patch: structuredClone(INSTRUMENT_PRESETS[preset].patch) };
  const rhythm = mode === 'rhythm',
    ready = rhythm ? lane.some(Boolean) : !!notes.length;
  function reset() {
    write([]);
    hit(Array(16).fill(0));
    taps.current = [];
    say('');
    AudioEngine.instance.stopPreview();
  }
  function tap() {
    const seconds = performance.now() / 1000;
    if (taps.current.length && seconds - taps.current[0].seconds >= 240 / p.bpm) taps.current = [];
    taps.current.push({ seconds, strength: 0.94 });
    hit(tapPattern(taps.current, p.bpm));
    say('Начни новый такт после паузы или поправь квадратики.');
  }
  async function act(key: 'detect' | 'play' | 'add' | 'song') {
    if (busy) return;
    wait(true);
    say('Обрабатываю…');
    const ac = token.current,
      engine = AudioEngine.instance;
    engine.stopPreview();
    try {
      if (key === 'detect' && audio) {
        if (rhythm) {
          const kicks = knockPattern(audio, p.bpm, offset);
          hit(kicks);
          say(
            kicks.some(Boolean)
              ? 'Первый такт готов. Нажми на шаг, чтобы исправить удар.'
              : 'Ударов не слышно. Попробуй ещё раз.',
          );
        } else {
          const result = await voiceNotes(
            audio,
            p.bpm,
            grid,
            scale ? p.musicalScale : undefined,
            offset,
            ac.signal,
          );
          write(result);
          say(
            result.length
              ? 'Распознано нот · ' +
                  result.length +
                  ' · тактов ' +
                  Math.ceil((result.at(-1)!.startStep + result.at(-1)!.lengthSteps) / 16)
              : 'Не нашёл устойчивых нот. Напой чуть громче без фоновой музыки.',
          );
        }
        return;
      }
      if (!ready) return;
      const pattern = createDefaultBeatPattern();
      pattern.lanes[0].steps = lane.map((v) => ({ active: v > 0, velocity: v }));
      if (key === 'play') {
        const preview = rhythm
          ? await renderBeatPatternToBuffer(pattern, p.bpm, 1)
          : await renderInstrument(seq, p.bpm, 4);
        ac.signal.throwIfAborted();
        await engine.previewAudio(preview);
        say('Слушай результат');
        return;
      }
      if (key === 'song') {
        await runLocal(
          'compose',
          {
            guideNotes: notes,
            prompt: prompt || 'лофи',
            bpm: p.bpm,
            bars: Math.min(64, Math.max(8, bars * 2)),
            mode: 'pro',
            takeName: 'Из напева',
          },
          'assist',
          ac.signal,
        );
        compare();
        return;
      }
      const s = useProjectStore.getState(),
        beat = useTransportStore.getState().positionBeat;
      if (rhythm) {
        await runLocal('beat', { name: 'Мой ритм', kick: lane }, 'auto', ac.signal);
        const ui = useUIStore.getState();
        ui.setActiveBeatPatternIndex(useProjectStore.getState().project.beatPatterns.length - 1);
        ui.setDrawerTab('beat');
        ui.setDrawerOpen(true);
        ui.setWelcomeOpen(false);
      } else {
        const c = createClipDefaults('midi-virtual', 'Мой напев', beat, bars * 4);
        c.midiData = seq;
        s.batchEdits(() => {
          const id = s.addTrack('melody', 'Мой напев');
          s.addClip(id, c);
          useUIStore.getState().setSelectedTrack(id);
        });
        useUIStore.getState().setSelection([c.id]);
        useUIStore.getState().setWelcomeOpen(false);
      }
      close();
    } catch (e) {
      say((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <h2 className="flex-1">Музыка из записи</h2>
        {(['melody', 'rhythm'] as const).map((m) => (
          <button
            key={m}
            disabled={busy}
            className={'rounded-lg px-3 py-2 ' + (mode === m ? 'bg-accent' : 'bg-bg')}
            onClick={() => {
              reset();
              set(m);
            }}
          >
            {m === 'melody' ? 'Напеть' : 'Настучать'}
          </button>
        ))}
      </div>
      <p>
        {rhythm
          ? 'Настучи рисунок бочки в темпе проекта. Первый удар задаёт начало такта. Снейр, хэты и клэп можно изменить в бит-машине.'
          : 'Напой одну мелодию без аккомпанемента. Можно взять фрагмент из библиотеки. Запись обрабатывается локально, до 30 секунд.'}
      </p>
      <div className="flex gap-2 items-center">
        <button disabled={busy} onClick={() => record(true)}>
          <Mic size={14} /> Микрофон
        </button>
        <select
          aria-label="Источник"
          disabled={busy}
          className="flex-1 min-w-0"
          value={file}
          onChange={(e) => {
            reset();
            save(undefined);
            choose(e.target.value);
            seek(0);
          }}
        >
          <option value="">{take ? 'Записанный фрагмент' : 'Звук проекта'}</option>
          {p.assets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        {audio && (
          <label>
            С{' '}
            <input
              type="number"
              step=".1"
              className="w-20"
              min={0}
              max={audio.duration}
              value={offset}
              disabled={busy}
              onChange={(e) => {
                reset();
                seek(Math.min(audio.duration, Math.max(0, +e.target.value)));
              }}
            />{' '}
            с
          </label>
        )}
      </div>
      {!rhythm && (
        <div className="flex gap-3 items-center">
          <select
            disabled={busy}
            aria-label="Сетка"
            value={grid}
            onChange={(e) => {
              reset();
              snap(+e.target.value);
            }}
          >
            <option value="0">Свободно</option>
            <option value="0.5">Сетка 1/32</option>
            <option value="1">Сетка 1/16</option>
            <option value="2">Сетка 1/8</option>
          </select>
          <label>
            <input
              disabled={busy}
              type="checkbox"
              checked={scale}
              onChange={(e) => {
                reset();
                lock(e.target.checked);
              }}
            />{' '}
            Лад проекта · {p.musicalScale.label}
          </label>
        </div>
      )}
      <div className="flex gap-2">
        <button className="main" disabled={!audio || busy} onClick={() => void act('detect')}>
          Распознать {rhythm ? 'удары' : 'ноты'}
        </button>
        {rhythm && (
          <button
            disabled={busy}
            onPointerDown={tap}
            onClick={(e) => {
              if (!e.detail) tap();
            }}
          >
            Настучать здесь · {p.bpm} BPM
          </button>
        )}
      </div>
      {rhythm && (
        <div className="flex gap-1">
          {lane.map((v, i) => (
            <button
              key={i}
              className={'flex-1 rounded h-11 ' + (v ? 'bg-accent' : i % 4 ? 'bg-bg' : 'bg-panel2')}
              aria-pressed={v > 0}
              onClick={() => hit(lane.map((x, j) => (j === i ? (x ? 0 : 0.85) : x)))}
            >
              {i + 1}
            </button>
          ))}
        </div>
      )}
      {!!notes.length && (
        <>
          <div className="relative bg-bg rounded-lg h-28 overflow-hidden">
            {notes.map((n, i) => (
              <i
                key={i}
                title={midiToNoteName(n.midi)}
                className="absolute bg-accent rounded-sm h-1.5"
                style={{
                  left: (n.startStep * 100) / (bars * 16) + '%',
                  width: (n.lengthSteps * 99) / (bars * 16) + '%',
                  bottom: Math.min(93, Math.max(3, 50 + 2 * (n.midi - 60))) + '%',
                }}
              />
            ))}
          </div>
          <select aria-label="Инструмент" disabled={busy} value={preset} onChange={(e) => patch(+e.target.value)}>
            {INSTRUMENT_PRESETS.map((x, i) => (
              <option key={i} value={i}>
                {x.name}
              </option>
            ))}
          </select>
        </>
      )}
      {ready && (
        <div className="flex flex-wrap gap-2">
          <button disabled={busy} onClick={() => void act('play')}>
            <Play size={14} /> Слушать
          </button>
          <button onClick={() => AudioEngine.instance.stopPreview()}>
            <Square size={13} /> Стоп
          </button>
          <button className="main" disabled={busy} onClick={() => void act('add')}>
            {rhythm ? 'В бит-машину' : 'Добавить MIDI на курсор'}
          </button>
        </div>
      )}
      {ready && !rhythm && (
        <div className="flex gap-2">
          <input
            maxLength={300}
            value={prompt}
            onChange={(e) => ask(e.target.value)}
            className="flex-1"
            placeholder="Стиль сопровождения, например лофи"
          />
          <button disabled={busy} onClick={() => void act('song')}>
            <Music2 size={15} /> Собрать аранжировку
          </button>
        </div>
      )}
      <p role="status">{text}</p>
      {recording && (
        <VoiceRecorder
          onClose={() => record(false)}
          onClip={(b) => {
            reset();
            choose('');
            save(b);
            seek(0);
          }}
        />
      )}
    </div>
  );
}
