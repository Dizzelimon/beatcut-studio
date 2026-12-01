import { memo, type MouseEvent, type PointerEvent } from 'react';
import { Film, Lock, VolumeX } from 'lucide-react';
import type { AudioClip, MediaAsset } from '@shared/types/project';
import { useUIStore, type WaveformStyle } from '@store/useUIStore';
import { WaveformCanvas } from './WaveformCanvas';

export type ClipDragMode = 'move' | 'trimLeft' | 'trimRight' | 'fadeIn' | 'fadeOut';

export interface ClipVisualOverride {
  startBeat: number;
  durationBeats: number;
  trackOffset?: number;
  fadeInBeats?: number;
  fadeOutBeats?: number;
}

interface Props {
  clip: AudioClip;
  asset: MediaAsset | undefined;
  trackIndex: number;
  color: string;
  selected: boolean;
  locked?: boolean;
  showHandles: boolean;
  zoom: number;
  bpm: number;
  height: number;
  waveformStyle: WaveformStyle;
  viewport: { left: number; right: number };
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
  locked = false,
  showHandles,
  zoom,
  bpm,
  height,
  waveformStyle,
  viewport,
  override,
  onDrag,
  onContextMenu,
}: Props) {
  const startBeat = override?.startBeat ?? clip.startBeat;
  const durationBeats = override?.durationBeats ?? clip.durationBeats;
  const fadeInBeats = override?.fadeInBeats ?? clip.fadeInBeats;
  const fadeOutBeats = override?.fadeOutBeats ?? clip.fadeOutBeats;
  const width = Math.max(18, durationBeats * zoom);
  const left = startBeat * zoom;
  const waveOffset = Math.max(0, Math.floor(viewport.left - left));
  const waveWidth = Math.min(width - waveOffset, Math.ceil(viewport.right - left - waveOffset));
  const hasPitch = Math.abs(clip.pitchSemitones) >= 0.1;
  const hasRate = Math.abs(clip.playbackRate - 1) >= 0.02;
  const isVideo = asset?.sourceKind === 'video' && clip.video?.enabled !== false;
  const fadeInPx = Math.min(width * 0.48, Math.max(0, fadeInBeats * zoom));
  const fadeOutPx = Math.min(width * 0.48, Math.max(0, fadeOutBeats * zoom));

  return (
    <div
      data-clip-id={clip.id}
      style={{
        left,
        width,
        transform: override?.trackOffset ? `translateY(${override.trackOffset}px)` : undefined,
        borderColor: selected ? '#FFFFFF' : color,
        backgroundColor: isVideo ? `${color}30` : `${color}24`,
      }}
      onPointerDown={(e) => onDrag(e, clip, trackIndex, 'move')}
      onContextMenu={(e) => onContextMenu(e, clip)}
      onDoubleClick={(e) => {
        e.stopPropagation();
        const ui = useUIStore.getState();
        ui.setSelection([clip.id]);
        if (isVideo) ui.setVideoPanelOpen(true);
        if (clip.midiData || asset?.instrument) ui.setDrawerTab('instrument');
        else if (asset?.beatPattern) ui.setDrawerTab('beat');
        else ui.setDrawerTab('clip');
        ui.setDrawerOpen(true);
      }}
      className={[
        'group absolute bottom-1.5 top-1.5 overflow-hidden rounded-xl border-2 shadow-clip transition-shadow',
        selected ? 'z-20 ring-2 ring-accent/80' : 'z-[5]',
        locked ? 'opacity-80' : '',
      ].join(' ')}
    >
      <div
        style={{ backgroundColor: `${color}CC` }}
        className="flex h-5 items-center justify-between gap-1 px-2 text-[11px] font-bold text-[#121216]"
      >
        <span className="flex min-w-0 items-center gap-1">
          {locked && <Lock size={10} className="shrink-0" />}
          {isVideo && <Film size={11} className="shrink-0" />}
          <span className="truncate">{clip.name}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-[10px]">
          {clip.midiData && <span className="rounded bg-[#121216]/30 px-1 font-mono text-[9px]">MIDI</span>}
          {isVideo && clip.video?.muted && <VolumeX size={10} />}
          {isVideo && clip.video?.filter && clip.video.filter !== 'none' && <span>FX</span>}
          {hasRate && <span>{clip.playbackRate.toFixed(1)}×</span>}
          {hasPitch && <span>{clip.pitchSemitones > 0 ? `+${clip.pitchSemitones}` : clip.pitchSemitones}п</span>}
          {clip.loop && <span>↻</span>}
        </span>
      </div>

      <div className="relative h-[calc(100%-20px)] w-full">
        {isVideo && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-1.5 opacity-45"
            style={{
              backgroundImage: 'repeating-linear-gradient(to right, #ffffff 0 6px, transparent 6px 14px)',
            }}
          />
        )}
        {clip.midiData ? (
          <svg
            aria-hidden="true"
            className="pointer-events-none h-full w-full"
            viewBox={`0 0 ${Math.max(16, clip.midiData.bars * 16)} 48`}
            preserveAspectRatio="none"
          >
            {clip.midiData.notes.map((n, idx) => {
              const y = Math.max(2, Math.min(44, 46 - ((n.midi - 36) / 48) * 44));
              return (
                <rect
                  key={`${n.midi}-${n.startStep}-${idx}`}
                  x={n.startStep}
                  y={y}
                  width={Math.max(0.7, n.lengthSteps - 0.15)}
                  height={2.8}
                  rx={0.6}
                  fill="#ffffff"
                  fillOpacity={0.82}
                />
              );
            })}
          </svg>
        ) : (
          waveWidth > 0 && <WaveformCanvas
            asset={asset}
            clip={override ? { ...clip, durationBeats } : clip}
            bpm={bpm}
            clipWidth={width}
            offset={waveOffset}
            width={waveWidth}
            height={height}
            color={color}
            styleMode={waveformStyle}
          />
        )}

        {/* Visual Fade-In / Fade-Out curves (CapCut / FL Studio style) */}
        {fadeInPx > 2 && (
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 h-full"
            width={fadeInPx}
            viewBox={`0 0 ${fadeInPx} 100`}
            preserveAspectRatio="none"
          >
            <polygon points={`0,0 ${fadeInPx},0 0,100`} fill="rgba(0,0,0,0.45)" />
            <line x1="0" y1="100" x2={fadeInPx} y2="0" stroke="rgba(255,255,255,0.75)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
        )}
        {fadeOutPx > 2 && (
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 h-full"
            width={fadeOutPx}
            viewBox={`0 0 ${fadeOutPx} 100`}
            preserveAspectRatio="none"
          >
            <polygon points={`0,0 ${fadeOutPx},0 ${fadeOutPx},100`} fill="rgba(0,0,0,0.45)" />
            <line x1="0" y1="0" x2={fadeOutPx} y2="100" stroke="rgba(255,255,255,0.75)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
        )}
      </div>

      {showHandles && !locked && (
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
          {width >= 44 && (
            <>
              <div
                onPointerDown={(e) => onDrag(e, clip, trackIndex, 'fadeIn')}
                title={`Плавное появление (Fade-In): ${fadeInBeats.toFixed(2)} дол.`}
                style={{ left: Math.max(4, fadeInPx - 5) }}
                className="absolute top-[22px] z-30 h-2.5 w-2.5 cursor-ew-resize rounded-full border border-black/60 bg-white opacity-0 shadow transition-opacity group-hover:opacity-100"
              />
              <div
                onPointerDown={(e) => onDrag(e, clip, trackIndex, 'fadeOut')}
                title={`Плавное затухание (Fade-Out): ${fadeOutBeats.toFixed(2)} дол.`}
                style={{ right: Math.max(4, fadeOutPx - 5) }}
                className="absolute top-[22px] z-30 h-2.5 w-2.5 cursor-ew-resize rounded-full border border-black/60 bg-white opacity-0 shadow transition-opacity group-hover:opacity-100"
              />
            </>
          )}
        </>
      )}
    </div>
  );
});
