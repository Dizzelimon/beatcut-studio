import { AudioEngine } from './AudioEngine';
import { RECORDED_BY_ID } from './recordedCatalog';

export * from './recordedCatalog';

const buffers = new Map<string, Promise<AudioBuffer>>();
const CACHE_SIZE = 24;

export function loadRecordedBuffer(id: string): Promise<AudioBuffer> {
  const cached = buffers.get(id);
  if (cached) {
    buffers.delete(id);
    buffers.set(id, cached);
    return cached;
  }
  const sample = RECORDED_BY_ID.get(id);
  if (!sample) return Promise.reject(new Error('Звук не найден'));
  const task = (async () => {
    const bytes = await window.bcut.readRecordedSound(sample.file);
    if (!bytes) throw new Error('Не удалось прочитать звук');
    return AudioEngine.instance.decode(bytes);
  })();
  buffers.set(id, task);
  if (buffers.size > CACHE_SIZE) {
    const oldest = buffers.keys().next().value;
    if (oldest) buffers.delete(oldest);
  }
  void task.catch(() => { if (buffers.get(id) === task) buffers.delete(id); });
  return task;
}
