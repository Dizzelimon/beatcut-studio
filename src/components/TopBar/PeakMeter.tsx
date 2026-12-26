import { usePlayback } from '../../services/nativeTransport';
import { memo, useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { useProjectStore } from '@store/useProjectStore';

export const PeakMeter = memo(function PeakMeter() {
  const volume = useProjectStore((s) => s.project.masterVolume ?? 1);
  const setVolume = useProjectStore((s) => s.setMasterVolume);
  const fillRef = useRef<HTMLDivElement>(null);
  const [limiting, setLimiting] = useState(false);

  useEffect(() => {
    const fill = fillRef.current;
    if (!fill) return;
    let frame = 0;
    let level = 0;
    let previous = 0;
    let percent = -1;
    let limitHold = 0;

    const tick = (now: number): void => {
      const elapsed = previous ? (now - previous) / 1000 : 0;
      previous = now;
      const player = usePlayback.getState();
      const peak = player.phase === 'idle' ? Math.min(1, AudioEngine.instance.readMasterPeak())
        : player.phase === 'playing' ? player.meter?.peak ?? 0 : 0;
      const reduction = player.phase === 'idle' ? AudioEngine.instance.readLimiterReduction() : player.meter?.reduction ?? 0;
      if (reduction < -3) limitHold = 0.6;
      else limitHold = Math.max(0, limitHold - elapsed);
      setLimiting((cur) => {
        const next = limitHold > 0;
        return cur === next ? cur : next;
      });

      level = Math.max(Math.sqrt(peak), level * Math.exp(-6 * elapsed));
      const nextPercent = Math.round(level * 100);
      if (nextPercent !== percent) {
        percent = nextPercent;
        fill.style.clipPath = `inset(0 ${100 - percent}% 0 0)`;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div
      className="flex items-center gap-1.5 rounded-lg bg-bg px-2 py-1"
      title={`Общая громкость — ${Math.round(volume * 100)}%${limiting ? ' · Сработал лимитер (микс слишком громкий)' : ''}`}
    >
      <Volume2 size={15} className={limiting ? 'text-red-400' : 'text-mute'} aria-hidden="true" />
      <div className="flex w-14 flex-col gap-1 xl:w-20">
        <div className="flex items-center gap-1">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line" role="img" aria-label="Уровень выходного звука">
            <div
              ref={fillRef}
              className="h-full w-full bg-gradient-to-r from-emerald-500 via-green-400 to-yellow-300"
              style={{ clipPath: 'inset(0 100% 0 0)' }}
            />
          </div>
          {limiting && <span className="text-[8px] font-black leading-none text-red-400">LIM</span>}
        </div>
        <input
          type="range"
          className="bc-range !h-2 w-full"
          min={0}
          max={1.25}
          step={0.01}
          value={volume}
          aria-label="Общая громкость"
          onPointerDown={(e) => useProjectStore.getState().beginEditGesture(e.pointerId)}
          onChange={(e) => setVolume(Number(e.currentTarget.value))}
        />
      </div>
    </div>
  );
});
