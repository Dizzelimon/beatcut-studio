import { memo } from 'react';
import { useTransportStore } from '@store/useTransportStore';

export const TimelinePlayhead = memo(function TimelinePlayhead({ zoom, headerWidth }: { zoom: number; headerWidth: number }) {
  const positionBeat = useTransportStore((s) => s.positionBeat);
  return (
    <div
      aria-hidden="true"
      style={{ transform: `translateX(${headerWidth + positionBeat * zoom}px)` }}
      className="pointer-events-none absolute bottom-0 left-0 top-0 z-40 w-0.5 bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)] will-change-transform"
    >
      <div className="absolute -left-[5px] top-0 h-3 w-3 rounded-b-sm bg-white" />
    </div>
  );
});
