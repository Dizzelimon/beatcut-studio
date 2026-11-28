import { memo, useEffect, useRef } from 'react';
import type { AudioClip, MediaAsset } from '@shared/types/project';
import type { WaveformStyle } from '@store/useUIStore';

interface Props {
  asset: MediaAsset | undefined;
  clip: AudioClip;
  bpm: number;
  width: number;
  height: number;
  color: string;
  styleMode?: WaveformStyle;
}

export const WaveformCanvas = memo(function WaveformCanvas({
  asset,
  clip,
  bpm,
  width,
  height,
  color,
  styleMode = 'mirror',
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 2 || height <= 2) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.min(4096, Math.floor(width));
    const h = Math.floor(height);
    canvas.width = w * dpr;
    canvas.height = h * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (asset && asset.peaks.length > 0) {
      const spb = 60 / bpm;
      const clipSec = clip.durationBeats * spb * clip.playbackRate;
      const unitSec = Math.max(0.01, asset.durationSeconds - clip.offsetSeconds);
      const midY = h / 2;
      const stepPx = styleMode === 'solid' ? 1 : 2;

      ctx.fillStyle = color;
      ctx.globalAlpha = 0.85;

      for (let x = 0; x < w; x += stepPx) {
        const tLocal = (x / w) * clipSec;
        const srcSec = clip.loop
          ? clip.offsetSeconds + (tLocal % unitSec)
          : clip.offsetSeconds + tLocal;

        if (srcSec >= asset.durationSeconds) break;

        const peakIdx = Math.floor(srcSec * asset.peaksPerSecond);
        const amp = asset.peaks[Math.min(asset.peaks.length - 1, Math.max(0, peakIdx))] ?? 0;
        const barH = Math.max(2, amp * (h - 6));
        if (styleMode === 'bars') {
          ctx.fillRect(x, h - barH - 2, 1.5, barH);
        } else {
          ctx.fillRect(x, midY - barH / 2, styleMode === 'solid' ? 1.2 : 1.5, barH);
        }
      }
    }

    // Визуальная огибающая Fade In / Fade Out в стиле CapCut
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#000000';
    if (clip.fadeInBeats > 0 && clip.durationBeats > 0) {
      const fadeW = Math.min(w, (clip.fadeInBeats / clip.durationBeats) * w);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(fadeW, 0);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();
    }
    if (clip.fadeOutBeats > 0 && clip.durationBeats > 0) {
      const fadeW = Math.min(w, (clip.fadeOutBeats / clip.durationBeats) * w);
      ctx.beginPath();
      ctx.moveTo(w - fadeW, 0);
      ctx.lineTo(w, 0);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    }
  }, [
    asset,
    clip.durationBeats,
    clip.offsetSeconds,
    clip.playbackRate,
    clip.loop,
    clip.fadeInBeats,
    clip.fadeOutBeats,
    bpm,
    width,
    height,
    color,
    styleMode,
  ]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width, height }}
      className="pointer-events-none block"
    />
  );
},
(previous, next) =>
  previous.asset === next.asset &&
  previous.bpm === next.bpm &&
  previous.width === next.width &&
  previous.height === next.height &&
  previous.color === next.color &&
  previous.styleMode === next.styleMode &&
  previous.clip.durationBeats === next.clip.durationBeats &&
  previous.clip.offsetSeconds === next.clip.offsetSeconds &&
  previous.clip.playbackRate === next.clip.playbackRate &&
  previous.clip.loop === next.clip.loop &&
  previous.clip.fadeInBeats === next.clip.fadeInBeats &&
  previous.clip.fadeOutBeats === next.clip.fadeOutBeats);
