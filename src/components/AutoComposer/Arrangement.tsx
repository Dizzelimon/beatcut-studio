import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { barWidth, type ComposedSong, type CompositionSection } from '@audio/autocomposer/types';
import { group } from '@audio/autocomposer/engine';

const layers = [
  ['melody', 'Мелодия', '#b69bff'],
  ['chords', 'Гармония', '#64afff'],
  ['bass', 'Бас', '#51d7b3'],
  ['drums', 'Ударные', '#ffa477'],
] as const;

const tone = (type: string) =>
  type.includes('drop') || type === 'climax' ? '#ff946c' : type === 'build_up' ? '#ffc16b' :
    type === 'main_theme' || type === 'verse' ? '#b398ff' : '#57cabd';

// Draw played notes and hits, including sustains crossing a boundary. One SVG path per layer.
function score(song: ComposedSong) {
  const rows = song.sections.map(() => layers.map(() => ''));
  const sections = new Array<number>(song.totalBars);
  song.sections.forEach((s, i) => sections.fill(i, s.startBar, s.startBar + s.bars));
  const add = (row: number, start: number, length: number, pitch: number) => {
    const until = Math.min(song.totalBars * 16, start + length);
    for (let at = start; at < until;) {
      const index = sections[Math.floor(at / 16)];
      const s = song.sections[index];
      if (!s) break;
      const to = Math.min(until, (s.startBar + s.bars) * 16);
      const x = Math.round((at - s.startBar * 16) * 4);
      const y = row * 12 + 10 - Math.max(0, Math.min(8, Math.round(pitch)));
      rows[index][row] += 'M' + x + ' ' + y + 'h' + Math.max(3, Math.round((to - at) * 4));
      at = to;
    }
  };
  for (const t of song.midiTracks) {
    const row = layers.findIndex(([id]) => id === group(t.role));
    if (row < 0 || !t.volume) continue;
    for (const n of t.notes) add(row, n.startStep, n.lengthSteps, (n.midi - [55, 45, 31][row]) / 3);
  }
  for (const h of song.drumHits) add(3, h.step, 0.9, h.role === 'kick' ? 0 : h.role.startsWith('hat') ? 8 : 4);
  return rows;
}

interface Props {
  song: ComposedSong;
  current: string;
  select: (section: CompositionSection) => void;
  position: () => number | undefined;
  playing: boolean;
}

export function Arrangement({ song, current, select, position, playing }: Props) {
  const rows = useMemo(() => score(song), [song]);
  const counter = useRef<HTMLOutputElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const controls = Array.from(strip.current!.querySelectorAll('button'));
    const selected = controls.find(b => b.getAttribute('aria-pressed') === 'true');
    if (selected) {
      const outer = strip.current!.getBoundingClientRect(), inner = selected.getBoundingClientRect();
      if (inner.left < outer.left || inner.right > outer.right)
        strip.current!.scrollLeft += inner.left - (outer.left + outer.right - inner.width) / 2;
    }
    if (!playing) return;
    let frame = 0, prior: HTMLButtonElement | undefined;
    function tick() {
      const beat = position();
      if (beat !== undefined) {
        const bar = beat / barWidth(song.config.timeSignature);
        const i = song.sections.findIndex(s => bar >= s.startBar && bar < s.startBar + s.bars);
        if (prior !== controls[i]) prior?.style.removeProperty('--cursor');
        prior = controls[i];
        if (prior) {
          const s = song.sections[i];
          prior.style.setProperty('--cursor', (100 * (bar - s.startBar)) / s.bars + '%');
          const label = 'Такт ' + (1 + Math.floor(bar)) + ' / ' + song.totalBars;
          if (counter.current && counter.current.value !== label) counter.current.value = label;
        }
      }
      frame = requestAnimationFrame(tick);
    }
    tick();
    return () => {
      cancelAnimationFrame(frame);
      prior?.style.removeProperty('--cursor');
      if (counter.current) counter.current.value = '';
    };
  }, [song, current, playing, position]);

  return (
    <div className="arrangement">
      <div className="row legend">
        {layers.map(([id, name, color]) => (
          <span key={id}><i style={{ backgroundColor: color }} />{name}</span>
        ))}
        <output ref={counter} aria-live="off" />
      </div>
      <div className="sections" ref={strip}>
        {song.sections.map((s, i) => (
          <button key={s.id} aria-pressed={current === s.id} title={s.label + ' · с такта ' + (s.startBar + 1)}
            style={{ flexGrow: s.bars, '--tone': tone(s.type) } as CSSProperties} onClick={() => select(s)}>
            <svg aria-hidden="true" viewBox={'0 0 ' + s.bars * 64 + ' 48'} preserveAspectRatio="none">
              {layers.map(([id, , color], j) => (
                <path key={id} d={rows[i][j]} stroke={color} strokeWidth="1.7" vectorEffect="non-scaling-stroke" />
              ))}
            </svg>
            <b>{s.label}</b><small>{s.bars} т.</small>
          </button>
        ))}
      </div>
    </div>
  );
}
