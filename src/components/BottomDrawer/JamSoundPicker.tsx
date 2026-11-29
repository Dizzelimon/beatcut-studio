import { useEffect, useRef, useState } from 'react';
import { Pause, Play, X } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { JAM_BANK_SLOTS, LIVE_ARRANGEMENTS, renderArrangementLoop } from '@audio/RecordedArrangements';
import type { JamPadSlot } from '@shared/types/project';
import { useProjectStore } from '@store/useProjectStore';
import { toast } from '@store/useUIStore';
import { assignJamLoop } from '../../services/recordedArrangementService';
import { assignRecordedSound } from '../../services/recordedSoundService';
import { SoundPacksPanel } from '../LibraryPanel/SoundPacksPanel';

export function JamSoundPicker({ pad, onClose }: { pad: JamPadSlot; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<'loops' | 'recordings'>('loops');
  const [kitId, setKitId] = useState(LIVE_ARRANGEMENTS[0].id);
  const [preview, setPreview] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  const ownsPreview = useRef(false);
  const kit = LIVE_ARRANGEMENTS.find(({ id }) => id === kitId) ?? LIVE_ARRANGEMENTS[0];

  function stopPreview(): void {
    request.current++;
    if (ownsPreview.current) AudioEngine.instance.stopPreview();
    setPreview(null);
  }

  useEffect(() => {
    dialog.current?.showModal();
    return () => {
      request.current++;
      if (ownsPreview.current) AudioEngine.instance.stopPreview();
    };
  }, []);

  const audition = async (index: number) => {
    stopPreview();
    if (preview === index) return;
    const id = ++request.current;
    const { layer, variation } = JAM_BANK_SLOTS[index];
    const project = useProjectStore.getState().project;
    setPreview(index);
    try {
      const buffer = await renderArrangementLoop(kit, layer, variation, project.bpm, project.timeSignature[0]);
      if (id !== request.current) return;
      ownsPreview.current = true;
      const started = await AudioEngine.instance.previewAudio(buffer, () => {
        ownsPreview.current = false;
        if (id === request.current) setPreview(null);
      });
      if (!started && id === request.current) {
        ownsPreview.current = false;
        setPreview(null);
      }
    } catch {
      if (id !== request.current) return;
      ownsPreview.current = false;
      setPreview(null);
      toast.error('Не удалось прослушать луп.');
    }
  };

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="jam-picker-title"
      className="h-[560px] max-h-[85vh] w-[520px] max-w-[95vw] rounded-xl2 border border-line bg-panel p-0 text-ink shadow-clip backdrop:bg-black/60">
      <div className="flex h-full flex-col gap-3 p-4">
        <div className="flex items-center justify-between">
          <h2 id="jam-picker-title" className="text-base font-semibold">Звук для пэда «{pad.label}»</h2>
          <button type="button" aria-label="Закрыть выбор звука" className="rounded p-1 hover:bg-panel2"
            onClick={() => dialog.current?.close()}><X size={17} /></button>
        </div>
        <div className="grid shrink-0 grid-cols-2 gap-1">
          {([['loops', 'Готовые лупы'], ['recordings', 'Пакеты звуков']] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={id === tab}
              onClick={() => { stopPreview(); setTab(id); }}
              className={`rounded-lg py-2 text-xs font-semibold ${id === tab ? 'bg-accent text-white' : 'bg-panel2 hover:bg-line'}`}>{label}</button>
          ))}
        </div>
        {tab === 'recordings' ? (
          <SoundPacksPanel onChoose={async (sound) => {
            const assigned = await assignRecordedSound(pad.id, sound);
            if (assigned) dialog.current?.close();
            return assigned;
          }} />
        ) : (
          <>
            <label className="flex items-center gap-2 text-xs text-mute">
              Набор
              <select value={kitId} onChange={(event) => { stopPreview(); setKitId(event.target.value); }}
                className="min-w-0 flex-1 rounded-lg bg-panel2 px-2 py-1.5 text-ink">
                {LIVE_ARRANGEMENTS.map((arrangement) => <option key={arrangement.id} value={arrangement.id}>
                  {arrangement.preset.genre} · {arrangement.name} · {arrangement.key}
                </option>)}
              </select>
            </label>
            <div className="min-h-0 space-y-2 overflow-y-auto">
              {JAM_BANK_SLOTS.map((slot, index) => (
                <div className="flex items-center gap-2 rounded-lg bg-panel2 p-2" key={slot.label}>
                  <button type="button" title={preview === index ? 'Остановить' : 'Послушать'} aria-label={`Прослушать ${slot.label}`}
                    onClick={() => void audition(index)} className="rounded-lg bg-bg p-1.5 text-accent hover:bg-line">
                    {preview === index ? <Pause size={14} /> : <Play size={14} />}
                  </button>
                  <span className="flex-1 text-xs font-semibold">{slot.label}</span>
                  <button type="button" disabled={loading}
                    onClick={async () => {
                      setLoading(true);
                      try {
                        if (await assignJamLoop(pad.id, kit, slot)) dialog.current?.close();
                      } finally {
                        setLoading(false);
                      }
                    }}
                    className="rounded-lg bg-accent/25 px-2 py-1.5 text-xs font-semibold hover:bg-accent/45 disabled:opacity-50">
                    На пэд
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
