import {latencyPlan,sourceIds} from '../shared/mixer';
import {prepareProgram} from './dsp/ProgramNode';
import { prepareRack } from './dsp/TrackRack';
import { limitTruePeak } from './dsp/TruePeak';
import { prepareQuad } from './QuadEngine';
import type { ExportLoudnessMode, ExportOptions } from '@shared/types/audio';
import type { Project } from '@shared/types/project';
import { AudioEngine, createMasterBus, createSendAndGroupBuses } from './AudioEngine';
import { measureBufferLufs } from './dsp/LufsMeter';
import { midiWindow, triggerBeats } from './midiWindow';
import { createInstrumentFxBus, sampleVoice, scheduleMidiNoteAt } from './InstrumentEngine';
import { startClipVoice } from './ClipVoice';
import { EffectChain } from './dsp/EffectChainPlaceholder';
import { getStretchedClipBuffer, prepareStretchedProjectBuffers } from './StretchedBufferCache';

export class ExportError extends Error {
  constructor(
    public readonly code: 'EMPTY' | 'MISSING_AUDIO' | 'RENDER_FAILED',
    message: string,
  ) {
    super(message);
    this.name = 'ExportError';
  }
}

const DEFAULTS: ExportOptions = { sampleRate: 44100, tailSeconds: 1.5, normalize: 'peak' };

export async function renderProjectToWav(
  project: Project,
  options: Partial<ExportOptions> = {},
): Promise<Uint8Array> {
  return encodeWav16(await renderProjectToBuffer(project, options));
}

function normalizeAudioBuffer(buffer: AudioBuffer, mode: ExportLoudnessMode): void {
  if (mode === 'off') return;
  const chCount = buffer.numberOfChannels;
  const len = buffer.length;
  let peak = 0;
  let sumSq = 0;

  for (let c = 0; c < chCount; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < len; i++) {
      const s = data[i];
      const a = Math.abs(s);
      if (a > peak) peak = a;
      sumSq += s * s;
    }
  }
  if (peak < 1e-5) return;

  const targetPeak = Math.pow(10, -1 / 20); // -1.0 dBFS ceiling
  let gain = 1;
  if (mode === 'peak') {
    gain = targetPeak / peak;
  } else {
    // Real ITU-R BS.1770-4 K-weighted -14 LUFS target with -1 dBFS sample-peak ceiling
    const { integratedLufs } = measureBufferLufs(buffer);
    const neededGain = integratedLufs > -65 ? Math.pow(10, (-14 - integratedLufs) / 20) : 1;
    gain = Math.min(neededGain, targetPeak / peak);
  }

  if (Math.abs(gain - 1) < 0.01) return;
  for (let c = 0; c < chCount; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < len; i++) {
      data[i] = Math.max(-1, Math.min(1, data[i] * gain));
    }
  }
}

interface RenderControl {
  signal: AbortSignal;
  progress: (fraction: number) => void;
  // Live cache only. Keep the whole project available to sidechain triggers
  // and latency alignment even when rendering just one group of tracks.
  playback?: { rate: number; inputs: Set<string>; beforeMaster: boolean };
}

// Long arrangements can otherwise have thousands of silent oscillators connected
// before their first note. Schedule in the same context to preserve effect tails,
// automation, phase, and sustained voices across the boundaries.
function renderQueue(ctx: OfflineAudioContext, control?: RenderControl) {
  const duration = ctx.length / ctx.sampleRate;
  const span = 4;
  const batches = new Map<number, (() => void)[]>();
  function schedule(when: number, start: () => void) {
    if (!control || when < span) return start();
    const index = Math.floor(when / span);
    const list = batches.get(index) ?? [];
    list.push(start);
    batches.set(index, list);
  }
  async function advance() {
    if (!control || duration <= span) return;
    // Suspend slightly ahead, so render-quantum rounding cannot delay onsets.
    let paused = ctx.suspend(span - 0.04);
    for (let i = 1; i * span < duration; i++) {
      await paused;
      try {
        if (control.signal.aborted) {
          batches.clear();
          return;
        }
        control.progress(ctx.currentTime / duration);
        batches.get(i)?.forEach(start => start());
        batches.delete(i);
        // Register the next boundary before resuming the offline thread.
        if ((i + 1) * span < duration) paused = ctx.suspend((i + 1) * span - 0.04);
      } finally {
        await ctx.resume();
      }
    }
  }
  async function render() {
    control?.signal.throwIfAborted();
    const progress = advance();
    const [out] = await Promise.all([ctx.startRendering(), progress]);
    control?.signal.throwIfAborted();
    return out;
  }
  return { schedule, render };
}

