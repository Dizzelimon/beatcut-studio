import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { monitorGains, type MasterReport } from '@audio/dsp/Mastering';
import { t } from '../../i18n';

export interface MasterMix {
  source: AudioBuffer;
  mastered: AudioBuffer;
  report: MasterReport;
}
const time = (s: number) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

function wavePath(peaks: Float32Array) {
  return peaks.map(v => Math.min(49, 48 * Math.sqrt(v)))
    .reduce((path, v, i) => path + 'M' + (i + 0.5) + ' ' + (50 - v) + 'v' + (2 * v), '');
}

type Player = { nodes: AudioBufferSourceNode[]; gains: GainNode[]; start: number };

export function MasterMonitor({ mix, saving }: { mix: MasterMix; saving: boolean }) {
  const { source, mastered, report } = mix;
  const [wet, select] = useState(true);
  const [match, levelMatch] = useState(true);
  const [playing, play] = useState(false);
  const [position, seek] = useState(0);
  const [error, failed] = useState(false);
  const live = useRef<Player>();
  const levels = monitorGains(report, match);
  const wave = useMemo(() => wavePath((wet ? report.after : report.before).peaks), [report, wet]);
  const duration = source.duration;

  function disconnect() {
    const p = live.current;
    live.current = undefined;
    if (!p) return;
    for (const n of p.nodes) {
      n.onended = null;
      n.stop();
      n.disconnect();
    }
    for (const g of p.gains) g.disconnect();
  }
  useEffect(() => disconnect, []);
  useEffect(() => {
    if (saving) {
      disconnect();
      play(false);
    }
  }, [saving]);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      const p = live.current;
      if (p) seek(Math.min(duration, Math.max(0, p.nodes[0].context.currentTime - p.start)));
    }, 40);
    return () => window.clearInterval(timer);
  }, [playing, duration]);
  useEffect(() => {
    // Both sources run on the same clock. A short crossfade avoids clicks on A/B.
    live.current?.gains.forEach((g, i) => {
      const now = g.context.currentTime;
      g.gain.cancelAndHoldAtTime(now);
      g.gain.linearRampToValueAtTime(i === Number(wet) ? levels[i] : 0, now + 0.015);
    });
  }, [wet, match, report]);

  function stop() {
    disconnect();
    play(false);
  }
  function start(offset: number) {
    disconnect();
    failed(false);
    try {
      const ctx = AudioEngine.instance.context;
      const at = ctx.currentTime + 0.01;
      const p: Player = { nodes: [], gains: [], start: at - offset };
      live.current = p;
      for (const [i, buffer] of [source, mastered].entries()) {
        const node = ctx.createBufferSource();
        const gain = ctx.createGain();
        gain.gain.value = i === Number(wet) ? levels[i] : 0;
        node.buffer = buffer;
        // The rendered mix already includes project faders and the master bus.
        node.connect(gain).connect(ctx.destination);
        node.start(at, offset);
        p.nodes.push(node);
        p.gains.push(gain);
      }
      p.nodes[0].onended = () => {
        if (p !== live.current) return;
        stop();
        seek(0);
      };
      play(true);
      void ctx.resume().catch(() => {
        if (p === live.current) { stop(); failed(true); }
      });
    } catch {
      stop();
      failed(true);
    }
  }
  function jump(next: number) {
    const at = Math.min(next, duration - 1 / source.sampleRate);
    seek(at);
    if (playing) start(at);
  }
  return (
    <div className="master-monitor">
      <div className="master-compare">
        {[report.before, report.after].map((r, i) => (
          <button key={i} aria-pressed={i === Number(wet)} onClick={() => select(Boolean(i))}>
            <strong><b>{i ? 'B' : 'A'}</b>{i ? t('Мастер') : t('Оригинал')}</strong>
            <span>{r.integratedLufs.toFixed(1)} LUFS</span>
            <span>{r.truePeakDb.toFixed(1)} dBTP</span>
          </button>
        ))}
      </div>
      <div className="master-wave" data-version={wet ? 'B' : 'A'}>
        <svg aria-hidden="true" viewBox="0 0 360 100" preserveAspectRatio="none">
          <path d={wave} strokeWidth=".76" stroke="currentColor" />
        </svg>
        <div style={{ width: (100 * position) / duration + '%' }} />
        <input type="range" min={0} max={duration} step={0.01} aria-label={t('Позиция в треке')}
          value={position} aria-valuetext={time(position)} onChange={e => jump(e.currentTarget.valueAsNumber)} />
      </div>
      <div className="master-transport">
        <button className="master-play" disabled={saving} onClick={() => playing ? stop() : start(position)}
          aria-label={playing ? t('Пауза') : t('Слушать трек')}>
          {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
        </button>
        <button aria-label={t('В начало')} onClick={() => jump(0)}><RotateCcw size={15}/></button>
        <span>{time(position)} / {time(duration)}</span>
        <label><input type="checkbox" checked={match} onChange={e => levelMatch(e.target.checked)} />
          {t('Сравнить при равной громкости')}
        </label>
      </div>
      {error && <p role="alert">{t('Не удалось запустить звук.')}</p>}
    </div>
  );
}
