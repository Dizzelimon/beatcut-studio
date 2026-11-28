import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSyllablePlanFromChannels,
  detectPitchYin,
  detectSyllablesFromMono,
  pitchShiftChannel,
  renderSyllablePlanToChannels,
} from '../src/audio/dsp/EnjoykinPitchEngine';
import { EQ_PRESETS, TrackChannelStrip } from '../src/audio/dsp/ParametricEq';
import {
  createDefaultBeatPattern,
  isBeatPattern,
  stepSwingOffsetBeats,
} from '../src/audio/BeatMakerEngine';
import { effectiveClipPlaybackRate } from '../src/audio/ClipVoice';
import { createClipDefaults, DEFAULT_TRACK_EQ } from '../src/shared/defaults';

function makeSine(freqHz: number, durationSec: number, sampleRate = 44100, amp = 0.7): Float32Array {
  const len = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * amp;
  }
  return out;
}

test('detectPitchYin identifies 440 Hz and 220 Hz sine waves and returns null on silence', () => {
  const sr = 44100;
  const a4 = makeSine(440, 0.08, sr);
  const resA4 = detectPitchYin(a4.subarray(0, 2048), sr);
  assert.ok(resA4.hz !== null, 'Expected non-null pitch for 440 Hz');
  assert.ok(resA4.confidence > 0.7, `Expected high confidence, got ${resA4.confidence}`);
  assert.ok(Math.abs(resA4.hz! - 440) < 4, `Expected ~440 Hz, got ${resA4.hz}`);

  const a3 = makeSine(220, 0.08, sr);
  const resA3 = detectPitchYin(a3.subarray(0, 2048), sr);
  assert.ok(resA3.hz !== null, 'Expected non-null pitch for 220 Hz');
  assert.ok(Math.abs(resA3.hz! - 220) < 3, `Expected ~220 Hz, got ${resA3.hz}`);

  const silence = new Float32Array(2048);
  assert.equal(detectPitchYin(silence, sr).hz, null);
});

test('pitchShiftChannel preserves length and shifts pitch upward by +7 semitones', () => {
  const sr = 44100;
  const input = makeSine(440, 0.25, sr);
  const shifted = pitchShiftChannel(input, sr, 7, 1);
  assert.equal(shifted.length, input.length);

  let energy = 0;
  for (let i = 0; i < shifted.length; i++) energy += shifted[i] * shifted[i];
  assert.ok(Math.sqrt(energy / shifted.length) > 0.15, 'Shifted audio should have strong signal');

  const mid = Math.floor(shifted.length / 2);
  const res = detectPitchYin(shifted.subarray(mid - 1024, mid + 1024), sr);
  const expectedHz = 440 * Math.pow(2, 7 / 12); // ~659.25 Hz
  assert.ok(res.hz !== null && Math.abs(res.hz! - expectedHz) < 35, `Expected ~${expectedHz.toFixed(1)} Hz, got ${res.hz}`);
});

test('Enjoykin syllable segmentation and YTPMV rhythmic quantization render playable audio', () => {
  const sr = 44100;
  const mono = new Float32Array(Math.floor(sr * 0.9));
  const tone1 = makeSine(220, 0.16, sr, 0.6);
  const tone2 = makeSine(261.63, 0.16, sr, 0.6);
  mono.set(tone1, Math.floor(sr * 0.1));
  mono.set(tone2, Math.floor(sr * 0.5));

  const segments = detectSyllablesFromMono(mono, sr);
  assert.ok(segments.length >= 2, `Expected at least 2 syllables, found ${segments.length}`);

  const plan = buildSyllablePlanFromChannels([mono], mono.length, sr, {
    root: 'C',
    mode: 'minor',
    label: 'Минор C',
  });
  assert.equal(plan.length, segments.length);
  for (const item of plan) {
    assert.ok(Number.isFinite(item.targetMidi));
  }

  const rendered = renderSyllablePlanToChannels([mono], mono.length, sr, plan, 1.0, 120, 0.5);
  assert.equal(rendered.length, 1);
  assert.ok(rendered[0].length >= mono.length);
  let peak = 0;
  for (let i = 0; i < rendered[0].length; i++) peak = Math.max(peak, Math.abs(rendered[0][i]));
  assert.ok(peak > 0.1, 'Rhythmic quantized render should produce non-zero audio');
});

test('TrackChannelStrip.evaluateCurve responds to bypass and EQ filters', () => {
  const freqs = new Float32Array([40, 110, 300, 1200, 4000, 12000]);
  const bypassed = TrackChannelStrip.evaluateCurve({ ...DEFAULT_TRACK_EQ, enabled: false, lowDb: 6 }, freqs);
  for (const db of bypassed) assert.equal(db, 0);

  const shaped = TrackChannelStrip.evaluateCurve(
    { enabled: true, highPassHz: 150, lowDb: 0, lowMidDb: 0, midDb: 4, highMidDb: 0, highDb: -6 },
    freqs,
  );
  assert.ok(shaped[0] < -6, `Expected 40 Hz HPF attenuation < -6 dB, got ${shaped[0]}`);
  assert.ok(shaped[3] > 2.5, `Expected 1200 Hz mid boost > 2.5 dB, got ${shaped[3]}`);
  assert.ok(shaped[5] < -3, `Expected 12000 Hz high cut < -3 dB, got ${shaped[5]}`);
  assert.ok(EQ_PRESETS.length >= 4);
});

test('BeatMaker pattern guard and swing offsets behave consistently', () => {
  const def = createDefaultBeatPattern();
  assert.equal(isBeatPattern(def), true);
  assert.equal(isBeatPattern(null), false);
  assert.equal(isBeatPattern({ id: 'x' }), false);

  assert.equal(stepSwingOffsetBeats(0, 0.25, 0.4), 0);
  assert.equal(stepSwingOffsetBeats(2, 0.25, 0.4), 0);
  const odd = stepSwingOffsetBeats(1, 0.25, 0.4);
  assert.ok(Math.abs(odd - 0.05) < 1e-6, `Expected 0.05 beat swing delay, got ${odd}`);
  assert.ok(stepSwingOffsetBeats(3, 0.25, 2) <= 0.6 * 0.25 * 0.5 + 1e-9);
});

test('effectiveClipPlaybackRate respects preservePitch and preStretched flags', () => {
  const base = createClipDefaults('ast_1', 'Test', 0, 4);
  assert.equal(effectiveClipPlaybackRate({ ...base, playbackRate: 1.5, pitchSemitones: 7, preservePitch: true }, false), 1.5);
  assert.equal(effectiveClipPlaybackRate({ ...base, playbackRate: 1.5, pitchSemitones: 0, preservePitch: false }, false), 1.5);
  assert.equal(effectiveClipPlaybackRate({ ...base, playbackRate: 1, pitchSemitones: 12, preservePitch: false }, false), 2);
  assert.equal(effectiveClipPlaybackRate({ ...base, playbackRate: 1.5, pitchSemitones: 7, preservePitch: true }, true), 1);
});
