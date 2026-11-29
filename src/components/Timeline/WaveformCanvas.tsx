import { memo, useEffect, useRef } from 'react';
import { AudioEngine } from '@audio/AudioEngine';
import type { AudioClip, MediaAsset } from '@shared/types/project';
import type { WaveformStyle } from '@store/useUIStore';

interface Props {
  asset: MediaAsset | undefined;
  clip: AudioClip;
  bpm: number;
  clipWidth: number;
  width: number;
  offset: number;
  height: number;
  color: string;
  styleMode?: WaveformStyle;
}

export const WaveformCanvas = memo(function WaveformCanvas({
  asset, clip, bpm, clipWidth, width, offset, height, color, styleMode = 'mirror',
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0 || height <= 0) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    if (!asset) return;
    const secondsPerPixel = clip.durationBeats * (60 / bpm) * clip.playbackRate / clipWidth;
    const segment = asset.durationSeconds - clip.offsetSeconds;
    if (!(segment > 0)) return;
    const buffer = AudioEngine.instance.getBuffer(asset.id);
    const pixels = styleMode === 'solid' ? 1 : 2;
    const sourceAt = (localX: number) => {
      const sec = localX * secondsPerPixel;
      return clip.offsetSeconds + (clip.loop ? sec % segment : sec);
    };
    const precise = buffer && secondsPerPixel * pixels < 2 / asset.peaksPerSecond;
    const samples = precise ? Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, channel) => buffer.getChannelData(channel)) : [];
    let sampleValue = 0;
    ctx.globalAlpha = .85;
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    if (precise && secondsPerPixel * buffer.sampleRate < 2 && styleMode !== 'bars') {
      ctx.beginPath();
      for (let x = 0; x < width; x++) {
        const t = sourceAt(offset + x);
        if (t >= buffer.duration) break;
        const i = t * buffer.sampleRate;
        const left = Math.floor(i);
        const first = samples[0][left] ?? 0;
        const value = first + ((samples[0][left + 1] ?? first) - first) * (i - left);
        const y = height / 2 - value * (height - 4) / 2;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    } else {
      for (let x = 0; x < width; x += pixels) {
        const time = sourceAt(offset + x);
        if (time >= asset.durationSeconds) break;
        sampleValue = 0;
        const renderInterval = (from: number, to: number) => {
          if (precise) {
            const start = Math.floor(from * buffer.sampleRate);
            const end = Math.min(buffer.length - 1, Math.ceil(to * buffer.sampleRate));
            for (const channel of samples) {
              for (let index = start; index <= end; index++) sampleValue = Math.max(sampleValue, Math.abs(channel[index]));
            }
          } else {
            const first = Math.floor(from * asset.peaksPerSecond);
            const last = Math.min(asset.peaks.length - 1, Math.floor(to * asset.peaksPerSecond));
            for (let index = first; index <= last; index++) sampleValue = Math.max(sampleValue, asset.peaks[index] ?? 0);
          }
        };
        const end = Math.min(asset.durationSeconds, time + pixels * secondsPerPixel);
        renderInterval(time, end);
        if (clip.loop && time + pixels * secondsPerPixel > asset.durationSeconds) {
          renderInterval(clip.offsetSeconds, clip.offsetSeconds + Math.min(segment, time + pixels * secondsPerPixel - asset.durationSeconds));
        }
        const high = Math.max(1, sampleValue * (height - 4));
        ctx.fillRect(x, styleMode === 'bars' ? height - high - 1 : (height - high) / 2, pixels === 2 ? 1.5 : 1, high);
      }
    }

    ctx.globalAlpha = .25;
    ctx.fillStyle = '#000';
    const fadeIn = Math.min(clipWidth, clipWidth * clip.fadeInBeats / clip.durationBeats);
    const fadeOut = Math.min(clipWidth, clipWidth * clip.fadeOutBeats / clip.durationBeats);
    if (fadeIn > offset) {
      ctx.beginPath();
      ctx.moveTo(-offset, 0);
      ctx.lineTo(fadeIn - offset, 0);
      ctx.lineTo(-offset, height);
      ctx.fill();
    }
    const fadeStart = clipWidth - fadeOut;
    if (fadeOut > 0 && fadeStart < offset + width) {
      ctx.beginPath();
      ctx.moveTo(fadeStart - offset, 0);
      ctx.lineTo(clipWidth - offset, 0);
      ctx.lineTo(clipWidth - offset, height);
      ctx.fill();
    }
  }, [
    asset, clip.durationBeats, clip.offsetSeconds, clip.playbackRate, clip.loop, clip.fadeInBeats, clip.fadeOutBeats,
    bpm, clipWidth, width, offset, height, color, styleMode,
  ]);

  return <canvas ref={canvasRef} style={{ width, height, left: offset }} className="pointer-events-none absolute top-0 block" />;
});
