import test from 'node:test';
import assert from 'node:assert/strict';
import { strToU8, zipSync } from 'fflate';
import { createClipDefaults, createEmptyProject, createTrack } from '../mobile/src/shared/defaults';
import { initialSequence } from '../mobile/src/audio/InstrumentEngine';
import { midiWindow, guideFromClip, triggerBeats } from '../mobile/src/audio/midiWindow';
import { nextClip } from '../mobile/src/core/projectEdits';
import { readBundle, writeBundle } from '../mobile/src/core/projectArchive';
import { createDefaultBeatPattern } from '../mobile/src/audio/BeatMakerEngine';

test('mobile split at double speed preserves slide, offset and transposed audible notes', () => {
  const p = createEmptyProject();
  p.bpm = 120;
  const clip = createClipDefaults('midi-virtual', '808', 0, 2);
  clip.playbackRate = 2;
  clip.pitchSemitones = -12;
  clip.midiData = { ...initialSequence(), bars: 1, notes: [
    { midi: 60, startStep: 0, lengthSteps: 4, velocity: 1 },
    { midi: 67, startStep: 8, lengthSteps: 4, velocity: .7, slideTo: 72, slideMs: 120 },
  ] };
  const right = nextClip(clip, 1, p.bpm, 0);
  assert.equal(right.offsetSeconds, 1);
  const hits = [...midiWindow(right, 120, 1, 2)];
  assert.deepEqual(hits.map(h => [h.beat, h.duration, h.note.midi, h.note.slideTo]), [[1, .5, 55, 60]]);
  assert.equal(guideFromClip(right, p)[0].midi, 55);
  assert.deepEqual(triggerBeats({ ...createTrack('melody'), clips: [right] }, 120, 0, 2), [1]);
});

test('desktop video, frozen tracks, drum rolls and instrument layers survive mobile ZIP', () => {
  const p = createEmptyProject();
  const t = createTrack('video');
  t.frozenSource = { id: p.tracks[0].id, solo: true, muted: false };
  const clip = createClipDefaults('midi-virtual', 'Lead', 0, 4);
  const seq = initialSequence();
  seq.patch = { ...seq.patch, wavetable: Array(16).fill(.25),
    zones: [{ assetId: 'sample', root: 60, low: 0, high: 127, minVelocity: .1, maxVelocity: .7 }],
    modulations: [{ target: 'pitch', rate: 3, depth: .3 }] };
  clip.midiData = seq;
  t.clips.push(clip);
  p.tracks.push(t);
  p.beatPatterns = [createDefaultBeatPattern()];
  p.beatPatterns[0].lanes[0].steps[0].roll = 3;
  const decoded = readBundle(writeBundle({ project: p, files: new Map() }), true);
  assert.deepEqual(decoded.project.tracks.at(-1), t);
  assert.equal(decoded.project.beatPatterns[0].lanes[0].steps[0].roll, 3);
  assert.deepEqual(decoded.warnings, []);
});

test('unsupported fields produce a warning, unsafe paths and ambiguous IDs fail import', () => {
  const p = createEmptyProject();
  const json = strToU8(JSON.stringify({ ...p, extra: true }));
  assert.ok(readBundle(json, false).warnings?.length);
  assert.throws(() => readBundle(zipSync({ '../unsafe.bcut': json }), true), /ZIP/);
  p.tracks.push(p.tracks[0]);
  assert.throws(() => readBundle(strToU8(JSON.stringify(p)), false), /идентификаторы/);
});

import { exportMidiFile, parseMidiFile } from '../mobile/src/audio/MidiFileIO';
import { sampleVoice } from '../mobile/src/audio/InstrumentEngine';

test('MIDI round trip retains 16 bars, low 808 and velocity above the old note limit', () => {
  const notes = Array.from({ length: 600 }, (_, i) => ({
    midi: 20 + i % 3, startStep: Math.floor(i / 3), lengthSteps: 1, velocity: 10 / 127,
  }));
  notes.push({ midi: 100, startStep: 255, lengthSteps: 1, velocity: 1 });
  const result = parseMidiFile(exportMidiFile(notes, 142));
  assert.equal(result.bars, 16);
  assert.equal(result.bpm, 142);
  assert.deepEqual(result.notes, notes);
  assert.throws(() => parseMidiFile(exportMidiFile(notes).slice(0, -4)), /Обрыв/);
});

