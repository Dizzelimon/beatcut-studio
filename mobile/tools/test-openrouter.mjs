// Production browser bundle + real Java protocol. Only Android OS calls and provider HTTP are simulated.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, delimiter, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { unzipSync, strFromU8 } from 'fflate';

const classes = await mkdtemp(join(tmpdir(), 'beatcut-router-'));
const jar = resolve(process.env.JSON_JAR ?? 'json.jar');
const java = (...args) => execFileSync('java', args, { encoding: 'utf8' });
const provider = process.argv[2] ?? 'OpenRouter';
const direct = provider !== 'OpenRouter';
const sources = ['OpenRouterProtocol', 'KeyProvider', 'GeminiProvider', 'GroqProvider'];
java('-m', 'jdk.compiler/com.sun.tools.javac.Main', '-cp', jar, '-d', classes,
  ...sources.map(name => 'android/app/src/main/java/app/beatcut/mobile/' + name + '.java'),
  'tools/OpenRouterProtocolTest.java', 'tools/KeyProviderTest.java');
const protocol = (provider, ...args) => java('-cp', [jar, classes].join(delimiter),
  ...(direct ? ['app.beatcut.mobile.KeyProviderTest', provider] : ['app.beatcut.mobile.OpenRouterProtocolTest']), ...args).trim();
