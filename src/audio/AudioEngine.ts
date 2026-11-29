import { VISUAL_FFT } from '../visualizer/audio';
export interface MasterBus {
  input: GainNode;
  limiter: DynamicsCompressorNode;
  output: GainNode;
}

function makeSoftClipCurve(): NonNullable<WaveShaperNode['curve']> {
  const size = 4096;
  const curve = new Float32Array(size);
  const knee = 0.8;
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 2 - 1;
    const ax = Math.abs(x);
    const y = ax <= knee ? ax : knee + (1 - knee) * Math.tanh((ax - knee) / (1 - knee));
    curve[i] = Math.sign(x) * y;
  }
  return curve as NonNullable<WaveShaperNode['curve']>;
}

export function createMasterBus(ctx: BaseAudioContext, destination: AudioNode = ctx.destination): MasterBus {
  const input = ctx.createGain();
  input.gain.value = 1;

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.knee.value = 3;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;

  const clipper = ctx.createWaveShaper();
  clipper.curve = makeSoftClipCurve();
  clipper.oversample = '4x';

  const output = ctx.createGain();
  output.gain.value = 1;

  input.connect(limiter);
  limiter.connect(clipper);
  clipper.connect(output);
  output.connect(destination);

  return { input, limiter, output };
}

export class AudioEngine {
  private static _instance: AudioEngine | null = null;

  static get instance(): AudioEngine {
    if (!AudioEngine._instance) AudioEngine._instance = new AudioEngine();
    return AudioEngine._instance;
  }

  private _ctx: AudioContext | null = null;
  private _bus: MasterBus | null = null;
  private analyser: AnalyserNode | null = null;
  private visualAnalyser: AnalyserNode | null = null;
  private readonly meterSamples = new Float32Array(1024);
  private readonly buffers = new Map<string, AudioBuffer>();
  private previewSource: AudioBufferSourceNode | null = null;
  private previewGain: GainNode | null = null;
  private previewEnded: (() => void) | undefined;
  private previewEpoch = 0;
  private latencyHint: AudioContextLatencyCategory = 'interactive';

  private constructor() {}

  setLatencyHint(hint: AudioContextLatencyCategory): void {
    this.latencyHint = hint;
  }

  private init(): AudioContext {
    if (!this._ctx) {
      const ctx = new AudioContext({ latencyHint: this.latencyHint });
      this._ctx = ctx;
      this._bus = createMasterBus(ctx);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = this.meterSamples.length;
      this._bus.output.disconnect(ctx.destination);
      this._bus.output.connect(analyser);
      analyser.connect(ctx.destination);
      this.analyser = analyser;
    }
    return this._ctx;
  }

  get context(): AudioContext {
    return this.init();
  }

  get bus(): MasterBus {
    this.init();
    return this._bus as MasterBus;
  }

  get masterInput(): AudioNode {
    return this.bus.input;
  }

  async resume(): Promise<void> {
    const ctx = this.context;
    if (ctx.state === 'suspended') await ctx.resume();
  }

  setMasterVolume(volume: number): void {
    const out = this.bus.output;
    out.gain.setTargetAtTime(Math.min(1.5, Math.max(0, volume)), this.context.currentTime, 0.02);
  }

  getVisualizerAnalyser(): AnalyserNode {
    const context = this.context;
    if (!this.visualAnalyser) {
      const analyser = context.createAnalyser();
      analyser.fftSize = VISUAL_FFT;
      analyser.smoothingTimeConstant = 0;
      this.bus.output.connect(analyser);
      this.visualAnalyser = analyser;
    }
    return this.visualAnalyser;
  }

  readMasterPeak(): number {
    if (!this.analyser || this._ctx?.state !== 'running') return 0;
    this.analyser.getFloatTimeDomainData(this.meterSamples);
    let peak = 0;
    for (const sample of this.meterSamples) peak = Math.max(peak, Math.abs(sample));
    return peak;
  }

  /** Возвращает подавление лимитера в дБ (<= 0; чем меньше, тем сильнее перегрузка микса). */
  readLimiterReduction(): number {
    if (!this._bus || this._ctx?.state !== 'running') return 0;
    return this._bus.limiter.reduction || 0;
  }

  async decode(bytes: Uint8Array, sampleRate?: number): Promise<AudioBuffer> {
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    if (sampleRate && sampleRate !== this.context.sampleRate) {
      return new OfflineAudioContext(1, 1, sampleRate).decodeAudioData(copy);
    }
    return this.context.decodeAudioData(copy);
  }

  registerBuffer(assetId: string, buffer: AudioBuffer): void {
    this.buffers.set(assetId, buffer);
  }

  getBuffer(assetId: string): AudioBuffer | undefined {
    return this.buffers.get(assetId);
  }

  hasBuffer(assetId: string): boolean {
    return this.buffers.has(assetId);
  }

  removeBuffer(assetId: string): void {
    this.buffers.delete(assetId);
  }

  pruneBuffers(keepIds: Set<string>): void {
    for (const id of this.buffers.keys()) {
      if (!keepIds.has(id)) this.buffers.delete(id);
    }
  }

  clearBuffers(): void {
    this.buffers.clear();
  }

  get isPreviewing(): boolean {
    return this.previewSource !== null;
  }

  stopPreview(): void {
    this.previewEpoch++;
    const src = this.previewSource;
    const gain = this.previewGain;
    const ended = this.previewEnded;
    this.previewSource = null;
    this.previewGain = null;
    this.previewEnded = undefined;
    gain?.disconnect();
    if (src) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        /* ignore */
      }
      src.disconnect();
    }
    ended?.();
  }

  async previewBuffer(assetId: string, onEnded?: () => void): Promise<boolean> {
    const buffer = this.buffers.get(assetId);
    if (!buffer) return false;
    return this.previewAudio(buffer, onEnded);
  }

  async previewAudio(
    buffer: AudioBuffer,
    onEnded?: () => void,
    region?: { offset: number; duration: number; rate?: number },
  ): Promise<boolean> {
    this.stopPreview();
    const epoch = this.previewEpoch;
    await this.resume();
    if (epoch !== this.previewEpoch) return false;
    const ctx = this.context;
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buffer;
    src.playbackRate.value = region?.rate ?? 1;
    gain.gain.value = 0.9;
    src.connect(gain);
    gain.connect(this.masterInput);
    src.onended = () => {
      if (this.previewSource !== src) return;
      this.previewSource = null;
      this.previewGain = null;
      this.previewEnded = undefined;
      gain.disconnect();
      onEnded?.();
    };
    this.previewSource = src;
    this.previewGain = gain;
    this.previewEnded = onEnded;
    if (region) src.start(0, region.offset, region.duration);
    else src.start();
    return true;
  }
}
