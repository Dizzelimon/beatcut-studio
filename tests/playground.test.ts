import assert from 'node:assert/strict';
import test from 'node:test';
import { BeatCutServer, makeKeys } from '../electron/playground/server';
import { checkTool, tools } from '../src/shared/playground';
test('MCP requires the right local key and origin, handles initialization and validates requests', async (t) => {
  const keys = makeKeys(),
    calls: string[] = [];
  const server = new BeatCutServer(keys, async (req) => {
    calls.push(req.client);
    return { ok: true, data: { bpm: 140 } };
  });
  t.after(() => server.stop());
  const { url } = await server.listen('observer', 0);
  const send = (method: string, params = {}, head: Record<string, string> = {}, id: number | null = 1) =>
    fetch(url, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + keys.Codex,
        'content-type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...head,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: id ?? undefined, method, params }),
    });
  assert.equal((await send('initialize', {}, { Origin: 'https://example.com' })).status, 403);
  assert.equal((await send('initialize', {}, { Authorization: 'Bearer x' })).status, 401);
  assert.equal(
    (await (await send('initialize', { protocolVersion: '2025-03-26' })).json()).result.protocolVersion,
    '2025-03-26',
  );
  assert.equal((await send('notifications/initialized', {}, {}, null)).status, 202);
  const list = (await (await send('tools/list')).json()).result.tools;
  assert(list.some((x: { name: string }) => x.name === 'project'));
  assert(list.every((x: { annotations: { readOnlyHint: boolean } }) => x.annotations.readOnlyHint));
  for (const data of [
    { name: 'shell' },
    { name: 'project', arguments: { path: 'x' } },
    { name: 'clips', arguments: { limit: 0 } },
  ])
    assert.equal((await (await send('tools/call', data)).json()).error.code, -32602);
  assert.equal(
    (await (await send('tools/call', { name: 'project' }, { Authorization: 'Bearer ' + keys.Antigravity })).json())
      .result.isError,
    false,
  );
  assert.deepEqual(calls, ['Antigravity']);
});
test('Every tool has a unique name and read-only mode rejects all edits', () => {
  assert.equal(new Set(tools.map((t) => t.name)).size, tools.length);
  for (const tool of tools)
    if (tool.access !== 'read') assert.throws(() => checkTool(tool.name, {}, 'observer'), /наблюдение/);
});
