import { t as translate } from './language';
import { useState } from 'react';
import { AudioEngine } from '@audio/AudioEngine';
import { INSTRUMENT_PRESETS } from '@audio/InstrumentEngine';
import { voiceNotes, knockPattern, tapPattern } from '@audio/VoiceSketch';
import { listen, tappedBeat } from '@audio/autocomposer/listen';
import type { CompositionConfig } from '@audio/autocomposer/types';
import { guideFromClip } from '@audio/midiWindow';
import { midiToNoteName } from '@audio/dsp/MusicTheory';
import type { MobileSession } from '../core/session';
import type { Operation } from './TimelineEditor';
import { VoiceRecorder } from './VoiceRecorder';

export function ComposerInputs({ session, config, update, run, disabled, onOpenProject }: {
  session: MobileSession; config: CompositionConfig; update: (patch: Partial<CompositionConfig>) => void;
  run: Operation; disabled: boolean; onOpenProject: () => void;
}) {
  const { project, activePatternIndex, recording } = session.getSnapshot();
  const [asset, setAsset] = useState('');
  const [percussion, setPercussion] = useState(false);
  const [instrument, setInstrument] = useState(0);
  const [taps, setTaps] = useState<number[]>([]);
  const bpm = config.bpm === 'auto' ? project.bpm : config.bpm;
  const guide = config.guide ?? [];
  const sequence = {
    name: 'Эскиз · ' + INSTRUMENT_PRESETS[instrument].name,
    patch: INSTRUMENT_PRESETS[instrument].patch,
    notes: guide,
    bars: Math.max(1, Math.ceil(guide.reduce((m, n) => Math.max(m, n.startStep + n.lengthSteps), 0) / 16)),
  };
  const getAudio = () => {
    const audio = AudioEngine.instance.getBuffer(asset);
    if (!audio) throw Error('Выбери доступный звук проекта.');
    return audio;
  };
  const setBeat = (steps: number[]) => {
    if (!steps.some(Boolean)) throw Error('Удары не найдены. Попробуй ещё раз.');
    const pattern = tappedBeat([], bpm);
    pattern.lanes[0].steps = steps.map(value => ({ active: value > 0, velocity: value || .8 }));
    update({ sourceBeat: pattern, bpm, skipIntro: true });
  };
  const analyze = async (buffer: AudioBuffer) => {
    if (percussion) {
      setBeat(knockPattern(buffer, bpm));
      return 'Ритм готов. Сохрани паттерн или создай аранжировку.';
    }
    const notes = await voiceNotes(buffer, bpm, 1);
    if (!notes.length) throw Error('Напой один голос без аккомпанемента.');
    update({ guide: notes, bpm, extend: true, sourcePatch: sequence.patch });
    return `Распознано нот: ${notes.length}.`;
  };
  return <details className="panel project-panel">
    <summary>{translate('Напеть, настучать или взять за основу MIDI')}</summary>
    <fieldset disabled={disabled || recording}>
      <div className="toolbar">
        <button className="secondary" aria-pressed={!percussion} onClick={() => setPercussion(false)}>{translate('Мелодия')}</button>
        <button className="secondary" aria-pressed={percussion} onClick={() => setPercussion(true)}>{translate('Ритм')}</button>
      </div>
      <VoiceRecorder session={session} disabled={disabled || recording} run={run} onSketch={analyze} />
      <p className="muted">{translate('До 30 секунд. Анализ на устройстве. Для ритма используется первый такт.')}</p>
      <label>{translate('Звук проекта')}<select value={asset} onChange={event => setAsset(event.target.value)}>
        <option value="">{translate('Выбери запись')}</option>
        {project.assets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select></label>
      <div className="toolbar">
        <button disabled={!asset} onClick={() => void run(() => analyze(getAudio()))}>{translate('Разобрать звук')}</button>
        {(['groove', 'tone', 'form'] as const).map((part, i) => <button key={part} disabled={!asset}
          onClick={() => void run(async () => {
            const result = listen(getAudio(), bpm);
            const ref = result.reference;
            const prev = config.reference ?? ref;
            update({
              reference: part === 'groove' ? { ...prev, ...result.timing(bpm), density: ref.density }
                : part === 'tone' ? { ...prev, air: ref.air, low: ref.low }
                : { ...prev, energy: ref.energy, drop: ref.drop },
              followGroove: part === 'groove' || !!config.followGroove,
              followTone: part === 'tone' || !!config.followTone,
              followForm: part === 'form' || !!config.followForm,
            });
            return `Пример разобран · ${result.bpm} BPM`;
          })}>{[translate('Взять грув'), translate('Взять тембр'), translate('Взять форму')][i]}</button>)}
      </div>
      {config.reference && <button onClick={() => update({ reference: undefined, followGroove: false, followTone: false, followForm: false })}>
        {translate("Сбросить референсы")}</button>}
      <label>{translate('MIDI с таймлайна')}<select value="" onChange={event => {
        const id = event.target.value;
        void run(async () => {
          const clip = project.tracks.flatMap(t => t.clips).find(c => c.id === id);
          if (clip) update({ guide: guideFromClip(clip, project), sourcePatch: sequence.patch, bpm: project.bpm, extend: true });
        });
      }}>
        <option value="">{translate("Выбери клип")}</option>
        {project.tracks.flatMap(t => t.clips).filter(c => c.midiData).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select></label>
      {!!guide.length && <>
        <p>{guide.slice(0, 16).map(n => midiToNoteName(n.midi)).join(' · ')} ({guide.length})</p>
        <label>{translate('Тембр эскиза')}<select value={instrument} onChange={event => {
          const index = Number(event.target.value);
          setInstrument(index);
          update({ sourcePatch: INSTRUMENT_PRESETS[index].patch });
        }}>{INSTRUMENT_PRESETS.map((p, i) => <option key={i} value={i}>{p.name}</option>)}</select></label>
        <div className="toolbar">
          <button onClick={() => void run(() => session.previewInstrument(sequence))}>{translate('Слушать эскиз')}</button>
          <button className="primary" onClick={() => void run(async () => {
            session.insertLiveMidiClip(sequence);
            onOpenProject();
            return 'Эскиз добавлен как MIDI.';
          })}>{translate('Добавить MIDI')}</button>
          <button onClick={() => update({ guide: undefined, sourcePatch: undefined, extend: false })}>{translate('Убрать мелодию')}</button>
        </div>
      </>}
      <div className="toolbar">
        <button className="primary" onClick={() => {
          const now = performance.now();
          const times = !taps.length || now - taps[0] >= 240000 / bpm ? [now] : [...taps, now];
          setTaps(times);
          setBeat(tapPattern(times.map(t => ({ seconds: t / 1000, strength: .9 })), bpm));
        }}>{translate('Настучать')} · {bpm} BPM</button>
        <button onClick={() => update({ sourceBeat: structuredClone(project.beatPatterns[activePatternIndex]), bpm: project.bpm, skipIntro: true })}>{translate('Взять текущий бит')}</button>
      </div>
      {config.sourceBeat && <>
        <p>{translate("Паттерн «")}{config.sourceBeat.name}{translate("» войдёт в аранжировку.")}</p>
        <div className="toolbar">
          <button onClick={() => void run(async () => {
            if (config.sourceBeat) session.addSketchBeat(config.sourceBeat);
            return 'Паттерн добавлен в биты.';
          })}>{translate('Сохранить паттерн')}</button>
          <button onClick={() => { setTaps([]); update({ sourceBeat: undefined, skipIntro: false }); }}>{translate("Сбросить ритм")}</button>
        </div>
      </>}
    </fieldset>
  </details>;
}
