import { t } from './language';
import { useState } from 'react';
import { AudioEngine } from '@audio/AudioEngine';
import type { SyllablePitchPlan } from '@audio/dsp/EnjoykinPitchEngine';
import { ENJOYKIN_MELODY_PRESETS, getScaleNotesInRange, midiToNoteName } from '@audio/dsp/MusicTheory';
import { VOCAL_STUDIO_PRESETS } from '@audio/dsp/VocalStudioEngine';
import { MIN_CLIP_BEATS } from '@shared/defaults';
import type { AudioClip, MusicalScale } from '@shared/types/project';
import type { MobileSession, SessionSnapshot } from '../core/session';
import { sliceAudioRange } from '../core/voice';
import type { Operation } from './TimelineEditor';

interface Phrase {
  clip: AudioClip;
  scale: MusicalScale;
  bpm: number;
  original: AudioBuffer;
  plan: SyllablePitchPlan[];
}

export function Enjoykin({ session, state, clip, disabled, run }: {
  session: MobileSession; state: SessionSnapshot; clip: AudioClip; disabled: boolean; run: Operation;
}) {
  const { musicalScale: scale, bpm } = state.project;
  const [phrase, setPhrase] = useState<Phrase | null>(null);
  const [singing, setSinging] = useState<AudioBuffer | null>(null);
  const [active, setActive] = useState(0);
  const [strength, setStrength] = useState(0.85);
  const [melody, setMelody] = useState(ENJOYKIN_MELODY_PRESETS[0].id);
  const [rhythmic, setRhythmic] = useState(false);
  const [stepBeats, setStepBeats] = useState(0.5);
  const valid = phrase?.clip === clip && phrase.scale === scale && phrase.bpm === bpm ? phrase : null;
  const syllable = valid?.plan[active];
  const originalId = `voice-original-${clip.id}`;
  const singingId = `voice-singing-${clip.id}`;
  const syllableId = `voice-syllable-${clip.id}-${active}`;
  const analyze = async (): Promise<Phrase> => {
    const source = AudioEngine.instance.getBuffer(clip.assetId);
    if (!source) throw new Error('Звук клипа недоступен.');
    const { extractClipAudio, detectPhrase } = await import('../core/voice');
    const original = extractClipAudio(source, clip, bpm);
    const plan = await detectPhrase(original, scale);
    if (!plan.length) throw new Error('Слоги не найдены. Выбери клип с голосом.');
    return { clip, scale, bpm, original, plan };
  };
  const render = async (scaleOnly = false) => {
    session.stop();
    const candidate = valid ?? await analyze();
    const { melodyFor, singPhrase } = await import('../core/voice');
    const preset = !scaleOnly && ENJOYKIN_MELODY_PRESETS.find(({ id }) => id === melody);
    const plan = preset ? melodyFor(candidate.plan, scale, preset.degrees) :
      scaleOnly ? await (await import('../core/voice')).detectPhrase(candidate.original, scale) : candidate.plan;
    if (scaleOnly) setMelody('custom');
    const output = await singPhrase(candidate.original, plan, strength, rhythmic ? bpm : undefined, stepBeats);
    setPhrase({ ...candidate, plan });
    if (!valid) setActive(0);
    setSinging(output);
    await session.preview(singingId, output);
    return `Фраза спета. Слогов ${plan.length}.`;
  };
  return <details className="enjoykin">
    <summary>{t("Вокал Студия · 7 пресетов + Автотюн")}</summary>
    <div className="toolbar" style={{ marginBottom: '.5rem' }}>
      {VOCAL_STUDIO_PRESETS.map((vp) => (
        <button key={vp.id} type="button" className="secondary" disabled={disabled}
          onClick={() => void run(() => session.applyVocalStudioPreset(clip.id, vp.id))}>
          {vp.name}
        </button>
      ))}
    </div>
    <fieldset disabled={disabled}>
      <p className="muted">{t("Разложи фразу на слоги, выбери мелодию и сравни её с оригиналом.")}</p>
      <div className="fields">
        <label>{t("Мелодия")}<select value={melody} onChange={(event) => { setMelody(event.target.value); setSinging(null); }}>
          {ENJOYKIN_MELODY_PRESETS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          <option value="custom">{t("Ноты слогов / автотюн")}</option>
        </select></label>
        <label>{t("Сила обработки (")}{Math.round(strength * 100)}%)<input type="range" min={0} max={1} step={0.05} value={strength}
          onChange={(event) => { setStrength(event.currentTarget.valueAsNumber); setSinging(null); }} /></label>
      </div>
      <div className="fields">
        <label className="check-line"><input type="checkbox" checked={rhythmic}
          onChange={(e) => { setRhythmic(e.target.checked); setSinging(null); }} /> {t("В ритм (YTPMV)")}</label>
        {rhythmic && <label>{t("Шаг слогов")}<select value={stepBeats} onChange={(e) => { setStepBeats(Number(e.target.value)); setSinging(null); }}>
          <option value={0.25}>{t("¼ доли (быстро)")}</option>
          <option value={0.5}>{t("½ доли")}</option>
          <option value={1}>{t("1 доля (ровно)")}</option>
        </select></label>}
      </div>
      <div className="toolbar">
        <button className="secondary" onClick={() => void run(async () => {
          setPhrase(await analyze()); setSinging(null); setActive(0); return 'Слоги готовы к редактированию.';
        })}>{t("Найти слоги")}</button>
        <button className="primary" onClick={() => void run(() => render())}>{t("Спеть фразу!")}</button>
        <button className="secondary" onClick={() => void run(() => render(true))}>{t("Автотюн по тональности")}</button>
        <button className="secondary" onClick={() => void run(async () => {
          session.stop();
          const candidate = valid ?? await analyze();
          const cuts = candidate.plan.slice(1).map((part) => clip.startBeat + part.startSeconds * bpm / 60 / clip.playbackRate);
          const count = session.splitClip(clip.id, cuts);
          return `Фраза разбита на клипы: ${count}.`;
        })}>{t("Нарезать на слоги")}</button>
      </div>
      {valid && <>
        <div className="fields">
          <label>{t("Слог")}<select value={active} onChange={(event) => setActive(Number(event.target.value))}>
            {valid.plan.map((part, index) => <option key={index} value={index}>{index + 1} · {part.startSeconds.toFixed(2)} {t("сек")}</option>)}
          </select></label>
          {syllable && <label>{t("Нота")}<select value={syllable.targetMidi} onChange={(event) => {
            const targetMidi = Number(event.target.value);
            setMelody('custom'); setSinging(null);
            setPhrase({ ...valid, plan: valid.plan.map((part, index) => index === active ? { ...part, targetMidi } : part) });
          }}>
            {[...new Set([...getScaleNotesInRange(scale, 36, 84).map(({ midi }) => midi), syllable.targetMidi])].sort((a, b) => a - b)
              .map((note) => <option key={note} value={note}>{midiToNoteName(note)}</option>)}
          </select></label>}
        </div>
        {syllable && <div className="toolbar">
          <button type="button" className="secondary" onClick={() => {
            const slice = sliceAudioRange(valid.original, syllable.startSeconds, syllable.endSeconds);
            void run(() => session.preview(syllableId, slice));
          }}>
            {state.previewId === syllableId ? t('Стоп слог') : t('Послушать слог')}
          </button>
          <button type="button" className="secondary" onClick={() => {
            const beat = clip.startBeat + syllable.startSeconds * bpm / 60 / clip.playbackRate;
            if (beat - clip.startBeat >= MIN_CLIP_BEATS) session.seek(beat);
          }}>{t("К началу слога")}</button>
        </div>}
        <div className="toolbar">
          <button className="secondary" onClick={() => void run(() => session.preview(originalId, valid.original))}>
            {state.previewId === originalId ? t('Стоп') : t('Оригинал')}</button>
          <button disabled={!singing} className="secondary" onClick={() => void run(() => session.preview(singingId, singing ?? undefined))}>
            {state.previewId === singingId ? t('Стоп') : t('Поющая версия')}</button>
          <button disabled={!singing} className="primary" onClick={() => {
            if (!singing) return;
            void run(async () => {
              session.stop();
              const beatsPerSourceSecond = bpm / 60 / clip.playbackRate;
              const targetDuration = rhythmic
                ? Math.min(1024 - clip.startBeat, singing.duration * beatsPerSourceSecond)
                : Math.min(clip.durationBeats, singing.duration * beatsPerSourceSecond);
              session.saveProcessedClip(clip.id, `${clip.name.replace(/ \(Enjoykin\)$/, '')} (Enjoykin)`, singing, {
                durationBeats: targetDuration,
                enjoykinData: {
                  autoTuneEnabled: true,
                  pitchCurve: valid.plan.map((part) => ({
                    beatOffset: part.startSeconds * beatsPerSourceSecond,
                    semitone: part.targetMidi,
                  })),
                },
              });
              return 'Поющая версия сохранена в клипе.';
            });
          }}>{t("Применить к клипу")}</button>
        </div>
      </>}
    </fieldset>
  </details>;
}
