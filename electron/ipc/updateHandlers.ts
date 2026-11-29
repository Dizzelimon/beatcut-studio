import { app, ipcMain, net, shell } from 'electron';
import { findWindowsUpdate, updateUrl } from '../../src/shared/windowsRelease';
import { IPC, type WindowsUpdate } from '../../src/shared/types/ipc';

const RELEASES_API = 'https://api.github.com/repos/Dizzelimon/beatcut-studio/releases?per_page=100';
const CACHE_MS = 60 * 60_000;
let cached: { at: number; update: WindowsUpdate | null } | undefined;
let pending: Promise<WindowsUpdate | null> | undefined;

async function lookup(): Promise<WindowsUpdate | null> {
  const response = await net.fetch(RELEASES_API, {
    headers: { Accept: 'application/vnd.github+json' },
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error('GitHub Releases недоступен');
  const update = findWindowsUpdate(await response.json(), app.getVersion(), Boolean(process.env.PORTABLE_EXECUTABLE_FILE));
  cached = { at: Date.now(), update };
  return update;
}

export function registerUpdateHandlers(): void {
  ipcMain.handle(IPC.updateCheck, async (_event, manual: unknown) => {
    try {
      if (manual !== true && cached && Date.now() - cached.at < CACHE_MS) {
        return { ok: true, data: cached.update };
      }
      pending ??= lookup().finally(() => { pending = undefined; });
      return { ok: true, data: await pending };
    } catch {
      return { ok: false, error: { code: 'READ_FAILED', message: 'Не удалось проверить обновления. Попробуй позже.' } };
    }
  });
  ipcMain.handle(IPC.updateOpen, async (_event, action: unknown) => {
    if (!cached?.update || (action !== 'notes' && action !== 'download')) return false;
    try {
      await shell.openExternal(updateUrl(cached.update, action));
      return true;
    } catch {
      return false;
    }
  });
}
