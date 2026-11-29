import { AudioEngine } from './AudioEngine';
import { BEAT_PRESETS } from './BeatCatalog';
import { RECORDED_BY_ID } from '../../../src/audio/recordedCatalog';
import { makeRecordedArrangements, renderRecordedLoop } from '../../../src/audio/recordedArrangementCore';

export * from '../../../src/audio/recordedCatalog';
export * from '../../../src/audio/recordedArrangementCore';

export const LIVE_ARRANGEMENTS = makeRecordedArrangements(BEAT_PRESETS);

const MAX_CACHE = 16;
const cache = new Map<string, Promise<AudioBuffer>>();

export function loadRecordedBuffer(id: string): Promise<AudioBuffer> {
  const existing = cache.get(id);
  if (existing) {
    cache.delete(id);
    cache.set(id, existing);
    return existing;
  }
  const item = RECORDED_BY_ID.get(id);
  if (!item) return Promise.reject(new Error('Звук не найден.'));
  const task = (async () => {
    const url = new URL('./sounds/' + item.file, document.baseURI);
    const response = await fetch(url);
    if (!response.ok) throw new Error('Не удалось открыть звук из пакета.');
    return AudioEngine.instance.decode(new Uint8Array(await response.arrayBuffer()));
  })();
  cache.set(id, task);
  const oldest = cache.keys().next().value;
  if (cache.size > MAX_CACHE && oldest) cache.delete(oldest);
  void task.catch(() => { if (cache.get(id) === task) cache.delete(id); });
  return task;
}

export const renderArrangementLoop = renderRecordedLoop.bind(null, loadRecordedBuffer);
