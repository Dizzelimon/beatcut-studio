import type { ProjectBundle } from './projectArchive';

export type ExportMime = 'audio/wav' | 'audio/mpeg' | 'application/zip' | 'application/octet-stream';

interface AndroidFiles {
  beginFile(name: string, mime: ExportMime, size: number): boolean;
  appendChunk(base64: string): boolean;
  chooseDestination(): boolean;
  cancelFile(): void;
}

declare global {
  interface Window {
    BeatCutAndroid?: AndroidFiles;
  }
}

const DATABASE = 'beatcut-mobile';
const STORE = 'projects';
const SLOT = 'last';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('Не удалось открыть локальное хранилище.'));
  });
}

export async function saveLocal(bytes: Uint8Array | ProjectBundle): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readwrite');
      transaction.objectStore(STORE).put(bytes, SLOT);
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(new Error('Не удалось сохранить проект на устройстве.'));
    });
  } finally {
    database.close();
  }
}

export async function readLocal(): Promise<ProjectBundle | Uint8Array | undefined> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction(STORE).objectStore(STORE).get(SLOT);
      request.onsuccess = () => resolve(request.result instanceof Uint8Array || request.result?.files instanceof Map ? request.result : undefined);
      request.onerror = () => reject(new Error('Не удалось прочитать локальный проект.'));
    });
  } finally {
    database.close();
  }
}

export function base64Chunk(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

export async function saveFile(name: string, mime: ExportMime, bytes: Uint8Array): Promise<string> {
  const bridge = window.BeatCutAndroid;
  if (!bridge) {
    const objectUrl = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: mime }));
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = name;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    return 'Файл отправлен в загрузки.';
  }

  if (!bridge.beginFile(name, mime, bytes.byteLength)) throw new Error('Уже сохраняется файл или недостаточно места.');
  try {
    const chunkSize = 48 * 1024;
    for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
      if (!bridge.appendChunk(base64Chunk(bytes.subarray(offset, offset + chunkSize)))) {
        throw new Error('Не удалось передать файл на устройство.');
      }
      if ((offset / chunkSize) % 16 === 15) await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    if (!bridge.chooseDestination()) throw new Error('Не удалось открыть окно сохранения.');
    return 'Выбери, куда сохранить файл.';
  } catch (error) {
    bridge.cancelFile();
    throw error;
  }
}

export interface VersionInfo {
  id: string;
  name: string;
  saved: number;
  before: boolean;
  bytes: number;
  tracks: { id: string; name: string }[];
}

async function getEntry<T>(key: string): Promise<T | undefined> {
  const db = await openDatabase();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const read = db.transaction(STORE).objectStore(STORE).get(key);
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(Error('Не удалось прочитать версию.'));
    });
  } finally { db.close(); }
}

export const listVersions = async (id: string) => await getEntry<VersionInfo[]>('versions/' + id) ?? [];
export async function readVersion(id: string) {
  const copy = await getEntry<ProjectBundle>('copy/' + id);
  if (!copy) throw Error('Версия уже недоступна. Обнови список.');
  return copy;
}

// Read and update the index in the same transaction as the payload, including quota failures.
export async function changeVersions(projectId: string, operation:
  { bundle: ProjectBundle; name: string; before: boolean; current: () => boolean } | { remove: string }) {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const key = 'versions/' + projectId;
      const read = store.get(key);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(Error('Версия не записана. Проверь свободное место.'));
      read.onsuccess = () => {
        try {
          const list: VersionInfo[] = read.result ?? [];
          const remove = 'remove' in operation ? operation.remove :
            operation.before ? list.find(v => v.before)?.id : undefined;
          const keep = list.filter(v => v.id !== remove);
          if (remove && keep.length < list.length) store.delete('copy/' + remove);
          if ('bundle' in operation) {
            const { name, before, bundle, current } = operation;
            if (!current() || bundle.project.id !== projectId) throw Error('Проект изменился. Пересчитай вариант.');
            if (!before && keep.filter(v => !v.before).length >= 5) throw Error('Сохранено 5 версий. Удали ненужную.');
            const bytes = [...bundle.files.values()].reduce((s, data) => s + data.length, 0) +
              new TextEncoder().encode(JSON.stringify(bundle.project)).length;
            if (keep.reduce((n, v) => n + v.bytes, bytes) > 288 * 1024 * 1024)
              throw Error('Для версий этого проекта выделено 288 МБ. Удали ненужную версию.');
            const id = crypto.randomUUID();
            store.add(bundle, 'copy/' + id);
            keep.unshift({ id, name, before, saved: Date.now(), bytes,
              tracks: bundle.project.tracks.map(({ id, name }) => ({ id, name })) });
          }
          store.put(keep, key);
        } catch (e) { reject(e); tx.abort(); }
      };
    });
  } finally { db.close(); }
}

// A generated project never enters the editor's last-project slot or its version history.
type RouterDraft = import('./routerDraft').RouterDraft;
export const readDrafts = async (sourceId: string) => await getEntry<RouterDraft[]>('router/' + sourceId) ?? [];

export async function saveDraft(draft: RouterDraft): Promise<RouterDraft[]> {
  const db = await openDatabase();
  try {
    return await new Promise<RouterDraft[]>((resolve, reject) => {
      const key = 'router/' + draft.sourceId;
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const read = store.get(key);
      let next: RouterDraft[] = [];
      tx.oncomplete = () => resolve(next);
      tx.onabort = () => reject(Error('storage'));
      read.onsuccess = () => {
        const previous: RouterDraft[] = read.result ?? [];
        const old = previous.find(item => item.project.id === draft.project.id);
        if ((old?.edit ?? -1) + 1 !== draft.edit || draft.project.id === draft.sourceId) {
          reject(Error('stale'));
          tx.abort();
          return;
        }
        next = [draft, ...previous.filter(item => item !== old)].slice(0, 8);
        store.put(next, key);
      };
    });
  } finally { db.close(); }
}
