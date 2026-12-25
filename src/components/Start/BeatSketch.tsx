import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowRight, Play, RotateCcw, Square } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { BEAT_PRESETS, makeCatalogPattern } from '@audio/BeatCatalog';
import { triggerLaneStep } from '@audio/BeatMakerEngine';
import type { GenreId, MoodId } from '@audio/autocomposer/types';
import { openComposer } from '@store/composer';
import { useTransportStore } from '@store/useTransportStore';
import { toast } from '@store/useUIStore';
import { t } from '../../i18n';
import { transportPause } from '../../services/audioRuntime';

const presets: {id: string; label: string; genre: GenreId; moods: MoodId[]}[] = [
  { id: 'house', label: 'House', genre: 'house', moods: ['happy', 'energetic'] },
  { id: 'coffee', label: 'Lo-Fi', genre: 'lofi_hiphop', moods: ['warm', 'nostalgic'] },
  { id: 'low-end', label: 'Trap', genre: 'trap', moods: ['melancholic'] },
  { id: 'drive', label: 'Phonk', genre: 'drift_phonk', moods: ['dark', 'energetic'] },
];
const colors = ['#b79bff', '#59d9c2', '#ffb57d', '#79baff'];
const patternFor = (index: number) => BEAT_PRESETS.find(p => p.id === presets[index].id)!;

export function BeatSketch() {
  const [index, choose] = useState(0);
  const [patterns, setPatterns] = useState(() => presets.map((_, i) => makeCatalogPattern(patternFor(i))));
  const pattern = patterns[index];
  const { bpm } = patternFor(index);
  const [playing, play] = useState(false);
  const [cursor, setCursor] = useState(-1);
  const [focus, setFocus] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const current = useRef(pattern);
  const active = pattern.lanes.some(lane => lane.steps.some(s => s.active));
  useEffect(() => { current.current = pattern; }, [pattern]);

  useEffect(() => {
    if (!playing) return;
    if (useTransportStore.getState().status === 'playing') transportPause();
    const engine = AudioEngine.instance;
    const ctx = engine.context;
    const output = ctx.createGain();
    output.gain.value = 0.62;
    output.connect(engine.masterInput);
    const stepDuration = 15 / bpm;
    let tick = 0, timer = 0, disposed = false;
    const stopOutside = (e: Event) => {
      if (!panel.current?.contains(e.target as Node)) play(false);
    };
    document.addEventListener('pointerdown', stopOutside, true);
    document.addEventListener('focusin', stopOutside);
    const off = useTransportStore.subscribe(s => { if (s.status === 'playing') play(false); });
    void engine.resume().then(() => {
      if (disposed) return;
      const start = ctx.currentTime + 0.025;
      function schedule() {
        const now = ctx.currentTime;
        // Skip missed beats when the window was suspended, avoiding a burst on resume.
        tick = Math.max(tick, Math.ceil((now - start) / stepDuration));
        while (start + tick * stepDuration < now + 0.07) {
          const when = start + tick * stepDuration;
          current.current.lanes.forEach((lane, i) => {
            const step = lane.steps[tick % 16];
            if (step.active) triggerLaneStep(ctx, output, lane, i, when, step.velocity);
          });
          tick++;
        }
        setCursor(Math.floor((now - start) / stepDuration) % 16);
      }
      schedule();
      timer = window.setInterval(schedule, 24);
    }).catch(() => {
      if (!disposed) {
        play(false);
        toast.error(t('Не удалось запустить звук.'));
      }
    });
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener('pointerdown', stopOutside, true);
      document.removeEventListener('focusin', stopOutside);
      off();
      output.disconnect();
      setCursor(-1);
    };
  }, [playing, bpm]);

  function update(p: typeof pattern) {
    setPatterns(old => old.map((entry, i) => i === index ? p : entry));
  }

  return (
    <div className="sketch" ref={panel}>
      <div className="flex items-center gap-1">
        <button className="sketch-play" aria-label={playing ? t('Остановить ритм') : t('Слушать ритм')}
          disabled={!active && !playing} onClick={() => play(!playing)}>
          {playing ? <Square size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
        </button>
        {presets.map((item, i) => (
          <button key={item.id} className="sketch-preset" aria-pressed={i === index} onClick={() => choose(i)}>
            {item.label}
          </button>
        ))}
        <span className="ml-auto font-mono text-xs text-[#b8b8d2]">{bpm} BPM</span>
      </div>
      <div className="sketch-grid" role="group" aria-label={t('Редактор ритма')}>
        {pattern.lanes.map((lane, i) => (
          <div className="sketch-row" key={lane.id} style={{ '--lane': colors[i] } as CSSProperties}>
            <span>{['Kick', 'Snare', 'Hat', 'Clap'][i]}</span>
            {lane.steps.map((step, j) => (
              <button key={j} aria-label={['Kick', 'Snare', 'Hat', 'Clap'][i] + ' ' + (j + 1)}
                aria-pressed={step.active} className={j === cursor ? 'is-now' : ''}
                tabIndex={focus === 16 * i + j ? 0 : -1} onFocus={() => setFocus(16 * i + j)}
                onKeyDown={e => {
                  const delta = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-16, ArrowDown:16}[e.key];
                  if (!delta) return;
                  e.preventDefault();
                  panel.current?.querySelectorAll<HTMLButtonElement>('.sketch-row button')[(focus + delta + 64) % 64].focus();
                }}
                onClick={() => {
                  const edited = structuredClone(pattern);
                  edited.lanes[i].steps[j].active = !step.active;
                  update(edited);
                }} />
            ))}
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2">
        <button className="sketch-reset" onClick={() => update(makeCatalogPattern(patternFor(index)))}>
          <RotateCcw size={12}/>{t('Сбросить ритм')}
        </button>
        <button className="sketch-use" disabled={!active} onClick={() => {
          play(false);
          const {genre, moods} = presets[index];
          openComposer({ kind: 'beat', pattern, starter: { genre, moods, bpm } });
        }}>
          {t('Трек из ритма')} <ArrowRight size={14} />
        </button>
      </div>
    </div>
  );
}
