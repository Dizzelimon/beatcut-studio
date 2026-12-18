import test from 'node:test';
import assert from 'node:assert/strict';
import { grains, extractCycle, slices } from '../src/audio/SampleLab';

class MemoryAudio {
  data: Float32Array[];
  length: number;
  sampleRate: number;
  numberOfChannels: number;
  constructor(o: AudioBufferOptions) {
    this.length = o.length;
    this.numberOfChannels = o.numberOfChannels ?? 1;
    this.sampleRate = o.sampleRate;
    this.data = Array.from({ length: this.numberOfChannels }, () => new Float32Array(this.length));
  }
  getChannelData(i: number) {
    return this.data[i];
  }
  get duration() {
    return this.length / this.sampleRate;
  }
}
test('Seeded stereo grains and equal slices do not change the source', () => {
  const source = new MemoryAudio({ numberOfChannels: 2, length: 11027, sampleRate: 11025 });
  source.data[0].set(
    Float32Array.from(
      { length: source.length },
      (_, i) => 0.45 * Math.sin((440 * 2 * Math.PI * i) / source.sampleRate),
    ),
  );
  source.data[1].set(source.data[0]);
  const data = source as unknown as AudioBuffer;
  const before = source.data[0].slice();
  const old = globalThis.AudioBuffer;
  globalThis.AudioBuffer = MemoryAudio as unknown as typeof AudioBuffer;
  try {
    const out = grains(data, { action: 'grains', seconds: 2, seed: 4 });
    assert.equal(out.length, 22050);
    assert(out.getChannelData(0).every((v) => Math.abs(v) < 0.5));
    assert(out.getChannelData(0).some((v) => Math.abs(v) > 0.04));
    assert.deepEqual(out.getChannelData(0), out.getChannelData(1));
    assert.deepEqual(
      out.getChannelData(0),
      grains(data, { action: 'grains', seconds: 2, seed: 4 }).getChannelData(0),
    );
    assert.notDeepEqual(
      out.getChannelData(0),
      grains(data, { action: 'grains', seconds: 2, seed: 6 }).getChannelData(0),
    );
    assert.equal(
      slices(data, 8, true).reduce((n, b) => n + b.length, 0),
      source.length,
    );
    const table = extractCycle(data, 0.1, 69);
    assert.equal(table.length, 128);
    assert(Math.abs(table.reduce((s, x) => s + x, 0)) < 0.01);
    assert.deepEqual(source.data[0], before);
  } finally {
    globalThis.AudioBuffer = old;
  }
});
