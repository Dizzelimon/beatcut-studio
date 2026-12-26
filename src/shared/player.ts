export type Driver = 'WASAPI' | 'ASIO';
export const blockSizes = [64, 128, 256, 512, 1024, 2048] as const;
export const maxPacket = 262144;
export const maxPCMBytes = 384 * 1024 * 1024;
export type DeviceOptions = { driver: Driver; device: string; buffer: number };
export type Opened = {
  block: number;
  rate: number;
  name: string;
  params: { name: string; value: number }[];
};
export type Reading = {
  position: number;
  ended: boolean;
  peak: number;
  reduction: number;
  load: number;
  late: number;
  xruns: number;
};
export type Control =
  | { op: 'status' }
  | { op: 'seek'; frame: number }
  | { op: 'pause'; paused: boolean }
  | { op: 'gain' | 'wet'; value: number }
  | { op: 'param'; index: number; value: number };
export type Start = { frame: number; gain: number; a: number; b: number };
export interface NativePlayer {
  devices(driver: Driver): Promise<string[]>;
  chooseEffect(): Promise<string | null>;
  open(id: string, options: DeviceOptions, monitor: boolean): Promise<Opened>;
  append(id: string, index: number, length: number, samples: Float32Array): Promise<void>;
  start(id: string, playback: Start): Promise<void>;
  control(id: string, change: Control): Promise<Reading>;
  close(id: string): Promise<void>;
}

export function validDevice(d: DeviceOptions) {
  return d && (d.driver === 'ASIO' || d.driver === 'WASAPI') && typeof d.device === 'string'
    && d.device.length <= 512 && blockSizes.some(b => b === d.buffer);
}
export function frameNumber(n: number) {
  if (!Number.isSafeInteger(n) || n < 0 || n > maxPCMBytes / 8) throw Error('Invalid frame');
  return n;
}
export function level(n: number) {
  if (!Number.isFinite(n) || n < 0 || n > 1.5) throw Error('Invalid level');
  return n;
}
export function playerCommand(change: Control): Control {
  switch (change.op) {
    case 'status': return { op:'status' };
    case 'seek': return { op:'seek', frame: frameNumber(change.frame) };
    case 'pause': return { op:'pause', paused: change.paused === true };
    case 'wet': case 'gain': return { op:change.op, value:level(change.value) };
    case 'param':
      if (!Number.isInteger(change.index) || change.index < 0 || change.index >= 128)
        throw Error('Invalid parameter');
      return { op:'param', index:change.index, value:level(change.value) };
    default: throw Error('Invalid command');
  }
}
