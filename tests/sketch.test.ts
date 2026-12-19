import test from 'node:test';
import assert from 'node:assert/strict';
import { knockPattern, tapPattern, voiceNotes } from '../src/audio/VoiceSketch';
import { snapMidiToScale } from '../src/audio/dsp/MusicTheory';
import { createEmptyProject } from '../src/shared/defaults';

const recording = (values: (s: number) => number, seconds = 2, rate = 44100) => {
  const samples = Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => values(i / rate));
  return {
    duration: seconds,
    length: samples.length,
    sampleRate: rate,
    numberOfChannels: 1,
    getChannelData: () => samples,
  } as AudioBuffer;
};
test('Singing with vibrato, silence and a repeated note gives an editable phrase', async () => {
  for (const rate of [44100, 48000]) {
    const rec = recording(
      (t) => {
        const hz = [220, 246.94, 246.94, 293.66][Math.floor(t * 2)];
        const v = t % 0.5;
        return v < 0.04 || v > 0.43
          ? 0
          : 0.35 * Math.sin(2 * Math.PI * hz * t + 0.22 * Math.sin(2 * Math.PI * t * 5)) +
              0.04 * Math.sin(4 * Math.PI * hz * t);
      },
      2,
      rate,
    );
    const notes = await voiceNotes(rec, 120, 1);
    assert.deepEqual(
      notes.map((n) => n.midi),
      [57, 59, 59, 62],
    );
    assert.deepEqual(
      notes.map((n) => n.startStep),
      [0, 4, 8, 12],
    );
    assert(notes.every((n) => n.lengthSteps > 0 && n.velocity <= 1));
  }
});
test('Voice input supports tonal lock, cancellation, quiet passages and an offset', async () => {
  const scale = createEmptyProject().musicalScale;
  const rec = recording((t) => Math.sin(t * 2 * Math.PI * (t < 1 ? 220 : 277.18)) * 0.1);
  const result = await voiceNotes(rec, 120, 0, scale, 1);
  assert.equal(result.length, 1);
  assert.equal(result[0].midi, snapMidiToScale(result[0].midi, scale));
  assert.deepEqual(
    await voiceNotes(
      recording(() => 0),
      120,
      1,
    ),
    [],
  );
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(voiceNotes(rec, 120, 1, scale, 0, ac.signal));
});
test('Four taps produce one bar from an audio buffer or a button', () => {
  const rec = recording((t) => (t % 0.5 < 0.01 ? 0.7 * Math.cos(t * 2 * Math.PI * 320) : 0));
  const steps = (a: number[]) => a.flatMap((v, i) => (v ? [i] : []));
  assert.deepEqual(steps(knockPattern(rec, 120)), [0, 4, 8, 12]);
  assert.deepEqual(
    steps(
      tapPattern(
        [0, 0.26, 0.49, 1, 1.52, 2].map((seconds) => ({ seconds, strength: 0.8 })),
        120,
      ),
    ),
    [0, 2, 4, 8, 12],
  );
});
