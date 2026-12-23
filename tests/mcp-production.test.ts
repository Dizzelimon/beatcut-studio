import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AudioFolders, MAX_IMPORT_BYTES } from '../electron/playground/audioFolder';
import { execute, revision } from '../src/playground/run';
import { checkTool, type Request } from '../src/shared/playground';
import { resolveBatchArgs } from '../src/shared/batch';
import { useProjectStore as store } from '../src/store/useProjectStore';

const call = (name: string, args: Request['args'], mode: Request['mode'] = 'auto') =>
  execute({ id: 'mcp-stage1', client: 'Codex', mode, name, args }, new AbortController().signal);

test('Large batches reference new tracks and MIDI clips, dry-run, rollback and undo atomically', async () => {
  store.getState().newProject();
  const prior = store.getState().project;
  const rev = revision();
  const steps = [
    { new_track: { type: 'melody', name: 'Lead' } },
    { write_midi: { trackId: '$0.trackId', bars: 1, notes: [{ midi: 60, velocity: 0.9, startStep: 0, lengthSteps: 4 }] } },
    { synth: { clipId: '$1.clipId', oscillator: { wave: 'square' }, unison: 4 } },
    ...Array.from({ length: 497 }, (_, i) => ({ track: { trackId: '$0.trackId', pan: i % 2 ? 0.3 : -0.3 } })),
  ];
  const preview = await call('batch', { revision: rev, steps, dryRun: true }) as { dryRun: boolean; committed: boolean };
  assert(preview.dryRun && !preview.committed);
  assert.equal(store.getState().project, prior);
  assert.equal(revision(), rev);
  await assert.rejects(call('batch', { revision: rev, steps: [...steps.slice(0, 3), { clip: { clipId: '$50.clipId', gain: 1 } }] }), /forward/);
  assert.equal(store.getState().project, prior);
  await assert.rejects(call('batch', { revision: rev, steps, maxOperations: 499 }), /limit/);
  const result = await call('batch', { revision: rev, steps }) as { committed: boolean; result: { results: { trackId: string }[] } };
  assert(result.committed);
  const lead = store.getState().project.tracks.find(t => t.id === result.result.results[0].trackId)!;
  assert.equal(lead.clips[0].midiData?.patch.oscillators[0].wave, 'square');
  assert.equal(lead.clips[0].midiData?.patch.unison, 4);
  assert.equal(store.getState().past.length, 1);
  store.getState().undo();
  assert.equal(store.getState().project, prior);
  store.getState().redo();
  assert.equal(store.getState().project.tracks.at(-1)?.name, 'Lead');
  const thousand = Array.from({ length: 1000 }, (_, i) => ({ track: { trackId: lead.id, pan: i % 2 ? 1 : -1 } }));
  await call('batch', { revision: revision(), dryRun: true, steps: thousand, maxOperations: 1000 });
  assert.throws(() => checkTool('batch', { revision: revision(), steps: [...thousand, ...thousand], maxOperations: 1000 }, 'auto'));
  assert.throws(() => checkTool('batch', { revision: revision(), steps, dryRun: true, takeName: 'draft' }, 'auto'));
  assert.throws(() => checkTool('batch', { revision: revision(), steps: [], dryRun: true }, 'auto'));
});

test('Reference resolution preserves unrelated strings and rejects missing or non-ID results', () => {
  assert.deepEqual(resolveBatchArgs({ name: '$0.clipId', clipId: '$0.clipIds.1' }, [{ clipIds: ['a', 'b'] }]), { name: '$0.clipId', clipId: 'b' });
  assert.throws(() => resolveBatchArgs({ clipId: '$0.clipId' }, [{ clipId: 3 }]));
  assert.throws(() => resolveBatchArgs({ clipId: '$0.constructor' }, [{}]));
});

test('Audio folder grants are per client, bounded, and reject traversal, symlinks, unsupported files and revoked requests', async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'beatcut-audio-test-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const root = path.join(temp, 'allowed');
  await fs.mkdir(root);
  await fs.mkdir(path.join(root, 'nested'));
  await fs.writeFile(path.join(root, 'nested', 'a.wav'), 'RIFFTEST');
  await fs.writeFile(path.join(root, 'a.txt'), 'unapproved');
  await fs.writeFile(path.join(temp, 'other.wav'), 'outside');
  const access = new AudioFolders();
  await assert.rejects(access.read('Codex', 'nested/a.wav'), /Authorize/);
  await access.grant('Codex', root);
  assert.deepEqual((await access.read('Codex', 'nested/a.wav')).bytes, new Uint8Array(Buffer.from('RIFFTEST')));
  await assert.rejects(access.read('Antigravity', 'nested/a.wav'), /Authorize/);
  for (const bad of ['../other.wav', 'nested/../a.wav', path.join(temp, 'other.wav'), 'a.txt', 'C:/other.wav', 'nested\\a.wav'])
    await assert.rejects(access.read('Codex', bad));
  // Junctions work on Windows without elevated symlink privileges.
  await fs.symlink(temp, path.join(root, 'outside'), 'junction');
  await assert.rejects(access.read('Codex', 'outside/other.wav'), /outside/);
  const large = await fs.open(path.join(root, 'large.wav'), 'w');
  await large.truncate(MAX_IMPORT_BYTES + 1);
  await large.close();
  await assert.rejects(access.read('Codex', 'large.wav'), /64 MiB/);
  const epoch = access.epoch;
  access.clear();
  await assert.rejects(access.read('Codex', 'nested/a.wav'), /Authorize/);
  await assert.rejects(access.grant('Codex', root, epoch), /revoked/);
});
