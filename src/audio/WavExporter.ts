import type { ExportOptions } from '@shared/types/audio';
import type { Project } from '@shared/types/project';
import { AudioEngine, createMasterBus } from './AudioEngine';
import { startClipVoice } from './ClipVoice';
import { EffectChain } from './dsp/EffectChainPlaceholder';

export class ExportError extends Error {
  constructor(
    public readonly code: 'EMPTY' | 'MISSING_AUDIO' | 'RENDER_FAILED',
    message: string,
  ) {
    super(message);
    this.name = 'ExportError';
  }
}

const DEFAULTS: ExportOptions = { sampleRate: 44100, tailSeconds: 1.5 };

export async function renderProjectToWav(
  project: Project,
  options: Partial<ExportOptions> = {},
): Promise<Uint8Array> {
  return encodeWav16(await renderProjectToBuffer(project, options));
}

export async function renderProjectToBuffer(
  project: Project,
  options: Partial<ExportOptions> = {},
): Promise<AudioBuffer> {
  const opts: ExportOptions = { ...DEFAULTS, ...options };
  const engine = AudioEngine.instance;
  const spb = 60 / project.bpm;

  const anySolo = project.tracks.some((t) => t.solo);
  const audibleTracks = project.tracks.filter((t) => (anySolo ? t.solo : !t.muted));

  let endBeat = 0;
  for (const track of audibleTracks) {
    for (const clip of track.clips) endBeat = Math.max(endBeat, clip.startBeat + clip.durationBeats);
  }
  if (endBeat <= 0) {
    throw new ExportError('EMPTY', 'На таймлайне пока пусто — добавь хотя бы один звук.');
  }

  for (const track of audibleTracks) {
    for (const clip of track.clips) {
      if (!engine.hasBuffer(clip.assetId)) {
        throw new ExportError('MISSING_AUDIO', `Не нашёл звук для клипа «${clip.name}». Добавь файл в «Мои звуки» заново.`);
      }
    }
  }

  const sr = opts.sampleRate;
  const lengthSec = endBeat * spb + opts.tailSeconds;
  const frames = Math.ceil(lengthSec * sr);
  const ctx = new OfflineAudioContext(2, frames, sr);
  const bus = createMasterBus(ctx);
  bus.output.gain.value = project.masterVolume ?? 1;

  for (const track of audibleTracks) {
    const chain = new EffectChain(ctx, bus.input);
    chain.setVolume(track.volume, true);
    chain.setPan(track.pan, true);
    chain.setAudible(true, true);
    chain.setEffects(track.effects);
    for (const clip of track.clips) {
      const buffer = engine.getBuffer(clip.assetId);
      if (!buffer) continue;
      startClipVoice({
        ctx,
        destination: chain.input,
        buffer,
        clip,
        bpm: project.bpm,
        when: clip.startBeat * spb,
        elapsedBeats: 0,
      });
    }
  }

  let rendered: AudioBuffer;
  try {
    rendered = await ctx.startRendering();
  } catch {
    throw new ExportError('RENDER_FAILED', 'Не получилось собрать WAV. Попробуй ещё раз.');
  }
  return rendered;
}

export function encodeWav16(buffer: AudioBuffer, applyDither = true): Uint8Array {
  const channels = buffer.numberOfChannels;
  const frames = buffer.length;
  const bytesPerSample = 2;
  const dataSize = frames * channels * bytesPerSample;
  const out = new ArrayBuffer(44 + dataSize);
  const view = new DataView(out);

  const writeStr = (offset: number, s: string): void => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const data: Float32Array[] = [];
  for (let c = 0; c < channels; c++) data.push(buffer.getChannelData(c));

  let offset = 44;
  const lsb = 1 / 32768;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const dither = applyDither ? (Math.random() - Math.random()) * lsb * 0.5 : 0;
      const s = Math.max(-1, Math.min(1, data[c][i] + dither));
      view.setInt16(offset, Math.min(32767, Math.round(s * 32768)), true);
      offset += 2;
    }
  }
  return new Uint8Array(out);
}
