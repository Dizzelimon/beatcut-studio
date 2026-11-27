import { memo, useEffect, useRef } from 'react';
import { Volume2 } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { useProjectStore } from '@store/useProjectStore';

export const PeakMeter = memo(function PeakMeter() {
  const volume = useProjectStore((s) => s.project.masterVolume ?? 1);
  const setVolume = useProjectStore((s) => s.setMasterVolume);
  const fillRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fill = fillRef.current;
    if (!fill) return;
    let frame = 0;
    let level = 0;
    let previous = 0;
    let percent = -1;
    const tick = (now: number): void => {
      const elapsed = previous ? (now - previous) / 1000 : 0;
      previous = now;
      const peak = Math.min(1, AudioEngine.instance.readMasterPeak());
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
    <div className="flex items-center gap-1.5 rounded-lg bg-bg px-2 py-1" title={`Общая громкость — ${Math.round(volume * 100)}%`}>
      <Volume2 size={15} className="text-mute" aria-hidden="true" />
      <div className="flex w-14 flex-col gap-1 xl:w-20">
        <div className="h-1.5 overflow-hidden rounded-full bg-line" role="img" aria-label="Уровень выходного звука">
          <div
            ref={fillRef}
            className="h-full w-full bg-gradient-to-r from-emerald-500 via-green-400 to-yellow-300"
            style={{ clipPath: 'inset(0 100% 0 0)' }}
          />
        </div>
        <input
          type="range"
          className="bc-range !h-2 w-full"
          min={0}
          max={1}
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
