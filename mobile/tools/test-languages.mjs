import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
try {
  const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const url = 'http://127.0.0.1:' + server.httpServer.address().port;
  await page.route('**/*', route => route.request().url().startsWith(url + '/') ? route.continue() : route.abort());
  await page.addInitScript(() => { window.BeatCutLanguage = { select(code) { window.dialogLanguage = code; } }; });
  await page.goto(url);
  const button = name => page.getByRole('button', { name, exact: true });
  const picker = page.locator('#interface-language');
  await button('Фонк-ремикс').first().click();
  await page.locator('.clip-tile').first().waitFor();
  const original = await page.locator('.project-title').innerText();
  await page.locator('.project-title').click();
  await button('Сохранить').click();
  await page.getByText('Проект сохранён на этом устройстве.', { exact: false }).first().waitFor();
  await button('Настройки проекта').click();
  for (const [code, label, settings, provider] of [
    ['en', 'Language', 'Project settings', 'AI · Providers'],
    ['es', 'Idioma', 'Ajustes del proyecto', 'IA · Proveedores'],
    ['ru', 'Язык', 'Настройки проекта', 'ИИ · Провайдеры'],
  ]) {
    await picker.selectOption(code);
    await button(provider).waitFor();
    assert.equal(await picker.evaluate(el => el.labels[0].firstChild.textContent.trim()), label);
    if (code !== 'ru') {
      const text = await picker.evaluate(el => el.closest('section').textContent);
      assert.doesNotMatch(text.replace('Русский', ''), /[а-яё]/i);
    }
    await page.setViewportSize({ width: 844, height: 390 });
    assert.equal(await page.locator('.project-title').innerText(), original);
    assert.equal(await page.evaluate(() => window.dialogLanguage), code);
    await page.reload();
    await page.locator(".clip-tile").first().waitFor();
    await button(settings).click();
    assert.equal(await picker.inputValue(), code);
    assert.equal(await page.locator('html').getAttribute('lang'), code);
    assert.equal(await page.evaluate(() => window.dialogLanguage), code);
    await page.setViewportSize({ width: 390, height: 844 });
  }
  assert.deepEqual(errors, []);
  console.log('EN, ES, RU settings, native language sync, orientation and reload OK');
} finally {
  server.httpServer.close();
  await browser.close();
}
