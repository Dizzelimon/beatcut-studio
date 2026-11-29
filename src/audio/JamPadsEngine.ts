import { clamp, createId } from '@shared/defaults';
import type { JamPadSlot, Project } from '@shared/types/project';
import { AudioEngine } from './AudioEngine';

export type PadRuntimeState = 'idle' | 'queued_on' | 'playing' | 'queued_off';

export interface RecordedJamEvent {
  padId: string;
  assetId: string;
  label: string;
  startBeat: number;
  durationBeats: number;
  playbackRate: number;
  gain: number;
}

export function createDefaultJamPads(): JamPadSlot[] {
  return [
    { id: createId('pad'), label: 'Бит 1', assetId: null, color: '#FF7A3D', loopBars: 1, group: 'Бит', volume: 0.9 },
    { id: createId('pad'), label: 'Бит 2', assetId: null, color: '#FF9248', loopBars: 1, group: 'Бит', volume: 0.9 },
    { id: createId('pad'), label: 'Бас 1', assetId: null, color: '#3DDC97', loopBars: 1, group: 'Бас', volume: 0.9 },
    { id: createId('pad'), label: 'Бас 2', assetId: null, color: '#2AC784', loopBars: 2, group: 'Бас', volume: 0.9 },
    { id: createId('pad'), label: 'Мелодия 1', assetId: null, color: '#3D9BFF', loopBars: 2, group: 'Мелодия', volume: 0.9 },
    { id: createId('pad'), label: 'Мелодия 2', assetId: null, color: '#7C5CFF', loopBars: 2, group: 'Мелодия', volume: 0.9 },
    { id: createId('pad'), label: 'Звуковой акцент', assetId: null, color: '#FFC93D', loopBars: 1, group: null, volume: 0.9 },
    { id: createId('pad'), label: 'Голос / Фишка', assetId: null, color: '#FF4FA3', loopBars: 1, group: null, volume: 0.9 },
  ];
}

export class JamPadsEngine {
  private readonly states = new Map<string, PadRuntimeState>();
  private readonly activeSources = new Map<string, { src: AudioBufferSourceNode; gain: GainNode }>();
  private readonly nextTriggerBar = new Map<string, number>();
  private lastBar = -1;

  private recording = false;
  private recorded: RecordedJamEvent[] = [];

  constructor(
    private readonly getPads: () => JamPadSlot[],
    private readonly getTempo: () => Pick<Project, 'bpm' | 'timeSignature'>,
    private readonly onStateChange: (snapshot: Record<string, PadRuntimeState>, recordedCount: number) => void,
    private readonly fitLoop: (pad: JamPadSlot) => boolean = () => false,
    private readonly getDestination: () => AudioNode = () => AudioEngine.instance.masterInput,
  ) {}

  get isRecording(): boolean {
    return this.recording;
  }

  getSnapshot(): Record<string, PadRuntimeState> {
    const out: Record<string, PadRuntimeState> = {};
    for (const pad of this.getPads()) {
      out[pad.id] = this.states.get(pad.id) ?? 'idle';
    }
    return out;
  }

  private emit(): void {
    this.onStateChange(this.getSnapshot(), this.recorded.length);
  }

  togglePad(padId: string): PadRuntimeState {
    const pads = this.getPads();
    const target = pads.find((p) => p.id === padId);
    if (!target || !target.assetId) return 'idle';

    const cur = this.states.get(padId) ?? 'idle';

    if (cur === 'idle') {
      if (target.group) {
        for (const other of pads) {
          if (other.id === padId || other.group !== target.group) continue;
          const st = this.states.get(other.id) ?? 'idle';
          if (st === 'queued_on') this.states.set(other.id, 'idle');
          else if (st === 'playing') this.states.set(other.id, 'queued_off');
        }
      }
      this.states.set(padId, 'queued_on');
    } else if (cur === 'queued_on') {
      this.states.set(padId, 'idle');
    } else if (cur === 'playing') {
      this.states.set(padId, 'queued_off');
    } else if (cur === 'queued_off') {
      this.states.set(padId, 'playing');
    }

    this.emit();
    return this.states.get(padId) ?? 'idle';
  }

