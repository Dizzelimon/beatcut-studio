// Runs in a disposable profile. No client executables, pre-existing projects or real account files are used.
const { app, BrowserWindow, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const work = process.env.BEATCUT_TEST_PROFILE;
assert(work && path.basename(work).startsWith('beatcut-window-'));
assert.equal(process.env.CODEX_HOME, path.join(work, '.codex'));
app.setPath('home', work);
app.setPath('userData', work);
app.setPath('sessionData', work);
app.disableHardwareAcceleration();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(test, ms = 12000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const value = await test();
    if (value) return value;
    await sleep(120);
  }
  throw Error('Timed out waiting for ' + String(test).slice(0, 100));
}
let id = 0;
const report = [];
async function run() {
  await app.whenReady();
  const win = await waitFor(() => BrowserWindow.getAllWindows()[0]);
  const js = (source) => win.webContents.executeJavaScript(source, true);
  await waitFor(
    () =>
      !win.webContents.isLoading() &&
      js('Boolean(window.bcut?.studio && document.querySelector(".bc-desktop-bar"))'),
  );
  assert.equal(app.getPath('home'), work);
  await js('document.querySelector(\'button[aria-label="Настройки и оформление"]\').click()');
  const selector = 'dialog[open][aria-labelledby="settings-modal-title"] select';
  await waitFor(() => js('Boolean(document.querySelector(' + JSON.stringify(selector) + '))'));
  for (const [code, title] of [['en', 'Settings and interface'], ['es', 'Ajustes e interfaz'], ['ru', 'Настройки и интерфейс']]) {
    await js(`(() => {
      const picker = document.querySelector(${JSON.stringify(selector)});
      picker.value = "${code}";
      picker.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await waitFor(() => js(`document.documentElement.lang === "${code}" &&
      localStorage.getItem('beatcut.language') === "${code}" &&
      document.getElementById('settings-modal-title').textContent.trim() === "${title}"`));
  }
  await js('document.querySelector(\'button[aria-label="Закрыть настройки"]\').click()');
  report.push('Settings language switch and saved selection · EN, ES, RU OK.');
  const studio = (method, ...args) => js('window.bcut.studio.' + method + '(...' + JSON.stringify(args) + ')');
  const state = await studio('configure', true, 'auto');
  assert(state.running, 'The local MCP server must start');
  assert.equal(new URL(state.url).hostname, '127.0.0.1');
  for (const name of ['Codex', 'Antigravity']) await studio('config', name, true);
  const toml = fs.readFileSync(path.join(work, '.codex', 'config.toml'), 'utf8');
  const ag = JSON.parse(fs.readFileSync(path.join(work, '.gemini', 'config', 'mcp_config.json'), 'utf8'))
    .mcpServers.beatcut;
  const headers = [toml.match(/Authorization = "(Bearer [a-z0-9]+)"/)[1], ag.headers.Authorization];
  assert(headers[0] !== headers[1] && ag.serverUrl === state.url && toml.includes(state.url));
  async function rpc(i, method, params = {}) {
    const response = await fetch(state.url, {
      method: 'POST',
      headers: {
        Authorization: headers[i],
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
    });
    assert.equal(response.status, 200);
    const packet = await response.json();
    if (packet.error) throw Error(packet.error.message);
    return packet.result;
  }
  async function call(i, name, args = {}) {
    const value = await rpc(i, 'tools/call', { name, arguments: args });
    if (value.isError) throw Error(name + ' · ' + value.content[0].text);
    return JSON.parse(value.content[0].text);
  }
  const project = () => call(0, 'project');
  const edit = async (name, args) => call(0, name, { ...args, revision: (await project()).revision });
  const initial = await project(),
    trackId = initial.tracks[0].id;
  const tools = (await rpc(0, 'tools/list')).tools;
  assert(tools.find((t) => t.name === 'producer_inbox'));
  const song = await edit('compose', {
    seed: 'windows-production',
    bars: 8,
    mode: 'fast',
    genre: 'drift_phonk',
    prompt: 'диалог инструментов',
    autoMix: true,
    sceneAspect: '9:16',
    sceneTitle: 'Studio',
    takeName: 'Production',
  });
  assert(song.takeId && song.result.scene === '9:16' && song.result.balance.afterLufs > -69);
  const silence = await call(1, 'measure_take', { takeId: song.takeId, ...song.result.focus });
  assert(
    silence.before.lufs <= -69 && silence.after.lufs > -69,
    'Compare a generated take against an empty session',
  );
  assert.equal((await project()).revision, initial.revision, 'Composition must stay isolated');
  report.push(
    'Draft with AutoComposer, local balance, portrait scene and measured comparison against silence OK.',
  );
  await edit('batch', { steps: [{ song_settings: { bpm: 127 } }, { track: { trackId, name: 'MCP-CHECK-127' } }] });
  await edit('write_midi', {
    trackId,
    bars: 1,
    notes: [
      { midi: 60, velocity: 0.8, startStep: 0, lengthSteps: 4 },
      { midi: 67, velocity: 0.7, startStep: 6, lengthSteps: 3 },
    ],
  });
  const before = await call(1, 'analyze', { beats: 4 });
  assert(before.lufs > -65 && before.notes === 2);
  const draft = await edit('range_edit', { trackId, from: 1, to: 3, operation: 'mute', takeName: 'Quiet' });
  const measure = await call(1, 'measure_take', { takeId: draft.takeId, beats: 4 });
  assert(
    measure.after.energy100ms.some((v, i) => v < measure.before.energy100ms[i] - 6),
    'The quiet passage must affect the audio',
  );
  assert.equal(measure.after.notes, 1, 'MIDI analysis must ignore the muted region and cropped notes');
  const files = await js('window.bcut.versions.list()');
  assert(
    files.versions.some((v) => v.kind === 'take') &&
      files.versions.filter((v) => v.kind === 'before').length === 2,
  );
  report.push(
    'Windows Electron: renderer + preload + main, ' +
      tools.length +
      ' tools, MIDI mix and draft comparison, ' +
      files.versions.length +
      ' checkpoints.',
  );
  await js('document.querySelector("button[aria-label=Продюсер]").click()');
  await waitFor(() => js('Boolean(document.querySelector(".bc-producer"))'));
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(work, 'test.mp3') });
  const exported = call(0, 'export_file', { format: 'mp3' }).catch((error) => ({ error: error.message }));
  await waitFor(() =>
    js(
      '(()=>{const b=Array.from(document.querySelectorAll("dialog[open] button")).find(b=>b.innerText.trim()==="Подтвердить");if(!b)return false;b.click();return true})()',
    ),
  );
  const saved = await exported;
  assert(saved.saved && fs.statSync(path.join(work, 'test.mp3')).size > 1000, 'MP3 output');
  // Keep the first instrument as a timed reference while the second starts later.
  await edit('write_midi', {
    trackId: initial.tracks[1].id,
    bars: 2,
    notes: [{ midi: 49, velocity: 0.88, startStep: 18, lengthSteps: 4 }],
  });
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(work, 'tracks.zip') });
  const stems = call(1, 'export_file', { format: 'stems' }).catch((error) => ({ error: error.message }));
  await waitFor(() =>
    js(
      '(()=>{const b=Array.from(document.querySelectorAll("dialog[open] button")).find(b=>b.innerText.trim()==="Подтвердить");if(!b)return false;b.click();return true})()',
    ),
  );
  const ready = await stems;
  assert(ready.saved, 'WAV stems · ' + JSON.stringify(ready));
  const zip = require('fflate').unzipSync(fs.readFileSync(path.join(work, 'tracks.zip')));
  const meta = JSON.parse(Buffer.from(zip['BeatCut.json']).toString('utf8'));
  assert.equal(meta.files.length, 2);
  const [first, second] = meta.files.map((n) => Buffer.from(zip[n]));
  assert.equal(first.length, second.length);
  assert.equal(first.length, 44 + 4 * Math.ceil((meta.endBeat * (60 / 127) + meta.tailSeconds) * meta.sampleRate));
  function peakIn(buf, from, to) {
    let peak = 0;
    for (
      let i = 44 + 4 * Math.floor(from * meta.sampleRate);
      i < 44 + 4 * Math.floor(to * meta.sampleRate);
      i += 4
    )
      peak = Math.max(peak, Math.abs(buf.readInt16LE(i)));
    return peak;
  }
  assert(
    peakIn(first, 0, 0.5) > 100 && peakIn(second, 0, 0.5) < 5 && peakIn(second, 2, 2.7) > 100,
    'Aligned isolated stems',
  );
  await js('window.dispatchEvent(new CustomEvent("beatcut:desk",{detail:6}))');
  await waitFor(() => js('!!document.querySelector(".bc-desk[open]")'));
  const layout = await js(
    '(()=>{const nav=document.querySelector(".bc-desk nav");return [nav.scrollWidth<=nav.clientWidth+1, nav.querySelectorAll("button").length,!!document.querySelector(\'.bc-desk select option[value="0.5"]:checked\')]})()',
  );
  assert.deepEqual([...layout], [true, 7, true]);
  await js('document.querySelector(".bc-desk").close()');
  report.push('Windows WAV ZIP · two isolated and aligned instruments, 7 tabs and voice MIDI grid OK.');
  const locked = await studio('configure', true, 'observer');
  assert(locked.running);
  assert.equal(locked.url, state.url);
  assert(locked.seen.Codex && locked.seen.Antigravity, 'Switching access must keep the active listener');
  for (const i of [0, 1]) {
    const p = await call(i, 'project');
    assert.equal(p.bpm, 127);
    assert.equal(p.tracks[0].name, 'MCP-CHECK-127');
    const list = await rpc(i, 'tools/list');
    assert(list.tools.every((t) => t.annotations.readOnlyHint));
    await assert.rejects(call(i, 'song_settings', { bpm: 110, revision: p.revision }));
  }
  await studio('configure', false, 'observer');
  assert(!(await studio('state')).running);
  report.push(
    'Two separate local MCP credentials, 127 BPM, observer isolation, producer UI, approved MP3 and disconnect OK.',
  );
  fs.writeFileSync(path.join(work, 'verified.txt'), report.join('\n'));
}
const timer = setTimeout(() => app.exit(2), 100000);
app.on('render-process-gone', () => app.exit(3));
require(path.resolve('dist-electron/main.js'));
run()
  .then(() => {
    clearTimeout(timer);
    app.exit(0);
  })
  .catch((e) => {
    console.error(String(e.message).replace(/[a-f0-9]{64}/g, '[redacted]'), e.stack?.split('\n').slice(-2));
    app.exit(1);
  });
