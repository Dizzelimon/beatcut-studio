import test from 'node:test';
import assert from 'node:assert/strict';
import { borrowPart, matchingSection, type Take } from '../src/audio/autocomposer/borrow';
import { composeSongAsync, group, evaluateSong } from '../src/audio/autocomposer/engine';
import { defaultCompositionConfig, type Lock } from '../src/audio/autocomposer/types';
import { transitionKey } from '../src/shared/sound/composer/engine';
import { editSection } from '../src/audio/autocomposer/edit';

async function take(seed: string): Promise<Take> {
  const song = await composeSongAsync(defaultCompositionConfig({
    seed, mode: 'fast', targetBars: 48, rootNote: 'F', scaleMode: 'minor', bpm: 145,
  }));
  return { song, files: {}, locks: [] };
}
function shorterDrop(t: Take): Take {
  const id = t.song.sections.find((s) => s.type === 'drop')!.id;
  return { ...t, song: editSection(editSection(t.song, id, 'left'), id, 'half') };
}

const sound = (name: string) => ({ name, buffer: {} as AudioBuffer });
const parts: Lock[] = ['melody', 'bass', 'chords', 'drums', 'transitions'];

test('Each group can be borrowed independently with its sounds, without changing either undo source', async () => {
  const a = await take('a'), b = await take('b');
  a.files = { 'drum:kick': sound('old kick'), 'midi:lead': sound('old lead'), 'midi:bass': sound('old bass') };
  b.files = { 'drum:kick': sound('new kick'), 'midi:lead': sound('new lead'), 'midi:pad': sound('new pad') };
  const originals = structuredClone([a, b]);
  for (const part of parts) {
    const next = borrowPart(a, b, part);
    assert.notEqual(next.song.id, a.song.id);
    assert.deepEqual(next.song.evaluation, evaluateSong(next.song));
    const untouched = (t: Take) => t.song.midiTracks.filter((track) => group(track.role) !== part);
    assert.deepEqual(untouched(next), untouched(a));
    assert.deepEqual(next.song.drumHits, (part === 'drums' ? b : a).song.drumHits);
    assert.deepEqual(next.song.transitions, (part === 'transitions' ? b : a).song.transitions);
    assert.deepEqual(next.song.chords, (part === 'chords' ? b : a).song.chords);
    if (part === 'melody' || part === 'chords') {
      const voices = (t: Take) => t.song.midiTracks.filter((track) => group(track.role) === part);
      assert.deepEqual(voices(next), voices(b));
    }
    assert.equal(next.files['drum:kick'], (part === 'drums' ? b : a).files['drum:kick']);
    assert.equal(next.files['midi:lead'], (part === 'melody' ? b : a).files['midi:lead']);
    assert.equal(next.files['midi:pad'], (part === 'chords' ? b : a).files['midi:pad']);
    assert.equal(next.files['midi:bass'], (part === 'bass' ? b : a).files['midi:bass']);
    assert.throws(() => borrowPart({ ...a, locks: [part] }, b, part), /замок/);
  }
  assert.deepEqual([a, b], originals);
});

test('Section transfer aligns different drop positions, repeats or trims rhythm and preserves other bars', async () => {
  const a = await take('a'), c = shorterDrop(a);
  for (const [target, donor] of [[a, c], [c, a]]) {
    const sec = target.song.sections.find((s) => s.type === 'drop')!;
    const src = matchingSection(target.song, donor.song, sec);
    assert.notEqual(sec.startBar, src.startBar);
    assert.notEqual(sec.bars, src.bars);
    const start = sec.startBar * 16, end = start + sec.bars * 16;
    target.files = { 'drum:kick': sound('keep') };
    donor.files = { 'drum:kick': sound('other') };
    const next = borrowPart(target, donor, 'drums', sec);
    assert.equal(next.files['drum:kick'], target.files['drum:kick']);
    const outside = (t: Take) => t.song.drumHits.filter((h) => h.step < start || h.step >= end);
    assert.deepEqual(outside(next), outside(target));
    for (let i = 0; i < sec.bars; i++) {
      const hits = (t: Take, bar: number) => t.song.drumHits
        .filter((h) => Math.floor(h.step / 16) === bar)
        .map((h) => ({ ...h, step: h.step - bar * 16 }));
      assert.deepEqual(hits(next, sec.startBar + i), hits(donor, src.startBar + i % src.bars));
    }
    const harmony = borrowPart(target, donor, 'chords', sec);
    let cursor = 0;
    for (const chord of harmony.song.chords) {
      assert.equal(chord.bar, cursor);
      cursor += chord.durationBars;
    }
    assert.equal(cursor, target.song.totalBars);
    const melody = borrowPart(target, donor, 'melody', sec);
    for (const track of target.song.midiTracks) {
      const other = melody.song.midiTracks.find((t) => t.role === track.role)!;
      const rest = (t: typeof track) => t.notes.filter((n) => n.startStep < start || n.startStep >= end);
      assert.deepEqual(rest(track), rest(other));
      assert.equal(track.patch, other.patch);
      assert.equal(track.automation, other.automation);
    }
  }
});

test('Moving a transition rekeys its custom recording and clips its tail to the selected section', async () => {
  const a = await take('a'), c = shorterDrop(a);
  const sec = a.song.sections.find((s) => s.type === 'drop')!;
  const from = matchingSection(a.song, c.song, sec);
  const fx = { ...c.song.transitions[0], beat: (from.startBar + from.bars) * 4 - 1, durationBeats: 2 };
  c.song.transitions = [fx];
  const sample = sound('impact');
  c.files = { [transitionKey(fx)]: sample };
  const result = borrowPart(a, c, 'transitions', sec);
  const moved = result.song.transitions.find((t) => t.beat === (sec.startBar + from.bars) * 4 - 1)!;
  assert.equal(moved.durationBeats, 1);
  assert.equal(result.files[transitionKey(moved)], sample);
  assert.equal(result.files[transitionKey(fx)], undefined);
});

test('A missing or incompatible donor cannot silence a part or overwrite a locked section', async () => {
  const a = await take('a'), b = await take('b');
  const sec = a.song.sections.find((s) => s.type === 'drop')!;
  const longer = { ...a, song: editSection(a.song, sec.id, 'double') };
  assert.throws(() => borrowPart(a, longer, 'drums'), /разная длина/);
  assert.throws(() => borrowPart({ ...a, locks: ['bass'] }, b, 'bass', sec), /замок/);
  assert.throws(() => borrowPart(a, b, 'drums', a.song.sections.find((s) => s.type === 'breakdown')), /секции/);
  b.song.drumHits = [];
  assert.throws(() => borrowPart(a, b, 'drums', sec), /нет такой партии/);
  b.song.resolvedRoot = 'A';
  assert.throws(() => borrowPart(a, b, 'melody'), /тональность/);
  b.song.config.timeSignature = [7, 8];
  assert.throws(() => borrowPart(a, b, 'transitions'), /размер/);
});
