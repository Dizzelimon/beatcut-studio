// Exercise production frame rendering and PCM delivery. FFmpeg stands in for Android MediaCodec.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { unzipSync, strFromU8 } from 'fflate';

const dir = await mkdtemp(join(tmpdir(), 'beatcut-video-'));
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], { cwd: dir });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
try {
  ffmpeg('-f','lavfi','-i','color=red:s=320x180:r=30:d=0.6','-f','lavfi','-i','color=blue:s=320x180:r=30:d=0.6',
    '-f','lavfi','-i','sine=frequency=440:duration=1.2','-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]',
    '-map','[v]','-map','2:a','-c:v','libvpx','-c:a','libopus','sample.webm');
  const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    window.BeatCutVideo = {
      start(...args) { window.capture = { args, audio: [], frames: [] }; return null; },
      audio(s) { window.capture.audio.push(s); return true; },
      frame(s) { window.capture.frames.push(s); return null; },
      finish(name) { window.capture.name = name; return null; },
      cancel() { window.capture.cancelled = true; },
    };
  });
  const url = 'http://127.0.0.1:' + server.httpServer.address().port;
  await page.route('https://**/*', route => route.abort());
  await page.goto(url);
  const button = name => page.getByRole('button', { name, exact: true });
  const open = async () => { await button('Ещё').click(); await button('Визуализация').click(); };
  await open();
  await button('Пустая сцена').click();
  await button('Настройки').click();
  await page.getByLabel('Шаг нарезки').selectOption('1');
  await page.locator('input[accept^="video/"]').setInputFiles(join(dir, 'sample.webm'));
  await page.locator('.mobile-viz-notice').waitFor();
  assert.match(await page.locator('.mobile-viz-notice').innerText(), /фрагм.*таймлайне$/);
  await page.getByText('Ключевые кадры', { exact: false }).first().click();
  await button('Кадр у курсора').click();
  await button('Проект').click();
  await page.locator('.project-title').click();
  const download = page.waitForEvent('download');
  await button('ZIP для переноса на ПК').click();
  const zip = await readFile(await (await download).path());
  const files = unzipSync(zip);
  const doc = JSON.parse(strFromU8(files[Object.keys(files).find(key => key.endsWith('.bcut'))]));
  assert.equal(doc.visualizer.keyframes.length, 1);
  assert.ok(doc.tracks[0].clips.length >= 2);
  assert.deepEqual(Buffer.from(files[Object.keys(files).find(key => key.endsWith('.webm'))]), await readFile(join(dir, 'sample.webm')));
  await page.locator('input[accept*="bcut"]').setInputFiles({ name: 'movie.zip', mimeType: 'application/zip', buffer: zip });
  await page.locator('.notice').filter({ hasText: 'открыт' }).waitFor();
  await open();
  await button('Экспорт').click();
  for (const aspect of ['9:16','16:9']) {
    await button(aspect).click();
    await button('Экспорт MP4').click();
    await page.locator('.mobile-viz-notice').waitFor({ timeout: 30000 });
    assert.match(await page.locator('.mobile-viz-notice').innerText(), /папку для MP4/);
    const { args, audio, frames, name } = await page.evaluate(() => window.capture);
    const [w,h,fps,n,sr,samples] = args;
    assert.deepEqual([w,h], aspect === '9:16' ? [720,1280] : [1280,720]);
    assert.match(name, /[.]mp4$/);
    assert.equal(fps, 30);
    assert.equal(frames.length, n);
    assert.ok(Math.abs(n / fps - samples / sr) <= 1 / fps);
    const bytes = list => Buffer.concat(list.map(b => Buffer.from(b, 'base64')));
    assert.equal(bytes(audio).length, 4 * samples);
    assert.ok(bytes(audio).some(b => b !== 0));
    await writeFile(join(dir, 'frames.mjpg'), bytes(frames));
    await writeFile(join(dir, 'audio.pcm'), bytes(audio));
    ffmpeg('-f','mjpeg','-framerate','30','-i','frames.mjpg','-f','s16le','-ar',String(sr),'-ac','2','-i','audio.pcm',
      '-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-c:a','aac','out.mp4');
    const rgb = ffmpeg('-i','out.mp4','-vf','scale=1:1','-pix_fmt','rgb24','-f','rawvideo','-');
    assert.ok(rgb[0] > rgb[2] + 40 && rgb.at(-1) > rgb.at(-3) + 40, 'missing background or incorrect cut order');
    console.log(aspect, n, 'frames, stereo PCM, red → blue cuts, ZIP reimport and FFmpeg MP4 OK');
  }
  await button('Экспорт MP4').click();
  await page.waitForFunction(() => !window.capture.name && window.capture.frames.length > 0);
  await page.locator('.mobile-viz-progress button').click();
  await page.waitForFunction(() => window.capture.cancelled);
  assert.deepEqual(errors, []);
  console.log('Cancellation OK');
} finally {
  await browser.close();
  server.httpServer.close();
  await rm(dir, { recursive: true, force: true });
}
