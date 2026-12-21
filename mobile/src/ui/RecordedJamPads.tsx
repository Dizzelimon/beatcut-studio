import { t } from './language';
import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Plus, X } from 'lucide-react';
import { JAM_BANK_SLOTS, LIVE_ARRANGEMENTS } from '@audio/RecordedSounds';
import type { JamPadSlot } from '@shared/types/project';
import type { MobileSession, SessionSnapshot } from '../core/session';
import { RecordedSoundList } from './RecordedSoundList';
import type { Operation } from './TimelineEditor';

interface JamProps {
  session: MobileSession;
  state: SessionSnapshot;
  disabled: boolean;
  run: Operation;
}

function BankOptions() {
  return LIVE_ARRANGEMENTS.map((kit) => <option key={kit.id} value={kit.id}>
    {kit.preset.genre} · {kit.name} · {kit.key}
  </option>);
}

export function RecordedJamBank({ session, state, disabled, run }: JamProps) {
  const [kitId, setKitId] = useState(LIVE_ARRANGEMENTS[0].id);
  const [confirm, setConfirm] = useState(false);
  const hasPads = state.project.jamPads.slice(0, 8).some(({ assetId }) => assetId);

  return (
    <section className="panel project-panel jam-bank" aria-label={t("Готовый набор пэдов")}>
      <label>{t("Готовый набор")}<select value={kitId} disabled={disabled} onChange={(event) => {
        setKitId(event.target.value); setConfirm(false);
      }}><BankOptions /></select></label>
      <div className="toolbar">
        <button type="button" className="primary" disabled={disabled} onClick={() => {
          if (hasPads && !confirm) { setConfirm(true); return; }
          const kit = LIVE_ARRANGEMENTS.find(({ id }) => id === kitId);
          if (!kit) return;
          const replace = confirm;
          setConfirm(false);
          void run(async () => {
            await session.loadRecordedJamBank(kit, replace);
            return `«${kit.name}» на пэдах. Запусти бит, бас и мелодию.`;
          });
        }}>{hasPads && confirm ? t('Заменить звуки на 8 пэдах') : t('Загрузить на пэды')}</button>
        {confirm && <button type="button" className="secondary" onClick={() => setConfirm(false)}>{t("Отмена")}</button>}
      </div>
    </section>
  );
}

export function JamSoundPicker({ session, state, disabled, run, pad, onClose }: JamProps & {
  pad: JamPadSlot; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [kitId, setKitId] = useState(LIVE_ARRANGEMENTS[0].id);
  const [tab, setTab] = useState<'loops' | 'sounds'>('loops');
  const kit = LIVE_ARRANGEMENTS.find(({ id }) => id === kitId) ?? LIVE_ARRANGEMENTS[0];
  function stopPreview() {
    const id = session.getSnapshot().previewId;
    if (id?.startsWith('jam-loop-preview:') || id?.startsWith('recording-preview:')) session.stop();
  }
  useEffect(() => {
    dialog.current?.showModal();
    return stopPreview;
  }, [session]);

  return (
    <dialog ref={dialog} className="jam-sound-picker" aria-labelledby="jam-sound-title" onClose={onClose}>
      <header className="section-heading jam-picker-header">
        <h2 id="jam-sound-title">{t("Звук для пэда «")}{pad.label}»</h2>
        <button type="button" className="icon-button" aria-label={t("Закрыть выбор звука")} onClick={() => dialog.current?.close()}><X size={19} /></button>
      </header>
      <div className="project-panel jam-picker-body">
        <div className="pack-switch">
          <button type="button" className="secondary" aria-pressed={tab === 'loops'}
            onClick={() => { stopPreview(); setTab('loops'); }}>{t("Готовые лупы")}</button>
          <button type="button" className="secondary" aria-pressed={tab === 'sounds'}
            onClick={() => { stopPreview(); setTab('sounds'); }}>{t("Пакеты звуков")}</button>
        </div>
        {tab === 'sounds' ? <RecordedSoundList session={session} state={state} disabled={disabled} run={run}
          addLabel="На пэд" onAdd={async (sound) => {
            await session.addRecordedSound(sound, pad.id);
            dialog.current?.close();
            return `«${sound.name}» назначен на пэд.`;
          }} /> : <>
          <label>{t("Набор лупов")}<select value={kitId} onChange={(event) => {
            stopPreview(); setKitId(event.target.value);
          }}><BankOptions /></select></label>
          {JAM_BANK_SLOTS.map((slot) => {
            const playing = state.previewId === session.jamLoopPreviewId(kit, slot);
            return (
              <article className="arrangement-row" key={slot.label}>
                <strong>{slot.label}</strong>
                <div className="recorded-commands">
                  <button className="secondary" type="button" disabled={disabled} aria-pressed={playing}
                    aria-label={`${playing ? 'Остановить' : 'Послушать'}: ${slot.label}`}
                    onClick={() => void run(() => session.previewJamLoop(kit, slot))}>
                    {playing ? <Pause size={16} /> : <Play size={16} />}
                  </button>
                  <button className="primary" type="button" disabled={disabled} onClick={() => void run(async () => {
                    await session.assignRecordedJamLoop(pad.id, kit, slot);
                    dialog.current?.close();
                    return `«${slot.label}» назначен на пэд.`;
                  })}><Plus size={16} /> {t("На пэд")}</button>
                </div>
              </article>
            );
          })}
        </>}
      </div>
    </dialog>
  );
}
