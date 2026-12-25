import test from 'node:test';
import assert from 'node:assert/strict';
import { masterChannels, monitorGains, profiles, type Profile } from '../src/audio/dsp/Mastering';
import { measureLevels, measureBufferLufs, energyToLufs, makePreFilter, makeRlbFilter } from '../src/audio/dsp/LufsMeter';
import { peak4x } from '../src/audio/dsp/TruePeak';

const tone = (rate: number, hz: number, scale = 0.1) =>
  Float32Array.from({ length: rate }, (_, i) => scale * Math.sin(2 * Math.PI * hz * i / rate));
const pcm = (data: Float32Array[], rate: number) => ({
  sampleRate: rate, numberOfChannels: data.length, length: data[0].length, getChannelData: (i: number) => data[i],
});

test('All profiles hit their measured target with enough headroom at both export rates', () => {
  for (const rate of [44100, 48000]) {
    const source = tone(rate, 960);
    for (const id of Object.keys(profiles) as Profile[]) {
      const channels = [source.slice(), source.slice()];
      const result = masterChannels(channels, rate, id);
      const measured = measureBufferLufs(pcm(channels, rate));
      assert.ok(Math.abs(measured.integratedLufs - profiles[id].target) < 0.1);
      assert.equal(result.after.integratedLufs, measured.integratedLufs);
      assert.equal(result.after.truePeakDb, measured.truePeakDb);
      assert.equal(channels[0].length, rate);
      assert.deepEqual(channels[0], channels[1]);
      assert.ok(measured.truePeakDb <= -1);
      assert.equal(result.before.peaks.length, result.after.peaks.length);
    }
  }
});

test('Adaptive shelves tame excess low end or treble even if channels cancel in mono', () => {
  const bass = tone(44100, 56);
  const low = masterChannels([bass, bass.map(x => -x)], 44100, 'balanced');
  const high = masterChannels([tone(44100, 12000)], 44100, 'balanced');
  assert.ok(low.bassDb < -1 && low.airDb > 0);
  assert.ok(high.airDb < -1 && high.bassDb > 0);
  assert.ok(Math.abs(high.airDb) <= 1.5 && Math.abs(low.bassDb) <= 1.8);
});

test('Linked processing preserves stereo ratios and limits the measured waveform despite extreme peaks', () => {
  const x = tone(48000, 128, 0.05);
  x.fill(0.94, 12000, 12600);
  x[47000] = 2.4;
  const y = x.map(s => -s * 0.5);
  const r = masterChannels([x, y], 48000, 'dense');
  assert.ok(r.reductionDb > 0 && r.reductionDb <= 4.001);
  assert.ok(x.every((s, i) => Math.abs(s * -0.5 - y[i]) < 1e-6));
  assert.ok(peak4x(x) <= 10 ** (-1 / 20) && peak4x(y) <= 10 ** (-1 / 20));
  assert.ok(r.after.integratedLufs < profiles.dense.target - 1);
  assert.ok(r.before.truePeakDb > 0);
});

test('Level matching attenuates only the monitors, and profile changes reuse analysis of the original', () => {
  const dry = tone(44100, 512);
  const r = masterChannels([dry.slice()], 44100, 'dynamic');
  const fresh = [dry.slice()], cached = [dry.slice()];
  const expected = masterChannels(fresh, 44100, 'dense');
  const updated = masterChannels(cached, 44100, 'dense', r.before);
  assert.deepEqual(updated, expected);
  assert.deepEqual(cached, fresh);
  const [a, b] = monitorGains(r, true);
  assert.ok(a <= 1 && b <= 1);
  const aLufs = r.before.integratedLufs + 20 * Math.log10(a);
  const bLufs = r.after.integratedLufs + 20 * Math.log10(b);
  assert.ok(Math.abs(aLufs - bLufs) < 0.001);
  assert.deepEqual(monitorGains(r, false), [1, 1]);
});

test('Invalid samples and silence cannot produce gain spikes, and near-silence is left alone', () => {
  const x = new Float32Array(48000);
  x[2] = NaN;
  x[4] = Infinity;
  const report = masterChannels([x], 48000, 'dense');
  assert.ok(x.every(s => s === 0));
  assert.equal(report.before.integratedLufs, -70);
  assert.equal(report.after.integratedLufs, -70);
  const quiet = tone(44100, 640, 0.00005);
  const copy = quiet.slice();
  assert.equal(masterChannels([quiet], 44100, 'dense').gainDb, 0);
  assert.deepEqual(quiet, copy);
  assert.throws(() => masterChannels([], 48000, 'dense'));
  assert.throws(() => masterChannels([x, quiet], 48000, 'dense'));
});

test('Sliding loudness window agrees with overlapping K-weighted blocks and relative gating', () => {
  for (const rate of [44100, 48000]) {
    const x = Float32Array.from({length: rate * 4}, (_, i) =>
      i < rate ? 0 : (i < 2 * rate ? 0.001 : 0.23) * Math.sin(i * 0.13));
    const pre = makePreFilter(rate), rlb = makeRlbFilter(rate);
    const filtered = x.map(s => rlb.process(pre.process(s)));
    const block = 0.4 * rate;
    const energies: number[] = [];
    for (let i = 0; i + block <= x.length; i += rate / 10) {
      const sum = filtered.subarray(i, i + block).reduce((a, v) => a + v * v, 0);
      if (energyToLufs(2 * sum / block) > -70) energies.push(2 * sum / block);
    }
    const lufs = (values: number[]) => energyToLufs(values.reduce((a, b) => a + b) / values.length);
    const threshold = lufs(energies) - 10;
    const reference = lufs(energies.filter(e => energyToLufs(e) >= threshold));
    assert.ok(Math.abs(reference - measureLevels(pcm([x], rate)).integratedLufs) < 1e-7);
  }
});
