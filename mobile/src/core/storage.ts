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
