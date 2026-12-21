import test from 'node:test';
import assert from 'node:assert/strict';
import { directModels, readRouter, requestDraft, type RouterBridge } from '../mobile/src/core/openRouter';

for (const name of Object.keys(directModels) as (keyof typeof directModels)[]) {
  test(name + ' requires its own tool check and exact model, with no fallback when blocked', async () => {
    const model = directModels[name];
    const state = { connected: true, checked: 0, busy: false, models: [...Object.values(directModels),
      'openrouter/free', 'paid', 'x/y:free'], retry: 0, job: '', error: '', notes: '' };
    let calls = 0;
    const bridge: RouterBridge = {
      status: () => JSON.stringify(state),
      compose(id, selected) {
        assert.equal(selected, model);
        calls++;
        state.job = id;
        state.error = 'http403';
        return true;
      },
      check() {}, disconnect() {}, cancel() {}, connect() {}, keys() {},
    };
    const run = (selected: string) => requestDraft(bridge, selected, 'kick', 142, 'source', 1,
      new AbortController().signal, name);
    assert.deepEqual(readRouter(bridge, false, name).models, [model]);
    await assert.rejects(run(model), /tools/);
    state.checked = Date.now();
    for (const other of state.models.filter(id => id !== model)) await assert.rejects(run(other), /unavailable/);
    state.retry = 60000;
    await assert.rejects(run(model), /unavailable/);
    assert.equal(calls, 0);
    state.retry = 0;
    await assert.rejects(run(model), /http403/);
    assert.equal(calls, 1);
  });
}
