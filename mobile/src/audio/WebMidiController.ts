export interface MidiDeviceInfo {
  id: string;
  name: string;
  manufacturer: string;
}

export interface MidiNoteEvent {
  type: 'noteon' | 'noteoff';
  midi: number;
  velocity: number; // 0..1
  deviceName: string;
}

type MidiListener = (event: MidiNoteEvent) => void;
type DevicesListener = (devices: MidiDeviceInfo[]) => void;

interface WebMidiInputLike {
  id: string;
  name?: string | null;
  manufacturer?: string | null;
  onmidimessage: ((event: { data: Uint8Array | null }) => void) | null;
}

interface WebMidiAccessLike {
  inputs: Map<string, WebMidiInputLike>;
  onstatechange: (() => void) | null;
}

class WebMidiController {
  private access: WebMidiAccessLike | null = null;
  private readonly listeners = new Set<MidiListener>();
  private readonly deviceListeners = new Set<DevicesListener>();
  private devices: MidiDeviceInfo[] = [];
  private initPromise: Promise<boolean> | null = null;

  get isSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof (navigator as unknown as { requestMIDIAccess?: unknown }).requestMIDIAccess === 'function';
  }

  getDevices(): MidiDeviceInfo[] {
    return this.devices;
  }

  async connect(): Promise<boolean> {
    if (!this.isSupported) return false;
    if (this.access) return true;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        const nav = navigator as unknown as { requestMIDIAccess: () => Promise<WebMidiAccessLike> };
        const access = await nav.requestMIDIAccess();
        this.access = access;
        this.bindInputs();
        access.onstatechange = () => this.bindInputs();
        return true;
      } catch {
        return false;
      } finally {
        this.initPromise = null;
      }
    })();
    return this.initPromise;
  }

  private bindInputs(): void {
    if (!this.access) return;
    const list: MidiDeviceInfo[] = [];
    for (const input of this.access.inputs.values()) {
      const name = input.name || 'MIDI Device';
      list.push({ id: input.id, name, manufacturer: input.manufacturer || '' });
      input.onmidimessage = (e) => {
        const data = e.data;
        if (!data || data.length < 2) return;
        const status = data[0] & 0xf0;
        const midi = data[1];
        const vel = (data[2] ?? 0) / 127;
        if (status === 0x90 && vel > 0) {
          this.emit({ type: 'noteon', midi, velocity: Math.max(0.1, vel), deviceName: name });
        } else if (status === 0x80 || (status === 0x90 && vel === 0)) {
          this.emit({ type: 'noteoff', midi, velocity: 0, deviceName: name });
        }
      };
    }
    this.devices = list;
    for (const cb of this.deviceListeners) cb(list);
  }

  private emit(ev: MidiNoteEvent): void {
    for (const cb of this.listeners) cb(ev);
  }

  subscribe(listener: MidiListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onDevicesChange(listener: DevicesListener): () => void {
    this.deviceListeners.add(listener);
    listener(this.devices);
    return () => this.deviceListeners.delete(listener);
  }
}

export const webMidiController = new WebMidiController();
