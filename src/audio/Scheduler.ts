import {latencyPlan,sourceIds} from '../shared/mixer';
import {prepareProgram} from './dsp/ProgramNode';
import { prepareRack } from './dsp/TrackRack';
import { prepareQuad } from './QuadEngine';
import type { LoopRegion, SchedulerHooks, TransportStatus } from '@shared/types/audio';
import type { AudioClip, Project, Track, TrackType } from '@shared/types/project';
import { AudioEngine } from './AudioEngine';
import { startClipVoice, type ClipVoice } from './ClipVoice';
import { EffectChain } from './dsp/EffectChainPlaceholder';
import { midiWindow, triggerBeats } from './midiWindow';
import { createInstrumentFxBus, sampleVoice, scheduleMidiNoteAt } from './InstrumentEngine';
import {
  clipNeedsStretch,
  getStretchedClipBuffer,
  onStretchReady,
  requestStretchedClipBuffer,
} from './StretchedBufferCache';

const LOOKAHEAD_SEC = 0.15;
const TICK_MS = 25;
const EPS = 1e-6;

interface Anchor {
  time: number;
  beat: number;
}

export interface SchedulerListener {
  onStatusChange?: (status: TransportStatus) => void;
  onEnded?: () => void;
  keepPlaying?: () => boolean;
}

export class Scheduler {
  private status: TransportStatus = 'stopped';
  private anchors: Anchor[] = [];
  private cursorBeat = 0;
  private positionBeat = 0;
  private bpm = 120;
  private beatsPerBar = 4;
  private timer: ReturnType<typeof setInterval> | null = null;
  private loop: LoopRegion = { enabled: false, startBeat: 0, endBeat: 8 };
  private metronomeEnabled = false;
  private metronomeVolume = 0.5;
  private hooks: SchedulerHooks = {};

  private readonly voices = new Map<ClipVoice, string>();
  private readonly midiStoppers = new Map<() => void, { track: string; until: number }>();
  private audible = new Set<string>();
  private readonly midiBuses = new Map<string, { patchRef: unknown; bus: { input: GainNode; cleanup: () => void } }>();
  private readonly clicks = new Set<OscillatorNode>();
  private readonly chains = new Map<string, EffectChain>();
  private readonly lastClipRefs = new Map<string, AudioClip[]>();
  private lastTrackIds = '';
  private metronomeGain: GainNode | null = null;
  private unsubStretch: (() => void) | null = null;

  constructor(
    private readonly engine: AudioEngine,
    private readonly getProject: () => Project,
    private readonly listener: SchedulerListener = {},
  ) {
    this.unsubStretch = onStretchReady(() => {
      if (this.status === 'playing') this.reschedule();
    });
  }

  get currentStatus(): TransportStatus {
    return this.status;
  }

  setHooks(hooks: SchedulerHooks): void {
    this.hooks = hooks;
  }

  setMetronomeEnabled(enabled: boolean): void {
    this.metronomeEnabled = enabled;
    if (this.status === 'playing') this.reschedule();
  }

  setMetronomeVolume(volume: number): void {
    this.metronomeVolume = Math.max(0, Math.min(1.5, volume));
    if (this.metronomeGain) {
      this.metronomeGain.gain.setTargetAtTime(this.metronomeVolume, this.engine.context.currentTime, 0.015);
    }
  }

  setLoop(loop: LoopRegion): void {
    const now = this.status === 'playing' ? this.engine.context.currentTime : 0;
    const beat = this.status === 'playing' ? this.beatAtTime(now) : this.positionBeat;
    this.loop = { ...loop };
    if (this.status === 'playing') this.restartFrom(this.loopStartFor(beat), now + 0.01);
  }

  tapSpectra(trackId:string){
    return this.chains.get(trackId)?.tapSpectra();
  }

  trackAnalyser(trackId: string) {
    return this.chains.get(trackId)?.getVisualAnalyser();
  }

  getLevels(trackId:string){return this.chains.get(trackId)?.readLevels();}
  private controls=new Map<string,Track>();
  getTrackPeak(trackId: string): number {
    return this.chains.get(trackId)?.readPeak() ?? 0;
  }

  getTrackDestination(preferredType: TrackType): AudioNode {
    const track = this.getProject().tracks.find((t) => t.type === preferredType);
    if (track) {
      const chain = this.chains.get(track.id);
      if (chain) return chain.input;
    }
    return this.engine.masterInput;
  }

