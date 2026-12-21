import { distance, sampleProfile, type SampleProfile } from '../../../src/audio/SampleProfile';
import { AudioEngine } from '@audio/AudioEngine';

export type Sample = SampleProfile & { file: File; hash: string; type: string };

export function matching(pool: Sample[], query: string, type: string, similar?: Sample) {
  const tokens = query.trim().toLowerCase().split(/\s+/);
  const hits = pool.filter(s => {
    const text = [s.file.name, s.key, s.bpm && Math.round(s.bpm) + ' bpm', s.type].join(' ').toLowerCase();
    return (!type || s.type === type) && tokens.every(t => text.includes(t));
  });
  return similar ? hits.filter(s => s !== similar).sort((a, b) => distance(a, similar) - distance(b, similar)) : hits;
}

export async function scanSamples(files: File[], signal: AbortSignal, progress: (text: string) => void) {
  const pool = new Map<string, Sample>();
  let total = 0;
  let duplicates = 0;
  const audio = files.filter(f => /\.(wav|mp3|flac|ogg|opus|m4a|aac|webm)$/i.test(f.name)).slice(0, 100);
  for (const [i, file] of audio.entries()) {
    signal.throwIfAborted();
    if (file.size > 12 * 1024 * 1024 || total + file.size > 96 * 1024 * 1024) continue;
    total += file.size;
    progress('Анализ · ' + (i + 1) + ' / ' + audio.length);
    try {
      const bytes = await file.arrayBuffer();
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
        b => b.toString(16).padStart(2, '0')).join('');
      if (pool.has(hash)) { duplicates++; continue; }
      signal.throwIfAborted();
      const b = await AudioEngine.instance.decode(new Uint8Array(bytes), 22050);
      if (b.duration < .01 || b.duration > 90 || b.numberOfChannels > 2) continue;
      const type = b.duration < 1.6 ? 'Удар' : b.duration <= 16 ? 'Фраза' : 'Запись';
      pool.set(hash, { file, hash, type, ...sampleProfile(b) });
    } catch { signal.throwIfAborted(); }
  }
  signal.throwIfAborted();
  progress(`Найдено: ${pool.size} · дубликатов: ${duplicates} · пропущено: ${files.length - pool.size - duplicates}`);
  return [...pool.values()];
}
