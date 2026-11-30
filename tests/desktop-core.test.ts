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
import { detectSampleOnsetSeconds, detectSampleRoot } from '../src/audio/SamplePitch';
import { INSTRUMENT_PRESETS } from '../src/audio/InstrumentEngine';
import { createClipDefaults, DEFAULT_TRACK_EQ } from '../src/shared/defaults';
import { activatePanel, createWorkspace, fitDockPair, fitPanel, placePanel } from '../src/shared/workspaceLayout';
import {
  defaultPostEffects, defaultVideoBackground, newVisualLayer, parseVisualizerScene,
  visualDimensions, visualPreset, type VisualPresetId,
} from '../src/shared/visualizer';
import { computeBandEnergy, offlineVisualSignal, sampleBand } from '../src/visualizer/audio';

function makeSine(freqHz: number, durationSec: number, sampleRate = 44100, amp = 0.7): Float32Array {
  const len = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * amp;
  }
  return out;
}

test('sample tuning finds a pitched one-shot and skips several seconds of silence', () => {
  const sampleRate = 44100;
  const audio = (data: Float32Array) => ({
    sampleRate, numberOfChannels: 1, length: data.length, getChannelData: () => data,
  }) as AudioBuffer;
  const delayed = new Float32Array(sampleRate * 3);
  delayed.set(makeSine(220 * 2 ** (.17 / 12), .5, sampleRate), sampleRate * 2);
  const root = detectSampleRoot(audio(delayed));
  assert.ok(root !== null && Math.abs(root - 57.17) < .1);
  assert.ok(Math.abs((detectSampleRoot(audio(makeSine(329.63, .12))) ?? 0) - 64) < .1);
  assert.ok(Math.abs((detectSampleRoot(audio(makeSine(41.2, .45))) ?? 0) - 28) < .1);
  assert.equal(detectSampleRoot(audio(new Float32Array(sampleRate))), null);
});

test('docking a panel groups tabs and floating sizes fit the workspace', () => {
  const initial = createWorkspace();
  const grouped = placePanel(initial, 'tools', 'left');
  assert.equal(grouped.selected.left, 'tools');
  assert.equal(activatePanel(grouped, 'library').selected.left, 'library');
  assert.equal(initial.areas.tools, 'bottom');
  const rect = fitPanel({ x: 550, y: 550, width: 600, height: 250 }, 800, 630);
  assert.deepEqual(rect, { x: 200, y: 380, width: 600, height: 250 });
  assert.deepEqual(placePanel(grouped, 'tools', 'floating', rect).floating.tools, rect);
  assert.deepEqual(fitDockPair(300, 200, 350), [210, 140]);
});

test('visualizer v1 scenes preserve layers and reject invalid entries and external image URLs', () => {
  const scene = visualPreset('orbit');
  assert.deepEqual(JSON.parse(JSON.stringify(parseVisualizerScene(scene))), scene);
  assert.deepEqual(visualDimensions('9:16', 1080), [1080, 1920]);
  const image = newVisualLayer('image', { id: scene.layers[0].id, image: 'https://example.com/image.svg', opacity: 6 });
  const path = newVisualLayer('path', { contours: [{ closed: true, points: [{ x: -.2, y: 0 }, { x: .3, y: .25 }] }] });
  const recovered = parseVisualizerScene({ ...scene, layers: [...scene.layers, image, path, { type: 'invalid' }] });
  assert.ok(recovered);
  assert.equal(recovered.layers.length, scene.layers.length + 2);
  const imported = recovered.layers.find((layer) => layer.type === 'image');
  assert.equal(imported?.image, undefined);
  assert.equal(imported?.opacity, 1);
  assert.notEqual(imported?.id, image.id);
  assert.deepEqual(recovered.layers.at(-1)?.contours, path.contours);
  assert.equal(parseVisualizerScene({ ...scene, version: 99 }), undefined);
});

test('offline visualizer tracks bass, higher frequencies and silence independently', () => {
  const sampleRate = 48000;
  const data = makeSine(94, .28, sampleRate);
  const audio = {
    sampleRate, numberOfChannels: 1, length: data.length, getChannelData: () => data,
  } as AudioBuffer;
  const sample = offlineVisualSignal(audio);
  const frame = sample(.18);
  const bass = Array.from({ length: 20 }, (_, i) => sampleBand(frame, 'bass', i, 20));
  const highs = Array.from({ length: 20 }, (_, i) => sampleBand(frame, 'treble', i, 20));
  assert.ok(Math.max(...bass) > .75);
  assert.equal(Math.max(...highs), 0);
  const silent = sample(.4);
  assert.equal(sampleBand(silent, 'bass', 0, 1), 0);
  assert.ok(silent.waveform.every((value) => value === 0));
});