  getCurrentBeat(): number {
    if (this.status !== 'playing' || this.anchors.length === 0) return this.positionBeat;
    const ctx = this.engine.context;
    const latency = Math.min(0.25, ctx.outputLatency || ctx.baseLatency || 0);
    return Math.max(0, this.beatAtTime(ctx.currentTime - latency));
  }

  async play(fromBeat?: number): Promise<void> {
    if (this.status === 'playing') return;
    await this.engine.resume();
    if(this.getProject().tracks.some(t=>t.dsp?.enabled===true))await prepareRack(this.engine.context);
    if(this.getProject().tracks.some(t=>(t.programFX&&!t.bypassProgramFX)||t.clips.some(c=>c.midiData?.patch.program))) await prepareProgram(this.engine.context);
    if(this.getProject().tracks.some(t=>t.clips.some(c=>c.midiData?.patch.quad))) await prepareQuad(this.engine.context);
    this.syncProject();
    const ctx = this.engine.context;
    const start = this.loopStartFor(Math.max(0, fromBeat ?? this.positionBeat));
    const t0 = ctx.currentTime + 0.06;
    this.anchors = [{ time: t0, beat: start }];
    this.cursorBeat = start;
    for(const chain of this.chains.values())chain.rack.sync(start,t0,this.bpm,true);
    this.setStatus('playing');
    this.schedulePartialsAt(start, t0);
    this.timer = setInterval(this.tick, TICK_MS);
    this.tick();
  }

  pause(): void {
    if (this.status !== 'playing') return;
    this.positionBeat = Math.max(0, this.beatAtTime(this.engine.context.currentTime));
    this.halt();
    this.setStatus('paused');
  }

  stop(): void {
    if (this.status === 'stopped' && this.positionBeat === 0) return;
    if (this.status === 'playing') this.halt();
    this.positionBeat = 0;
    this.setStatus('stopped');
  }

  seek(beat: number): void {
    const b = Math.max(0, beat);
    if (this.status === 'playing') {
      const t = this.engine.context.currentTime + 0.01;
      this.restartFrom(this.loopStartFor(b), t);
    } else {
      this.positionBeat = b;
    }
  }

  syncProject(): void {
    const project = this.getProject();
    this.beatsPerBar = project.timeSignature[0] || 4;
    this.bpm = project.bpm;
    this.engine.sendBuses.configure(project.mixer);
    const previous = this.audible;
    this.syncTrackChains(project.tracks);

    const trackIds = project.tracks.map((t) => t.id).join('|');
    let structural = trackIds !== this.lastTrackIds;
    this.lastTrackIds = trackIds;
    for (const track of project.tracks) {
      if (this.lastClipRefs.get(track.id) !== track.clips) structural = true;
      this.lastClipRefs.set(track.id, track.clips);
      for (const clip of track.clips) {
        if (clipNeedsStretch(clip) && !getStretchedClipBuffer(clip)) {
          void requestStretchedClipBuffer(clip);
        }
      }
    }

    if (this.status === 'playing' && structural) {
      const now = this.engine.context.currentTime;
      const t = now + 0.01;
      const beat = this.beatAtTime(t);
      this.restartFrom(beat, t);
    } else if (this.status === 'playing') {
      // Only reschedule tracks whose mute/solo state changed. Restarting all
      // voices on every mute would retrigger unaffected sustained notes.
      for (const id of previous) if (!this.audible.has(id)) this.stopTrack(id);
      const waking = project.tracks.filter(t => this.audible.has(t.id) && !previous.has(t.id));
      if (waking.length) {
        const at = this.engine.context.currentTime + 0.005;
        for (const [i, anchor] of this.anchors.entries()) {
          if (this.anchors[i + 1]?.time <= at) continue;
          const time = Math.max(at, anchor.time);
          const from = anchor.beat + (time - anchor.time) * this.bpm / 60;
          const to = this.anchors[i + 1] ? this.loop.endBeat : this.cursorBeat;
          if (from >= to) continue;
          this.schedulePartialsAt(from, time, waking);
          for (const track of waking) this.scheduleClips(track, from, to, { time, beat: from });
        }
      }
    }
  }

  dispose(): void {
    this.unsubStretch?.();
    this.unsubStretch = null;
    if (this.status === 'playing') this.halt();
    for (const chain of this.chains.values()) chain.dispose();
    this.chains.clear();
  }

  private setStatus(status: TransportStatus): void {
    this.status = status;
    this.listener.onStatusChange?.(status);
  }

