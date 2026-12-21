// Run against the production WebView bundle, without a test-only API in the app.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
try {
  const page = await browser.newPage({ isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  const cdp = await page.context().newCDPSession(page);
  async function rotate(width, height, angle = 0) {
    const type = { 0: 'portraitPrimary', 90: 'landscapePrimary', 270: 'landscapeSecondary' }[angle];
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 2, mobile: true, screenOrientation: { angle, type },
    });
    await page.waitForFunction(w => innerWidth === w, width);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => screen.orientation.angle), angle);
  }
  const button = name => page.getByRole('button', { name, exact: true });
  const bpm = page.locator('.tempo input');
  const play = page.locator('.transport .primary');
  const ruler = page.locator('.timeline-scroll');
  const dock = page.locator('.mobile-tools');
  const prompt = dock.locator('input[placeholder*="Dubstep"]');
  const url = 'http://127.0.0.1:' + server.httpServer.address().port;
  await page.route('**/*', route => route.request().url().startsWith(url + '/') ? route.continue() : route.abort());
  await page.goto(url);
  await rotate(360, 740);
  if (process.env.BEATCUT_TEST_ZIP) {
    // Optional trusted two-clip test project from an earlier build.
    await button('Открыть проект').waitFor();
    await page.locator('input[accept*="bcut"]').setInputFiles(process.env.BEATCUT_TEST_ZIP);
  } else {
    await button('Фонк-ремикс').first().click();
  }
  await page.locator('.clip-tile').first().waitFor();
  await button('Скрыть сообщение').click();
  const originalBpm = await bpm.inputValue();
  const before = await page.locator('[data-clip]').evaluateAll(nodes => nodes.map(node => node.dataset.clip));
  assert.equal(before.length, 2);
  assert.notEqual(originalBpm, '142');
  await bpm.fill('142');
  await bpm.press('Enter');
  await page.locator('.clip-tile').first().click();
  await button('Петля').click();
  const end = page.getByLabel('Конец петли · доля');
  await end.fill('8');
  await end.press('Enter');
  const zoom = page.getByLabel('Масштаб', { exact: true });
  await zoom.press('ArrowRight');
  await zoom.press('ArrowRight');
  await page.locator('.bar-label').nth(1).press('Enter');
  await page.locator('.page').evaluate(el => el.scrollTop = 0);
  await ruler.evaluate(el => new Promise(resolve => {
    el.addEventListener('scroll', () => resolve(), { once: true });
    el.scrollLeft = 375;
  }));
  const timeline = await ruler.elementHandle();
  const snapshot = () => page.evaluate(() => ({
    name: document.querySelector('.project-title').textContent,
    bpm: document.querySelector('.tempo input').value,
    zoom: document.querySelector('.timeline-main input[type=range]').value,
    cursor: document.querySelector('.timeline-main .section-heading span').textContent,
    loop: [...document.querySelectorAll('.timeline-main input[type=number]')].map(el => el.value),
    selected: [...document.querySelectorAll('[data-selected=true]')].map(el => el.dataset.clip),
    clips: [...document.querySelectorAll('[data-clip]')].map(el => el.dataset.clip),
    undo: !document.querySelector('.topbar .icon-button').disabled,
  }));
  const expected = await snapshot();
  assert.equal(expected.cursor, 'Доля 4.00');
  assert.equal(expected.bpm, '142');
  assert.deepEqual(expected.loop, ['0', '8']);
  assert.deepEqual(expected.selected, [before[0]]);
  assert.ok(expected.undo);
  const sizes = [[860, 360, 90], [860, 360, 270], [1180, 780, 90], [320, 540, 0], [360, 740, 0]];
  async function checkLayout() {
    assert.ok(await timeline.evaluate(el => el.isConnected), 'Timeline remounted');
    assert.ok(await page.evaluate(() => {
      const area = document.querySelector('.page');
      const buttons = document.querySelectorAll('.transport button, .topbar button, .bottom-nav > button');
      return area.scrollWidth <= area.clientWidth && [...buttons].every(button => {
        const r = button.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.width >= 48 && r.height >= 48;
      });
    }), 'Workspace overflow or small tap target');
  }
  for (const size of sizes) {
    await rotate(...size);
    await checkLayout();
    assert.deepEqual(await snapshot(), expected);
  }
  assert.equal(await ruler.evaluate(el => el.scrollLeft), 375);
  await rotate(1180, 780, 90);
  const inspector = page.locator('.timeline-inspector');
  await inspector.evaluate(el => new Promise(resolve => {
    el.addEventListener('scroll', () => resolve(), { once: true });
    el.scrollTop = 100;
  }));
  await rotate(360, 740);
  await rotate(1180, 780, 270);
  assert.equal(await inspector.evaluate(el => el.scrollTop), 100);
  await rotate(360, 740);
  await button('Отменить').click();
  assert.equal(await bpm.inputValue(), originalBpm);
  await button('Повторить').click();
  assert.equal(await bpm.inputValue(), '142');
  await play.click();
  await button('Стоп').waitFor();
  for (const size of sizes) {
    await rotate(...size);
    assert.equal(await play.getAttribute('aria-pressed'), 'true');
    const x = await page.locator('.playhead').evaluate(el => el.style.transform);
    await page.waitForFunction(last => document.querySelector('.playhead').style.transform !== last, x);
    assert.deepEqual(await snapshot(), expected);
  }
  await play.click();
  await button('Выделить всё').click();
  await rotate(860, 360, 90);
  assert.deepEqual((await snapshot()).selected, before);
  await rotate(360, 740);
  assert.deepEqual((await snapshot()).selected, before);
  console.log('Rotation, selection, loop, cursor, scroll, undo/redo and live playback OK');

  async function archive() {
    await page.locator('.project-title').click();
    const download = page.waitForEvent('download');
    await button('ZIP для переноса на ПК').click();
    const zip = await download;
    const entries = unzipSync(await readFile(await zip.path()));
    const doc = Object.keys(entries).find(key => key.endsWith('.bcut'));
    const project = JSON.parse(strFromU8(entries[doc]));
    const waves = Object.keys(entries).filter(key => key.endsWith('.wav'));
    assert.equal(waves.length, 2);
    for (const key of waves) assert.equal(strFromU8(entries[key].subarray(0, 4)), 'RIFF');
    return { zip, project, entries };
  }
  const first = await archive();
  assert.equal(first.project.bpm, 142);
  assert.deepEqual(first.project.tracks.flatMap(track => track.clips.map(clip => clip.id)), before);
  await page.locator('input[accept*="bcut"]').setInputFiles({
    name: 'roundtrip.zip', mimeType: 'application/zip', buffer: await readFile(await first.zip.path()),
  });
  await page.locator('.notice').filter({ hasText: 'открыт' }).waitFor();
  const second = await archive();
  assert.equal(second.project.id, first.project.id);
  assert.equal(second.project.bpm, first.project.bpm);
  assert.deepEqual(second.project.tracks, first.project.tracks);
  for (const key of Object.keys(first.entries).filter(key => key.endsWith('.wav'))) {
    assert.deepEqual(second.entries[key], first.entries[key]);
  }
  console.log('ZIP import/export with two WAVs OK');
  for (const mode of ['Дорожки ZIP', 'Группы ZIP']) {
    const event = page.waitForEvent('download');
    await button(mode).click();
    const files = unzipSync(await readFile(await (await event).path()));
    const meta = JSON.parse(strFromU8(files['manifest.json']));
    assert.equal(meta.parts.length, mode === 'Дорожки ZIP' ? 2 : 1);
    for (const { file } of meta.parts) {
      const buf = Buffer.from(files[file]);
      assert.equal(buf.length, 44 + 4 * Math.ceil(((meta.endBeat - meta.startBeat) * (60 / meta.bpm) + meta.tailSeconds) * 44100));
      assert.ok(buf.subarray(44).some(x => x > 10 && x < 245));
    }
  }
  console.log('Aligned audible stereo track/group WAV archives OK');
  const exports = [];
  page.on('download', file => exports.push(file));
  const wav = page.waitForEvent('download');
  await button('Экспорт звука').click();
  await rotate(860, 360, 270);
  await rotate(360, 740);
  assert.match((await wav).suggestedFilename(), /[.]wav$/);
  assert.equal(exports.length, 1);
  console.log('One WAV export across resize OK');
  await button('Петля').click();
  await end.fill('2');
  await end.press('Enter');
  const loopButton = button('Экспортировать только петлю');
  const getLoop = async () => {
    const event = page.waitForEvent('download');
    await loopButton.click();
    return readFile(await (await event).path());
  };
  const expectedFrames = Math.ceil(2 * (60 / 142) * 44100);
  const loopWav = await getLoop();
  assert.equal(loopWav.length, expectedFrames * 4 + 44);
  const format = page.locator('.project-panel .format-picker select').filter({ visible: true }).first();
  await format.selectOption('mp3');
  const mp3 = await getLoop();
  assert.ok(mp3.length > 10000);
  assert.equal(mp3[0], 255);
  assert.equal(mp3[1] & 224, 224);
  const decoded = await page.evaluate(async data => {
    const ctx = new OfflineAudioContext(2, 1, 44100);
    const buffer = await ctx.decodeAudioData(Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer);
    return [buffer.length, buffer.numberOfChannels, buffer.getChannelData(0).some(x => Math.abs(x) > .001)];
  }, mp3.toString('base64'));
  assert.ok(Math.abs(decoded[0] - expectedFrames) < 3 * 1152, 'Unexpected MP3 padding');
  assert.deepEqual(decoded.slice(1), [2, true]);
  await format.selectOption('wav');
  await button('Петля').click();
  console.log('Exact WAV loop and decoded stereo MP3 with encoder padding OK');

  await page.locator('.mixer summary').first().click();
  await button('Заморозить').first().click();
  await page.locator('.mixer > summary').filter({ hasText: '❄' }).click();
  assert.equal(await page.locator('.clip-tile').count(), 3);
  await button('Разморозить').click();
  await page.locator('.mixer > summary').filter({ hasText: '❄' }).waitFor({ state: 'detached' });
  assert.deepEqual(await page.locator('[data-clip]').evaluateAll(nodes => nodes.map(n => n.dataset.clip)), before);
  console.log('Freeze/thaw retains original clips OK');
  const versions = page.locator('details').filter({ has: page.getByText('Версии проекта', { exact: true }) }).last();
  await versions.locator('summary').first().click();
  await page.getByLabel('Название версии').fill('До монтажа');
  await button('Сохранить версию').click();
  const version = page.getByLabel('Версия для сравнения');
  await version.locator('option').nth(1).waitFor({ state: 'attached' });
  await version.selectOption({ index: 1 });
  await bpm.fill('137');
  await bpm.press('Enter');
  assert.ok(await button('Применить версию').isDisabled());
  await button('Проект изменился · пересчитать').click();
  await button('A · проект').click();
  await button('B · версия').click();
  await button('Применить версию').click();
  await page.getByText('Версия применена.', { exact: false }).first().waitFor();
  assert.equal(await bpm.inputValue(), '142');
  await button('Отменить').click();
  assert.equal(await bpm.inputValue(), '137');
  await button('Повторить').click();
  assert.equal(await bpm.inputValue(), '142');
  console.log('Version conflict, A/B, apply, undo and redo OK');
  // The download is separate from local storage. Wait for the IndexedDB commit.
  await button('Сохранить').click();
  await page.getByText('Проект сохранён на этом устройстве.', { exact: false }).first().waitFor();
  await page.evaluate(() => {
    const key = 'beatcut-editor-preferences';
    localStorage.setItem(key, JSON.stringify({
      ...JSON.parse(localStorage.getItem(key)), workspaceMode: 'right', workspaceTool: 'composer',
    }));
  });
  await rotate(1024, 660, 90);
  await page.reload();
  await page.locator('.clip-tile').first().waitFor();
  assert.equal(await bpm.inputValue(), '142');
  await page.locator('.project-title').click();
  await versions.locator('summary').first().click();
  await version.locator('option').nth(2).waitFor({ state: 'attached' });
  assert.match(await version.innerText(), /До применения/);
  assert.match(await version.innerText(), /До монтажа/);
  await page.locator('.project-title').click();
  console.log('Named and before snapshots survive reload OK');
  await prompt.fill('Черновик 142 BPM');
  await dock.evaluate(el => el.scrollTop = 80);
  await rotate(860, 360, 270);
  assert.ok(await dock.isHidden());
  await button('Панель').click();
  assert.equal(await prompt.inputValue(), 'Черновик 142 BPM');
  await button('Закрыть плавающую панель').click();
  await rotate(360, 740);
  await rotate(1024, 660, 90);
  assert.equal(await prompt.inputValue(), 'Черновик 142 BPM');
  assert.equal(await dock.evaluate(el => el.scrollTop), 80);
  await button('Сгенерировать трек').click();
  await rotate(360, 740);
  await rotate(1024, 660, 90);
  await button('Другое вступление').waitFor({ timeout: 30000 });
  assert.equal(await dock.getByRole('button', { name: /^Вар[.] [A-C]/ }).count(), 1);
  assert.equal(await bpm.inputValue(), '142');
  console.log('One local AutoComposer result across resize OK');
  await rotate(1024, 660, 90);
  page.once('dialog', dialog => dialog.accept());
  await button('Открыть в редакторе').click();
  await page.locator('.notice').filter({ hasText: 'дорожек' }).waitFor({ timeout: 30000 });
  await page.locator('.project-title').click();
  const generated = page.waitForEvent('download');
  await button('ZIP для переноса на ПК').click();
  const content = unzipSync(await readFile(await (await generated).path()));
  const song = JSON.parse(strFromU8(content[Object.keys(content).find(k => k.endsWith('.bcut'))]));
  const live = song.tracks.flatMap(t => t.clips).find(c => c.midiData?.notes.length);
  assert.ok(live);
  await page.locator('[data-clip="' + live.id + '"]').first().click();
  await button('Открыть ноты клипа').first().click();
  await button('Обновить клип').waitFor();
  const mid = page.waitForEvent('download');
  await button('.MID ↓').click();
  assert.equal((await readFile(await (await mid).path())).toString('ascii', 0, 4), 'MThd');
  await button('Обновить клип').click();
  await page.locator('[data-clip="' + live.id + '"]').first().waitFor();
  console.log('AutoComposer → project ZIP → reopen live MIDI → SMF → update OK');
  const composedTempo = await bpm.inputValue();
  await rotate(360, 740);
  await button('Инструменты').click();
  await button('Биты').click();
  await page.getByRole('heading', { name: 'Бит-машина' }).waitFor();
  await button('Проект').click();
  await button('Настройки проекта').click();
  const language = page.locator('select:has(option[value="es"])').first();
  for (const [locale, label, mix, search] of [
    ['en', 'Tools', 'Spectrum and stereo', 'Find track or clip'],
    ['es', 'Instrumentos', 'Espectro y estéreo', 'Buscar pista o clip'],
    ['ru', 'Инструменты', 'Спектр и стерео', 'Найти дорожку или клип'],
  ]) {
    await language.selectOption(locale);
    await button(label).waitFor();
    await page.getByText(mix, { exact: true }).waitFor();
    await page.getByText(search, { exact: true }).waitFor();
    await checkNavigation();
  }
  async function checkNavigation() {
    assert.equal(await page.locator('.bottom-nav > button').count(), 5);
    assert.equal(await bpm.inputValue(), composedTempo);
  }
  assert.deepEqual(errors, []);
  console.log('Saved draft, dock continuity and RU/EN/ES navigation OK');
} finally {
  await browser.close();
  server.httpServer.close();
}