test('sample velocity zones route quiet notes without replacing the base patch', () => {
  const patch = initialSequence().patch;
  patch.zones = [{ assetId: 'soft', root: 48, low: 40, high: 80, minVelocity: 0, maxVelocity: .5 }];
  const soft = {} as AudioBuffer;
  const voice = (velocity: number) => sampleVoice(patch, { midi: 60, velocity }, undefined, () => soft);
  assert.equal(voice(.4).sample, soft);
  assert.equal(voice(.4).patch.sampleRootMidi, 48);
  assert.equal(voice(.8).sample, undefined);
  assert.equal(patch.sampleRootMidi, 60);
});

import { composeSongAsync } from '../mobile/src/audio/autocomposer/engine';
import { defaultCompositionConfig, AUTOCOMPOSER_VERSION } from '../mobile/src/audio/autocomposer/types';
import { parseCompositionPrompt } from '../mobile/src/audio/autocomposer/profiles';
import { voiceNotes, tapPattern } from '../mobile/src/audio/VoiceSketch';

test('mobile composer 5 reproduces a 16 bar seed and returns three scored alternatives', async () => {
  const prompt = parseCompositionPrompt('дрифт-фонк, 142 BPM, 16 тактов, диалог инструментов, пауза перед дропом');
  assert.equal(AUTOCOMPOSER_VERSION, '5.0.0');
  assert.equal(prompt.dialogue, 1);
  assert.equal(prompt.breath, 1);
  const config = defaultCompositionConfig({ ...prompt, seed: 'mobile-142', mode: 'creative' });
  const choices: Awaited<ReturnType<typeof composeSongAsync>>[] = [];
  const a = await composeSongAsync(config, undefined, undefined, undefined, choices);
  const b = await composeSongAsync(config);
  assert.equal(a.resolvedBpm, 142);
  assert.equal(a.totalBars, 16);
  assert.equal(choices.length, 3);
  assert.ok(choices.every(s => Number.isFinite(s.evaluation.overall)));
  assert.deepEqual(a.midiTracks.map(t => t.notes), b.midiTracks.map(t => t.notes));
});

test('voice and tap adapters return editable pitch and velocity', async () => {
  const data = Float32Array.from({ length: 44100 }, (_, i) => .4 * Math.sin(2 * Math.PI * 220 * i / 44100));
  const audio = { length: data.length, sampleRate: 44100, numberOfChannels: 1, getChannelData: () => data } as AudioBuffer;
  const notes = await voiceNotes(audio, 120, 1);
  assert.equal(notes[0].midi, 57);
  const beats = tapPattern([0, .5, 1, 1.5].map(seconds => ({ seconds, strength: .75 })), 120);
  assert.deepEqual(beats.flatMap((v, i) => v ? [i] : []), [0, 4, 8, 12]);
});

import { exportStems, stemArchive } from '../mobile/src/core/stemExport';
import { matchLevels, checkFreeze, frozenTracks, thawedTracks } from '../mobile/src/core/mix';
import { unzipSync } from 'fflate';