  onBar(barIndex: number, time: number): void {
    const pads = this.getPads();
    const { bpm, timeSignature } = this.getTempo();
    const beatsPerBar = timeSignature[0] || 4;
    const barDurationSec = (beatsPerBar * 60) / bpm;
    if (barIndex < this.lastBar) this.nextTriggerBar.clear();
    this.lastBar = barIndex;
    let changed = false;

    for (const pad of pads) {
      const state = this.states.get(pad.id) ?? 'idle';

      if (state === 'queued_off') {
        this.stopPadSource(pad.id, time);
        this.states.set(pad.id, 'idle');
        this.nextTriggerBar.delete(pad.id);
        changed = true;
        continue;
      }

      if (state === 'queued_on') {
        this.states.set(pad.id, 'playing');
        this.nextTriggerBar.set(pad.id, barIndex);
        changed = true;
      }

      if (this.states.get(pad.id) === 'playing') {
        const triggerBar = this.nextTriggerBar.get(pad.id) ?? barIndex;
        if (barIndex >= triggerBar) {
          const bars = Math.max(1, pad.loopBars || 1);
          this.firePad(pad, time, bars * barDurationSec, barIndex * beatsPerBar, bars * beatsPerBar);
          this.nextTriggerBar.set(pad.id, barIndex + bars);
        }
      }
    }

    if (changed) this.emit();
  }

  private firePad(pad: JamPadSlot, when: number, maxDurSec: number, startBeat: number, durationBeats: number): void {
    if (!pad.assetId) return;
    const buffer = AudioEngine.instance.getBuffer(pad.assetId);
    if (!buffer) return;

    this.stopPadSource(pad.id, when);

    const ctx = AudioEngine.instance.context;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const playbackRate = this.fitLoop(pad) ? clamp(buffer.duration / maxDurSec, 0.25, 4) : 1;
    src.playbackRate.value = playbackRate;

    const padLevel = clamp(pad.volume ?? 0.9, 0, 1.5);
    const gain = ctx.createGain();
    const t = Math.max(when, ctx.currentTime);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(padLevel, t + 0.005);

    src.connect(gain);
    gain.connect(this.getDestination());
    src.start(t);

    const stopTime = t + Math.min(buffer.duration / playbackRate, maxDurSec);
    gain.gain.setValueAtTime(padLevel, Math.max(t + 0.006, stopTime - 0.01));
    gain.gain.linearRampToValueAtTime(0.0001, stopTime);
    src.stop(stopTime + 0.01);

    this.activeSources.set(pad.id, { src, gain });
    src.onended = () => {
      const current = this.activeSources.get(pad.id);
      if (current?.src === src) this.activeSources.delete(pad.id);
      gain.disconnect();
    };

    if (this.recording) {
      this.recorded.push({
        padId: pad.id,
        assetId: pad.assetId,
        label: pad.label,
        startBeat,
        durationBeats,
        playbackRate,
        gain: padLevel,
      });
      this.emit();
    }
  }

  private stopPadSource(padId: string, atTime: number): void {
    const active = this.activeSources.get(padId);
    if (!active) return;
    const ctx = AudioEngine.instance.context;
    const t = Math.max(atTime, ctx.currentTime);
    try {
      active.gain.gain.cancelScheduledValues(t);
      active.gain.gain.setTargetAtTime(0, t, 0.008);
      active.src.stop(t + 0.03);
    } catch {
      /* уже остановлен */
    }
    this.activeSources.delete(padId);
  }

  stopAll(): void {
    const now = AudioEngine.instance.context.currentTime;
    for (const padId of Array.from(this.activeSources.keys())) {
      this.stopPadSource(padId, now);
    }
    this.states.clear();
    this.lastBar = -1;
    this.nextTriggerBar.clear();
    this.emit();
  }

  startRecording(): void {
    this.recorded = [];
    this.recording = true;
    this.emit();
  }

  stopRecordingAndCollect(): RecordedJamEvent[] {
    this.recording = false;
    const result = [...this.recorded];
    this.recorded = [];
    this.emit();
    return result;
  }
}
