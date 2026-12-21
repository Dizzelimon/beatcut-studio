import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDraft, editDraft } from '../mobile/src/core/routerDraft';
import { readRouter, requestDraft, type RouterBridge } from '../mobile/src/core/openRouter';
import { readBundle, writeBundle } from '../mobile/src/core/projectArchive';
import { midiWindow } from '../mobile/src/audio/midiWindow';

const notes = (pitch: number, offset = 0) => Array.from({ length: 8 }, (_, bar) => [bar * 16 + offset, pitch, 2, 100]);
const parts = { kick: notes(36), hats: notes(72, 2), bass: notes(33), cowbell: notes(67, 8) };
const build = (payload: unknown) => buildDraft(JSON.stringify(payload), 142, 'openrouter/free', 'original', 17);

test('8 bars stay editable and scheduled on all parts after ZIP round trip', () => {
  const draft = build(parts);
  assert.notEqual(draft.project.id, draft.sourceId);
  const updated = editDraft(draft, 1, 5, { midi: 79, velocity: .4, lengthSteps: 3 });
  assert.equal(draft.project.tracks[1].clips[0].midiData!.notes[5].midi, 72);
  assert.throws(() => editDraft(draft, 2, 1, { startStep: 0 }));
  assert.throws(() => editDraft(draft, 1, 5, { velocity: 2 }));
  const copy = readBundle(writeBundle({ project: updated.project, files: new Map() }), true);
  assert.equal(copy.project.tracks.length, 4);
  for (const [i, track] of copy.project.tracks.entries()) {
    if (i !== 1) assert.deepEqual(track, draft.project.tracks[i]);
    const window = [...midiWindow(track.clips[0], 142, 0, 32)];
    assert.equal(window.length, 8);
    assert.ok(window.every((hit, bar) => Math.floor(hit.beat / 4) === bar));
  }
  assert.equal(copy.project.tracks[1].clips[0].midiData!.notes[5].midi, 79);
});

test('reject partial, ambiguous, out-of-bounds or non-musical provider commands', () => {
  for (const invalid of [
    { ...parts, export: 'file' }, { ...parts, hats: [] }, { ...parts, bass: [[128, 40, 1, 110]] },
    { ...parts, bass: [[127, 40, 2, 110]] }, { ...parts, hats: [[0, 128, 1, 100]] },
    { ...parts, kick: [[1, 42, 2, 0]] }, { ...parts, bass: [[16, 40, 1, 120], [16, 44, 1, 90]] },
    { ...parts, kick: [[0, 48, 1, 120, 'url']] },
    Object.fromEntries(Object.entries(parts).map(([k, events]) => [k, events.slice(0, 7)])),
  ]) assert.throws(() => build(invalid));
});

test('no paid route or retry, cancellation discards in-flight notes, wrong job never creates a take', async () => {
  const state = { connected: true, checked: 1, models: ['openrouter/auto', 'openrouter/free', 'x/y:free', 'other/paid'],
    retry: 0, job: '', busy: false, error: '', notes: JSON.stringify(parts) };
  let calls = 0, cancels = 0;
  const bridge: RouterBridge = {
    status: () => JSON.stringify(state),
    compose(id) { calls++; state.job = id; state.busy = true; return true; },
    cancel() { cancels++; state.busy = false; },
    connect() {}, check() {}, disconnect() {}, keys() {},
  };
  const ac = new AbortController();
  const run = (model: string) => requestDraft(bridge, model, 'kick', 142, 'original', 1, ac.signal);
  assert.deepEqual(readRouter(bridge).models, ['openrouter/free', 'x/y:free']);
  await assert.rejects(run('other/paid'), /unavailable/);
  state.retry = 60000;
  await assert.rejects(run('openrouter/free'), /unavailable/);
  assert.equal(calls, 0);
  state.retry = 0;
  const stale = run('x/y:free');
  state.job = 'other';
  await assert.rejects(stale, /stale/);
  state.busy = false;
  const pending = run('openrouter/free');
  ac.abort();
  await assert.rejects(pending, /cancelled/);
  assert.equal(calls, 2);
  assert.equal(cancels, 1);
});
