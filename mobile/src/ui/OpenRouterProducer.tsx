import { useEffect, useRef, useState } from 'react';
import { renderProjectToBuffer } from '@audio/WavExporter';
import { midiToNoteName } from '@audio/dsp/MusicTheory';
import type { InstrumentNote } from '@shared/types/instrument';
import { readRouter, requestDraft, directModels, type Provider, type RouterStatus } from '../core/openRouter';
import { editDraft, type RouterDraft } from '../core/routerDraft';
import type { MobileSession } from '../core/session';
import { readDrafts, saveDraft, saveFile } from '../core/storage';
import { writeBundle } from '../core/projectArchive';
import { NumberField, type Operation } from './TimelineEditor';
import { t } from './language';

const errors: Record<string, string> = {
  login: 'Код или ключ не принят. Начни вход заново.',
  http401: 'Ключ недействителен. Отключи его и войди заново.',
  http403: 'Доступ запрещён или код устарел. Проверь доступ в OpenRouter.',
  http402: 'Квота недоступна. Платные запросы отключены.',
  http429: 'Лимит OpenRouter. Автоповтора нет. Черновики сохранены.',
  network: 'Нет связи с OpenRouter. Проверь сеть.',
  price: 'Не удалось подтвердить нулевую стоимость ответа. Проверь историю OpenRouter.',
  cancelled: 'Остановлено. Предыдущий черновик сохранён.',
  timeout: 'Время ожидания истекло. Автоповтора нет.',
  vault: 'Не удалось открыть хранилище ключа. Отключи подключение и войди заново.',
  unavailable: 'Бесплатная модель недоступна. Проверь список моделей.',
  format: 'Модель не вернула корректные 8 тактов MIDI. Черновики сохранены.',
  invalid: 'Введи описание и целый темп от 60 до 200 BPM.',
  note: 'Проверь позицию и длину ноты. Шаг может быть занят.',
  storage: 'Не удалось сохранить черновик. Проверь место на устройстве.',
  stale: 'Данные изменились. Открой черновик заново.',
};
const directErrors: Record<string, string> = {
  tools: 'Модель не прошла проверку вызова инструмента.',
  network: 'Нет связи с провайдером. Проверь сеть.',
  login: 'Проверь ключ выбранного провайдера.',
  http400: 'Проверь ключ выбранного провайдера.',
  http403: 'Доступ запрещён. Проверь ключ, регион и бесплатный тариф.',
  http404: errors.unavailable,
  http429: 'Лимит запросов. Автоповтора нет. Черновики сохранены.',
};
const reason = (error: unknown) => error instanceof Error ? error.message : 'network';

