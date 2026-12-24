import type { TrackAutomationLane, TrackCompressorSettings, TrackEffect, TrackEqSettings, TrackRoutingSettings } from '@shared/types/project';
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

export {evaluateAutomationAtBeat} from '../../shared/mixer';
import {automationBeats,laneValues,cutoffHz} from '../../shared/mixer';

export class EffectChain {
  readonly input: GainNode;
  private readonly fader:GainNode;
  private readonly pre:GainNode;
  private readonly lines:GainNode[];
  private readonly compensated:DelayNode;
  private readonly post:DelayNode;
  private readonly early:DelayNode;
  private sends=[false,false];
  private branchB=new Set<string>();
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
  private stereo?:ChannelSplitterNode;
  private meters:AnalyserNode[]=[];
  private samples=[new Float32Array(2048),new Float32Array(2048)];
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
    this.fader=ctx.createGain();
    this.pre=ctx.createGain();
    this.lines=[ctx.createGain(),ctx.createGain()];
    this.lines[1].gain.value=0;
    this.compensated=ctx.createDelay(.1);
    this.post=ctx.createDelay(.1);
    this.early=ctx.createDelay(.1);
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

    this.input.connect(this.fader).connect(this.strip.input);
    this.input.connect(this.pre).connect(this.early);
    this.rack=new TrackRack(ctx);
    this.strip.output.connect(this.rack.input);
    this.rack.output.connect(this.lines[0]);
    for(const line of this.lines)line.connect(this.filter);
    this.filter.connect(this.sidechainGain);
    this.sidechainGain.connect(this.panner);
    this.panner.connect(this.out);
    this.out.connect(this.post);
    this.post.connect(this.reverbSendGain);
    this.post.connect(this.delaySendGain);
    this.compensated.connect(destination);

