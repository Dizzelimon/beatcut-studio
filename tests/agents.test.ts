import assert from 'node:assert/strict';
import test from 'node:test';
import { execute, revision } from '../src/playground/run';
import { room } from '../src/playground/session';
import { useProjectStore as store } from '../src/store/useProjectStore';
import { BeatCutServer, makeKeys } from '../electron/playground/server';
import type { Request } from '../src/shared/playground';
const call = (
  name: string,
  args: Request['args'],
  mode: Request['mode'] = 'auto',
  client: Request['client'] = 'Codex',
  ac = new AbortController(),
) => execute({ name, args, client, mode, id: '1' }, ac.signal);
test('Isolated drafts require a fresh revision, respect locks and can be rejected or cancelled', async () => {
  const p = store.getState().project,
    trackId = p.tracks[0].id,
    args = { trackId, volume: 0.22, revision: revision() };
  await assert.rejects(call('track', args, 'observer'));
  await assert.rejects(call('track', { ...args, volume: NaN }));
  await assert.rejects(call('track', { ...args, revision: 804 }));
  const task = call('track', args, 'assist');
  await new Promise((r) => setImmediate(r));
  assert.equal(store.getState().project, p);
  room.getState().pending!.choose(false);
  await assert.rejects(task);
  const ac = new AbortController(),
    cancel = call('track', args, 'assist', 'Antigravity', ac);
  await new Promise((r) => setImmediate(r));
  ac.abort();
  await assert.rejects(cancel);
  assert.equal(store.getState().project, p);
  await call('collaborate', { action: 'reserve', trackId });
  await assert.rejects(call('track', args, 'auto', 'Antigravity'), /защищена/);
  await call('track', args);
  assert.equal(store.getState().project.tracks[0].volume, 0.22);
  await assert.rejects(call('track', args));
  await call('restore', { revision: revision() });
  assert.equal(store.getState().project, p);
  await call('collaborate', { action: 'release', trackId });
  store.getState().updateTrack(trackId, { locked: true });
  await assert.rejects(call('track', { ...args, revision: revision() }), /защищена/);
  store.getState().undo();
});
test('Two clients through HTTP can hand off tasks and cannot overwrite a manual edit', async (t) => {
  const keys = makeKeys(),
    srv = new BeatCutServer(keys, async (r, s) => {
      try {
        return { ok: true, data: await execute(r, s) };
      } catch (e) {
        return { ok: false, error: String(e) };
      }
    });
  t.after(() => srv.stop());
  const { url } = await srv.listen('auto', 0);
  const send = async (client: keyof typeof keys, name: string, args: object) => {
    const result = await (
      await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + keys[client],
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/call', id: 1, params: { name, arguments: args } }),
      })
    ).json();
    if (result.error || result.result.isError) throw Error('Rejected');
    return JSON.parse(result.result.content[0].text);
  };
  const edit = await send('Codex', 'new_track', { type: 'melody', revision: revision() });
  const trackId = edit.result.trackId;
  await send('Codex', 'collaborate', { action: 'task', text: 'pan' });
  const task = (await send('Antigravity', 'team', {})).board[0];
  await send('Antigravity', 'track', { revision: edit.revision, trackId, pan: 0.62 });
  assert.equal(store.getState().project.tracks.at(-1)?.pan, 0.62);
  await send('Antigravity', 'collaborate', { action: 'done', id: task.id });
  assert.equal((await send('Codex', 'team', {})).board[0].done, true);
  const stale = revision();
  store.getState().setProjectName('Manual');
  await assert.rejects(send('Codex', 'song_settings', { revision: stale, name: 'Lost' }));
  assert.equal(store.getState().project.name, 'Manual');
  for(const mode of ['observer','assist','observer','auto'] as const){
    const changed=srv.switchMode(mode);
    assert.equal(changed.url,url);
    assert.ok(changed.running);
    for(const client of ['Codex','Antigravity'] as const){
      const live=await send(client,'project',{});
      assert.equal(live.revision,revision());
      if(mode==='observer')await assert.rejects(send(client,'song_settings',{revision:live.revision,bpm:120}),/Rejected/);
    }
  }
});
test('MIDI edits are atomic, preserve slide intervals and reject malformed changes', async () => {
  const trackId = store.getState().project.tracks[0].id;
  const write = (name: string, args: Request['args']) => call(name, { revision: revision(), ...args });
  const notes = [{ midi: 60, velocity: 0.72, startStep: 0, lengthSteps: 4, slideTo: 62 }];
  await write('write_midi', { trackId, notes, bars: 1 });
  const p = store.getState().project,
    clipId = p.tracks[0].clips.at(-1)!.id;
  await assert.rejects(write('notes', { action: 'add', clipId, notes: [{ ...notes[0], startStep: 15 }] }));
  assert.equal(store.getState().project, p);
  await write('notes', { action: 'transpose', semitones: -5, clipId });
  const seq = () => store.getState().project.tracks[0].clips.at(-1)!.midiData!;
  assert.equal(seq().notes[0].slideTo, 57);
  assert.equal(seq().notes[0].midi, 55);
  await write('synth', { clipId, oscillator: { wave: 'square' }, unison: 16 });
  assert.equal(seq().patch.unison, 16);
  store.getState().undo();
  assert.equal(seq().patch.oscillators[0].wave, 'triangle');
  const presets = (await call('catalog', { kind: 'sounds' })) as { total: number };
  assert.equal(presets.total, 157);
});
test('Spectrum locates a tone and stereo analysis detects mono cancellation', async () => {
  const { measure } = await import('../src/playground/analysis');
  const left = Float32Array.from({ length: 44100 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 440 * i) / 44100));
  const right = left.map((x) => -x);
  const report = measure(
    {
      getChannelData: (i: number) => (i ? right : left),
      length: left.length,
      sampleRate: 44100,
      numberOfChannels: 2,
    } as AudioBuffer,
    true,
  );
  assert(Math.abs(report.dominantHz - 440) < 12);
  assert(report.bands.mid > 0.95);
  assert(report.monoLossDb < -60);
  assert.equal(report.correlation, -1);
  assert.equal(report.spectrum?.length, 40);
});
test('Pro shortlist makes 20 evaluations for 3 takes in the same tempo, key and length', async () => {
  const { composeSongAsync } = await import('../src/audio/autocomposer/engine');
  const { defaultCompositionConfig } = await import('../src/audio/autocomposer/types');
  const list: import('../src/audio/autocomposer/types').ComposedSong[] = [];
  let progress = 0;
  const best = await composeSongAsync(
    defaultCompositionConfig({ targetBars: 32, genre: 'drift_phonk', seed: 'playground', mode: 'pro' }),
    (p) => {
      if (p.stage.includes('фразы')) progress++;
    },
    undefined,
    undefined,
    list,
  );
  assert.equal(progress, 20);
  assert.equal(list.length, 3);
  assert.equal(best.id, list[0].id);
  assert.equal(new Set(list.map((s) => s.id)).size, 3);
  for (const s of list)
    assert.deepEqual(
      [s.resolvedRoot, s.resolvedScale, s.resolvedBpm, s.totalBars],
      [best.resolvedRoot, best.resolvedScale, best.resolvedBpm, 32],
    );
});
test('Two clients can branch independently, extend a take, and approve a partial merge', async () => {
  const p = store.getState().project,
    trackId = p.tracks[0].id,
    second = p.tracks[1].id;
  const v = revision();
  const a = (await call('track', { trackId, volume: 0.22, revision: v, takeName: 'A' }, 'assist')) as {
    takeId: string;
  };
  const b = (await call(
    'track',
    { trackId: second, volume: 0.38, revision: v, takeName: 'B', fromTakeId: a.takeId },
    'assist',
    'Antigravity',
  )) as { takeId: string };
  assert.equal(store.getState().project, p);
  assert.equal(revision(), v);
  assert.equal(room.getState().takes[0].project.tracks[0].volume, 0.22);
  assert.equal(((await call('takes', {})) as unknown[]).length, 2);
  const apply = call('apply_take', { revision: v, takeId: b.takeId, trackIds: [second] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.getState().project, p);
  room.getState().pending!.choose(true);
  await apply;
  assert.equal(store.getState().project.tracks[1].volume, 0.38);
  assert.equal(store.getState().project.tracks[0], p.tracks[0]);
  store.getState().undo();
  assert.equal(store.getState().project, p);
  store.getState().newProject();
  assert.equal(room.getState().takes.length, 0);
});

test('Two observer keys read the same 127 BPM project without granting write access', async (t) => {
  const keys = makeKeys(), srv = new BeatCutServer(keys, async (r, s) => ({ ok: true, data: await execute(r, s) }));
  t.after(() => srv.stop());
  const { url } = await srv.listen('observer', 0);
  const studio = store.getState();
  studio.setBpm(127);
  studio.updateTrack(studio.project.tracks[0].id, { name: 'MCP-CHECK-127' });
  const before = store.getState().project;
  for (const client of ['Codex', 'Antigravity'] as const) {
    const ask = async (name: string, args: object = {}) => (await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + keys[client], 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    })).json();
    const check = JSON.parse((await ask('project')).result.content[0].text);
    assert.equal(check.bpm, 127);
    assert.equal(check.tracks[0].name, 'MCP-CHECK-127');
    assert.equal((await ask('song_settings', { bpm: 140, revision: check.revision })).error.code, -32602);
    assert.equal(store.getState().project, before);
  }
});