test('stems honor mute/solo and loop, stream exact length to Android and cancel staging on conflict', async () => {
  const p = createEmptyProject();
  p.bpm = 120;
  const [a, b] = p.tracks;
  a.name = 'Бас';
  a.clips = [createClipDefaults('a', 'A', 0, 8)];
  b.clips = [createClipDefaults('b', 'B', 0, 4)];
  b.muted = true;
  const loop = { enabled: true, startBeat: 1, endBeat: 3 };
  assert.deepEqual(stemArchive(p, 'tracks').entries.map(e => e.ids), [[a.id]]);
  assert.equal(stemArchive(p, 'tracks').bytes, 44 + 44100 * 4 * 5.5);
  b.solo = true;
  assert.deepEqual(stemArchive(p, 'tracks', loop).entries.map(e => e.ids), [[b.id]]);
  b.muted = b.solo = false;
  const plan = stemArchive(p, 'tracks', loop);
  assert.equal(plan.bytes, 44 + 44100 * 4);
  assert.equal(plan.setup.tailSeconds, 0);
  assert.equal(stemArchive(p, 'groups').entries.length, 1);
  let size = 0, cancelled = false;
  const parts: Buffer[] = [];
  const noop = () => {};
  const old = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { BeatCutAndroid: {
    beginFile: (_name: string, _mime: string, n: number) => { size = n; return true; },
    appendChunk: (s: string) => { assert.ok(s.length <= 65536); parts.push(Buffer.from(s, 'base64')); return true; },
    chooseDestination: () => true, cancelFile: () => { cancelled = true; },
  } } });
  try {
    await exportStems(p, 'tracks', loop, noop, noop, async () => new Uint8Array(plan.bytes));
    const data = Buffer.concat(parts);
    assert.equal(data.length, size);
    assert.equal(Object.keys(unzipSync(data)).length, 3);
    let stale = false;
    await assert.rejects(exportStems(p, 'tracks', loop, () => { if (stale) throw Error('changed'); },
      noop, async () => { stale = true; return new Uint8Array(plan.bytes); }), /changed/);
    assert.ok(cancelled);
  } finally {
    if (old) Object.defineProperty(globalThis, 'window', old);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

test('thaw restores solo and source notes, sidechain cannot freeze and A/B matches RMS', () => {
  const p = createEmptyProject();
  const [a, b] = p.tracks;
  a.solo = true;
  a.clips = [createClipDefaults('a', 'A', 0, 8)];
  a.clips[0].midiData = initialSequence();
  const tracks = frozenTracks(p, a, 'wav', 5);
  assert.ok(tracks[0].muted && !tracks[0].solo && tracks[1].solo);
  assert.deepEqual(thawedTracks({ ...p, tracks }, tracks[1]), p.tracks);
  b.routing = { ...b.routing, sidechainSourceTrackId: a.id } as typeof b.routing;
  assert.throws(() => checkFreeze(p, a), /сайдчейн/);
  const channel = (scale: number) => {
    const samples = Float32Array.of(scale, 0, -scale);
    return { numberOfChannels: 1, length: samples.length, getChannelData: () => samples } as unknown as AudioBuffer;
  };
  const [dry, wet] = matchLevels(channel(.25), channel(1));
  assert.deepEqual(dry.buffer.getChannelData(0), wet.buffer.getChannelData(0));
});

import { cutVideo, stereoPcm, videoTimeline } from '../mobile/src/core/videoTimeline';
import { encodeWav16 } from '../mobile/src/audio/WavExporter';

test('video cuts use absolute loop time, trimmed offsets, rates and half-open clip boundaries', () => {
  const p = createEmptyProject();
  p.bpm = 120;
  const asset = { id: 'vid', sourceKind: 'video', durationSeconds: 2.25, name: 'test',
    originalPath: 'ignored', path: '', sampleRate: 44100, channels: 2, peaks: [], peaksPerSecond: 1 } as const;
  p.assets = [{ ...asset, peaks: [] }];
  p.tracks = [createTrack('video')];
  const clips = p.tracks[0].clips = cutVideo(p.assets[0], p.bpm, 2, false);
  assert.deepEqual(clips.map(c => c.durationBeats), [2, 2, .5]);
  clips[1].playbackRate = .5;
  clips[1].offsetSeconds = .25;
  const at = videoTimeline(p);
  assert.deepEqual(at(1), { id: 'vid', time: .25, rate: .5 });
  assert.equal(at(1.5)?.time, .5);
  assert.equal(at(2)?.time, 2);
  assert.equal(at(2.25), undefined);
  p.tracks[0].muted = true;
  assert.equal(videoTimeline(p)(.1), undefined);
});

test('streamed video audio matches WAV PCM across 48 KiB boundaries', () => {
  const left = Float32Array.from({ length: 24579 }, (_, i) => 1.1 * Math.sin(i / 10));
  const right = left.map(x => -x);
  const buffer = { length: left.length, numberOfChannels: 2, sampleRate: 44100,
    getChannelData: (n: number) => n ? right : left } as AudioBuffer;
  const bytes = Buffer.concat(Array.from(stereoPcm(buffer), c => Buffer.from(c)));
  assert.deepEqual(bytes, Buffer.from(encodeWav16(buffer, false).subarray(44)));
});

import { checkRevision, comparisonRange, prepareVersion } from '../mobile/src/core/versions';

test('partial restore keeps unrelated edits and checks tempo, locks and dependency edges', () => {
  const p = createEmptyProject();
  const copy = { project: structuredClone(p), files: new Map() };
  const [a, b] = copy.project.tracks;
  a.name = 'Restored';
  b.name = 'Skipped';
  const restored = prepareVersion(p, copy, [a.id]);
  assert.equal(restored.tracks[0].name, a.name);
  assert.equal(restored.tracks[1], p.tracks[1]);
  assert.notEqual(p.tracks[0].name, a.name);
  p.tracks[0].locked = true;
  assert.throws(() => prepareVersion(p, copy, [a.id]), /защищена/);
  assert.throws(() => prepareVersion(p, copy), /защищена/);
  p.tracks[0].locked = false;
  copy.project.bpm++;
  assert.throws(() => prepareVersion(p, copy, [a.id]), /темп/);
  copy.project.bpm--;
  a.frozenSource = { id: 'missing', solo: false, muted: false };
  assert.throws(() => prepareVersion(p, copy, [a.id]), /оригинал/);
});

test('two operations on one revision cannot both commit, even if an undo restores the same project', () => {
  const first = 5, second = 5;
  let revision = 5;
  checkRevision(first, revision++);
  assert.throws(() => checkRevision(second, revision), /Пересчитай/);
  assert.throws(() => checkRevision(second, revision + 1), /Пересчитай/);
  const p = createEmptyProject();
  assert.deepEqual(comparisonRange(p, 8, 12), { startBeat: 8, endBeat: 12 });
  assert.throws(() => comparisonRange(p, 0, 256), /30/);
});

import { matching, type Sample } from '../mobile/src/core/sampleFolder';
import { sampleProfile } from '../src/audio/SampleProfile';
import { measure } from '../src/audio/dsp/MixAnalysis';
import { readFileSync } from 'node:fs';

test('sample index ranks spectral neighbors and filters tempo, note and type without mutating source order', () => {
  const item = (name: string, bpm: number, bands: number[]): Sample => ({
    file: new File([], name), hash: name, duration: 2, key: 'G#', bpm, bands, type: 'Фраза',
  });
  const a = item('bass.wav', 140, [1, 0]), b = item('snare.wav', 90, [0, 1]), c = item('808.wav', 142, [.99, .01]);
  const all = [a, b, c];
  assert.deepEqual(matching(all, '', '', a), [c, b]);
  assert.deepEqual(matching(all, 'G# 142 bpm', 'Фраза'), [c]);
  assert.deepEqual(matching(all, '808', 'Удар'), []);
  assert.deepEqual(all, [a, b, c]);
});

test('same 440 Hz sample drives root detection, stereo phase and five-band mix measurements', () => {
  const left = Float32Array.from({ length: 44100 }, (_, i) => .4 * Math.sin(i * 2 * Math.PI * 440 / 44100));
  const right = left.map(x => -x);
  const buffer = { length: left.length, duration: 1, numberOfChannels: 2, sampleRate: 44100,
    getChannelData: (n: number) => n ? right : left } as AudioBuffer;
  const report = measure(buffer);
  assert.equal(report.correlation, -1);
  assert.ok(report.bands.mid > .95);
  assert.ok(Number.isFinite(report.lufs));
  assert.ok(Math.abs(report.dominantHz - 440) < 15);
  assert.match(sampleProfile({ ...buffer, numberOfChannels: 1 }).key, /^A/);
});

test('every bundled CC0 sample has attribution and a pinned source', () => {
  const catalog = JSON.parse(readFileSync('src/audio/recorded-sounds.json', 'utf8'));
  assert.ok(catalog.length > 0);
  for (const entry of catalog) {
    assert.equal(entry.license, 'CC0-1.0');
    assert.ok(entry.author.trim());
    assert.match(entry.source, /^https:\/\//);
    assert.match(entry.sha256, /^[0-9a-f]{64}$/);
  }
});
