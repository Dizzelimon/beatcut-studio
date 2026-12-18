import { useState } from 'react';
import { useProjectStore } from '@store/useProjectStore';
import { toast, useUIStore } from '@store/useUIStore';
import { useTransportStore } from '@store/useTransportStore';
import { addAnswer } from '@audio/autocomposer/edit';
import { transportSeek } from '../../services/audioRuntime';

export function SongSections({ scrollTo }: { scrollTo: (beat: number) => void }) {
  const p = useProjectStore((s) => s.project);
  const [selection, setSelection] = useState('');
  if (!p.sections?.length) return null;
  const current = p.sections.find((s) => s.id === selection);
  function choose(id: string, loop = false) {
    const s = p.sections?.find((m) => m.id === id);
    if (!s) return;
    const startBeat = s.beat,
      endBeat = startBeat + (s.lengthBeats ?? 4);
    setSelection(id);
    scrollTo(startBeat);
    useUIStore
      .getState()
      .setSelection(
        p.tracks
          .filter((t) => !t.locked)
          .flatMap((t) => t.clips.filter((c) => c.startBeat >= startBeat && c.startBeat < endBeat).map((c) => c.id)),
      );
    useTransportStore.getState().setLoop({ enabled: loop, startBeat, endBeat });
    transportSeek(startBeat);
  }
  function edit(kind: 'vocal' | 'thin' | 'answer') {
    if (!current) return;
    const end = current.beat + (current.lengthBeats ?? 4);
    const store = useProjectStore.getState();
    let edits = 0;
    store.batchEdits(() => {
      for (const t of p.tracks) {
        if (t.locked) continue;
        const lead = t.type === 'melody' && /^(Мелодия|Ответ$|Ковбелл)/.test(t.name);
        for (const clip of t.clips) {
          const data = clip.midiData;
          if (!data || clip.startBeat < current.beat || clip.startBeat + clip.durationBeats > end + 0.0001) continue;
          if (kind === 'vocal' && lead && !clip.muted) {
            store.updateClip(clip.id, { muted: true });
            edits++;
          }
          if (kind === 'thin') {
            const notes = data.notes.filter((n) => Math.round(n.startStep) % 4 === 0 || n.velocity >= 0.72);
            if (notes.length && notes.length < data.notes.length) {
              store.updateClip(clip.id, { midiData: { ...data, notes } });
              edits++;
            }
          }
          if (kind === 'answer' && lead && t.name !== 'Ответ') {
            const notes = addAnswer(data.notes, 0, data.bars * 16);
            if (notes.length > data.notes.length) {
              store.updateClip(clip.id, { midiData: { ...data, notes } });
              edits++;
            }
          }
        }
      }
    });
    if (!edits)
      toast.info(
        kind === 'answer'
          ? 'Для ответа нужен свободный конец мелодии.'
          : 'Нет подходящих MIDI-клипов целиком в этой секции.',
      );
  }
  const btn = 'shrink-0 rounded-md px-2 py-1 text-[11px] font-semibold bg-panel2 hover:bg-line';
  return (
    <nav
      aria-label="Секции трека"
      className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-line bg-panel px-2 py-1"
    >
      {p.sections.map((m) => (
        <button
          key={m.id}
          className={btn}
          aria-pressed={m.id === selection}
          style={{
            borderBottom: '2px solid ' + (m.color ?? '#7C5CFF'),
            background: m.id === selection ? '#453579' : undefined,
          }}
          onClick={() => choose(m.id)}
          title={'Перейти и выделить · ' + m.label}
        >
          {m.label}
        </button>
      ))}
      {current && (
        <>
          <span className="flex-1" />
          <button className={btn} onClick={() => choose(current.id, true)}>
            Зациклить
          </button>
          <button className={btn} onClick={() => edit('thin')}>
            Проредить
          </button>
          <button className={btn} onClick={() => edit('answer')}>
            Ответ
          </button>
          <button className={btn} onClick={() => edit('vocal')}>
            Под голос
          </button>
        </>
      )}
    </nav>
  );
}
