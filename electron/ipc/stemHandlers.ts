import { BrowserWindow, dialog, ipcMain, type WebContents } from 'electron';
import { randomUUID } from 'node:crypto';
import { IPC, type IpcResult, type StemSetup } from '../../src/shared/types/ipc';
import { StemArchive, stemLabel, validSetup } from './stemArchive';

export function registerStemHandlers() {
  const jobs = new Map<WebContents, { id: string; archive: StemArchive; close: () => void }>();
  const pending = new Set<WebContents>();
  function remove(sender: WebContents, id: string) {
    const entry = jobs.get(sender);
    if (!entry || entry.id !== id) return;
    jobs.delete(sender);
    sender.off('destroyed', entry.close);
    sender.off('render-process-gone', entry.close);
    sender.off('did-start-loading', entry.close);
    return entry.archive;
  }
  const fail = (message: string): IpcResult<never> => ({ ok: false, error: { code: 'WRITE_FAILED', message } });
  ipcMain.handle(IPC.stemsStart, async ({ sender }, setup: StemSetup): Promise<IpcResult<string>> => {
    if (jobs.has(sender) || pending.has(sender) || !validSetup(setup))
      return fail('Проверь настройки или дождись завершения экспорта.');
    pending.add(sender);
    try {
      const parent = BrowserWindow.fromWebContents(sender);
      if (!parent) return fail('Окно закрыто.');
      const { filePath, canceled } = await dialog.showSaveDialog(parent, {
        title: setup.game?'Game Audio Studio':'Сохранить дорожки WAV',
        defaultPath: stemLabel(setup.name) + (setup.game?' - Game Audio.zip':' - WAV.zip'),
        filters: [{ name: 'ZIP', extensions: ['zip'] }],
      });
      if (canceled || !filePath || sender.isDestroyed())
        return { ok: false, error: { code: 'CANCELLED', message: 'Экспорт отменён.' } };
      const archive = await StemArchive.open(/\.zip$/i.test(filePath) ? filePath : filePath + '.zip', setup);
      if (sender.isDestroyed()) {
        await archive.cancel();
        return fail('Окно закрыто.');
      }
      const id = randomUUID();
      const close = () => void remove(sender, id)?.cancel();
      jobs.set(sender, { id, archive, close });
      sender.once('destroyed', close);
      sender.once('render-process-gone', close);
      sender.once('did-start-loading', close);
      return { ok: true, data: id };
    } catch {
      return fail('Не удалось начать запись ZIP. Проверь доступ к папке.');
    } finally {
      pending.delete(sender);
    }
  });
  const get = (sender: WebContents, id: string) => {
    const entry = jobs.get(sender);
    if (!entry || entry.id !== id) throw Error('Нет экспорта');
    return entry.archive;
  };
  ipcMain.handle(
    IPC.stemsAdd,
    async ({ sender }, id: string, label: string, wav: Uint8Array): Promise<IpcResult<number>> => {
      try {
        return { ok: true, data: await get(sender, id).add(label, wav) };
      } catch {
        await remove(sender, id)?.cancel();
        return fail('Не удалось записать дорожку. Проверь свободное место.');
      }
    },
  );
  ipcMain.handle(IPC.stemsFinish, async ({ sender }, id: string): Promise<IpcResult<number>> => {
    try {
      return { ok: true, data: await get(sender, id).finish() };
    } catch {
      await remove(sender, id)?.cancel();
      return fail('Не удалось собрать ZIP. Проверь папку и свободное место.');
    } finally {
      remove(sender, id);
    }
  });
  ipcMain.handle(IPC.stemsCancel, async ({ sender }, id: string) => {
    await remove(sender, id)?.cancel();
  });
}