  private halt(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.stopAllVoices();
    for(const chain of this.chains.values()){
      chain.clearSchedule();chain.rack.sync(0,this.engine.context.currentTime,this.bpm,true,false);
    }
    this.controls.clear();
    this.anchors = [];
  }

  private restartFrom(beat: number, time: number): void {
    this.stopAllVoices();
    this.anchors = [{ time, beat }];
    this.cursorBeat = beat;
    for(const chain of this.chains.values()){
      chain.clearSchedule();chain.rack.sync(beat,time,this.bpm,true);
    }
    this.schedulePartialsAt(beat, time);
    this.tick();
  }

  private reschedule(): void {
    const t = this.engine.context.currentTime + 0.01;
    this.restartFrom(this.beatAtTime(t), t);
  }

  private beatAtTime(t: number): number {
    if (this.anchors.length === 0) return this.positionBeat;
    for (let i = this.anchors.length - 1; i >= 0; i--) {
      const a = this.anchors[i];
      if (a.time <= t) return a.beat + ((t - a.time) * this.bpm) / 60;
    }
    return this.anchors[0].beat;
  }

  private timeOfBeat(beat: number, anchor: Anchor): number {
    return anchor.time + ((beat - anchor.beat) * 60) / this.bpm;
  }

  private loopStartFor(beat: number): number {
    return this.isLoopValid() && beat >= this.loop.endBeat ? this.loop.startBeat : beat;
  }

  private isLoopValid(): boolean {
    return this.loop.enabled && this.loop.endBeat - this.loop.startBeat >= 0.5;
  }

  private tick = (): void => {
    if (this.status !== 'playing' || this.anchors.length === 0) return;
    const ctx = this.engine.context;
    const now = ctx.currentTime;
    // Prune by the audio clock instead of running a timer per note.
    for (const [stop, voice] of this.midiStoppers) {
      if (voice.until <= now) this.midiStoppers.delete(stop);
    }
    const horizon = now + LOOKAHEAD_SEC;

    for (let guard = 0; guard < 16; guard++) {
      const last = this.anchors[this.anchors.length - 1];
      const horizonBeat = last.beat + ((horizon - last.time) * this.bpm) / 60;
      const loopOn = this.isLoopValid();
      const segEnd = loopOn && this.cursorBeat < this.loop.endBeat - EPS ? this.loop.endBeat : Infinity;
      const to = Math.min(horizonBeat, segEnd);
      const hitLoopEnd = segEnd !== Infinity && to >= segEnd - EPS;

      if (to > this.cursorBeat + EPS) {
        this.scheduleRange(this.cursorBeat, to, last);
        this.cursorBeat = to;
      }

      if (hitLoopEnd) {
        const wrapTime = this.timeOfBeat(this.loop.endBeat, last);
        for(const chain of this.chains.values())chain.rack.sync(this.loop.startBeat,wrapTime,this.bpm);
        this.anchors.push({ time: wrapTime, beat: this.loop.startBeat });
        this.cursorBeat = this.loop.startBeat;
        this.schedulePartialsAt(this.loop.startBeat, wrapTime);
        continue;
      }
      break;
    }

    while (this.anchors.length > 1 && this.anchors[1].time <= now - 0.4) this.anchors.shift();
    this.checkAutoStop(now);
  };

  private checkAutoStop(now: number): void {
    if (this.isLoopValid() || this.listener.keepPlaying?.()) return;
    const end = this.contentEnd();
    if (end <= 0) return;
    if (this.beatAtTime(now) > end + 0.25) {
      this.halt();
      this.positionBeat = 0;
      this.setStatus('stopped');
      this.listener.onEnded?.();
    }
  }

  private contentEnd(): number {
    let end = 0;
    for (const track of this.getProject().tracks) {
      for (const clip of track.clips) end = Math.max(end, clip.startBeat + clip.durationBeats);
    }
    return end;
  }

