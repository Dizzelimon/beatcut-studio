import type { AutomationPoint, TrackAutomationLane, TrackCompressorSettings, TrackEffect, TrackEqSettings, TrackRoutingSettings } from '@shared/types/project';
import type { SendAndGroupBuses } from '../AudioEngine';
import { TrackRack } from './TrackRack';
import { TrackChannelStrip } from './ParametricEq';

export interface EffectProcessor {
  readonly input: AudioNode;
  readonly output: AudioNode;
  setIntensity(intensity: number): void;
  setBypassed(bypassed: boolean): void;
  setBpm?(bpm: number): void;
  dispose(): void;
}

export type EffectFactory = (ctx: BaseAudioContext, effect: TrackEffect, bpm: number) => EffectProcessor;

const factories = new Map<string, EffectFactory>();

export function registerEffectPreset(presetId: string, factory: EffectFactory): void {
  factories.set(presetId, factory);
}

export function hasEffectPreset(presetId: string): boolean {
  return factories.has(presetId);
}

export function evaluateAutomationAtBeat(points: AutomationPoint[], beat: number): number | null {
  if (!points || points.length === 0) return null;
  if (points.length === 1) return points[0].value;
  if (beat <= points[0].beat) return points[0].value;
  const last = points[points.length - 1];
  if (beat >= last.beat) return last.value;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (beat >= a.beat && beat <= b.beat) {
      const span = b.beat - a.beat;
      const t = span > 1e-6 ? (beat - a.beat) / span : 0;
      return a.value + (b.value - a.value) * t;
    }
  }
  return last.value;
}

export class EffectChain {
  readonly input: GainNode;
  private readonly strip: TrackChannelStrip;
  readonly rack:TrackRack;
  private readonly filter: BiquadFilterNode;
  private readonly sidechainGain: GainNode;
  private readonly panner: StereoPannerNode;
  private readonly out: GainNode;
  private readonly reverbSendGain: GainNode;
  private readonly delaySendGain: GainNode;
  private currentDestination: AudioNode;
  private sendBuses: SendAndGroupBuses | null = null;
  private analyser: AnalyserNode | null = null;
  private visual?: AnalyserNode;
  tapSpectra(){
    const before=this.ctx.createAnalyser(),after=this.ctx.createAnalyser();
    for(const node of [before,after]){node.fftSize=4096;node.smoothingTimeConstant=.55;}
    this.input.connect(before);
    this.out.connect(after);
    return {before,after,dispose:()=>{
      try{this.input.disconnect(before);}catch{/* track was removed */}
      try{this.out.disconnect(after);}catch{/* track was removed */}
    }};
  }
  getVisualAnalyser() {
    if (!this.visual) {
      this.visual = this.ctx.createAnalyser();
      this.visual.fftSize = 2048;
      this.visual.smoothingTimeConstant = 0;
      this.out.connect(this.visual);
    }
    return this.visual;
  }
  private meterSamples: Float32Array<ArrayBuffer> | null = null;
  private readonly processors = new Map<string, { presetId: string; processor: EffectProcessor }>();
  private order: string[] = [];
  private lastEffects: TrackEffect[] | null = null;
  private lastEq: TrackEqSettings | undefined;
  private lastComp: TrackCompressorSettings | undefined;
  private bpm = 120;

  constructor(
    private readonly ctx: BaseAudioContext,
    destination: AudioNode,
    withMeter = false,
  ) {
    this.input = ctx.createGain();
    this.strip = new TrackChannelStrip(ctx);
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 20000;
    this.filter.Q.value = 0.7;
    this.sidechainGain = ctx.createGain();
    this.sidechainGain.gain.value = 1;
    this.panner = ctx.createStereoPanner();
    this.out = ctx.createGain();
    this.reverbSendGain = ctx.createGain();
    this.reverbSendGain.gain.value = 0;
    this.delaySendGain = ctx.createGain();
    this.delaySendGain.gain.value = 0;
    this.currentDestination = destination;

    this.input.connect(this.strip.input);
    this.rack=new TrackRack(ctx);
    this.strip.output.connect(this.rack.input);
    this.rack.output.connect(this.filter);
    this.filter.connect(this.sidechainGain);
    this.sidechainGain.connect(this.panner);
    this.panner.connect(this.out);
    this.out.connect(this.reverbSendGain);
    this.out.connect(this.delaySendGain);

    if (withMeter && (typeof OfflineAudioContext === 'undefined' || !(ctx instanceof OfflineAudioContext))) {
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.meterSamples = new Float32Array(this.analyser.fftSize);
      this.out.connect(this.analyser);
      this.analyser.connect(destination);
    } else {
      this.out.connect(destination);
    }
  }

  readPeak(): number {
    if (!this.analyser || !this.meterSamples) return 0;
    this.analyser.getFloatTimeDomainData(this.meterSamples);
    let peak = 0;
    for (let i = 0; i < this.meterSamples.length; i++) {
      const v = Math.abs(this.meterSamples[i]);
      if (v > peak) peak = v;
    }
    return peak;
  }

