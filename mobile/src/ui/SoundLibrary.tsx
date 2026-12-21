import { t } from './language';
import { SampleFolder } from './SampleFolder';
import { useState } from 'react';
import { Headphones, Plus, Upload } from 'lucide-react';
import type { MobileSession, SessionSnapshot } from '../core/session';
import type { Operation } from './TimelineEditor';
import { RecordedSoundList } from './RecordedSoundList';
import { VoiceRecorder } from './VoiceRecorder';

export function SoundLibrary({ session, state, disabled, onImport, onProject, run }: {
  session: MobileSession; state: SessionSnapshot; disabled: boolean;
  onImport: () => void; onProject: () => void; run: Operation;
}) {
  const [view, setView] = useState<'packs' | 'project'>(state.project.assets.length ? 'project' : 'packs');
  const [query, setQuery] = useState('');
  const found = state.project.assets.filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <div className="toolbar">
      <button className="primary" disabled={disabled} onClick={() => { setView('project'); onImport(); }}><Upload size={17} /> {t("Аудио или видео")}</button>
      <button className="secondary" disabled={disabled} onClick={() => void run(async () => {
        const count = await session.loadStarterSounds();
        setView('project');
        return count ? `Добавлено звуков: ${count}.` : 'Стартовый набор уже в библиотеке.';
      })}>{t("Загрузить стартовый набор")}</button>
    </div>
    <SampleFolder session={session} disabled={disabled} run={run} added={() => setView("project")} />
    <div className="pack-switch">
      <button type="button" className="secondary" aria-pressed={view === 'packs'} onClick={() => setView('packs')}>{t("Пакеты")}</button>
      <button type="button" className="secondary" aria-pressed={view === 'project'} onClick={() => setView('project')}>{t("В проекте")}</button>
    </div>
    {view === 'packs' ? <RecordedSoundList session={session} state={state} disabled={disabled} run={run}
      addLabel="Добавить" onAdd={async (sound) => {
        await session.addRecordedSound(sound);
        return `«${sound.name}» добавлен в проект.`;
      }} /> : <>
    <VoiceRecorder session={session} disabled={disabled} run={run} />
    <section className="panel project-panel">
      <label>{t("Поиск звуков")}<input value={query} placeholder={t("Бочка, бас, голос…")} onChange={(event) => setQuery(event.target.value)} /></label>
      {found.length === 0 && <p className="muted">{query ? t('По этому запросу звуков нет.') : t('Добавь свои файлы или загрузи стартовый набор.')}</p>}
      {found.map((asset) => <div className="sound-row" key={asset.id}>
        <div><strong>{asset.name}</strong><small>{asset.durationSeconds.toFixed(1)} {t("сек")}</small></div>
        <button className="secondary" aria-label={`Послушать ${asset.name}`} aria-pressed={state.previewId === asset.id}
          disabled={disabled} onClick={() => void run(() => session.preview(asset.id))}><Headphones size={17} /></button>
        <button className="secondary" aria-label={`Добавить ${asset.name} в проект`} disabled={disabled}
          onClick={() => void run(async () => { session.addAssetClip(asset); onProject(); })}><Plus size={17} /></button>
      </div>)}
    </section>
    </>}
  </>;
}