    if (withMeter && (typeof OfflineAudioContext === 'undefined' || !(ctx instanceof OfflineAudioContext))) {
      this.stereo=ctx.createChannelSplitter(2);
      this.out.connect(this.stereo);
      this.meters=this.samples.map((buf,i)=>{
        const m=ctx.createAnalyser();
        m.fftSize=buf.length;
        this.stereo!.connect(m,i);
        return m;
      });
    }
    this.out.connect(this.compensated);
  }

  private stamp=-1;
  private levels={left:0,right:0,rms:0,correlation:0};
  readLevels(){
    if(!this.meters.length||this.ctx.currentTime-this.stamp<.03)return this.levels;
    this.stamp=this.ctx.currentTime;
    this.meters.forEach((meter,i)=>meter.getFloatTimeDomainData(this.samples[i]));
    const [a,b]=this.samples;
    let left=0,right=0,x=0,y=0,xy=0;
    for(let i=0;i<a.length;i++){
      left=Math.max(left,Math.abs(a[i]));
      right=Math.max(right,Math.abs(b[i]));
      x+=a[i]*a[i];y+=b[i]*b[i];xy+=a[i]*b[i];
    }
    return this.levels={left,right,rms:Math.sqrt((x+y)/(2*a.length)),correlation:x*y?xy/Math.sqrt(x*y):0};
  }
  readPeak(){
    const {left,right}=this.readLevels();
    return Math.max(left,right);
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
    if (immediate) this.fader.gain.value = v;
    else this.fader.gain.setTargetAtTime(v, this.ctx.currentTime, 0.015);
  }

  setPan(pan: number, immediate = false): void {
    const v = Math.min(1, Math.max(-1, pan));
    if (immediate) this.panner.pan.value = v;
    else this.panner.pan.setTargetAtTime(v, this.ctx.currentTime, 0.015);
  }

  setAudible(audible: boolean, immediate = false): void {
    const v = audible ? 1 : 0;
    if(immediate)this.pre.gain.value=v;
    else this.pre.gain.setTargetAtTime(v,this.ctx.currentTime,.01);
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
    this.branchB=new Set(effects.filter(e=>e.branch==='B').map(e=>e.id));
    this.order = effects.filter((e) => this.processors.has(e.id)).map((e) => e.id);
    this.rebuild();
  }

  rebuild(): void {
    this.rack.output.disconnect();
    for (const entry of this.processors.values()) entry.processor.output.disconnect();
    const prev:AudioNode[]=[this.rack.output,this.rack.output];
    for (const id of this.order) {
      const entry = this.processors.get(id);
      if (!entry) continue;
      const side=this.branchB.has(id)?1:0;
      prev[side].connect(entry.processor.input);
      prev[side]=entry.processor.output;
    }
    // Inserts must feed the cutoff and sidechain before panning, even for an empty rack.
    prev.forEach((node,i)=>node.connect(this.lines[i]));
  }

  connectSendBuses(buses: SendAndGroupBuses): void {
    if (this.sendBuses === buses) return;
    this.sendBuses = buses;
    this.reverbSendGain.disconnect();
    this.delaySendGain.disconnect();
    this.reverbSendGain.connect(buses.reverbSend);
    this.delaySendGain.connect(buses.delaySend);
  }

  setAlignment(frames:{main:number;send:number;pre:number}){
    for(const [node,n] of [[this.compensated,frames.main],[this.post,frames.send],[this.early,frames.pre]] as const){
      const delay=n/this.ctx.sampleRate;
      if(node.delayTime.value!==delay)node.delayTime.value=delay;
    }
  }

  setRouting(routing?: TrackRoutingSettings, immediate = false): void {
    const mix=Math.max(0,Math.min(1,routing?.parallelMix??0));
    this.lines.forEach((line,i)=>{
      if(immediate)line.gain.value=i?mix:1-mix;
      else line.gain.setTargetAtTime(i?mix:1-mix,this.ctx.currentTime,.015);
    });
    [this.reverbSendGain,this.delaySendGain].forEach((gain,i)=>{
      const pre=!!(i?routing?.delayPre:routing?.reverbPre);
      if(this.sends[i]===pre)return;
      (pre?this.post:this.early).disconnect(gain);
      (pre?this.early:this.post).connect(gain);
      this.sends[i]=pre;
    });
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
        const outputNode = this.compensated;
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

  clearSchedule(resetDuck=true){
    const now=this.ctx.currentTime;
    for(const p of [this.fader.gain,this.panner.pan,this.filter.frequency,this.reverbSendGain.gain,this.delaySendGain.gain,
      ...this.lines.map(g=>g.gain)])p.cancelScheduledValues(now);
    if(resetDuck){this.sidechainGain.gain.cancelScheduledValues(now);this.sidechainGain.gain.setValueAtTime(1,now);}
  }
  scheduleRange(lanes:TrackAutomationLane[]|undefined,from:number,to:number,time:(beat:number)=>number){
    if(!lanes?.some(l=>l.enabled&&l.points.length))return;
    for(const beat of automationBeats(lanes,from,to))this.scheduleAutomationAt(lanes,beat,time(beat),beat===from);
  }
  scheduleAutomationAt(lanes:TrackAutomationLane[]|undefined,beat:number,whenSec:number,first=false){
    if(!lanes)return;
    const t=Math.max(this.ctx.currentTime,whenSec);
    const ramp=(p:AudioParam,v:number,exp=false)=>{
      if(first)p.setValueAtTime(v,t);
      else if(exp)p.exponentialRampToValueAtTime(v,t);
      else p.linearRampToValueAtTime(v,t);
    };
    for(const [param,value] of laneValues(lanes,beat)){
      const u=Math.max(0,Math.min(1,value));
      switch(param){
        case 'volume':ramp(this.fader.gain,Math.max(0,Math.min(1.5,value)));break;
        case 'pan':ramp(this.panner.pan,Math.max(-1,Math.min(1,value)));break;
        case 'filterCutoff':ramp(this.filter.frequency,cutoffHz(value),true);break;
        case 'delaySend':ramp(this.delaySendGain.gain,u);break;
        case 'reverbSend':ramp(this.reverbSendGain.gain,u);break;
        case 'parallelMix':ramp(this.lines[0].gain,1-u);ramp(this.lines[1].gain,u);break;
      }
    }
  }

  dispose(): void {
    for (const entry of this.processors.values()) entry.processor.dispose();
    this.processors.clear();
    for(const n of [this.fader,this.pre,this.compensated,this.post,this.early,...this.lines])n.disconnect();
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
    this.stereo?.disconnect();
    for(const meter of this.meters)meter.disconnect();
  }
}
