import test from 'node:test';
import assert from 'node:assert/strict';
import { execute, revision } from '../src/playground/run';
import { room } from '../src/playground/session';
import { sendTask, inbox } from '../src/playground/messages';
import { midiWindow, triggerBeats, guideFromClip, audiblePitches } from '../src/audio/midiWindow';
import { useProjectStore as store } from '../src/store/useProjectStore';
import type { Request } from '../src/shared/playground';

const rpc = (
  name: string,
  args: Request['args'],
  client: Request['client'] = 'Codex',
  mode: Request['mode'] = 'auto',
  signal = new AbortController().signal,
) => execute({ name, args, client, mode, id: 'test' }, signal);
const edit = (name: string, args: Request['args']) => rpc(name, { revision: revision(), ...args });
test('Producer tasks are scoped to a client and project, support waiting, and reject late replies', async () => {
  store.getState().newProject();
  const task = rpc('producer_inbox', { waitSeconds: 2 });
  const row = sendTask({
    query: 'Собери ритм',
    client: 'Codex',
    style: 'house',
    clipIds: [],
    revision: revision(),
  });
  assert.deepEqual(await task, [row]);
  assert.deepEqual(await rpc('producer_inbox', {}, 'Antigravity'), []);
  const reply = { requestId: row.id, status: 'done', message: 'Готово' };
  await assert.rejects(rpc('producer_reply', reply, 'Antigravity'));
  await assert.rejects(rpc('producer_reply', reply, 'Codex', 'observer'));
  await rpc('producer_reply', reply);
  assert.deepEqual(await rpc('producer_inbox', {}), []);
  await assert.rejects(rpc('producer_reply', reply));
  const abort = new AbortController();
  const waiting = rpc('producer_inbox', { waitSeconds: 10 }, 'Codex', 'auto', abort.signal);
  abort.abort();
  await assert.rejects(waiting, /отменён/);
  store.getState().newProject();
  assert.equal(inbox.getState().tasks.length, 0);
});
test('A batch is one undo, rejects invalid or protected steps without modifying the live project', async () => {
  store.getState().newProject();
  const initial = store.getState().project,
    trackId = initial.tracks[0].id;
  const step = { track: { trackId, volume: 0.65 } };
  for (const steps of [
    [step, { track: { trackId: 'missing' } }],
    [step, { export_file: { format: 'mp3' } }],
    [{ ...step, eq: { trackId } }],
    [],
    [{}],
    [{ track: { trackId, revision: 0 } }],
    Array(501).fill(step),
  ]) {
    await assert.rejects(edit('batch', { steps }));
    assert.equal(store.getState().project, initial);
  }
  await edit('batch', { steps: [step, { song_settings: { bpm: 142 } }, { eq: { trackId, highDb: -2 } }] });
  assert.equal(store.getState().project.bpm, 142);
  assert.equal(store.getState().project.tracks[0].eq?.highDb, -2);
  store.getState().undo();
  assert.equal(store.getState().project, initial);
  store.getState().updateTrack(trackId, { locked: true });
  await assert.rejects(edit('batch', { steps: [{ song_settings: { bpm: 152 } }, step] }), /защищена/);
  assert.equal(store.getState().project.bpm, initial.bpm);
});
test('MIDI edits retain position, volume and transposition across splits and tempo changes', async () => {
  store.getState().newProject();
  const trackId = store.getState().project.tracks[0].id;
  const notes = [60, 62, 64, 65].map((midi, k) => ({ midi, startStep: k * 4, lengthSteps: 4, velocity: 0.8 }));
  await edit('write_midi', { trackId, bars: 1, notes });
  const base = store.getState().project;
  await edit('range_edit', { trackId, from: 1, to: 3, operation: 'pitch', amount: 12 });
  const current = () => store.getState().project.tracks[0].clips;
  const played = () =>
    current()
      .flatMap((c) => Array.from(midiWindow(c, store.getState().project.bpm, 0, 4)))
      .map((n) => n.note.midi);
  assert.equal(current().length, 3);
  assert.deepEqual(played(), [60, 74, 76, 65]);
  store.getState().setBpm(93);
  assert.deepEqual(played(), [60, 74, 76, 65]);
  await edit('range_edit', { trackId, from: 1, to: 3, operation: 'gain', amount: -6 });
  assert(Math.abs(current()[1].gain - 0.5012) < 0.0001);
  const snapshot = store.getState().project;
  assert.deepEqual(audiblePitches(snapshot, 0, 4), [60, 74, 76, 65]);
  assert.deepEqual(
    guideFromClip(current()[1], snapshot).map((n) => [n.midi, n.startStep]),
    [
      [74, 0],
      [76, 4],
    ],
  );
  const track = snapshot.tracks[0];
  assert.deepEqual(triggerBeats(track, 93, 0, 4), [0, 1, 2, 3]);
  assert.deepEqual(triggerBeats(track, 93, 1.3, 2.1), [2]);
  const muted = { ...track, clips: track.clips.map((c, i) => (i === 1 ? { ...c, muted: true } : c)) };
  assert.deepEqual(triggerBeats(muted, 93, 0, 4), [0, 3]);
  assert.deepEqual(audiblePitches({ ...snapshot, tracks: [muted] }, 0, 4), [60, 65]);
  assert.deepEqual(
    audiblePitches({ ...snapshot, tracks: [muted, { ...track, id: 'solo', solo: true }] }, 0, 4),
    [60, 74, 76, 65],
  );
  const windows = [...midiWindow(current()[1], 93, 1.5, 1.6, 1.5)];
  assert.equal(windows[0].duration, 0.5);
  assert.equal(windows[0].beat, 1.5);
  assert.equal([...midiWindow(current()[1], 93, 1.6, 1.9, 1.5)].length, 0);
  store.getState().undo();
  store.getState().undo();
  store.getState().undo();
  assert.equal(store.getState().project, base);
});
test('Rollback if a pre-edit checkpoint fails or a manual change happens while saving', async () => {
  store.getState().newProject();
  const p = store.getState().project;
  const api = {
    save: async () => {
      throw Error('I/O');
    },
  };
  Object.assign(globalThis, { window: { bcut: { versions: api }, dispatchEvent: () => true } });
  try {
    await assert.rejects(edit('song_settings', { bpm: 151 }), /копию/);
    assert.equal(store.getState().project, p);
    Object.assign(api, {
      save: async () => {
        store.getState().setProjectName('Ручная правка');
        return {};
      },
    });
    await assert.rejects(edit('song_settings', { bpm: 144 }), /изменился/);
    assert.equal(store.getState().project.bpm, p.bpm);
    assert.equal(room.getState().busy, undefined);
  } finally {
    Reflect.deleteProperty(globalThis, 'window');
  }
});
test('A soundtrack draft has editable keys at musical boundaries and references only generated track ids', async () => {
  const { focusRange, productionScene } = await import('../src/playground/production');
  const { defaultCompositionConfig } = await import('../src/audio/autocomposer/types');
  const { composeSongAsync } = await import('../src/audio/autocomposer/engine');
  const song = await composeSongAsync(
    defaultCompositionConfig({ targetBars: 32, bpm: 140, genre: 'drift_phonk', seed: 'test', mode: 'fast' }),
  );
  const { createEmptyProject, createClipDefaults } = await import('../src/shared/defaults');
  const p = createEmptyProject();
  p.tracks[0].name = 'Kick';
  p.tracks[0].clips = [createClipDefaults('kick', 'Kick', 1, 1)];
  const scene = productionScene(song, p, '9:16', 'Тест');
  assert.equal(scene.aspect, '9:16');
  assert.equal(scene.fxFlash, 0);
  assert.ok(scene.layers.some((l) => l.type === 'text' && l.text === 'Тест'));
  assert.ok(scene.layers.some((l) => l.sourceTrackId === p.tracks[0].id));
  const k = scene.keyframes!;
  assert.ok(k.length >= 2 * song.sections.length);
  assert.ok(k.every((f, i) => f.timeSec < song.durationSeconds && (!i || f.timeSec > k[i - 1].timeSec)));
  const { beat, beats } = focusRange(song);
  assert.ok(beat + beats <= song.totalBeats);
  assert.ok(k.some((f) => Math.abs(f.timeSec - (beat * 60) / 140) < 0.001));
});
