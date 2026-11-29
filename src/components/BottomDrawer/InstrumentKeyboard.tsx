import { useRef, type PointerEvent } from 'react';
import { midiToNoteName } from '@audio/dsp/MusicTheory';

const WHITE = [0, 2, 4, 5, 7, 9, 11];
function keyAt(x: number, y: number): number | null {
  const value = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-instrument-key]')?.dataset.instrumentKey;
  return value === undefined ? null : Number(value);
}

export function InstrumentKeyboard({ baseMidi, allowed, pressed, press, release, audition, octaves = 2 }: {
  baseMidi: number;
  octaves?: 1 | 2;
  allowed: ReadonlySet<number> | null;
  pressed: ReadonlySet<number>;
  press: (midi: number) => void;
  release: () => void;
  audition: (midi: number) => void;
}) {
  const pointer = useRef<{ id: number; midi: number | null } | null>(null);
  const available = (midi: number) => !allowed || allowed.has(midi % 12);
  function finish(event: PointerEvent<HTMLDivElement>) {
    if (pointer.current?.id !== event.pointerId) return;
    pointer.current = null;
    release();
  }
  let white = 0;
  return (
    <div className="instrument-keyboard" role="group" aria-label="Клавиатура синтезатора"
      onPointerDown={(event) => {
        const midi = keyAt(event.clientX, event.clientY);
        if (event.button !== 0 || midi === null || pointer.current) return;
        event.preventDefault();
        (event.target as HTMLElement).closest('button')?.focus({ preventScroll: true });
        pointer.current = { id: event.pointerId, midi };
        event.currentTarget.setPointerCapture(event.pointerId);
        if (available(midi)) press(midi);
      }}
      onPointerMove={(event) => {
        if (pointer.current?.id !== event.pointerId) return;
        const midi = keyAt(event.clientX, event.clientY);
        if (midi === pointer.current.midi) return;
        release();
        pointer.current.midi = midi;
        if (midi !== null && available(midi)) press(midi);
      }}
      onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
      {Array.from({ length: 12 * octaves }, (_, index) => {
        const midi = baseMidi + index;
        const black = !WHITE.includes(index % 12);
        const left = (black ? white - .28 : white++) / (7 * octaves) * 100;
        const width = (black ? .56 : 1) / (7 * octaves) * 100;
        const name = midiToNoteName(midi);
        return <button key={midi} type="button" className={black ? 'piano-black' : 'piano-white'}
          data-instrument-key={midi} aria-label={`Клавиша ${name}`} aria-pressed={pressed.has(midi)}
          aria-disabled={!available(midi)} style={{ left: `${left}%`, width: `${width}%` }}
          onClick={(event) => { if (event.detail === 0 && available(midi)) audition(midi); }}>
          {!black && (index % 12 === 0 || pressed.has(midi)) && <span>{name}</span>}
        </button>;
      })}
    </div>
  );
}