  setBpm(bpm: number): void {
    if (Math.abs(bpm - this.bpm) < 1e-4) return;
    this.bpm = bpm;
    for (const entry of this.processors.values()) {
      entry.processor.setBpm?.(bpm);
    }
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

  setChannelProcessing(eq?: TrackEqSettings, comp?: TrackCompressorSettings): void {
    if (eq !== this.lastEq) {
      this.lastEq = eq;
      this.strip.applyEq(eq);
    }
    if (comp !== this.lastComp) {
      this.lastComp = comp;
      this.strip.applyCompressor(comp);
    }
  }

  applyEffectPreset(effect: TrackEffect): void {
    const existing = this.processors.get(effect.id);
    if (existing && existing.presetId === effect.presetId) {
      existing.processor.setIntensity(effect.intensity);
      existing.processor.setBypassed(!effect.enabled);
      existing.processor.setBpm?.(this.bpm);
      return;
    }
    if (existing) {
      existing.processor.dispose();
      this.processors.delete(effect.id);
    }
    const factory = factories.get(effect.presetId);
    if (!factory) return;
    const processor = factory(this.ctx, effect, this.bpm);
    processor.setIntensity(effect.intensity);
    processor.setBypassed(!effect.enabled);
    processor.setBpm?.(this.bpm);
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
    this.rack.output.disconnect();
    for (const entry of this.processors.values()) entry.processor.output.disconnect();
    let prev: AudioNode = this.rack.output;
    for (const id of this.order) {
      const entry = this.processors.get(id);
      if (!entry) continue;
      prev.connect(entry.processor.input);
      prev = entry.processor.output;
    }
    // Inserts must feed the cutoff and sidechain before panning, even for an empty rack.
    prev.connect(this.filter);
  }

  connectSendBuses(buses: SendAndGroupBuses): void {
    if (this.sendBuses === buses) return;
    this.sendBuses = buses;
    this.reverbSendGain.disconnect();
    this.delaySendGain.disconnect();
    this.reverbSendGain.connect(buses.reverbSend);
    this.delaySendGain.connect(buses.delaySend);
  }

  setRouting(routing?: TrackRoutingSettings, immediate = false): void {
    const rev = Math.min(1, Math.max(0, routing?.reverbSend ?? 0));
    const del = Math.min(1, Math.max(0, routing?.delaySend ?? 0));
    const cutoff = Math.min(20000, Math.max(120, routing?.filterCutoffHz ?? 20000));
    if (immediate) {
      this.reverbSendGain.gain.value = rev;
      this.delaySendGain.gain.value = del;
      this.filter.frequency.value = cutoff;
    } else {
      const now = this.ctx.currentTime;
      this.reverbSendGain.gain.setTargetAtTime(rev, now, 0.02);
      this.delaySendGain.gain.setTargetAtTime(del, now, 0.02);
      this.filter.frequency.setTargetAtTime(cutoff, now, 0.02);
    }
    if (this.sendBuses) {
      const group = routing?.busGroup ?? 'master';
      const target = this.sendBuses.groups[group] ?? this.sendBuses.groups.master;
      if (target !== this.currentDestination) {
        const outputNode = this.analyser ?? this.out;
        try {
          outputNode.disconnect(this.currentDestination);
        } catch {
          /* ignore */
        }
        outputNode.connect(target);
        this.currentDestination = target;
      }
    }
  }

  scheduleSidechainDuck(whenSec: number, amount: number, bpm: number): void {
    const amt = Math.min(0.95, Math.max(0, amount));
    if (amt < 0.02) return;
    const t = Math.max(this.ctx.currentTime, whenSec);
    const beatSec = 60 / Math.max(40, Math.min(240, bpm));
    const release = Math.min(0.32, beatSec * 0.45);
    const floor = Math.max(0.06, 1 - amt);
    this.sidechainGain.gain.cancelScheduledValues(t);
    this.sidechainGain.gain.setValueAtTime(1, t);
    this.sidechainGain.gain.linearRampToValueAtTime(floor, t + 0.008);
    this.sidechainGain.gain.exponentialRampToValueAtTime(1, t + release);
  }

  scheduleAutomationAt(lanes: TrackAutomationLane[] | undefined, beat: number, whenSec: number): void {
    if (!lanes || lanes.length === 0) return;
    const t = Math.max(this.ctx.currentTime, whenSec);
    for (const lane of lanes) {
      if (!lane.enabled || lane.points.length === 0) continue;
      const val = evaluateAutomationAtBeat(lane.points, beat);
      if (val === null) continue;
      if (lane.param === 'volume') {
        this.input.gain.linearRampToValueAtTime(Math.min(1.5, Math.max(0, val)), t);
      } else if (lane.param === 'pan') {
        this.panner.pan.linearRampToValueAtTime(Math.min(1, Math.max(-1, val)), t);
      } else if (lane.param === 'filterCutoff') {
        // Normalized 0..1 -> exponential 150..20000 Hz
        const hz = 150 * Math.pow(20000 / 150, Math.min(1, Math.max(0, val)));
        this.filter.frequency.exponentialRampToValueAtTime(hz, t);
      } else if (lane.param === 'reverbSend') {
        this.reverbSendGain.gain.linearRampToValueAtTime(Math.min(1, Math.max(0, val)), t);
      }
    }
  }

  dispose(): void {
    for (const entry of this.processors.values()) entry.processor.dispose();
    this.processors.clear();
    this.input.disconnect();
    this.strip.dispose();
    this.rack.dispose();
    this.panner.disconnect();
    this.filter.disconnect();
    this.sidechainGain.disconnect();
    this.reverbSendGain.disconnect();
    this.delaySendGain.disconnect();
    this.visual?.disconnect();
    this.out.disconnect();
    this.analyser?.disconnect();
  }
}
