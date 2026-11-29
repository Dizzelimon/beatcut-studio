import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { app, ipcMain, shell } from 'electron';
import manifest from '../../src/audio/recorded-sounds.json';
import { IPC } from '../../src/shared/types/ipc';

const filenames = new Set(manifest.map(({ file }) => file));

export function registerRecordedSoundHandlers(): void {
  ipcMain.handle(IPC.recordedSoundOpenSource, async (_event, id: unknown) => {
    const sample = manifest.find((entry) => entry.id === id);
    if (sample) await shell.openExternal(sample.source);
  });
  ipcMain.handle(IPC.recordedSoundRead, async (_event, name: unknown) => {
    if (typeof name !== 'string' || !filenames.has(name)) return null;
    const base = path.join(app.getAppPath(), app.isPackaged ? 'dist' : 'public', 'sounds');
    try {
      return new Uint8Array(await readFile(path.join(base, name)));
    } catch {
      return null;
    }
  });
}
