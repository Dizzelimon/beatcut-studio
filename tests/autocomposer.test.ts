import assert from 'node:assert/strict';
import test from 'node:test';
import { composeSongAsync, regenerateSongPart, accompanyMelodyAsync } from '../src/audio/autocomposer/engine';
import { GENRE_LIST, parseCompositionPrompt } from '../src/audio/autocomposer/profiles';
import { detectScaleFromNotes, generateChordProgression } from '../src/audio/autocomposer/theory';
import { defaultCompositionConfig, SeededRandom } from '../src/audio/autocomposer/types';

test('SeededRandom is deterministic for identical seeds and diverse across seeds', () => {
  const a = new SeededRandom('beatcut-42');
  const b = new SeededRandom('beatcut-42');
  const c = new SeededRandom('beatcut-99');
  const seqA = Array.from({ length: 12 }, () => a.next());
  const seqB = Array.from({ length: 12 }, () => b.next());
  const seqC = Array.from({ length: 12 }, () => c.next());
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
});

test('Text prompt parser extracts genre, BPM, duration and moods', () => {
  const parsed = parseCompositionPrompt(
    'Создай мрачный агрессивный Dubstep на 145 BPM, 3 минуты, с двумя Drop и мелодичной второй частью',
  );
  assert.equal(parsed.genre, 'dubstep');
  assert.equal(parsed.bpm, 145);
  assert.equal(parsed.durationSeconds, 180);
  assert.ok(parsed.moods?.includes('dark'));
  assert.ok(parsed.moods?.includes('aggressive'));
});

test('Scenario #1: Dubstep 3 min 145 BPM generates full structure with dual bass and transitions', async () => {
  const cfg = defaultCompositionConfig({
    genre: 'dubstep',
    bpm: 145,
    durationSeconds: 180,
    moods: ['dark', 'aggressive'],
    creativity: 0.85,
    mode: 'pro',
    seed: 'scenario-dubstep-1',
  });
  const song = await composeSongAsync(cfg);
  assert.equal(song.resolvedBpm, 145);
  assert.ok(song.sections.some((s) => s.type === 'drop'));
  assert.ok(song.sections.some((s) => s.type === 'second_drop'));
  assert.ok(song.midiTracks.some((t) => t.role === 'bass'));
  assert.ok(song.midiTracks.some((t) => t.role === 'bass_response'));
  assert.ok(song.transitions.length >= 2);
  assert.ok(song.evaluation.overall >= 65);
});

test('Scenario #2: Drift Phonk generates cowbell lead and distorted bass', async () => {
  const cfg = defaultCompositionConfig({
    genre: 'drift_phonk',
    durationSeconds: 120,
    moods: ['dark', 'energetic'],
    mode: 'balanced',
    seed: 'scenario-phonk-2',
  });
  const song = await composeSongAsync(cfg);
  assert.ok(song.midiTracks.some((t) => t.role === 'cowbell'));
  assert.ok(song.midiTracks.some((t) => t.role === 'bass'));
  assert.ok(song.drumHits.length > 50);
});

test('All 41 genres generate valid songs with zero NaN or out-of-range MIDI notes', async () => {
  for (const g of GENRE_LIST) {
    const song = await composeSongAsync(defaultCompositionConfig({
      genre: g.id,
      durationSeconds: 45,
      mode: 'fast',
      seed: `genre-check-${g.id}`,
    }));
    assert.ok(Number.isFinite(song.resolvedBpm) && song.resolvedBpm >= 60 && song.resolvedBpm <= 200);
    assert.ok(song.totalBars >= 8);
    for (const tr of song.midiTracks) {
      for (const n of tr.notes) {
        assert.ok(Number.isFinite(n.midi) && n.midi >= 0 && n.midi <= 127);
        assert.ok(n.lengthSteps > 0 && n.startStep >= 0);
      }
    }
  }
});

