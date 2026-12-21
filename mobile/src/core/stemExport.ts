import { Zip, ZipPassThrough, strToU8 } from 'fflate';
import { planStems, soloStem } from '../../../src/audio/stems';
import { renderProjectToWav } from '@audio/WavExporter';
import type { Project } from '@shared/types/project';
import type { LoopRegion } from '@shared/types/audio';
import { MAX_PROJECT_BYTES, safeName } from './projectArchive';
import { base64Chunk } from './storage';

export function stemArchive(project: Project, mode: 'tracks' | 'groups', loop?: LoopRegion) {
  const { setup, parts, bytes } = planStems(project, mode, 44100, loop?.enabled ? loop : undefined);
  const entries = parts.map((part, i) => ({ ...part, file: String(i + 1).padStart(2, '0') + '-' +
    safeName(part.name).replace(/[\\/]/g, '_') + '.wav' }));
  const manifest = strToU8(JSON.stringify({ ...setup, parts: entries }, null, 2));
  // Stored entries use a local header, data descriptor and central directory record.
  const overhead = (name: string) => 30 + 16 + 46 + 2 * strToU8(name).length;
  const size = 22 + overhead('manifest.json') + manifest.length +
    entries.reduce((sum, entry) => sum + bytes + overhead(entry.file), 0);
  if (size > MAX_PROJECT_BYTES || bytes > 32 * 1024 * 1024)
    throw Error('Лимит ZIP 96 МБ, один WAV до 32 МБ. Выбери петлю или меньше дорожек через Solo.');
  return { setup, entries, manifest, size, bytes };
}

export async function exportStems(project: Project, mode: 'tracks' | 'groups', loop: LoopRegion,
  check: () => void, progress: (value: string) => void, render = renderProjectToWav) {
  const { setup, entries, manifest, size, bytes } = stemArchive(project, mode, loop);
  const bridge = window.BeatCutAndroid;
  const name = safeName(project.name).slice(0, 70) + '-' + mode + '.zip';
  const chunks: BlobPart[] = [];
  let written = 0;
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    if (bridge) {
      for (let i = 0; i < chunk.length; i += 49152)
        if (!bridge.appendChunk(base64Chunk(chunk.subarray(i, i + 49152)))) throw Error('Ошибка записи архива.');
    } else chunks.push(chunk.slice().buffer);
    written += chunk.length;
  });
  check();
  if (bridge && !bridge.beginFile(name, 'application/zip', size)) throw Error('Нет места или уже идёт сохранение.');
  try {
    const index = new ZipPassThrough('manifest.json');
    zip.add(index);
    index.push(manifest, true);
    for (const [i, entry] of entries.entries()) {
      check();
      progress(`${i + 1} / ${entries.length} · ${entry.name}`);
      const wav = await render(soloStem(project, entry.ids), {
        range: { startBeat: setup.startBeat, endBeat: setup.endBeat }, sampleRate: setup.sampleRate,
        normalize: 'off', tailSeconds: setup.tailSeconds,
      });
      if (wav.length !== bytes) throw Error('Длина WAV не совпадает с границами экспорта.');
      const file = new ZipPassThrough(entry.file);
      zip.add(file);
      for (let offset = 0; offset < bytes; offset += 49152) {
        if (offset % (49152 * 16) === 0) await new Promise(resolve => setTimeout(resolve, 0));
        check();
        file.push(wav.subarray(offset, offset + 49152), offset + 49152 >= bytes);
      }
    }
    zip.end();
    check();
    if (written !== size) throw Error('Неверный размер ZIP.');
    if (bridge) {
      if (!bridge.chooseDestination()) throw Error('Не удалось открыть окно сохранения.');
      return 'Выбери папку для ZIP.';
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(chunks, { type: 'application/zip' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return 'ZIP отправлен в загрузки.';
  } catch (error) {
    zip.terminate();
    bridge?.cancelFile();
    throw error;
  }
}