  private scheduleRange(from: number, to: number, anchor: Anchor): void {
    const project = this.getProject();
    for (const track of project.tracks) {
      const chain = this.chains.get(track.id);
      chain?.scheduleRange(track.automation,from,to,b=>this.timeOfBeat(b,anchor));
      if (this.audible.has(track.id)) this.scheduleClips(track, from, to, anchor);
    }

    const firstBeat = Math.ceil(from - EPS);
    for (let b = firstBeat; b < to - EPS; b++) {
      const time = this.timeOfBeat(b, anchor);
      if (this.metronomeEnabled) this.scheduleClick(b % this.beatsPerBar === 0, time);
      if (b % this.beatsPerBar === 0) this.hooks.onBar?.(b / this.beatsPerBar, time);
    }
    const ducks = new Map<string, number[]>();
    for (const track of project.tracks) {
      const amount=track.routing?.sidechainAmount??0;
      if(amount<.02)continue;
      const events=new Set<number>();
      for(const sourceId of sourceIds(track.routing)){
        const source=project.tracks.find(t=>t.id===sourceId&&t!==track&&!t.muted);
        if(!source)continue;
        let triggers=ducks.get(sourceId);
        if(!triggers){
          triggers=triggerBeats(source,this.bpm,from,to);
          ducks.set(sourceId,triggers);
        }
        for(const beat of triggers)events.add(beat);
      }
      for(const beat of [...events].sort((a,b)=>a-b))this.chains.get(track.id)?.scheduleSidechainDuck(this.timeOfBeat(beat,anchor),amount,this.bpm);
    }
    this.hooks.onScheduleWindow?.({
      fromBeat: from,
      toBeat: to,
      bpm: this.bpm,
      beatToTime: (beat) => this.timeOfBeat(beat, anchor),
      ctx: this.engine.context,
      destination: this.getTrackDestination('beat'),
    });
  }

  private scheduleClips(track: Track, from: number, to: number, anchor: Anchor): void {
    const chain = this.chains.get(track.id);
    for (const clip of track.clips) {
      if (clip.muted) continue;
      if (clip.midiData && chain) {
        const spb = 60 / this.bpm;
        const patch=clip.midiData.patch;
        const sample=patch.sampleAssetId?this.engine.getBuffer(patch.sampleAssetId):undefined;
        for(const {note,beat,duration,previous,stepSeconds,changes} of midiWindow(clip,this.bpm,from,to,anchor.beat,this.loop.enabled?this.loop.endBeat:Infinity)){
          let cachedBus = this.midiBuses.get(clip.id);
          if(!cachedBus||cachedBus.patchRef!==patch){
            cachedBus?.bus.cleanup();
            cachedBus={patchRef:patch,bus:createInstrumentFxBus(this.engine.context,chain.input,patch)};
            this.midiBuses.set(clip.id,cachedBus);
          }
          const noteTime=this.timeOfBeat(beat,anchor),noteDur=Math.max(.03,duration*spb);
          const voice=sampleVoice(patch,note,sample,id=>this.engine.getBuffer(id));
          const stopFn=scheduleMidiNoteAt(this.engine.context,cachedBus.bus.input,note,voice.patch,noteTime,noteDur,voice.sample,previous,clip.gain,this.bpm,stepSeconds,changes);
          const release = Math.max(.012, Math.min(patch.quad || patch.program ? 2 : .75, patch.releaseMs / 1000));
          this.midiStoppers.set(stopFn, { track: track.id,
            until: Math.max(noteTime, this.engine.context.currentTime) + noteDur + release + .05 });
        }
      } else if (clip.startBeat >= from - EPS && clip.startBeat < to - EPS) {
        this.startClip(track, clip, 0, this.timeOfBeat(clip.startBeat, anchor));
      }
    }
  }

  private schedulePartialsAt(beat: number, time: number, tracks = this.getProject().tracks): void {
    for (const track of tracks) {
      if (!this.audible.has(track.id)) continue;
      for (const clip of track.clips) {
        const end = clip.startBeat + clip.durationBeats;
        if (!clip.midiData && clip.startBeat < beat - EPS && end > beat + EPS) {
          this.startClip(track, clip, beat - clip.startBeat, time);
        }
      }
    }
  }

  private startClip(track: Track, clip: AudioClip, elapsedBeats: number, when: number): void {
    const stretched = getStretchedClipBuffer(clip);
    const buffer = stretched ?? this.engine.getBuffer(clip.assetId);
    const chain = this.chains.get(track.id);
    if (!buffer || !chain) return;
    const voice = startClipVoice({
      ctx: this.engine.context,
      destination: chain.input,
      buffer,
      clip,
      bpm: this.bpm,
      when,
      elapsedBeats,
      limitBeats: this.isLoopValid() ? this.loop.endBeat - clip.startBeat - elapsedBeats : undefined,
      preStretched: Boolean(stretched),
    });
    if (!voice) return;
    this.voices.set(voice, track.id);
    voice.source.onended = () => {
      this.voices.delete(voice);
      voice.gain.disconnect();
    };
  }

