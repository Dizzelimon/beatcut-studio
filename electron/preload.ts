import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { IPC, type BeatCutApi } from '../src/shared/types/ipc';

const api: BeatCutApi = {
  player: {
    devices: (...args) => ipcRenderer.invoke('player:devices', ...args),
    chooseEffect: (...args) => ipcRenderer.invoke('player:chooseEffect', ...args),
    open: (...args) => ipcRenderer.invoke('player:open', ...args),
    append: (...args) => ipcRenderer.invoke('player:append', ...args),
    start: (...args) => ipcRenderer.invoke('player:start', ...args),
    control: (...args) => ipcRenderer.invoke('player:control', ...args),
    close: (...args) => ipcRenderer.invoke('player:close', ...args),
  },
  stems: {
    start: (options) => ipcRenderer.invoke(IPC.stemsStart, options),
    add: (id, label, wav) => ipcRenderer.invoke(IPC.stemsAdd, id, label, wav),
    finish: (id) => ipcRenderer.invoke(IPC.stemsFinish, id),
    cancel: (id) => ipcRenderer.invoke(IPC.stemsCancel, id),
  },
  versions: {
    list: () => ipcRenderer.invoke(IPC.versionsList),
    folder: (reset) => ipcRenderer.invoke(IPC.versionsFolder, reset),
    save: (...args) => ipcRenderer.invoke(IPC.versionsSave, ...args),
    read: (id) => ipcRenderer.invoke(IPC.versionsRead, id),
    remove: (id) => ipcRenderer.invoke(IPC.versionsDelete, id),
  },
  studio: {
    plugins: request=>ipcRenderer.invoke('studio:plugins',request),
    model: (input) => ipcRenderer.invoke('studio:local', input),
    state: () => ipcRenderer.invoke('studio:link', 'state'),
    configure: (enabled, mode, rotate) => ipcRenderer.invoke('studio:link', 'configure', enabled, mode, rotate),
    config: (client, install) => ipcRenderer.invoke('studio:link', 'config', install, null, false, client),
    audioFolder: client => ipcRenderer.invoke('studio:audio-folder', client),
    readAudio: (client, relativePath) => ipcRenderer.invoke('studio:audio-read', client, relativePath),
    revokeAudioFolders: () => ipcRenderer.invoke('studio:audio-revoke'),
    saveChain: preset=>ipcRenderer.invoke('studio:chain-save',preset),
    loadChain: ()=>ipcRenderer.invoke('studio:chain-load'),
    saveDSP: preset=>ipcRenderer.invoke('studio:dsp-save',preset),
    loadDSP: ()=>ipcRenderer.invoke('studio:dsp-load'),
    saveInstrumentPreset: preset => ipcRenderer.invoke('studio:preset-save', preset),
    loadInstrumentPreset: () => ipcRenderer.invoke('studio:preset-load'),
    handle(run, cancel) {
      const start = (_: Electron.IpcRendererEvent, req: import('../src/shared/playground').Request) => {
        void run(req).then(result => ipcRenderer.send('studio:reply', req.id, result));
      };
      const stop = (_: Electron.IpcRendererEvent, id: string) => cancel(id);
      ipcRenderer.on('studio:run', start);
      ipcRenderer.on('studio:cancel', stop);
      return () => { ipcRenderer.off('studio:run', start); ipcRenderer.off('studio:cancel', stop); };
    },
  },
  pickMediaFiles: (multiple) => ipcRenderer.invoke(IPC.mediaPickFiles, multiple),
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return (file as File & { path?: string }).path ?? '';
    }
  },
  prepareMedia: (filePath: string) => ipcRenderer.invoke(IPC.mediaPrepare, filePath),
  readFile: (filePath: string) => ipcRenderer.invoke(IPC.mediaReadFile, filePath),
  getMediaUrl: (filePath: string) => `bcut-media://local/media?path=${encodeURIComponent(filePath)}`,
  saveProject: (project, existingPath, generated, saveAs, distinct) =>
    ipcRenderer.invoke(IPC.projectSave, project, existingPath, generated, saveAs, distinct),
  openProject: () => ipcRenderer.invoke(IPC.projectOpen),
  bundleProject: (project, previousPath, generated, originals) => ipcRenderer.invoke(IPC.projectBundle, project, previousPath, generated, originals),
  saveRecovery: (project, generated) => ipcRenderer.invoke(IPC.recoverySave, project, generated),
  readRecovery: () => ipcRenderer.invoke(IPC.recoveryRead),
  clearRecovery: () => ipcRenderer.invoke(IPC.recoveryClear),
  exportWav: (bytes, suggestedName) => ipcRenderer.invoke(IPC.exportWav, bytes, suggestedName),
  exportMp3: (bytes, suggestedName) => ipcRenderer.invoke(IPC.exportMp3, bytes, suggestedName),
  exportMp4: (options) => ipcRenderer.invoke(IPC.exportMp4, options),
  openRecordedSoundSource: (id) => ipcRenderer.invoke(IPC.recordedSoundOpenSource, id),
  readRecordedSound: (name) => ipcRenderer.invoke(IPC.recordedSoundRead, name),
  checkUpdate: (manual) => ipcRenderer.invoke(IPC.updateCheck, manual),
  openUpdate: (action) => ipcRenderer.invoke(IPC.updateOpen, action),
  visualizerStart: (options) => ipcRenderer.invoke(IPC.visualizerStart, options),
  visualizerFrame: (id, frame) => ipcRenderer.invoke(IPC.visualizerFrame, id, frame),
  visualizerFinish: (id) => ipcRenderer.invoke(IPC.visualizerFinish, id),
  visualizerCancel: (id) => ipcRenderer.invoke(IPC.visualizerCancel, id),
  confirmUnsaved: () => ipcRenderer.invoke(IPC.projectConfirmUnsaved),
  onCloseRequested: (listener) => {
    const handler = (): void => listener();
    ipcRenderer.on(IPC.windowCloseRequested, handler);
    ipcRenderer.send(IPC.windowCloseReady);
    return () => { ipcRenderer.removeListener(IPC.windowCloseRequested, handler); };
  },
  respondToClose: (allow) => ipcRenderer.send(IPC.windowCloseResponse, allow),
};

contextBridge.exposeInMainWorld('bcut', api);

