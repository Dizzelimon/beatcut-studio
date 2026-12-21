import type { InstrumentNote } from '@shared/types/instrument';

function readVarLen(data: Uint8Array, pos: { i: number }): number {
  let value = 0;
  for (let n = 0; n < 4 && pos.i < data.length; n++) {
    const b = data[pos.i++];
    value = (value << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) break;
  }
  return value;
}

function writeVarLen(value: number): number[] {
  let v = Math.max(0, Math.floor(value));
  const bytes = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return bytes;
}

function readUint16(data: Uint8Array, offset: number): number {
  return (data[offset] << 8) | data[offset + 1];
}

function readUint32(data: Uint8Array, offset: number): number {
  return ((data[offset] << 24) >>> 0) + (data[offset + 1] << 16) + (data[offset + 2] << 8) + data[offset + 3];
}

export interface ParsedMidiResult {
  notes: InstrumentNote[];
  bars: number;
  bpm?: number;
}

/**
 * Разбирает стандартный .mid (SMF Format 0/1) в ноты Piano Roll BeatCut (16 шагов на такт).
 */
export function parseMidiFile(bytes: Uint8Array): ParsedMidiResult {
  if (bytes.length < 14 || bytes[0] !== 0x4d || bytes[1] !== 0x54 || bytes[2] !== 0x68 || bytes[3] !== 0x64) {
    throw new Error('Файл не является корректным MIDI (.mid).');
  }
  const headerLen = readUint32(bytes, 4);
  const trackCount = readUint16(bytes, 10);
  const division = readUint16(bytes, 12);
  if (headerLen < 6 || 8 + headerLen > bytes.length || readUint16(bytes, 8) > 1 || !division || division & 0x8000) {
    throw new Error('Поддерживается MIDI 0/1 с долями PPQ.');
  }
  const ppq = division;

  let offset = 8 + headerLen;
  const collected: InstrumentNote[] = [];
  let detectedBpm: number | undefined;

  for (let t = 0; t < trackCount && offset + 8 <= bytes.length; t++) {
    const isTrack = bytes[offset] === 0x4d && bytes[offset + 1] === 0x54 && bytes[offset + 2] === 0x72 && bytes[offset + 3] === 0x6b;
    const trackLen = readUint32(bytes, offset + 4);
    offset += 8;
    const end = offset + trackLen;
    if (end > bytes.length) throw new Error('Обрыв MIDI-дорожки.');
    if (!isTrack) {
      offset = end;
      continue;
    }

    const pos = { i: offset };
    let tick = 0;
    let runningStatus = 0;
    const active = new Map<number, { startTick: number; velocity: number }>();

    while (pos.i < end) {
      tick += readVarLen(bytes, pos);
      if (pos.i >= end) break;
      let status = bytes[pos.i];
      if (status < 0x80) {
        status = runningStatus;
      } else {
        pos.i++;
        if (status < 0xf0) runningStatus = status;
      }

      if (status === 0xff) {
        const metaType = bytes[pos.i++];
        const len = readVarLen(bytes, pos);
        if (metaType === 0x51 && len === 3 && pos.i + 3 <= end && !detectedBpm) {
          const usPerBeat = (bytes[pos.i] << 16) | (bytes[pos.i + 1] << 8) | bytes[pos.i + 2];
          if (usPerBeat > 0) detectedBpm = Math.round(60_000_000 / usPerBeat);
        }
        pos.i += len;
        continue;
      }
      if (status === 0xf0 || status === 0xf7) {
        const len = readVarLen(bytes, pos);
        pos.i += len;
        continue;
      }

      const cmd = status & 0xf0;
      if (cmd === 0xc0 || cmd === 0xd0) {
        pos.i += 1;
        continue;
      }
      const d1 = bytes[pos.i++] ?? 0;
      const d2 = bytes[pos.i++] ?? 0;

      const pitchKey = (status & 15) * 128 + d1;
      if (cmd === 0x90 && d2 > 0) {
        active.set(pitchKey, { startTick: tick, velocity: Math.min(1, d2 / 127) });
      } else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) {
        const open = active.get(pitchKey);
        if (open) {
          active.delete(pitchKey);
          const startStep = Math.round((open.startTick / ppq) * 4);
          const lengthSteps = Math.max(1, Math.round(((tick - open.startTick) / ppq) * 4));
          if (startStep + lengthSteps > 4096 || collected.length >= 8192) {
            throw new Error('Выбери MIDI до 256 тактов и 8192 нот.');
          }
          if (startStep >= 0) {
            collected.push({
              midi: Math.min(127, d1),
              startStep,
              lengthSteps,
              velocity: open.velocity,
            });
          }
        }
      }
    }
    offset = end;
  }

  const maxStep = collected.reduce((m, n) => Math.max(m, n.startStep + n.lengthSteps), 16);
  const bars = Math.max(1, Math.ceil(maxStep / 16));
  const trimmed = collected
    .filter((n) => n.startStep < bars * 16)
    .sort((a, b) => a.startStep - b.startStep || a.midi - b.midi);

  return { notes: trimmed, bars, bpm: detectedBpm };
}

/**
 * Экспортирует ноты Piano Roll в стандартный бинарный файл .mid (SMF Format 0).
 */
export function exportMidiFile(notes: InstrumentNote[], bpm = 120, trackName = 'BeatCut Melody'): Uint8Array {
  const ppq = 480;
  const ticksPerStep = ppq / 4;
  interface RawEvt { tick: number; order: number; bytes: number[] }
  const events: RawEvt[] = [];

  const nameBytes = Array.from(new TextEncoder().encode(trackName.slice(0, 64)));
  events.push({ tick: 0, order: 0, bytes: [0xff, 0x03, ...writeVarLen(nameBytes.length), ...nameBytes] });

  const usPerBeat = Math.max(100_000, Math.round(60_000_000 / Math.max(40, Math.min(240, bpm))));
  events.push({
    tick: 0,
    order: 1,
    bytes: [0xff, 0x51, 0x03, (usPerBeat >> 16) & 0xff, (usPerBeat >> 8) & 0xff, usPerBeat & 0xff],
  });

  for (const n of notes) {
    const startTick = Math.max(0, Math.round(n.startStep * ticksPerStep));
    const endTick = Math.max(startTick + 30, Math.round((n.startStep + n.lengthSteps) * ticksPerStep));
    const midi = Math.max(0, Math.min(127, Math.round(n.midi)));
    const vel = Math.max(1, Math.min(127, Math.round((n.velocity ?? 0.85) * 127)));
    events.push({ tick: startTick, order: 3, bytes: [0x90, midi, vel] });
    events.push({ tick: endTick, order: 2, bytes: [0x80, midi, 0] });
  }

  events.sort((a, b) => a.tick - b.tick || a.order - b.order);

  const trackData: number[] = [];
  let lastTick = 0;
  for (const ev of events) {
    const delta = Math.max(0, ev.tick - lastTick);
    lastTick = ev.tick;
    trackData.push(...writeVarLen(delta), ...ev.bytes);
  }
  trackData.push(0x00, 0xff, 0x2f, 0x00);

  const len = trackData.length;
  const header = [
    0x4d, 0x54, 0x68, 0x64,
    0x00, 0x00, 0x00, 0x06,
    0x00, 0x00, // Format 0
    0x00, 0x01, // 1 track
    (ppq >> 8) & 0xff, ppq & 0xff,
    0x4d, 0x54, 0x72, 0x6b,
    (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff,
  ];
  return new Uint8Array([...header, ...trackData]);
}
