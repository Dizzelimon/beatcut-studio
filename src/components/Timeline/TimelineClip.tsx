import { memo, type MouseEvent, type PointerEvent } from 'react';
import { Film } from 'lucide-react';
import type { AudioClip, MediaAsset } from '@shared/types/project';
import { useUIStore, type WaveformStyle } from '@store/useUIStore';
import { WaveformCanvas } from './WaveformCanvas';

export type ClipDragMode = 'move' | 'trimLeft' | 'trimRight';

export interface ClipVisualOverride {
  startBeat: number;
  durationBeats: number;
  trackOffset?: number;
}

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
  waveformStyle: WaveformStyle;
  override?: ClipVisualOverride;
  onDrag: (e: PointerEvent, clip: AudioClip, trackIndex: number, mode: ClipDragMode) => void;
  onContextMenu: (e: MouseEvent, clip: AudioClip) => void;
}

export const TimelineClip = memo(function TimelineClip({
  clip,
  asset,
  trackIndex,
  color,
  selected,
  showHandles,
  zoom,
  bpm,
  height,
  waveformStyle,
  override,
  onDrag,
  onContextMenu,
}: Props) {
  const startBeat = override?.startBeat ?? clip.startBeat;
  const durationBeats = override?.durationBeats ?? clip.durationBeats;
  const width = Math.max(18, durationBeats * zoom);
  const hasPitch = Math.abs(clip.pitchSemitones) >= 0.1;
  const hasRate = Math.abs(clip.playbackRate - 1) >= 0.02;
  const isVideo = asset?.sourceKind === 'video' && clip.video?.enabled !== false;

  return (
    <div
      style={{
        left: startBeat * zoom,
        width,
        transform: override?.trackOffset ? `translateY(${override.trackOffset}px)` : undefined,
        borderColor: selected ? '#FFFFFF' : color,
        backgroundColor: `${color}24`,
      }}
      onPointerDown={(e) => onDrag(e, clip, trackIndex, 'move')}
      onContextMenu={(e) => onContextMenu(e, clip)}
      onDoubleClick={(e) => {
        e.stopPropagation();
        const ui = useUIStore.getState();
        ui.setSelection([clip.id]);
        if (asset?.instrument) ui.setDrawerTab('instrument');
        else if (asset?.beatPattern) ui.setDrawerTab('beat');
        else ui.setDrawerTab('clip');
        ui.setDrawerOpen(true);
      }}
      className={[
        'group absolute bottom-1.5 top-1.5 overflow-hidden rounded-xl border-2 shadow-clip transition-shadow',
        selected ? 'z-20 ring-2 ring-accent/80' : 'z-[5]',
      ].join(' ')}
    >
      <div
        style={{ backgroundColor: `${color}CC` }}
        className="flex h-5 items-center justify-between gap-1 px-2 text-[11px] font-bold text-[#121216]"
      >
        <span className="flex min-w-0 items-center gap-1">
          {isVideo && <Film size={11} className="shrink-0" />}
          <span className="truncate">{clip.name}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-[10px]">
          {hasRate && <span>{clip.playbackRate.toFixed(1)}×</span>}
          {hasPitch && <span>{clip.pitchSemitones > 0 ? `+${clip.pitchSemitones}` : clip.pitchSemitones}п</span>}
          {clip.loop && <span>↻</span>}
        </span>
      </div>
      <div className="h-[calc(100%-20px)] w-full">
        <WaveformCanvas
          asset={asset}
          clip={override ? { ...clip, durationBeats } : clip}
          bpm={bpm}
          width={width}
          height={height}
          color={color}
          styleMode={waveformStyle}
        />
      </div>
      {showHandles && (
        <>
          <div
            onPointerDown={(e) => onDrag(e, clip, trackIndex, 'trimLeft')}
            title="Перетащи край, чтобы обрезать или вернуть начало"
            className="absolute inset-y-0 left-0 w-[min(10px,28%)] cursor-ew-resize border-r border-white/50 hover:bg-white/30"
          />
          <div
            onPointerDown={(e) => onDrag(e, clip, trackIndex, 'trimRight')}
            title={clip.loop ? 'Потяни вправо, чтобы зациклить луп' : 'Перетащи край, чтобы обрезать или вернуть конец'}
            className="absolute inset-y-0 right-0 w-[min(10px,28%)] cursor-ew-resize border-l border-white/50 hover:bg-white/30"
          />
        </>
      )}
    </div>
  );
});
