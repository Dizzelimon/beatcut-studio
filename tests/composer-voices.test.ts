import test from 'node:test';
import assert from 'node:assert/strict';
import { collisionCount, connectPhrases, fitBass } from '../src/audio/autocomposer/voiceLeading';
import { composeSongAsync, regenerateSongPart } from '../src/audio/autocomposer/engine';
import { defaultCompositionConfig } from '../src/audio/autocomposer/types';
import type { InstrumentNote } from '../src/shared/types/instrument';

const note = (midi: number, startStep: number, lengthSteps = 4): InstrumentNote =>
  ({ midi, startStep, lengthSteps, velocity: 0.9 });

test('Octave choices anticipate the following bar and preserve timing and inner intervals', () => {
  const line = [note(59, 9), note(60, 13), note(79, 16), note(81, 24), note(62, 32)];
  const saved = structuredClone(line);
  const joined = connectPhrases(line);
  assert.deepEqual(joined.map(n => n.midi), [59, 60, 67, 69, 62]);
  assert.deepEqual(joined.map(n => n.startStep), [9, 13, 16, 24, 32]);
  assert.deepEqual(line, saved);
});

test('Loop closure participates in octave choices, while a long rest allows a change of register', () => {
  const line = [note(58, 0), note(78, 28)];
  assert.deepEqual(connectPhrases(line), line);
  const [a, b] = connectPhrases(line, 32);
  assert.ok(Math.abs(a.midi - b.midi) <= 8);
});

test('Check held notes across the bar line, ignoring passing tones, silent gaps and releases', () => {
  const held = [note(71, 13, 8), note(74, 16)];
  assert.equal(collisionCount(held, [note(36, 16)]), 1);
  assert.equal(collisionCount(held, [note(36, 21)]), 0);
  assert.equal(collisionCount([note(71, 1, 0.25)], [note(36, 0)]), 0);
  assert.equal(collisionCount([note(71, 0, 0.25)], [note(36, 0)]), 1);
});

test('Bass follows a sustained guide only inside the requested region and preserves an octave slide', async () => {
  const song = await composeSongAsync(defaultCompositionConfig({
    seed: 'held', genre: 'trap', mode: 'fast', rootNote: 'C', scaleMode: 'major', targetBars: 16,
  }));
  song.chords = [{ ...song.chords[0], bar: 0, durationBars: 16, notes: [48, 52, 55], bassMidi: 36 }];
  const lead = song.midiTracks.find(t => t.role === 'lead')!;
  const bass = song.midiTracks.find(t => t.role === 'bass')!;
  lead.notes = [note(71, 13, 12)];
  const before = [note(36, 13), { ...note(36, 16), slideTo: 48, slideMs: 120 }];
  bass.notes = structuredClone(before);
  song.config.dissonance = 0.9;
  fitBass(song, () => true);
  assert.deepEqual(bass.notes, before);
  song.config.dissonance = 0.2;
  fitBass(song, step => step >= 16);
  assert.deepEqual(bass.notes[0], before[0]);
  assert.deepEqual(bass.notes[1], { ...before[1], midi: 40, slideTo: 52 });
  assert.deepEqual(lead.notes, [note(71, 13, 12)]);
  const saved = structuredClone(song);
  regenerateSongPart(song, 'bass', 'new', [], song.sections.at(-1)!.id);
  assert.deepEqual(song, saved);
});
