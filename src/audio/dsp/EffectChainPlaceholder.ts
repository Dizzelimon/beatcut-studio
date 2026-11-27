import type { TrackEffect } from '@shared/types/project';

export interface EffectProcessor {
  readonly input: AudioNode;
  readonly output: AudioNode;
  setIntensity(intensity: number): void;
  setBypassed(bypassed: boolean): void;
  dispose(): void;
}

export type EffectFactory = (ctx: BaseAudioContext, effect: TrackEffect) => EffectProcessor;

const factories = new Map<string, EffectFactory>();

export function registerEffectPreset(presetId: string, factory: EffectFactory): void {
  factories.set(presetId, factory);
}

export function hasEffectPreset(presetId: string): boolean {
  return factories.has(presetId);
}

export class EffectChain {
  readonly input: GainNode;
  private readonly panner: StereoPannerNode;
  private readonly out: GainNode;
  private readonly processors = new Map<string, { presetId: string; processor: EffectProcessor }>();
  private order: string[] = [];
  private lastEffects: TrackEffect[] | null = null;

  constructor(
    private readonly ctx: BaseAudioContext,
    destination: AudioNode,
  ) {
    this.input = ctx.createGain();
    this.panner = ctx.createStereoPanner();
    this.out = ctx.createGain();
    this.input.connect(this.panner);
    this.panner.connect(this.out);
    this.out.connect(destination);
  }

  setVolume(volume: number, immediate = false): void {
    const v = Math.min(1.5, Math.max(0, volume));
    if (immediate) this.input.gain.value = v;
    else this.input.gain.setTargetAtTime(v, this.ctx.currentTime, 0.015);
  }

  setPan(pan: number, immediate = false): void {
    const v = Math.min(1, Math.max(-1, pan));
    if (immediate) this.panner.pan.value = v;
    else this.panner.pan.setTargetAtTime(v, this.ctx.currentTime, 0.015);
  }

  setAudible(audible: boolean, immediate = false): void {
    const v = audible ? 1 : 0;
    if (immediate) this.out.gain.value = v;
    else this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.01);
  }

  applyEffectPreset(effect: TrackEffect): void {
    const existing = this.processors.get(effect.id);
    if (existing && existing.presetId === effect.presetId) {
      existing.processor.setIntensity(effect.intensity);
      existing.processor.setBypassed(!effect.enabled);
      return;
    }
    if (existing) {
      existing.processor.dispose();
      this.processors.delete(effect.id);
    }
    const factory = factories.get(effect.presetId);
    if (!factory) return;
    const processor = factory(this.ctx, effect);
    processor.setIntensity(effect.intensity);
    processor.setBypassed(!effect.enabled);
    this.processors.set(effect.id, { presetId: effect.presetId, processor });
  }

  setEffects(effects: TrackEffect[]): void {
    if (effects === this.lastEffects) return;
    this.lastEffects = effects;
    const keep = new Set(effects.map((e) => e.id));
    for (const [id, entry] of this.processors) {
      if (!keep.has(id)) {
        entry.processor.dispose();
        this.processors.delete(id);
      }
    }
    for (const effect of effects) this.applyEffectPreset(effect);
    this.order = effects.filter((e) => this.processors.has(e.id)).map((e) => e.id);
    this.rebuild();
  }

  rebuild(): void {
    this.input.disconnect();
    for (const entry of this.processors.values()) entry.processor.output.disconnect();
    let prev: AudioNode = this.input;
    for (const id of this.order) {
      const entry = this.processors.get(id);
      if (!entry) continue;
      prev.connect(entry.processor.input);
      prev = entry.processor.output;
    }
    prev.connect(this.panner);
  }

  dispose(): void {
    for (const entry of this.processors.values()) entry.processor.dispose();
    this.processors.clear();
    this.input.disconnect();
    this.panner.disconnect();
    this.out.disconnect();
  }
}