test('detectPitchYin identifies 440 Hz and 220 Hz sine waves and returns null on silence', () => {
  const sr = 44100;
  const a4 = makeSine(440, 0.08, sr);
  const resA4 = detectPitchYin(a4.subarray(0, 2048), sr);
  assert.ok(resA4.hz !== null, 'Expected non-null pitch for 440 Hz');
  assert.ok(Math.abs(resA4.hz! - 440) < 5, `Expected ~440 Hz, got ${resA4.hz}`);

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

test('SamplePitch trims leading silence onset and detects quiet normalized sample pitch', () => {
  const sr = 44100;
  const audio = (data: Float32Array) => ({
    sampleRate: sr, numberOfChannels: 1, length: data.length, getChannelData: () => data,
  }) as AudioBuffer;

  const delayed = new Float32Array(Math.floor(sr * 1.2));
  delayed.set(makeSine(440, 0.35, sr, 0.045), Math.floor(sr * 0.6));
  const buf = audio(delayed);
  const onset = detectSampleOnsetSeconds(buf);
  assert.ok(onset > 0.58 && onset < 0.605, `Expected ~0.598s onset, got ${onset}`);
  const root = detectSampleRoot(buf);
  assert.ok(root !== null && Math.abs(root - 69) < 0.25, `Expected quiet A4 (~69), got ${root}`);
});

test('INSTRUMENT_PRESETS exposes expanded 16 unique presets', () => {
  assert.ok(INSTRUMENT_PRESETS.length >= 16, `Expected >= 16 presets, got ${INSTRUMENT_PRESETS.length}`);
  const names = new Set(INSTRUMENT_PRESETS.map((p) => p.name));
  assert.equal(names.size, INSTRUMENT_PRESETS.length);
});

test('Extended visualizer presets, AE effects, and video overlay config round-trip cleanly', () => {
  const presetIds: VisualPresetId[] = [
    'orbit', 'street', 'aurora', 'signal', 'trap_nation', 'cyberpunk',
    'shockwave', 'synthwave', 'plexus', 'led_meter', 'video_hud', 'empty',
  ];
  for (const id of presetIds) {
    const built = visualPreset(id);
    const parsed = parseVisualizerScene(JSON.parse(JSON.stringify(built)));
    assert.ok(parsed, `Preset ${id} should parse back cleanly`);
    assert.equal(parsed!.layers.length, built.layers.length);
  }

  const scene = visualPreset('trap_nation');
  scene.backgroundMode = 'video';
  scene.backgroundVideo = defaultVideoBackground({
    source: 'file',
    filePath: 'C:/video/clip.mp4',
    fileName: 'clip.mp4',
    dim: 0.4,
    blur: 6,
    loop: false,
  });
  scene.effects = defaultPostEffects({ beatZoom: 0.12, chromatic: 0.5, scanlines: 0.35 });
  scene.layers[0].segmented = true;
  scene.layers[0].peaks = true;
  scene.layers[0].gradientAngle = 45;

  const reparsed = parseVisualizerScene(JSON.parse(JSON.stringify(scene)));
  assert.ok(reparsed);
  assert.equal(reparsed!.backgroundMode, 'video');
  assert.equal(reparsed!.backgroundVideo?.fileName, 'clip.mp4');
  assert.equal(reparsed!.backgroundVideo?.blur, 6);
  assert.equal(reparsed!.backgroundVideo?.loop, false);
  assert.equal(reparsed!.effects?.chromatic, 0.5);
  assert.equal(reparsed!.effects?.scanlines, 0.35);
  assert.equal(reparsed!.layers[0].segmented, true);
  assert.equal(reparsed!.layers[0].peaks, true);
  assert.equal(reparsed!.layers[0].gradientAngle, 45);

  const signal = {
    sampleRate: 44100,
    spectrum: new Float32Array(1024).fill(-20),
    waveform: new Float32Array(1024).fill(0.5),
  };
  assert.ok(computeBandEnergy(signal, 'bass', 1.2) > 0.3);
});
