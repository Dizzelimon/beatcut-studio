import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioEngine } from '../src/audio/AudioEngine';
import { createEmptyProject } from '../src/shared/defaults';
import { PreviewBank } from '../src/components/AutoComposer/PreviewBank';
import type { Take } from '../src/components/AutoComposer/session';

const take = (): Take => ({ song: {} as Take['song'], locks: [], files: {} });
const engine = AudioEngine.instance;
function preview(id: string) {
  const project = createEmptyProject();
  project.assets = [{ id } as typeof project.assets[number]];
  engine.registerBuffer(id, {} as AudioBuffer);
  return project;
}

test('Previews reuse pending and finished work, but not changed sounds or discarded buffers', async () => {
  let count = 0;
  const bank = new PreviewBank(async () => preview('asset-' + ++count));
  const a = take(), b = take();
  const first = bank.prepare(a);
  assert.equal(bank.prepare(a), first);
  const initial = await first;
  await bank.prepare(b);
  assert.equal(await bank.prepare({ ...a, locks: ['bass'] }), initial);
  assert.equal(count, 2);
  const edited = { ...a, files: { 'drum:kick': undefined } };
  await bank.prepare(edited);
  assert.equal(engine.hasBuffer('asset-1'), false);
  engine.removeBuffer('asset-3');
  await bank.prepare(edited);
  assert.equal(count, 4);
  bank.retain([b]);
  assert.equal(engine.hasBuffer('asset-2'), true);
  assert.equal(engine.hasBuffer('asset-4'), false);
  bank.retain([]);
  assert.equal(engine.hasBuffer('asset-2'), false);
});

test('A failed or cancelled preview can be retried and late audio is released', async () => {
  let count = 0;
  const bank = new PreviewBank(async () => {
    if (++count === 1) throw Error('load failed');
    return preview('retry-' + count);
  });
  const a = take();
  await assert.rejects(bank.prepare(a), /load failed/);
  const cancelled = bank.prepare(a);
  bank.retain([]);
  const retry = bank.prepare(a);
  await assert.rejects(cancelled, { name: 'AbortError' });
  assert.equal(await bank.prepare(a), await retry);
  assert.equal(engine.hasBuffer('retry-2'), false);
  assert.equal(engine.hasBuffer('retry-3'), true);
  bank.retain([]);
});