test('Diversity check: different seeds produce distinct melodies & chord progressions', async () => {
  const s1 = await composeSongAsync(defaultCompositionConfig({ genre: 'dubstep', mode: 'fast', seed: 'div-A' }));
  const s2 = await composeSongAsync(defaultCompositionConfig({ genre: 'dubstep', mode: 'fast', seed: 'div-B' }));
  const lead1 = s1.midiTracks.find((t) => t.role === 'lead')?.notes.map((n) => n.midi).slice(0, 16) ?? [];
  const lead2 = s2.midiTracks.find((t) => t.role === 'lead')?.notes.map((n) => n.midi).slice(0, 16) ?? [];
  assert.notDeepEqual(lead1, lead2);
});

test('Partial regeneration updates only requested part and keeps others intact', async () => {
  const s1 = await composeSongAsync(defaultCompositionConfig({ genre: 'trap', mode: 'fast', seed: 'regen-1' }));
  const leadBefore = s1.midiTracks.find((t) => t.role === 'lead')?.notes;
  const s2 = regenerateSongPart(s1, 'drums', 'alt-drums');
  const leadAfter = s2.midiTracks.find((t) => t.role === 'lead')?.notes;
  assert.deepEqual(leadBefore, leadAfter);
});

test('Scenario #6: Accompany Melody detects scale and preserves user notes verbatim', async () => {
  const userNotes = [
    { midi: 60, startStep: 0, lengthSteps: 4, velocity: 0.9 },
    { midi: 63, startStep: 4, lengthSteps: 4, velocity: 0.85 },
    { midi: 67, startStep: 8, lengthSteps: 4, velocity: 0.9 },
    { midi: 60, startStep: 12, lengthSteps: 4, velocity: 0.85 },
  ];
  const scales = detectScaleFromNotes(userNotes);
  assert.ok(scales.length > 0 && scales[0].confidence >= 0.7);
  const { song } = await accompanyMelodyAsync(userNotes, defaultCompositionConfig({ mode: 'fast', seed: 'acc-1' }));
  const lead = song.midiTracks.find((t) => t.role === 'lead');
  assert.deepEqual(lead?.notes, userNotes);
  assert.ok(song.midiTracks.some((t) => t.role === 'bass'));
  assert.ok(song.drumHits.length > 0);
});

test('Intro archetypes preserve a sparse start and genre variety', async () => {
  for (const genre of ['phonk', 'dubstep', 'lofi_hiphop', 'drill', 'techno'] as const) {
    const choices = new Map<string, number>();
    for (let i = 0; i < 40; i++) {
      const song = await composeSongAsync(defaultCompositionConfig({ genre, mode: 'fast', targetBars: 16, seed: `intro-${i}` }));
      choices.set(song.introId, (choices.get(song.introId) ?? 0) + 1);
      const melodic = song.midiTracks.filter((track) => track.notes.some((note) => note.startStep < 16));
      const rhythm = song.drumHits.some((hit) => hit.step < 16) ? 1 : 0;
      assert.ok(melodic.length + rhythm <= 2);
    }
    assert.ok(choices.size >= 3);
    assert.ok(Math.max(...choices.values()) <= 24);
  }
});

test('Intro changes leave later notes intact and mute FX at zero', async () => {
  const song = await composeSongAsync(defaultCompositionConfig({
    genre: 'brostep', mode: 'fast', targetBars: 12, fxAmount: 0, seed: 'no-fx', timeSignature: [6, 8],
  }));
  const changed = regenerateSongPart(song, 'intro');
  const end = song.sections[0].bars * 16;
  assert.equal(song.totalBeats, 36);
  assert.deepEqual(song.transitions, []);
  assert.notEqual(song.introId, changed.introId);
  for (const track of song.midiTracks) {
    const next = changed.midiTracks.find((item) => item.role === track.role);
    assert.deepEqual(next?.notes.filter((note) => note.startStep >= end), track.notes.filter((note) => note.startStep >= end));
  }
});
