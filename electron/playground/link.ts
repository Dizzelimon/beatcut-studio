import { app, clipboard, dialog, ipcMain, safeStorage, type BrowserWindow } from 'electron';
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync, copyFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import {readChainPreset} from '../../src/shared/chainPreset';
import {readProgramPreset} from '../../src/shared/dspProgram';
import { parseInstrumentPreset } from '../../src/shared/instrumentPreset';
import { writeAtomically } from '../ipc/projectFiles';
import { join, dirname } from 'node:path';
import { clients, type Access, type Client, type Reply } from '../../src/shared/playground';
import {pluginHost} from './nativeFX';
import { AudioFolders } from './audioFolder';
import { BeatCutServer, makeKeys, type Keys } from './server';
function loadKeys(fresh: boolean): Keys {
  const file = join(app.getPath('userData'), 'playground.keys');
  const persistent =
    safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');
  if (!fresh && persistent && existsSync(file)) {
    try {
      const parsed = JSON.parse(safeStorage.decryptString(readFileSync(file)));
      if (clients.every((k) => /^[a-f0-9]{64}$/.test(parsed[k]))) return parsed;
    } catch {}
  }
  const result = makeKeys();
  if (persistent) writeFileSync(file, safeStorage.encryptString(JSON.stringify(result)), { mode: 0o600 });
  return result;
}
function clientConfig(client: Exclude<Client, 'Local'>, url: string, token: string, install: boolean) {
  const auth = 'Bearer ' + token,
    headers = { Authorization: auth };
  const codex = client === 'Codex';
  const text = codex
    ? '[mcp_servers.beatcut]\nurl = "' +
      url +
      '"\nhttp_headers = { Authorization = "' +
      auth +
      '" }\ntool_timeout_sec = 120\n'
    : JSON.stringify({ mcpServers: { beatcut: { serverUrl: url, headers, timeoutSeconds: 120 } } }, null, 2);
  if (!install) {
    clipboard.writeText(text);
    return 'Скопировано. В конфигурации есть личный ключ, не отправляй её в чат.';
  }
  if (client === 'Other') throw Error('Для этого клиента скопируй конфигурацию.');
  const file = codex
    ? join(process.env.CODEX_HOME || join(app.getPath('home'), '.codex'), 'config.toml')
    : join(app.getPath('home'), '.gemini', 'config', 'mcp_config.json');
  mkdirSync(dirname(file), { recursive: true });
  const exists = existsSync(file);
  const old = exists ? readFileSync(file, 'utf8') : '';
  let next: string;
  if (codex) {
    const owned = /^# BeatCut begin\r?\n[\s\S]*?^# BeatCut end\r?\n?/m;
    const block = '# BeatCut begin\n' + text + '# BeatCut end\n';
    if (!owned.test(old) && /mcp_servers\s*\.\s*["']?beatcut\b/i.test(old))
      throw Error('Сервер beatcut уже настроен вручную. Скопируй конфигурацию и обнови его ключ.');
    next = owned.test(old) ? old.replace(owned, block) : old + (old.endsWith('\n') ? '' : '\n') + block;
  } else {
    const data = old.trim() ? JSON.parse(old) : {};
    const plain = (x: unknown) => x !== null && typeof x === 'object' && !Array.isArray(x);
    if (!plain(data) || ('mcpServers' in data && !plain(data.mcpServers)))
      throw Error('Не удалось сохранить конфигурацию. Используй копирование.');
    data.mcpServers ??= {};
    if (data.mcpServers.beatcut && data.mcpServers.beatcut.serverUrl !== url)
      throw Error('Имя beatcut уже занято. Используй копирование.');
    data.mcpServers.beatcut = JSON.parse(text).mcpServers.beatcut;
    next = JSON.stringify(data, null, 2) + '\n';
  }
  if (exists) copyFileSync(file, file + '.beatcut-' + Date.now() + '.bak', 1);
  const tmp = file + '.' + Date.now() + '.tmp';
  writeFileSync(tmp, next, { mode: 0o600, flag: 'wx' });
  renameSync(tmp, file);
  return 'Готово. Перезапусти ' + client + ' и проверь список MCP. ' + file;
}
export function attachStudio(win: BrowserWindow, valid: (contents: Electron.WebContents) => boolean) {
  const pending = new Map<string, (r: Reply) => void>();
  const audioFolders = new AudioFolders();
  let keys: Keys | undefined,
    server: BeatCutServer | undefined,
    changing = false;
  const off = () => ({ running: false, mode: 'observer' as const, url: '', seen: {} });
  const response = (ev: Electron.IpcMainEvent, id: string, r: Reply) => {
    if (valid(ev.sender) && ev.senderFrame === win.webContents.mainFrame) pending.get(id)?.(r);
  };
  ipcMain.on('studio:reply', response);
  const checkAudioClient = (event: Electron.IpcMainInvokeEvent, client: Client) => {
    if (!valid(event.sender) || event.senderFrame !== win.webContents.mainFrame ||
        (client !== 'Local' && (!clients.includes(client) || !server?.state.running || server.state.mode === 'observer')))
      throw Error('Нет доступа');
  };
  ipcMain.handle('studio:audio-folder', async (event, client: Client) => {
    checkAudioClient(event, client);
    const generation = server;
    const epoch = audioFolders.epoch;
    const mode = server?.state.mode;
    const choice = await dialog.showOpenDialog(win, {
      title: 'BeatCut · выбери папку аудио для ' + client,
      properties: ['openDirectory'],
    });
    if (choice.canceled || !choice.filePaths[0]) return false;
    checkAudioClient(event, client);
    if (server !== generation || server?.state.mode !== mode) throw Error('Connection changed');
    await audioFolders.grant(client, choice.filePaths[0], epoch);
    return true;
  });
  ipcMain.handle('studio:audio-read', (event, client: Client, relativePath: string) => {
    checkAudioClient(event, client);
    return audioFolders.read(client, relativePath);
  });
  ipcMain.handle('studio:audio-revoke', event => {
    if (!valid(event.sender) || event.senderFrame !== win.webContents.mainFrame) throw Error('Нет доступа');
    audioFolders.clear();
  });
  function checkEditorSender(event: Electron.IpcMainInvokeEvent) {
    if (!valid(event.sender) || event.senderFrame !== win.webContents.mainFrame) throw Error('Нет доступа');
  }
  const plugins=pluginHost(win);
  ipcMain.handle('studio:plugins',(event,request)=>{
    checkEditorSender(event);
    return plugins(request);
  });
  const chainFilters=[{name:'BeatCut FX chain',extensions:['bcchain']}];
  ipcMain.handle('studio:chain-save',async(event,data:unknown)=>{
    checkEditorSender(event);
    const preset=readChainPreset(data);
    const filename=preset.name.replace(/[^a-zA-Z0-9а-яА-ЯёЁ _-]/g,'_')+'.bcchain';
    const result=await dialog.showSaveDialog(win,{defaultPath:filename,filters:chainFilters});
    if(result.canceled||!result.filePath)return false;
    const target=result.filePath.toLowerCase().endsWith('.bcchain')?result.filePath:result.filePath+'.bcchain';
    await writeAtomically(target,JSON.stringify(preset,null,2));
    return true;
  });
  ipcMain.handle('studio:chain-load',async event=>{
    checkEditorSender(event);
    const result=await dialog.showOpenDialog(win,{properties:['openFile'],filters:chainFilters});
    if(result.canceled||!result.filePaths[0])return null;
    const filename=result.filePaths[0],stat=await fs.stat(filename);
    if(!stat.isFile()||stat.size>32768||!filename.toLowerCase().endsWith('.bcchain'))throw Error('Invalid FX chain file');
    return readChainPreset(JSON.parse(await fs.readFile(filename,'utf8')));
  });
  const dspFilters=[{name:'BeatCut DSP',extensions:['bcdsp']}];
  ipcMain.handle('studio:dsp-save',async(event,data:unknown)=>{
    checkEditorSender(event);
    const preset=readProgramPreset(data);
    const filename=preset.program.name.replace(/[^a-zA-Z0-9а-яА-ЯёЁ _-]/g,'_')+'.bcdsp';
    const result=await dialog.showSaveDialog(win,{defaultPath:filename,filters:dspFilters});
    if(result.canceled||!result.filePath)return false;
    const target=result.filePath.toLowerCase().endsWith('.bcdsp')?result.filePath:result.filePath+'.bcdsp';
    await writeAtomically(target,JSON.stringify(preset,null,2));
    return true;
  });
  ipcMain.handle('studio:dsp-load',async event=>{
    checkEditorSender(event);
    const result=await dialog.showOpenDialog(win,{properties:['openFile'],filters:dspFilters});
    if(result.canceled||!result.filePaths[0])return null;
    const filename=result.filePaths[0],stat=await fs.stat(filename);
    if(!stat.isFile()||stat.size>32768||!filename.toLowerCase().endsWith('.bcdsp'))throw Error('Invalid DSP file');
    return readProgramPreset(JSON.parse(await fs.readFile(filename,'utf8')));
  });
  ipcMain.handle('studio:preset-save', async (event, data: unknown) => {
    checkEditorSender(event);
    const preset = parseInstrumentPreset(data);
    const filename = preset.name.replace(/[<>:"/\\|?*]+/g, '_') + '.bcpreset';
    const result = await dialog.showSaveDialog(win, { title: 'BeatCut preset', defaultPath: filename, filters: [{ name: 'BeatCut instrument', extensions: ['bcpreset'] }] });
    if (result.canceled || !result.filePath) return false;
    const target = result.filePath.toLowerCase().endsWith('.bcpreset') ? result.filePath : result.filePath + '.bcpreset';
    await writeAtomically(target, JSON.stringify(preset, null, 2));
    return true;
  });
  ipcMain.handle('studio:preset-load', async event => {
    checkEditorSender(event);
    const result = await dialog.showOpenDialog(win, { title: 'BeatCut preset', properties: ['openFile'], filters: [{ name: 'BeatCut instrument', extensions: ['bcpreset'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    const filename = result.filePaths[0];
    const stat = await fs.stat(filename);
    if (!stat.isFile() || stat.size > 256 * 1024 || !filename.toLowerCase().endsWith('.bcpreset')) throw Error('Invalid preset file');
    return parseInstrumentPreset(JSON.parse(await fs.readFile(filename, 'utf8')));
  });
  ipcMain.handle('studio:local', async (e, input) => {
    if (!valid(e.sender) || e.senderFrame !== win.webContents.mainFrame) throw Error('Нет доступа');
    return (await import('./models')).localModel(input);
  });
  ipcMain.handle(
    'studio:link',
    async (e, action: string, enable: boolean, mode: Access, rotate: boolean, client: Client) => {
      if (!valid(e.sender) || e.senderFrame !== win.webContents.mainFrame) throw Error('Нет доступа');
      if (action === 'state') return server?.state ?? off();
      if (action === 'config' && client !== 'Local' && clients.includes(client) && server?.state.running && keys)
        return clientConfig(client, server.state.url, keys[client], enable);
      if (action !== 'configure' || !['observer', 'assist', 'auto'].includes(mode) || changing)
        throw Error('Проверь подключение');
      changing = true;
      try {
        if (enable && !rotate && server?.state.running) {
          if (mode === 'observer') audioFolders.clear();
          return server.switchMode(mode);
        }
        audioFolders.clear();
        server?.stop();
        if (rotate || (!keys && enable)) keys = loadKeys(rotate);
        if (!enable || !keys) return off();
        server = new BeatCutServer(
          keys,
          (request, signal) =>
            new Promise((resolve) => {
              const done = (r: Reply) => {
                pending.delete(request.id);
                signal.removeEventListener('abort', cancel);
                resolve(r);
              };
              const cancel = () => {
                if (!win.isDestroyed()) win.webContents.send('studio:cancel', request.id);
                done({ ok: false, error: 'Отменено или время ожидания вышло' });
              };
              if (!valid(win.webContents) || signal.aborted) return cancel();
              signal.addEventListener('abort', cancel, { once: true });
              pending.set(request.id, done);
              win.webContents.send('studio:run', request);
            }),
        );
        return await server.listen(mode);
      } catch (e) {
        server?.stop();
        return { ...off(), error: (e as Error).message };
      } finally {
        changing = false;
      }
    },
  );
  win.webContents.on('did-start-navigation', (_, __, inPlace, main) => {
    if (main && !inPlace) { audioFolders.clear(); server?.stop(); }
  });
  win.webContents.on('render-process-gone', () => { audioFolders.clear(); server?.stop(); });
  win.once('closed', () => {
    audioFolders.clear();
    server?.stop();
    ipcMain.removeHandler('studio:audio-folder');
    ipcMain.removeHandler('studio:audio-read');
    ipcMain.removeHandler('studio:audio-revoke');
    ipcMain.removeHandler('studio:plugins');
    ipcMain.removeHandler('studio:chain-save');
    ipcMain.removeHandler('studio:chain-load');
    ipcMain.removeHandler('studio:dsp-save');
    ipcMain.removeHandler('studio:dsp-load');
    ipcMain.removeHandler('studio:preset-save');
    ipcMain.removeHandler('studio:preset-load');
    ipcMain.removeHandler('studio:link');
    ipcMain.removeHandler('studio:local');
    ipcMain.off('studio:reply', response);
  });
}
