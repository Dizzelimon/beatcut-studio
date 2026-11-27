import type { Project } from './project';

export type IpcErrorCode =
  | 'CANCELLED'
  | 'READ_FAILED'
  | 'WRITE_FAILED'
  | 'NO_AUDIO_STREAM'
  | 'UNSUPPORTED_FORMAT'
  | 'FFMPEG_MISSING'
  | 'FFMPEG_FAILED'
  | 'INVALID_PROJECT'
  | 'UNKNOWN';

export interface IpcError {
  code: IpcErrorCode;
  message: string;
}

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: IpcError };

export const IPC = {
  mediaPickFiles: 'media:pick-files',
  mediaPrepare: 'media:prepare',
  mediaReadFile: 'media:read-file',
  projectSave: 'project:save',
  projectOpen: 'project:open',
  projectBundle: 'project:bundle',
  recoverySave: 'recovery:save',
  recoveryRead: 'recovery:read',
  recoveryClear: 'recovery:clear',
  exportWav: 'export:wav',
  exportMp3: 'export:mp3',
  projectConfirmUnsaved: 'project:confirm-unsaved',
  windowCloseReady: 'window:close-ready',
  windowCloseRequested: 'window:close-requested',
  windowCloseResponse: 'window:close-response',
} as const;

export interface PreparedMedia {
  originalPath: string;
  playablePath: string;
  name: string;
  kind: 'audio' | 'video';
}

export interface ProjectOpenResult {
  filePath: string;
  project: Project;
  generatedPaths: { assetId: string; filePath: string }[];
}

export interface GeneratedAudio {
  assetId: string;
  wav: Uint8Array;
}

export type UnsavedChoice = 'save' | 'discard' | 'cancel';

export interface ProjectSaveResult {
  filePath: string;
}

export interface ExportAudioResult {
  filePath: string;
}

export interface BeatCutApi {
  pickMediaFiles(multiple?: boolean): Promise<IpcResult<string[]>>;
  getPathForFile(file: File): string;
  prepareMedia(filePath: string): Promise<IpcResult<PreparedMedia>>;
  readFile(filePath: string): Promise<IpcResult<Uint8Array>>;
  saveProject(project: Project, existingPath: string | null, generated: GeneratedAudio[], saveAs: boolean): Promise<IpcResult<ProjectSaveResult>>;
  openProject(): Promise<IpcResult<ProjectOpenResult>>;
  bundleProject(project: Project, previousPath: string | null, generated: GeneratedAudio[]): Promise<IpcResult<ProjectSaveResult>>;
  saveRecovery(project: Project, generated: GeneratedAudio[]): Promise<boolean>;
  readRecovery(): Promise<ProjectOpenResult | null>;
  clearRecovery(): Promise<void>;
  exportWav(bytes: Uint8Array, suggestedName: string): Promise<IpcResult<ExportAudioResult>>;
  exportMp3(bytes: Uint8Array, suggestedName: string): Promise<IpcResult<ExportAudioResult>>;
  confirmUnsaved(): Promise<UnsavedChoice>;
  onCloseRequested(listener: () => void): () => void;
  respondToClose(allow: boolean): void;
}

declare global {
  interface Window {
    bcut: BeatCutApi;
  }
}
