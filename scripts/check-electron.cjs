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
  const loaded = await js(`(async () => {
    const api = window.bcut.player;
    const id = crypto.randomUUID();
    try {
      const device = await api.open(id,{driver:'WASAPI',device:'',buffer:512},false);
      await api.append(id,0,480,new Float32Array(960).fill(.025));
      await api.start(id,{frame:25,a:0,b:0,gain:.75});
      const status = await api.control(id,{op:'status'});
      return [device.name, device.rate, device.block, status.position];
    } finally { await api.close(id); }
  })()`);
  assert.deepEqual(loaded, ['offline',48000,512,25]);
  report.push('Electron to standalone JUCE player · offline stereo PCM and status OK.');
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
  await js(`document.querySelector('[data-mode=edit]').click()`);
  await waitFor(() => js(`!!document.querySelector('.workspace-cut .bc-monitor') &&
    document.querySelector('.bc-editor').clientWidth === document.querySelector('.workspace').clientWidth`));
  await js(`document.querySelector('[data-dock-slot=left] .workspace-close').click()`);
  await js(`document.querySelector('[data-mode=sound]').click()`);
  await waitFor(() => js(`!!document.querySelector('.bc-tab-strip') && !!document.querySelector('[data-dock-slot=left]')`));
  await js(`document.querySelector('[data-mode=edit]').click()`);
  await waitFor(() => js(`!!document.querySelector('.bc-monitor') && !document.querySelector('[data-dock-slot=left]')`));
  await js(`document.querySelector('[data-mode=sound]').click()`);
  await waitFor(() => js(`!!document.querySelector('.bc-tab-strip')`));
  report.push('Edit and Audio, full-width timeline and independent dock visibility OK.');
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
  // Phase 1: actual imported/decoded audio, transactional MCP editing and native project lifecycle.
  await studio('configure', true, 'auto');
  const confirm = async (promise) => {
    const task = promise.catch(error => ({ error: error.message }));
    await waitFor(() => js(
      '(()=>{const b=Array.from(document.querySelectorAll("dialog[open] button")).find(b=>b.innerText.trim()==="Подтвердить");if(!b)return false;b.click();return true})()',
    ));
    const result = await task;
    assert(!result.error, result.error);
    return result;
  };
  dialog.showMessageBox = async () => ({ response: 1 });
  const old = await project();
  await confirm(edit('new_project', { name: 'Production import fixture' }));
  const blank = await project();
  assert.notEqual(blank.projectId, old.projectId);
  assert.equal((await call(1, 'project')).projectId, blank.projectId);
  assert.equal((await studio('state')).url, state.url);
  const targetTrack = blank.tracks[0].id;
  const audioDir = path.join(work, 'audio-input');
  fs.mkdirSync(audioDir);
  const ffmpeg = require('ffmpeg-static');
  const spawn = require('node:child_process').spawnSync;
  // Generate a 440 Hz reference signal; every format is encoded by real FFmpeg.
  for (const ext of ['wav', 'flac', 'mp3', 'ogg']) {
    const rendered = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1.5', '-y', path.join(audioDir, 'tone.' + ext)], { encoding: 'utf8' });
    assert.equal(rendered.status, 0, rendered.stderr);
  }
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [audioDir] });
  await assert.rejects(edit('import_audio', { relativePath: 'tone.wav' }));
  await confirm(edit('authorize_audio_folder', {}));
  await assert.rejects(call(1, 'import_audio', { revision: (await project()).revision, relativePath: 'tone.wav' }));
  await assert.rejects(edit('import_audio', { relativePath: '../tone.wav' }));
  const assetCount = (await call(0, 'catalog', { kind: 'assets' })).total;
  const initialRevision = (await project()).revision;
  await assert.rejects(edit('import_audio_batch', { files: [{ relativePath: 'tone.wav', trackId: targetTrack }, { relativePath: 'missing.wav' }] }));
  assert.equal((await project()).revision, initialRevision);
  assert.equal((await call(0, 'catalog', { kind: 'assets' })).total, assetCount);
  const imported = await edit('import_audio_batch', { files: ['wav', 'flac', 'mp3', 'ogg'].map((ext, i) => ({ relativePath: 'tone.' + ext, ...(i === 0 ? { trackId: targetTrack, beat: 0 } : {}) })) });
  const assets = imported.result.files;
  assert.equal(assets.length, 4);
  for (const entry of assets) {
    const meta = await call(0, 'get_audio_metadata', { assetId: entry.assetId });
    assert(meta.durationSeconds > 1.4 && meta.durationSeconds < 1.7 && meta.sampleRate >= 44100);
    assert(!('path' in meta));
  }
  await edit('replace_audio', { clipId: assets[0].clipId, assetId: assets[1].assetId });
  const source = await call(0, 'inspect', { clipId: assets[0].clipId });
  assert.equal(source.assetId, assets[1].assetId);
  const signalReport = await call(0, 'analyze', { trackId: targetTrack, beats: 2 });
  assert(Math.abs(signalReport.dominantHz - 440) < 15 && signalReport.lufs > -50, JSON.stringify(signalReport));
  const wavPath = path.join(work, 'range.wav');
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: wavPath });
  await confirm(call(0, 'export_audio', { format: 'wav', trackId: targetTrack, beat: 0, beats: 2 }));
  const exportedRange = fs.readFileSync(wavPath);
  assert.equal(exportedRange.toString('ascii', 0, 4), 'RIFF');
  assert(peakIn(exportedRange, 0.1, 0.5) > 500, 'Export contains the imported signal');
  const excerpt = rpc(0, 'tools/call', { name: 'audio_excerpt', arguments: { trackId: targetTrack, seconds: 10 } });
  await waitFor(() => js(
    '(()=>{const b=Array.from(document.querySelectorAll("dialog[open] button")).find(b=>b.innerText.trim()==="Подтвердить");if(!b)return false;b.click();return true})()',
  ));
  const clipAudio = (await excerpt).content[0];
  assert.equal(clipAudio.type, 'audio');
  const pcm = Buffer.from(clipAudio.data, 'base64');
  assert.equal(pcm.toString('ascii', 0, 4), 'RIFF');
  assert.equal(pcm.length, 44 + 44100 * 10 * 4);
  report.push('Four real audio formats, private folder grants, failed batch rollback, real 440 Hz analysis, range export and 10-second audio response OK.');
  const projectPath = path.join(work, 'production.bcut');
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: projectPath });
  await confirm(edit('save_project', {}));
  const savedDoc = JSON.parse(fs.readFileSync(projectPath, 'utf8'));
  assert.equal(savedDoc.id, blank.projectId);
  assert(savedDoc.assets.some(a => a.generatedFile));
  const copyPath = path.join(work, 'production-copy.bcut');
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: copyPath });
  await confirm(edit('duplicate_project', { name: 'Independent copy' }));
  const copy = JSON.parse(fs.readFileSync(copyPath, 'utf8'));
  assert.notEqual(copy.id, blank.projectId);
  assert.equal((await project()).projectId, blank.projectId);
  const snap = await confirm(edit('project_backup', { name: 'Production backup' }));
  const versions = await call(0, 'project_versions');
  assert(versions.items.some(v => v.id === snap.version.id && v.projectId === blank.projectId));
  await edit('song_settings', { name: 'Changed' });
  await confirm(edit('restore_version', { versionId: snap.version.id }));
  assert.equal((await project()).name, 'Production import fixture');
  assert.equal((await call(1, 'project')).projectId, blank.projectId);
  await assert.rejects(edit('import_audio', { relativePath: 'tone.wav' }));
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [copyPath] });
  await confirm(edit('open_project', {}));
  assert.equal((await project()).projectId, copy.id);
  assert.equal((await call(1, 'project')).projectId, copy.id);
  assert.equal((await studio('state')).url, state.url);
  const reopened = await call(0, 'analyze', { trackId: targetTrack, beats: 2 });
  assert(Math.abs(reopened.dominantHz - 440) < 15 && Math.abs(reopened.lufs - signalReport.lufs) < 0.2);
  report.push('Save, independent copy with new identity, persistent backup, restored and reopened audio and same two MCP connections OK.');
  // Existing synthesis and effects are now directly editable through the production MCP tools.
  const instrument = await edit('create_instrument', { trackId: targetTrack, beat: 4, name: 'Preset check', bars: 1,
    notes: [{ midi: 36, velocity: 0.9, startStep: 0, lengthSteps: 8 }],
    patch: { oscillator: { wave: 'square' }, cutoffHz: 1800, unison: 2, delay: 0, reverb: 0 } });
  const instrumentId = instrument.result.clipId;
  const patch = await call(0, 'get_instrument_parameters', { clipId: instrumentId });
  const presetPath = path.join(work, 'instrument.bcpreset');
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: presetPath });
  await confirm(edit('save_instrument_preset', { clipId: instrumentId, name: 'Preset check' }));
  assert(fs.statSync(presetPath).size > 100);
  await edit('update_instrument', { clipId: instrumentId, cutoffHz: 400 });
  assert.equal((await call(0, 'get_instrument_parameters', { clipId: instrumentId })).patch.cutoffHz, 400);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [presetPath] });
  await edit('load_instrument_preset', { clipId: instrumentId });
  assert.deepEqual((await call(0, 'get_instrument_parameters', { clipId: instrumentId })).patch, patch.patch);
  const drySynth = await call(0, 'analyze', { trackId: targetTrack, beat: 4, beats: 2 });
  await edit('create_effect_chain', { trackId: targetTrack, effects: [{ presetId: 'telephone', intensity: 1 }] });
  const wetSynth = await call(0, 'analyze', { trackId: targetTrack, beat: 4, beats: 2 });
  assert(Math.abs(drySynth.lufs - wetSynth.lufs) > 0.5 || Math.abs(drySynth.dominantHz - wetSynth.dominantHz) > 20,
    'Effect chain must audibly change the measured signal');
  await edit('update_effect_chain', { trackId: targetTrack, effects: [] });
  const cleanSynth = await call(0, 'analyze', { trackId: targetTrack, beat: 4, beats: 2 });
  assert(Math.abs(drySynth.lufs - cleanSynth.lufs) < 0.25, 'Removing chain restores the signal');
  const instrumentPath = path.join(work, 'instrument.wav');
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: instrumentPath });
  await confirm(call(0, 'render_instrument', { clipId: instrumentId, format: 'wav', beats: 2 }));
  assert(peakIn(fs.readFileSync(instrumentPath), 0.1, 0.5) > 500);
  const selectionPath = path.join(work, 'selection.wav');
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: selectionPath });
  await confirm(call(0, 'render_selection', { clipIds: [assets[0].clipId, instrumentId], format: 'wav', beat: 0, beats: 6 }));
  const selectionWav = fs.readFileSync(selectionPath);
  assert(peakIn(selectionWav, 0.1, 0.5) > 500 && peakIn(selectionWav, 2.1, 2.5) > 500);
  report.push('Editable instrument creation, portable preset file round trip, measured insert effect and removed effect, instrument and clip selection rendering OK.');
  await edit('update_instrument', {clipId:instrumentId, unison:1, drive:0, reverb:0, chorus:0, filterEnv:0,
    quad:{osc1Wave:'sine',osc1Tune:24,quality:'2x',filterA:'off'}});
  const quadMeasure=()=>call(0,'analyze',{trackId:targetTrack,beat:4,beats:2});
  const quadTone=await quadMeasure();
  assert(Math.abs(quadTone.dominantHz-261.63)<16 && quadTone.lufs>-60, JSON.stringify(quadTone));
  // Measure the live node in the renderer before any mixer processing.
  await js(`(()=>{
    const connect = AudioWorkletNode.prototype.connect;
    AudioWorkletNode.prototype.connect=function(...args){
      if(this.context instanceof AudioContext && this.numberOfInputs===0){
        const meter=this.context.createAnalyser();
        meter.fftSize=8192;
        connect.call(this,meter);
        window.quadMeter=meter;
      }
      return connect.apply(this,args);
    };
  })()`);
  await call(0,'playback',{action:'play',beat:4});
  const liveHz=await waitFor(()=>js(`(()=>{
    const m=window.quadMeter;
    if(!m)return 0;
    const bins=new Float32Array(m.frequencyBinCount);
    m.getFloatFrequencyData(bins);
    const peak=Math.max(...bins);
    return peak>-65 ? bins.indexOf(peak)*m.context.sampleRate/m.fftSize : 0;
  })()`),3500);
  await call(0,'playback',{action:'stop'});
  assert(Math.abs(liveHz-quadTone.dominantHz)<16, 'Live frequency '+liveHz);
  await js('delete AudioWorkletNode.prototype.connect; delete window.quadMeter');
  const bands=Array.from({length:12},(_,i)=>({hz:i===11?262:60+40*i,gainDb:i===11?-12:0,q:1}));
  await edit('eq',{trackId:targetTrack,bands});
  const eqTone=await quadMeasure();
  assert(quadTone.lufs-eqTone.lufs>8,JSON.stringify(eqTone));
  await edit('eq',{trackId:targetTrack,bands:[],enabled:false});
  await edit('compress',{trackId:targetTrack,manual:true,thresholdDb:-35,ratio:8,attackMs:3,releaseMs:75,kneeDb:4,makeupDb:-8,mix:1});
  const compressed=await quadMeasure();
  await edit('compress',{trackId:targetTrack,mix:0});
  const parallel=await quadMeasure();
  assert(Math.abs(compressed.lufs-parallel.lufs)>1);
  assert(Math.abs(parallel.lufs-quadTone.lufs)<.3);
  await edit('compress',{trackId:targetTrack,enabled:false});
  report.push('Quad live '+liveHz+' Hz, offline '+quadTone.dominantHz+' Hz; 12th bell '+eqTone.lufs+', compressor '+compressed.lufs+', dry '+parallel.lufs+' LUFS.');
  await edit('update_instrument',{clipId:instrumentId,quad:{osc2Wave:'pulse',osc2Level:.22,
    osc3Level:.16,osc3FM:.28,osc4Level:.17,osc4Tune:7,distortion:'fold',amount:.8,
    routes:[{source:'lfo1',target:'osc2Pulse',depth:.25}]}});
  const quadWet=await quadMeasure();
  assert(Math.abs(quadWet.lufs-quadTone.lufs)>.2 || Math.abs(quadWet.dominantHz-quadTone.dominantHz)>15);
  await call(0,'playback',{action:'seek',beat:4});
  await call(0,'playback',{action:'play'});
  await sleep(500);
  await call(0,'playback',{action:'stop'});
  const quadPath=path.join(work,'quad.wav');
  dialog.showSaveDialog=async()=>({canceled:false,filePath:quadPath});
  await confirm(call(0,'render_instrument',{clipId:instrumentId,format:'wav',beats:2}));
  assert(peakIn(fs.readFileSync(quadPath),.1,.5)>300);
  report.push('Quad worklet: '+quadTone.dominantHz+' Hz, dry '+quadTone.lufs+' LUFS, four oscillators + fold '+quadWet.lufs+' LUFS, transport and WAV OK.');
  const quadProject=path.join(work,'quad.bcut');
  dialog.showSaveDialog=async()=>({canceled:false,filePath:quadProject});
  await confirm(edit('save_project_as',{}));
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[quadProject]});
  await confirm(edit('open_project',{}));
  const q2=await quadMeasure();
  assert(Math.abs(q2.lufs-quadWet.lufs)<.1,'Quad save and reopen');
  await edit('create_instrument',{trackId:targetTrack,beat:4,bars:1,name:'Overlap',
    notes:[{midi:69,velocity:1,startStep:0,lengthSteps:8}],
    patch:{quad:{osc1Wave:'sine',filterA:'off'},reverb:0,drive:0,chorus:0}});
  const overlap=await quadMeasure();
  assert(overlap.lufs>q2.lufs+1);
  report.push('Quad .bcut save/reopen and overlapping MIDI clip rendering OK.');
  // Real Electron bridge and C++ player, with a deterministic device-free sink.
  async function selectEngine(name) {
    await js(`document.querySelector('button[aria-label="Настройки и оформление"]').click()`);
    const click = label => js(`(() => {
      const button = Array.from(document.querySelectorAll('dialog[open] button'))
        .find(b=>b.textContent.trim()===${JSON.stringify(label)});
      button?.click();
      return !!button;
    })()`);
    await waitFor(()=>click('Звук и экспорт'));
    await waitFor(()=>click(name));
    await js(`document.querySelector('button[aria-label="Закрыть настройки"]').click()`);
  }
  await selectEngine('JUCE · β');
  await js(`document.querySelector('button[aria-label="Играть (Пробел)"]').click()`);
  await waitFor(()=>js(`document.body.innerText.includes('Нагрузка аудио')`),40000);
  await js(`document.querySelector('button[aria-label="Пауза (Пробел)"]').click()`);
  await waitFor(()=>js(`!!document.querySelector('button[aria-label="Играть (Пробел)"]')`));
  await call(0,'playback',{action:'stop'});
  await selectEngine('Web Audio');
  report.push('JUCE settings, pre-render, streamed PCM, pause and switch back to Web Audio OK.');
  await require('./check-quad.cjs')({call,edit,confirm,dialog,work,report,project,targetTrack,js,waitFor});
  await js(`(()=>{
    const picker=document.querySelector('.instrument-panel select[aria-label="Пресет инструмента"]');
    picker.value=Array.from(picker.options).find(o=>o.text==='Industrial Reese').value;
    picker.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await waitFor(()=>js(`!!document.querySelector('section[aria-label="Quad"] select')`));
  await js(`(()=>{
    const picker=document.querySelector('section[aria-label="Quad"] select');
    picker.value='Matrix';
    picker.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await waitFor(()=>js(`document.querySelectorAll('section[aria-label="Quad"] input[type="range"]').length===2`));
  report.push('Quad editor applied Industrial Reese and displayed its two editable modulation routes.');
  await require('./check-program.cjs')({call,edit,confirm,dialog,work,report,project,js,waitFor});
  await require('./check-reference.cjs')({call,rpc,edit,confirm,dialog,work,report,project,js,waitFor});
  await require('./check-game.cjs')({call,edit,confirm,dialog,work,report,project,js,waitFor});
  if(process.env.GITHUB_ACTIONS==='true')await require('./check-plugins.cjs')({call,edit,confirm,dialog,work,report,project});
  await studio('configure', false, 'observer');
  assert(!(await studio('state')).running);
  report.push(
    'Two separate local MCP credentials, 127 BPM, observer isolation, producer UI, approved MP3 and disconnect OK.',
  );
  fs.writeFileSync(path.join(work, 'verified.txt'), report.join('\n'));
}
const timer = setTimeout(() => app.exit(2), 240000);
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
