import { memo, type PointerEvent } from 'react';
import type { AudioClip, MediaAsset } from '@shared/types/project';
import { useUIStore } from '@store/useUIStore';
import { WaveformCanvas } from './WaveformCanvas';

export type ClipDragMode = 'move' | 'trimLeft' | 'trimRight';

interface Props {
  clip: AudioClip;
  asset: MediaAsset | undefined;
  trackIndex: number;
  color: string;
  selected: boolean;
  showHandles: boolean;
  zoom: number;
  bpm: number;
  height: number;
  onDrag: (e: PointerEvent, clip: AudioClip, trackIndex: number, mode: ClipDragMode) => void;
}

export const TimelineClip = memo(function TimelineClip({
  clip, asset, trackIndex, color, selected, showHandles, zoom, bpm, height, onDrag,
}: Props) {
  const width = Math.max(18, clip.durationBeats * zoom);

  return (
    <div
      style={{
        left: clip.startBeat * zoom,
        width,
        borderColor: selected ? '#FFFFFF' : color,
        backgroundColor: `${color}24`,
      }}
      onPointerDown={(e) => onDrag(e, clip, trackIndex, 'move')}
      onDoubleClick={(e) => {
        e.stopPropagation();
        const ui = useUIStore.getState();
        ui.setSelection([clip.id]);
        ui.setDrawerTab('clip');
        ui.setDrawerOpen(true);
      }}
      className={[
        'group absolute bottom-1.5 top-1.5 overflow-hidden rounded-xl border-2 shadow-clip transition-shadow',
        selected ? 'z-10 ring-2 ring-accent/70' : 'z-[5]',
      ].join(' ')}
    >
      <div
        style={{ backgroundColor: `${color}CC` }}
        className="flex h-5 items-center justify-between px-2 text-[11px] font-bold text-bg"
      >
        <span className="truncate">{clip.name}</span>
        {clip.loop && <span className="ml-1 shrink-0 text-[10px]">↻</span>}
      </div>
      <div className="h-[calc(100%-20px)] w-full">
        <WaveformCanvas asset={asset} clip={clip} bpm={bpm} width={width} height={height} color={color} />
      </div>
      {showHandles && (
        <>
          <div
            onPointerDown={(e) => onDrag(e, clip, trackIndex, 'trimLeft')}
            title="Перетащи край, чтобы обрезать или вернуть начало"
            className="absolute inset-y-0 left-0 border-r w-[min(10px,28%)] cursor-ew-resize border-white/50 hover:bg-white/30"
          />
          <div
            onPointerDown={(e) => onDrag(e, clip, trackIndex, 'trimRight')}
            title={clip.loop ? 'Потяни вправо, чтобы зациклить луп' : 'Перетащи край, чтобы обрезать или вернуть конец'}
            className="absolute inset-y-0 right-0 border-l w-[min(10px,28%)] cursor-ew-resize border-white/50 hover:bg-white/30"
          />
        </>
      )}
    </div>
  );
});
