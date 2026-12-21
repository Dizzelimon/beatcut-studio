import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { ZipFile } from 'yazl';
import { IPC, type GeneratedAudio, type IpcResult, type ProjectOpenResult } from '../../src/shared/types/ipc';
import type { Project } from '../../src/shared/types/project';
import { ensureVideoAudioCached } from './mediaHandlers';
import { assetsDirectory, isWavAssetFilename, readProjectFiles, writeProjectFiles } from './projectFiles';

const recoveryFile = (): string => path.join(app.getPath('userData'), 'recovery', 'Последний проект.bcut');
let recoveryQueue: Promise<unknown> = Promise.resolve();

function onRecoveryQueue<T>(action: () => Promise<T>): Promise<T> {
  const result = recoveryQueue.then(action, action);
  recoveryQueue = result.catch(() => undefined);
  return result;
}

export async function writeArchive(
  target: string,
  project: Project,
  previousPath: string | null,
  generated: GeneratedAudio[],
  originals = false,
): Promise<void> {
  const basename = path.parse(target).name;
  const temporary = `${target}.${randomUUID()}.tmp`;
  const document = `${basename}.bcut`;
  const directory = `${basename}_assets`;
  const waves = new Map(generated.map(({ assetId, wav }) => [assetId, wav]));
  const archived = await Promise.all(project.assets.map(async (asset, index) => {
    if (asset.sourceKind === 'generated') {
      const file = `rendered_${index + 1}.wav`;
      const wav = waves.get(asset.id);
      const original = previousPath && isWavAssetFilename(asset.generatedFile)
        ? path.join(assetsDirectory(previousPath), asset.generatedFile) : null;
      return { asset: { ...asset, generatedFile: file }, file, wav, original };
    }

    // Для видео кладём извлечённый WAV, чтобы проект открывался на Android и не раздувал ZIP
    if (!originals && asset.sourceKind === 'video') {
      let wavPath: string | null = asset.path && asset.path.toLowerCase().endsWith('.wav') ? asset.path : null;
      const wavOk = wavPath ? await fs.stat(wavPath).then((s) => s.isFile()).catch(() => false) : false;
      if (!wavOk && asset.originalPath) {
        wavPath = await ensureVideoAudioCached(asset.originalPath);
      }
      if (wavPath) {
        const file = `imported_${index + 1}.wav`;
        return {
          asset: { ...asset, sourceKind: 'audio' as const, path: '', originalPath: '', bundledFile: file },
          file,
          original: wavPath,
        };
      }
    }

    const ext = path.extname(asset.originalPath).toLowerCase();
    const file = `imported_${index + 1}${/^[.][a-z0-9]{1,8}$/.test(ext) ? ext : '.bin'}`;
    return {
      asset: { ...asset, path: '', originalPath: '', bundledFile: file },
      file,
      original: asset.originalPath,
    };
  }));

  try {
    for (const item of archived) {
      if ('wav' in item && item.wav) continue;
      const exists = item.original && await fs.stat(item.original).then((entry) => entry.isFile()).catch(() => false);
      if (!exists) throw new Error(`Пропал исходник «${item.asset.name}». Верни файл и повтори упаковку.`);
    }

    const background = originals && project.visualizer?.backgroundVideoPath;
    let bundledBackground: string | undefined;
    if (background) {
      const ext = path.extname(background).toLowerCase();
      if (!/^[.](mp4|mov|webm|m4v|avi|mkv|ogv|mpeg|mpg)$/.test(ext) || !(await fs.stat(background)).isFile())
        throw Error('Пропал исходник или формат фона не поддерживается.');
      bundledBackground = 'background' + ext;
    }
    const zip = new ZipFile();
    const output = createWriteStream(temporary, { flags: 'wx' });
    const writing = pipeline(zip.outputStream, output);
    zip.on('error', (error) => output.destroy(error));
    for (const item of archived) {
      const entry = `${directory}/${item.file}`;
      if ('wav' in item && item.wav) zip.addBuffer(Buffer.from(item.wav.buffer, item.wav.byteOffset, item.wav.byteLength), entry);
      else if (item.original) zip.addFile(item.original, entry, { compress: false });
    }
    if (background && bundledBackground) zip.addFile(background, directory + '/' + bundledBackground, {compress:false});
    const visualizer = bundledBackground ? { ...project.visualizer, backgroundVideoPath: '', bundledBackground } : project.visualizer;
    zip.addBuffer(Buffer.from(JSON.stringify({ ...project, visualizer, assets: archived.map(({ asset }) => asset) }, null, 2)), document);
    zip.end();
    await writing;
    await fs.rename(temporary, target);
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
  }
}

export function registerProjectTransferHandlers(): void {
  ipcMain.handle(IPC.recoverySave, (_event, project: Project, generated: GeneratedAudio[]) =>
    onRecoveryQueue(async (): Promise<boolean> => {
      const target = recoveryFile();
      await fs.mkdir(path.dirname(target), { recursive: true });
      const assets = project.assets.map(({ bundledFile: _bundledFile, ...asset }) => asset);
      const previousFiles = await readProjectFiles(target).then((result) => result.generatedPaths).catch(() => []);
      await writeProjectFiles(target, null, { ...project, assets }, generated);
      const keep = new Set((await readProjectFiles(target)).generatedPaths.map(({ filePath }) => filePath));
      for (const { filePath } of previousFiles) {
        if (!keep.has(filePath)) await fs.rm(filePath, { force: true }).catch(() => undefined);
      }
      return true;
    }).catch(() => false));

  ipcMain.handle(IPC.recoveryRead, () =>
    onRecoveryQueue((): Promise<ProjectOpenResult | null> => readProjectFiles(recoveryFile()).catch(() => null)));

  ipcMain.handle(IPC.recoveryClear, () =>
    onRecoveryQueue(async () => { await fs.rm(path.dirname(recoveryFile()), { recursive: true, force: true }); }));

  ipcMain.handle(IPC.projectBundle, async (
    event, project: Project, previousPath: string | null, generated: GeneratedAudio[], originals=false,
  ): Promise<IpcResult<{ filePath: string }>> => {
    const name = (project.name.trim() || 'BeatCut').replace(/[<>:"/\\|?*]+/g, '_');
    const options = { title: originals?'Проект с исходными аудио и видео':'Упаковать проект со звуками', defaultPath: `${name}.zip`, filters: [{ name: 'ZIP', extensions: ['zip'] }] };
    const parent = BrowserWindow.fromWebContents(event.sender);
    const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { ok: false, error: { code: 'CANCELLED', message: 'Упаковка отменена.' } };
    const filePath = result.filePath.toLowerCase().endsWith('.zip') ? result.filePath : `${result.filePath}.zip`;
    try {
      if(project.assets.some(a=>a.originalPath&&path.resolve(a.originalPath).toLowerCase()===path.resolve(filePath).toLowerCase()))throw Error('Нельзя заменить исходник');
      await writeArchive(filePath, project, previousPath, generated, originals===true);
      return { ok: true, data: { filePath } };
    } catch (error) {
      const message = error instanceof Error && error.message.startsWith('Пропал исходник')
        ? error.message : 'Не удалось записать ZIP. Проверь папку сохранения и свободное место.';
      return { ok: false, error: { code: 'WRITE_FAILED', message } };
    }
  });
}
