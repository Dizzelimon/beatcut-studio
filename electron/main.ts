import { attachPlayer } from './ipc/player';
import { registerVersions } from './ipc/versions';
import { attachStudio } from './playground/link';
import { app, BrowserWindow, ipcMain, Menu, net, protocol } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { IPC } from '../src/shared/types/ipc';
import { registerVisualizerHandlers } from './ipc/visualizerHandlers';
import { registerRecordedSoundHandlers } from './ipc/recordedSoundHandlers';
import { registerUpdateHandlers } from './ipc/updateHandlers';
import { registerProjectTransferHandlers } from './ipc/projectTransferHandlers';
import { cleanupTempAudio, isAuthorizedMediaPath, registerMediaHandlers } from './ipc/mediaHandlers';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'bcut-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);

function createWindow(): void {
  Menu.setApplicationMenu(null);

  const window = new BrowserWindow({
    width: 1400,
    height: 860,
    minWidth: 1080,
    minHeight: 680,
    icon: path.join(app.getAppPath(), 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    backgroundColor: '#121216',
    title: 'BeatCut Studio',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  const editorFile = path.join(__dirname, '../dist/index.html');
  const isEditor = (contents: Electron.WebContents | null): boolean => {
    if (contents !== window.webContents) return false;
    const url = contents.getURL();
    return devUrl ? url.startsWith(devUrl) : url.startsWith('file:') && new URL(url).pathname.endsWith('/dist/index.html');
  };
  window.webContents.session.setPermissionCheckHandler((contents, permission, _origin, details) =>
    isEditor(contents) && permission === 'media' && details.mediaType !== 'video');
  window.webContents.session.setPermissionRequestHandler((contents, permission, callback, details) => {
    const types = 'mediaTypes' in details ? details.mediaTypes : undefined;
    callback(isEditor(contents) && permission === 'media' && !!types?.includes('audio') && !types.includes('video'));
  });

  attachStudio(window, isEditor);
  attachPlayer(window, isEditor);
  let loaded = false;
  let awaitingClose = false;
  let allowClose = false;
  const onCloseReady = (event: Electron.IpcMainEvent): void => {
    if (event.sender === window.webContents) loaded = true;
  };
  ipcMain.on(IPC.windowCloseReady, onCloseReady);
  window.webContents.on('render-process-gone', () => {
    loaded = false;
    awaitingClose = false;
  });
  window.on('close', (event) => {
    if (!loaded || allowClose) return;
    event.preventDefault();
    if (awaitingClose) return;
    awaitingClose = true;
    window.webContents.send(IPC.windowCloseRequested);
  });

  const onCloseResponse = (event: Electron.IpcMainEvent, allow: boolean): void => {
    if (event.sender !== window.webContents || !awaitingClose) return;
    awaitingClose = false;
    if (allow === true) {
      allowClose = true;
      window.close();
    }
  };
  ipcMain.on(IPC.windowCloseResponse, onCloseResponse);
  window.once('closed', () => {
    ipcMain.removeListener(IPC.windowCloseReady, onCloseReady);
    ipcMain.removeListener(IPC.windowCloseResponse, onCloseResponse);
  });

  if (devUrl) {
    void window.loadURL(devUrl);
  } else {
    void window.loadFile(editorFile);
  }
}

if (process.platform === 'win32') app.setAppUserModelId('app.beatcut.studio');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });

  void app.whenReady().then(() => {
    protocol.handle('bcut-media', (request) => {
      try {
        const parsed = new URL(request.url);
        const rawPath = parsed.searchParams.get('path') ?? '';
        if (!rawPath || !isAuthorizedMediaPath(rawPath)) {
          return new Response('Forbidden', { status: 403 });
        }
        return net.fetch(pathToFileURL(path.resolve(rawPath)).href, { headers: request.headers });
      } catch {
        return new Response('Bad Request', { status: 400 });
      }
    });

    registerMediaHandlers();
    registerVisualizerHandlers();
    registerUpdateHandlers();
    registerRecordedSoundHandlers();
    registerProjectTransferHandlers();
    registerVersions();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    void cleanupTempAudio().finally(() => app.quit());
  }
});
