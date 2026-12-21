import { app, dialog, ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { IPC, type BeatCutApi } from '../../src/shared/types/ipc';
import { VersionStore } from './versionStore';
import { writeAtomically } from './projectFiles';
import { authorizeMediaPath } from './mediaHandlers';

export function registerVersions() {
  const home = app.getPath('userData'),
    settings = path.join(home, 'versions-path.json');
  const current = async () => {
    const raw = await fs.readFile(settings, 'utf8').catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return '';
      throw e;
    });
    const base = raw ? JSON.parse(raw) : home;
    if (typeof base !== 'string' || !path.isAbsolute(base)) throw Error('Выбери папку версий заново');
    return new VersionStore(path.join(base, 'BeatCut Versions'));
  };
  let queue = Promise.resolve();
  function serial<T>(run: () => Promise<T>) {
    const job = queue.then(run);
    queue = job.then(
      () => undefined,
      () => undefined,
    );
    return job;
  }
  ipcMain.handle(IPC.versionsFolder, async (_, reset: boolean) => {
    if (reset === true) return serial(() => fs.rm(settings, { force: true }));
    const choice = await dialog.showOpenDialog({
      title: 'Выбери место для папки BeatCut Versions',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (choice.canceled || !choice.filePaths[0]) return;
    const base = choice.filePaths[0];
    return serial(async () => {
      await fs.mkdir(path.join(base, 'BeatCut Versions'), { recursive: true });
      await writeAtomically(settings, JSON.stringify(base));
    });
  });
  ipcMain.handle(IPC.versionsSave, (_, ...args: Parameters<BeatCutApi['versions']['save']>) =>
    serial(async () => (await current()).save(...args)),
  );
  ipcMain.handle(IPC.versionsList, () =>
    serial(async () => {
      const store = await current();
      return { folder: store.folder, versions: await store.list() };
    }),
  );
  ipcMain.handle(IPC.versionsRead, (_, id: string) =>
    serial(async () => {
      const entry = await (await current()).read(id);
      for (const asset of entry.project.assets) {
        if (asset.originalPath) authorizeMediaPath(asset.originalPath);
        if (asset.path) authorizeMediaPath(asset.path);
      }
      if (entry.project.visualizer?.backgroundVideoPath)
        authorizeMediaPath(entry.project.visualizer.backgroundVideoPath);
      return entry;
    }),
  );
  ipcMain.handle(IPC.versionsDelete, (_, id: string) => serial(async () => (await current()).remove(id)));
}
