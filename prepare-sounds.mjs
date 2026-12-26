import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';

const manifest = JSON.parse(await readFile(new URL('./src/audio/recorded-sounds.json', import.meta.url), 'utf8'));
const output = new URL(process.argv.includes('--mobile') ? './mobile/public/sounds/' : './public/sounds/', import.meta.url);
const sourceHosts = new Set(['raw.githubusercontent.com', 'opengameart.org']);
const maxSize = 16 * 1024 * 1024;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

await mkdir(output, { recursive: true });

async function prepare({ file, download, sha256 }) {
  const source = new URL(download);
  if (!/^[a-z0-9-]+\.(ogg|wav|flac|mp3)$/.test(file) || !/^[a-f0-9]{64}$/.test(sha256) ||
    source.protocol !== 'https:' || !sourceHosts.has(source.hostname)) {
    throw new Error(`Некорректный источник звука: ${file}`);
  }
  const target = new URL(file, output);
  const existing = await readFile(target).catch((err) => {
    if (err.code !== 'ENOENT') throw err;
  });
  if (existing && hash(existing) === sha256) return;

  const attempts = process.env.GITHUB_ACTIONS ? 6 : 3;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const temporary = new URL(`${file}.${process.pid}.part`, output);
    try {
      const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const parts = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > maxSize) throw new Error('Файл превысил допустимый размер');
        parts.push(chunk);
      }
      const bytes = Buffer.concat(parts);
      if (hash(bytes) !== sha256) throw new Error('Контрольная сумма отличается от каталога');
      await writeFile(temporary, bytes);
      await rename(temporary, target);
      return;
    } catch (error) {
      await rm(temporary, { force: true });
      if (attempt === attempts - 1) throw new Error(`Ошибка загрузки ${file}: ${error.message}`, { cause: error });
      await new Promise((resolve) => setTimeout(resolve, (2 ** attempt) * 1_000));
    }
  }
}

let next = 0;
async function worker() {
  while (next < manifest.length) await prepare(manifest[next++]);
}
await Promise.all(Array.from({ length: 5 }, worker));
console.log(`Проверено файлов стартовой коллекции: ${manifest.length}`);
