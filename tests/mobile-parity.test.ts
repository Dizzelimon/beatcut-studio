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
