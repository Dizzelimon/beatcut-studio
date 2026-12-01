import { memo, type PointerEvent } from 'react';
import { useTransportStore } from '@store/useTransportStore';

export const TimelinePlayhead = memo(function TimelinePlayhead({
  zoom,
  headerWidth,
  onScrubStart,
}: {
  zoom: number;
  headerWidth: number;
  onScrubStart?: (event: PointerEvent<HTMLDivElement>) => void;
}) {
  const positionBeat = useTransportStore((s) => s.positionBeat);
  return (
    <div
      aria-hidden="true"
      style={{ transform: `translateX(${headerWidth + positionBeat * zoom}px)` }}
      className="pointer-events-none absolute bottom-0 left-0 top-0 z-[25] w-0.5 bg-white shadow-[0_0_8px_rgba(255,255,255,0.85)] will-change-transform"
    >
      <div
        onPointerDown={onScrubStart}
        title="Потяни ползунок для перемотки"
        className="pointer-events-auto absolute -left-[6px] top-0 h-3.5 w-3.5 cursor-ew-resize rounded-b-sm bg-white shadow"
      />
    </div>
  );
});