export function OpenRouterProducer({ session, visible, disabled, run }: {
  session: MobileSession; visible: boolean; disabled: boolean; run: Operation;
}) {
  const { project, previewId } = session.getSnapshot();
  const [provider, setProvider] = useState<Provider>('OpenRouter');
  const direct = provider !== 'OpenRouter';
  const bridge = { OpenRouter: window.BeatCutRouter, Gemini: window.BeatCutGemini, Groq: window.BeatCutGroq }[provider];
  const [status, setStatus] = useState<RouterStatus>();
  const [prompt, describe] = useState('');
  const [tempo, setTempo] = useState('142');
  const [model, choose] = useState('');
  const [pending, setPending] = useState(false);
  const [failure, fail] = useState('');
  const [saving, setSaving] = useState(false);
  const [drafts, show] = useState<RouterDraft[]>([]);
  const [selected, select] = useState('');
  const [track, setTrack] = useState(0);
  const [index, setIndex] = useState(0);
  const task = useRef<AbortController | null>(null);
  const draft = drafts.find(d => d.project.id === selected) ?? drafts[0];
  const notes = draft?.project.tracks[track].clips[0].midiData?.notes;
  const note = notes?.[index];
  const connected = status?.connected;
  const busy = pending || status?.busy || saving;
  const blocked = busy || disabled;
  const cooldown = (status?.retry ?? 0) > 0;
  const problem = failure || status?.error;
  const watching = !!status?.busy || cooldown;

  function refresh() {
    if (!bridge) return;
    const state = readRouter(bridge, false, provider);
    // Keep only connection metadata in React state.
    state.notes = '';
    setStatus(state);
    choose(current => state.models.includes(current) ? current : state.models[0] ?? '');
  }
  useEffect(() => {
    if (!visible || !bridge) return;
    refresh();
    if (!watching) return;
    const timer = window.setInterval(refresh, 500);
    return () => clearInterval(timer);
  }, [visible, bridge, watching, provider]);
  useEffect(() => {
    let alive = true;
    void readDrafts(project.id).then(list => {
      if (alive) show(list);
    }).catch(() => { if (alive) fail('storage'); });
    return () => { alive = false; task.current?.abort(); };
  }, [project.id]);

  function pick(id: string) {
    if (session.getSnapshot().previewId?.startsWith('router-')) session.stop();
    select(id); setTrack(0); setIndex(0);
  }
  async function generate() {
    if (!bridge || task.current || blocked) return;
    const controller = new AbortController();
    task.current = controller;
    setPending(true);
    fail('');
    const { revision } = session.getSnapshot();
    try {
      const result = await requestDraft(bridge, model, prompt, Number(tempo), project.id, revision, controller.signal, provider);
      controller.signal.throwIfAborted();
      setSaving(true);
      const list = await saveDraft(result);
      show(list);
      pick(result.project.id);
    } catch (e) { fail(controller.signal.aborted ? 'cancelled' : reason(e)); }
    finally { task.current = null; setPending(false); setSaving(false); refresh(); }
  }

  async function change(changes: Partial<InstrumentNote>) {
    if (!draft || blocked) return;
    setSaving(true);
    fail('');
    try {
      const next = editDraft(draft, track, index, changes);
      const list = await saveDraft(next);
      if (previewId?.startsWith('router-')) session.stop();
      show(list);
      if (changes.startStep !== undefined) setIndex(next.project.tracks[track].clips[0].midiData!.notes
        .findIndex(n => n.startStep === changes.startStep));
    } catch (error) { fail(reason(error)); }
    finally { setSaving(false); }
  }

  return <section className="panel project-panel router-producer" aria-label={provider}>
    <div className="section-heading"><h2>{provider}</h2><strong>{t('Только бесплатно')}</strong></div>
    <label>{t('Провайдер ИИ')}<select value={provider} disabled={!!busy} onChange={event => {
      setProvider(event.target.value as Provider);
      setStatus(undefined); choose(''); fail(''); describe('');
    }}>
      <option>OpenRouter</option>
      {Object.keys(directModels).map(name => <option key={name}>{name}</option>)}
    </select></label>
    {direct && <p className="muted">{directModels[provider]} · {t('Проверь тариф Free в консоли. Приложение не видит тариф. На платном тарифе возможны списания. Проверка инструмента расходует один запрос.')}</p>}
    {!bridge && <p className="muted">{t('Подключение доступно в приложении Android.')}</p>}
    {bridge && <>
      <div className="toolbar">
        {!connected && <>
          {!direct && <button className="primary" disabled={blocked} onClick={() => { fail(''); bridge.connect(true); refresh(); }}>{t('Войти в OpenRouter')}</button>}
          <button className="secondary" disabled={blocked || (direct && cooldown)} onClick={() => { fail(''); bridge.connect(false); refresh(); }}>{t('Ввести свой ключ')}</button>
        </>}
        {connected && <>
          <button className="secondary" disabled={blocked || cooldown} onClick={() => { fail(''); bridge.check(); refresh(); }}>{t(direct ? 'Проверить инструмент' : 'Проверить модели')}</button>
          <button className="secondary" disabled={blocked} onClick={() => { fail(''); bridge.disconnect(); refresh(); }}>{t('Отключить')}</button>
        </>}
        {direct && <button className="secondary" disabled={blocked} onClick={() => bridge.billing?.()}>{t('Тариф в консоли')}</button>}
        <button className="secondary" disabled={blocked} onClick={() => bridge.keys()}>{t('Ключи и отзыв доступа')}</button>
      </div>
      {!direct && !connected && <p className="muted">{t('Войди через системный браузер и вставь одноразовый код в окне Android.')}</p>}
      {connected && !status?.checked && !busy && <p>{t(direct ? 'Сначала проверь инструмент.' : 'Проверь модели перед отправкой.')}</p>}
      {connected && !!status?.checked && <>
        <label>{t(direct ? 'Модель с поддержкой инструментов' : 'Бесплатная модель')}<select value={model} disabled={blocked} onChange={e => choose(e.target.value)}>
          {status.models.map(id => <option key={id}>{id}</option>)}
        </select></label>
        <small>{t(direct ? 'Вызов инструмента проверен' : 'Проверено')} · {new Date(status.checked).toLocaleString()}</small>
        {!model && <p>{t(errors.unavailable)}</p>}
      </>}
      <label>{direct ? t('Задание') + ' · ' + provider : t('Задание для OpenRouter')}<textarea maxLength={1200} rows={3} value={prompt} disabled={blocked}
        onChange={e => describe(e.target.value)} placeholder={t('Дрифт-фонк, пауза перед дропом, ковбелл в ответ на бас')} /></label>
      <div className="fields">
        <label>BPM<input type="number" min={60} max={200} value={tempo} disabled={blocked} onChange={e => setTempo(e.target.value)} /></label>
        <button className="secondary" disabled={blocked} onClick={() => describe(t('Дрифт-фонк, пауза перед дропом, ковбелл в ответ на бас'))}>{t('Первый тест')}</button>
      </div>
      <p className="muted">{t('Отправляются только текст, BPM и схема MIDI. Один запрос расходует квоту. Аудио и исходный проект остаются на устройстве.')}</p>
      <button className="primary" disabled={!connected || !model || !prompt.trim() || blocked || cooldown}
        onClick={() => void generate()}>{t('Отправить и создать 8 тактов')}</button>
      {(pending || status?.busy) && <div className="toolbar" role="status">
        <span>{t(saving ? 'Сохранение…' : pending ? 'Создаю MIDI…' : 'Подключение…')}</span>
        {!saving && <button className="danger" onClick={() => {
          if (task.current) task.current.abort(); else bridge.cancel();
          refresh();
        }}>{t('Остановить')}</button>}
      </div>}
      {cooldown && <small>{t('Локальная пауза')} · {Math.ceil(status!.retry / 1000)} {t("с")}</small>}
    </>}
    {problem && <p role="alert">{t((direct ? directErrors[problem] : undefined) ?? errors[problem] ?? 'Запрос не выполнен. Попробуй другую бесплатную модель.')}</p>}
    {draft && notes && note && <>
      <h3>{t('Отдельный черновик')} · 8 × 4/4 · {draft.project.bpm} BPM</h3>
      <label>{t('Последние 8 черновиков')}<select disabled={blocked} value={draft.project.id} onChange={e => pick(e.target.value)}>
        {drafts.map(item => <option key={item.project.id} value={item.project.id}>
          {new Date(item.created).toLocaleString()} · {item.provider ?? 'OpenRouter'} · {item.model}
        </option>)}
      </select></label>
      <fieldset disabled={blocked}>
        {draft.project.tracks.map((part, i) => <button key={part.id} className="secondary router-part"
          aria-pressed={i === track} onClick={() => { setTrack(i); setIndex(0); }}>
          {part.name}
          <svg viewBox="0 0 256 32" aria-hidden="true">
            {Array.from({ length: 8 }, (_, j) => <rect key={j} x={j * 32} width={31} height={32} fill="currentColor" opacity=".09" />)}
            {part.clips[0].midiData!.notes.map(n => <rect key={n.startStep} x={2 * n.startStep} width={Math.max(1, n.lengthSteps * 2 - .6)}
              y={27 - n.midi * .2} height={4} fill="currentColor" opacity={.45 + .55 * n.velocity} />)}
          </svg>
          {part.clips[0].midiData!.notes.length}
        </button>)}
        <label>{t('Нота черновика')}<select value={index} onChange={e => setIndex(+e.target.value)}>
          {notes.map((n, i) => <option value={i} key={i}>{i + 1} · {midiToNoteName(n.midi)} · {t('Такт')} {Math.floor(n.startStep / 16) + 1}</option>)}
        </select></label>
        <div className="fields">
          <NumberField label={t('Высота MIDI')} value={note.midi} min={0} max={127} step={1} onValue={midi => void change({ midi })} />
          <NumberField label={t('Шаг от начала')} value={note.startStep} min={0} max={128 - note.lengthSteps} step={1}
            onValue={startStep => void change({ startStep })} />
          <NumberField label={t('Длина в шагах')} value={note.lengthSteps} min={1} max={Math.min(16, 128 - note.startStep)} step={1}
            onValue={lengthSteps => void change({ lengthSteps })} />
          <NumberField label="Velocity" value={Math.round(127 * note.velocity)} min={1} max={127} step={1}
            onValue={v => void change({ velocity: Math.round(v) / 127 })} />
        </div>
        <div className="toolbar">
          <button className="primary" onClick={() => void run(async () => {
            const id = 'router-' + draft.project.id;
            if (session.getSnapshot().previewId === id) return session.stop();
            const buffer = await renderProjectToBuffer(draft.project, { tailSeconds: 0 });
            await session.preview(id, buffer);
          })}>{t(previewId === 'router-' + draft.project.id ? 'Стоп' : 'Слушать черновик')}</button>
          <button className="secondary" onClick={() => void run(async () => saveFile(
            'BeatCut-' + draft.project.id + '.zip', 'application/zip', writeBundle({ project: draft.project, files: new Map() }),
          ))}>{t('ZIP черновика')}</button>
        </div>
      </fieldset>
    </>}
  </section>;
}