const pinned = direct ? protocol(provider) : 'test/pinned:free';
const profiles = { [provider]: pinned };
if (provider === 'Groq') profiles.Gemini = protocol('Gemini');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
try {
  const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15000);
  const errors = [], sent = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.exposeFunction('fixtureRequest', async (selected, model, prompt, bpm) => {
    assert.equal(profiles[selected], model);
    sent.push({ model, prompt, bpm });
    return protocol(selected, prompt, model, String(bpm));
  });
  await page.addInitScript(({ direct, profiles }) => {
    const render = OfflineAudioContext.prototype.startRendering;
    OfflineAudioContext.prototype.startRendering = async function () {
      const buffer = await render.call(this);
      if (window.measureDraft) {
        const samples = buffer.getChannelData(0);
        window.activeBars = Array.from({ length: 8 }, (_, bar) =>
          samples.subarray(Math.floor(samples.length * bar / 8), Math.floor(samples.length * (bar + 1) / 8))
            .some(x => Math.abs(x) > .001));
      }
      return buffer;
    };
    for (const [provider, pinned] of Object.entries(profiles)) {
      const s = { connected: false, models: [], checked: 0, job: '', busy: false, notes: '', error: '', retry: 0 };
      window[direct ? 'BeatCut' + provider : 'BeatCutRouter'] = {
        status: includeNotes => JSON.stringify({ ...s, notes: includeNotes ? s.notes : '' }),
        connect(oauth) {
          if (oauth === direct) throw Error('Wrong authentication mode');
          Object.assign(s, { busy: true, job: 'login' });
          setTimeout(() => Object.assign(s, { connected: true, busy: false,
            models: ['openrouter/free', 'bad/paid', pinned], checked: Date.now() }), 100);
        },
        compose(id, model, prompt, bpm) {
          if (s.busy || !s.connected) return false;
          Object.assign(s, { job: id, busy: true, error: '', notes: '' });
          window.fixtureRequest(provider, model, prompt, bpm).then(args => {
            if (id !== s.job || !s.busy) return;
            if (window.failNext) Object.assign(s, { busy: false, error: 'http429', retry: 60000 });
            else Object.assign(s, { busy: false, notes: args });
          });
          return true;
        },
        cancel() { s.busy = false; s.error = 'cancelled'; },
        disconnect() { Object.assign(s, { connected: false, error: '', models: [], notes: '', retry: 0 }); },
      };
    }
  }, { direct, profiles });
  const url = 'http://127.0.0.1:' + server.httpServer.address().port;
  await page.route('**/*', route => route.request().url().startsWith(url + '/') ? route.continue() : route.abort());
  await page.goto(url);
  const button = name => page.getByRole('button', { name, exact: true });
  const panel = page.locator('.router-producer');
  const download = async name => {
    const event = page.waitForEvent('download');
    await button(name).click();
    const files = unzipSync(await readFile(await (await event).path()));
    const project = JSON.parse(strFromU8(files[Object.keys(files).find(key => key.endsWith('.bcut'))]));
    return { project, files };
  };
  await button('Фонк-ремикс').first().click();
  await page.locator('.clip-tile').first().waitFor();
  await page.locator('.project-title').click();
  await button('Сохранить').click();
  await page.getByText('Проект сохранён на этом устройстве.', { exact: false }).first().waitFor();
  const original = await download('ZIP для переноса на ПК');
  await button('Продюсер').click();
  const selector = panel.getByLabel('Провайдер ИИ');
  if (direct) await selector.selectOption(provider);
  await button(direct ? 'Ввести свой ключ' : 'Войти в OpenRouter').click();
  await button('Первый тест').click();
  const models = panel.getByRole('combobox', { name: direct ? 'Модель с поддержкой инструментов' : 'Бесплатная модель' });
  assert.equal(await models.locator('option').count(), direct ? 1 : 2);
  await models.selectOption(pinned);
  const prompt = await panel.locator('textarea').inputValue();
  const send = button('Отправить и создать 8 тактов');
  assert.equal(sent.length, 0);
  await send.click();
  await page.setViewportSize({ width: 844, height: 390 });
  await page.setViewportSize({ width: 390, height: 844 });
  await button('Слушать черновик').waitFor();
  assert.deepEqual(sent, [{ model: pinned, prompt, bpm: 142 }]);
  assert.equal(await panel.locator('.router-part').count(), 4);
  const take = await download('ZIP черновика');
  assert.ok(take.project.name.startsWith(provider));
  assert.notEqual(take.project.id, original.project.id);
  assert.deepEqual(take.project.assets, []);
  assert.equal(take.project.bpm, 142);
  assert.equal(take.project.tracks.length, 4);
  for (const track of take.project.tracks) {
    const c = track.clips[0];
    assert.equal(c.durationBeats, 32);
    assert.equal(c.midiData.bars, 8);
    assert.equal(c.midiData.notes.length, 8);
    assert.equal(c.assetId, 'midi-virtual');
  }
  await page.evaluate(() => { window.measureDraft = true; });
  await button('Слушать черновик').click();
  await panel.getByRole('button', { name: 'Стоп', exact: true }).click();
  assert.deepEqual(await page.evaluate(() => window.activeBars), Array(8).fill(true));
  const pitch = panel.getByLabel('Высота MIDI');
  await pitch.fill('40');
  await pitch.press('Enter');
  await page.waitForFunction(() => document.querySelector('.router-producer input[type=number][max="127"]')?.value === '40');
  const edited = await download('ZIP черновика');
  assert.equal(edited.project.tracks[0].clips[0].midiData.notes[0].midi, 40);
  assert.deepEqual(edited.project.tracks.slice(1), take.project.tracks.slice(1));
  await page.evaluate(() => { window.failNext = true; });
  await send.click();
  await panel.getByText(direct ? /Лимит запросов/ : /Лимит OpenRouter/).waitFor();
  assert.ok(await send.isDisabled());
  assert.equal(sent.length, 2);
  const drafts = panel.getByLabel('Последние 8 черновиков');
  if (provider === 'Groq') {
    await page.evaluate(() => { window.failNext = false; });
    await selector.selectOption('Gemini');
    assert.equal(await panel.locator('textarea').inputValue(), '');
    assert.ok(await send.isDisabled());
    await button('Ввести свой ключ').click();
    await panel.locator('textarea').fill('independent second take');
    await send.click();
    await drafts.locator('option').nth(1).waitFor({ state: 'attached' });
    const another = await download('ZIP черновика');
    assert.notEqual(another.project.id, edited.project.id);
    assert.ok(another.project.name.startsWith('Gemini'));
    assert.deepEqual(sent[2], { model: profiles.Gemini, prompt: 'independent second take', bpm: 142 });
    await selector.selectOption('Groq');
    await panel.getByText(/Лимит запросов/).waitFor();
    assert.ok(await send.isDisabled());
    await drafts.selectOption(edited.project.id);
    assert.deepEqual((await download('ZIP черновика')).project, edited.project);
  }
  await button('Отключить').click();
  await button('Проект').click();
  await page.locator('.project-title').click();
  const after = await download('ZIP для переноса на ПК');
  assert.deepEqual(after, original);
  await page.reload();
  await page.locator('.clip-tile').first().waitFor();
  await button('Продюсер').click();
  await button('ZIP черновика').waitFor();
  await drafts.selectOption(edited.project.id);
  assert.deepEqual((await download('ZIP черновика')).project, edited.project);
  assert.equal(sent.length, provider === 'Groq' ? 3 : 2);
  assert.deepEqual(errors, []);
  console.log(provider, 'mock authentication and provider → one request across resize → 4 live MIDI tracks / 8 bars → playback, pitch edit, 429, disconnect, reload. Original project and WAVs identical.');
} finally {
  await browser.close();
  server.httpServer.close();
  await rm(classes, { recursive: true, force: true });
}