export async function renderProjectToBuffer(
  project: Project,
  options: Partial<ExportOptions> = {},
  control?: RenderControl,
): Promise<AudioBuffer> {
  const opts: ExportOptions = { ...DEFAULTS, ...options };
  const engine = AudioEngine.instance;
  const spb = 60 / project.bpm;

  const anySolo = project.tracks.some((t) => t.solo);
  const playback = control?.playback;
  const audibleTracks = project.tracks.filter((t) =>
    (anySolo ? t.solo : !t.muted) && (!playback || playback.inputs.has(t.id)));

  const rangeStart = Math.max(0, opts.range?.startBeat ?? 0);
  let endBeat = opts.range ? opts.range.endBeat : 0;
  let hasContent = false;

  for (const track of audibleTracks) {
    for (const clip of track.clips) {
      if (clip.muted) continue;
      const clipEnd = clip.startBeat + clip.durationBeats;
      if (opts.range) {
        if (clipEnd > rangeStart && clip.startBeat < opts.range.endBeat) hasContent = true;
      } else {
        endBeat = Math.max(endBeat, clipEnd);
        if (clipEnd > 0) hasContent = true;
      }
    }
  }
  if (!hasContent || endBeat <= rangeStart) {
    throw new ExportError('EMPTY', 'На таймлайне пока пусто — добавь хотя бы один звук.');
  }

  for (const track of audibleTracks) {
    for (const clip of track.clips) {
      if (clip.muted) continue;
      if (clip.startBeat + clip.durationBeats <= rangeStart || clip.startBeat >= endBeat) continue;
      if (!clip.midiData && !engine.hasBuffer(clip.assetId)) {
        throw new ExportError('MISSING_AUDIO', `Не нашёл звук для клипа «${clip.name}». Добавь файл в «Мои звуки» заново.`);
      }
    }
  }

  await prepareStretchedProjectBuffers({ ...project, tracks: audibleTracks });

  const sr = playback?.rate ?? opts.sampleRate;
  const lengthSec = (endBeat - rangeStart) * spb + opts.tailSeconds;
  const frames = Math.ceil(lengthSec * sr);
  control?.signal.throwIfAborted();
  const ctx = new OfflineAudioContext(2, frames, sr);
  const queue = renderQueue(ctx, control);
  if(audibleTracks.some(t=>(t.programFX&&!t.bypassProgramFX)||t.clips.some(c=>c.midiData?.patch.program))) await prepareProgram(ctx);
  if(audibleTracks.some(t=>t.clips.some(c=>c.midiData?.patch.quad))) await prepareQuad(ctx);
  if(audibleTracks.some(t=>t.dsp?.enabled===true))await prepareRack(ctx);
  let destination: AudioNode = ctx.destination;
  if (opts.master) {
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 26;
    const eq = ctx.createBiquadFilter();
    eq.type = 'highshelf';
    eq.frequency.value = 6400;
    eq.gain.value = .8;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -17;
    compressor.knee.value = 12;
    compressor.attack.value = .021;
    compressor.release.value = .18;
    compressor.ratio.value = 1.65;
    hp.connect(eq).connect(compressor).connect(ctx.destination);
    destination = hp;
  }
  const bus = playback?.beforeMaster ? null : createMasterBus(ctx,destination);
  if (bus) bus.output.gain.value = playback ? 1 : project.masterVolume ?? 1;
  const input = bus?.input ?? destination;
  const sendBuses = createSendAndGroupBuses(ctx, input);

  sendBuses.configure(project.mixer);
  const alignment=latencyPlan(project.mixer,project.tracks,sr);
  for (const track of audibleTracks) {
    const chain = new EffectChain(ctx, input);
    chain.connectSendBuses(sendBuses);
    chain.setAlignment(alignment.forTrack(track));
    chain.setBpm(project.bpm);
    chain.rack.sync(rangeStart,0,project.bpm);
    chain.rack.program.set(track.bypassProgramFX?undefined:track.programFX,project.bpm);
    chain.rack.set(track.dsp?.enabled===true?track.dsp:undefined);
    chain.setVolume(track.volume, true);
    chain.setPan(track.pan, true);
    chain.setAudible(true, true);
    chain.setChannelProcessing(track.eq, track.compressor);
    chain.setRouting(track.routing, true);
    chain.setEffects(track.effects);

    chain.scheduleRange(track.automation,rangeStart,endBeat,b=>(b-rangeStart)*spb);
    const amount=track.routing?.sidechainAmount??0;
    if(amount>=.02){
      const events=new Set<number>();
      for(const sourceId of sourceIds(track.routing)){
        const src=project.tracks.find(t=>t.id===sourceId&&t!==track&&!t.muted);
        if(src)for(const beat of triggerBeats(src,project.bpm,rangeStart,endBeat))events.add(beat);
      }
      for(const beat of [...events].sort((a,b)=>a-b))chain.scheduleSidechainDuck((beat-rangeStart)*spb,amount,project.bpm);
    }

    for (const clip of track.clips) {
      if (clip.muted) continue;
      const clipEnd = clip.startBeat + clip.durationBeats;
      if (clipEnd <= rangeStart || clip.startBeat >= endBeat) continue;

      if (clip.midiData) {
        const fxBus = createInstrumentFxBus(ctx, chain.input, clip.midiData.patch);
        const patch=clip.midiData.patch;
        const sample=patch.sampleAssetId?engine.getBuffer(patch.sampleAssetId):undefined;
        for(const {note,beat,duration,previous,stepSeconds,changes} of midiWindow(clip,project.bpm,rangeStart,endBeat,rangeStart,endBeat)){
          const voice=sampleVoice(patch,note,sample,id=>engine.getBuffer(id));
          const when = (beat - rangeStart) * spb;
          const schedule = () => scheduleMidiNoteAt(ctx, fxBus.input, note, voice.patch, when,
            Math.max(.03, duration * spb), voice.sample, previous, clip.gain, project.bpm, stepSeconds, changes);
          // Keep sample sources and worklet instruments connected from frame zero.
          if (voice.sample || voice.patch.program || voice.patch.quad) schedule();
          else queue.schedule(when, schedule);
        }
        continue;
      }

      const stretched = getStretchedClipBuffer(clip);
      const buffer = stretched ?? engine.getBuffer(clip.assetId);
      if (!buffer) continue;

      const elapsedBeats = Math.max(0, rangeStart - clip.startBeat);
      const whenBeats = Math.max(0, clip.startBeat - rangeStart);
      startClipVoice({
        ctx,
        destination: chain.input,
        buffer,
        clip,
        bpm: project.bpm,
        when: whenBeats * spb,
        elapsedBeats,
        limitBeats: endBeat - clip.startBeat - elapsedBeats,
        preStretched: Boolean(stretched),
      });
    }
  }

  let rendered: AudioBuffer;
  try {
    rendered = await queue.render();
  } catch {
    control?.signal.throwIfAborted();
    throw new ExportError('RENDER_FAILED', 'Не получилось собрать WAV. Попробуй ещё раз.');
  }
  if (opts.normalize==='truepeak') limitTruePeak(rendered,opts.ceilingDb,opts.limiterReleaseMs);
  else normalizeAudioBuffer(rendered, opts.normalize);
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