  private scheduleClick(accent: boolean, time: number): void {
    const ctx = this.engine.context;
    if (!this.metronomeGain) {
      this.metronomeGain = ctx.createGain();
      this.metronomeGain.gain.value = this.metronomeVolume;
      this.metronomeGain.connect(this.engine.masterInput);
    }
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = accent ? 1600 : 1000;
    const t = Math.max(time, ctx.currentTime);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(accent ? 0.5 : 0.32, t + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    osc.connect(env);
    env.connect(this.metronomeGain);
    osc.start(t);
    osc.stop(t + 0.06);
    this.clicks.add(osc);
    osc.onended = () => {
      this.clicks.delete(osc);
      env.disconnect();
    };
  }

  private stopTrack(id?: string): void {
    const ctx = this.engine.context;
    const now = ctx.currentTime;
    for (const [voice, track] of this.voices) {
      if (id !== undefined && id !== track) continue;
      this.voices.delete(voice);
      try {
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setTargetAtTime(0, now, 0.003);
        voice.source.stop(now + 0.02);
      } catch {
        /* голос уже закончился */
      }
    }
    for (const [stopMidi, voice] of this.midiStoppers) {
      if (id !== undefined && voice.track !== id) continue;
      stopMidi();
      this.midiStoppers.delete(stopMidi);
    }
  }

  private stopAllVoices(): void {
    this.stopTrack();
    for (const {bus} of this.midiBuses.values()) bus.cleanup();
    this.midiBuses.clear();
    for (const osc of this.clicks) {
      try {
        osc.stop(this.engine.context.currentTime);
      } catch {
        /* уже остановлен */
      }
    }
    this.clicks.clear();
  }

  private syncTrackChains(tracks: Track[]): void {
    const ctx = this.engine.context;
    const plan=latencyPlan(this.getProject().mixer,tracks,ctx.sampleRate);
    const anySolo = tracks.some((t) => t.solo);
    this.audible = new Set(tracks.filter(t => anySolo ? t.solo : !t.muted).map(t => t.id));
    const alive = new Set<string>();
    const clips=new Set(tracks.flatMap(t=>t.clips.map(c=>c.id)));
    for(const [id,v] of this.midiBuses) if(!clips.has(id)){v.bus.cleanup();this.midiBuses.delete(id);}
    for (const track of tracks) {
      alive.add(track.id);
      let chain = this.chains.get(track.id);
      if (!chain) {
        chain = new EffectChain(ctx, this.engine.masterInput, true);
        chain.connectSendBuses(this.engine.sendBuses);
        this.chains.set(track.id, chain);
      }
      chain.setBpm(this.bpm);
      chain.setAlignment(plan.forTrack(track));
      const insert=track.bypassProgramFX?undefined:track.programFX;
      if(track.dsp?.enabled===true||insert){
        const anchor=this.anchors.at(-1);
        chain.rack.sync(anchor?.beat??this.positionBeat,anchor?.time??ctx.currentTime,this.bpm,false,this.status==='playing');
      }
      chain.rack.program.set(insert,this.bpm);
      chain.rack.set(track.dsp?.enabled===true?track.dsp:undefined);
      const old=this.controls.get(track.id);
      if(!old||old.volume!==track.volume||old.pan!==track.pan||old.routing!==track.routing||old.automation!==track.automation){
        chain.clearSchedule(false);
        chain.setVolume(track.volume,!old);
        chain.setPan(track.pan,!old);
        chain.setRouting(track.routing,!old);
        this.controls.set(track.id,track);
        // Replace only the pending automation, without retriggering active voices.
        if(this.status==='playing')this.anchors.forEach((anchor,i)=>{
          const now=ctx.currentTime;
          if(this.anchors[i+1]?.time<=now)return;
          const from=anchor.time>now?anchor.beat:this.beatAtTime(now);
          const to=this.anchors[i+1]?this.loop.endBeat:this.cursorBeat;
          if(to>from)chain.scheduleRange(track.automation,from,to,b=>this.timeOfBeat(b,anchor));
        });
      }
      chain.setAudible(this.audible.has(track.id));
      chain.setChannelProcessing(track.eq, track.compressor);

      chain.setEffects(track.effects);
    }
    for (const [id, chain] of this.chains) {
      if (!alive.has(id)) {
        chain.dispose();
        this.chains.delete(id);
        this.controls.delete(id);

        this.lastClipRefs.delete(id);
      }
    }
  }
}
