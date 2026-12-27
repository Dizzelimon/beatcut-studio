import type { VisualAspect } from '../visualizer';
import type { Project, VideoFilterPreset } from './project';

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
  versionsList: 'versions:list',
  versionsFolder: 'versions:folder',
  versionsSave: 'versions:save',
  versionsRead: 'versions:read',
  versionsDelete: 'versions:delete',
  recoverySave: 'recovery:save',
  recoveryRead: 'recovery:read',
  recoveryClear: 'recovery:clear',
  stemsStart: 'stems:start',
  stemsAdd: 'stems:add',
  stemsFinish: 'stems:finish',
  stemsCancel: 'stems:cancel',
  exportWav: 'export:wav',
  exportMp3: 'export:mp3',
  exportMp4: 'export:mp4',
  visualizerStart: 'visualizer:start',
  visualizerFrame: 'visualizer:frame',
  visualizerFinish: 'visualizer:finish',
  visualizerCancel: 'visualizer:cancel',
  projectConfirmUnsaved: 'project:confirm-unsaved',
  recordedSoundOpenSource: 'sounds:open-source',
  recordedSoundRead: 'sounds:read-recording',
  updateCheck: 'update:check',
  updateOpen: 'update:open',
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

export interface StemSetup {
  game?:import('../gameAudio').GamePackage;
  name: string;
  count: number;
  bpm: number;
  startBeat: number;
  endBeat: number;
  mode: 'tracks' | 'groups';
  sampleRate: 44100 | 48000;
  tailSeconds: number;
}

export interface ExportAudioResult {
  filePath: string;
}

export interface VideoExportSegment {
  pulseSeconds?: number;
  phaseSeconds?: number;
  filePath: string;
  startSeconds: number;
  durationSeconds: number;
  offsetSeconds: number;
  playbackRate: number;
  filter: VideoFilterPreset;
  fit: 'contain' | 'cover';
  opacity: number;
  zoom: number;
  endZoom?: number;
}

export interface ExportVideoOptions {
  fps?: 24 | 25 | 30 | 60;
  quality?: 720 | 1080;
  audioWav: Uint8Array;
  suggestedName: string;
  aspect: '16:9' | '9:16' | '1:1';
  segments: VideoExportSegment[];
  totalDurationSeconds: number;
}

export interface VisualizerBackgroundVideo {
  timeline?: { segments: VideoExportSegment[]; duration: number };
  path: string;
  fit: 'cover' | 'contain';
  dim: number;
  blur: number;
  loop: boolean;
  startOffsetSeconds?: number;
}

export interface VisualizerExportSetup {
  wav: Uint8Array;
  name: string;
  aspect: VisualAspect;
  quality: 720 | 1080;
  fps: 24 | 30 | 60;
  frames: number;
  frameFormat?: 'jpeg' | 'png' | 'rawvideo';
  useGpu?: boolean;
  backgroundVideo?: VisualizerBackgroundVideo;
}

export interface WindowsUpdate {
  version: string;
  filename: string;
}

export type VersionKind = 'auto' | 'before' | 'take' | 'manual';
export interface VersionInfo {
  id: string;
  projectId: string;
  projectName: string;
  created: number;
  name: string;
  kind: VersionKind;
  author: import('../playground').Client;
  bpm: number;
  clips: number;
}
export interface BeatCutApi {
  player?: import('../player').NativePlayer;
  versions: {
    list(): Promise<{folder:string; versions:VersionInfo[]}>;
    folder(reset: boolean): Promise<void>;
    save(project:Project, generated:GeneratedAudio[], kind:VersionKind, name:string, author:VersionInfo['author']): Promise<VersionInfo>;
    read(id:string): Promise<ProjectOpenResult>;
    remove(id:string): Promise<void>;
  };
  studio: import('../playground').LinkAPI;
  openRecordedSoundSource(id: string): Promise<void>;
  readRecordedSound(name: string): Promise<Uint8Array | null>;
  checkUpdate(manual: boolean): Promise<IpcResult<WindowsUpdate | null>>;
  openUpdate(action: 'notes' | 'download'): Promise<boolean>;
  pickMediaFiles(multiple?: boolean): Promise<IpcResult<string[]>>;
  getPathForFile(file: File): string;
  prepareMedia(filePath: string): Promise<IpcResult<PreparedMedia>>;
  readFile(filePath: string): Promise<IpcResult<Uint8Array>>;
  getMediaUrl(filePath: string): string;
  saveProject(project: Project, existingPath: string | null, generated: GeneratedAudio[], saveAs: boolean, distinct?: boolean): Promise<IpcResult<ProjectSaveResult>>;
  openProject(): Promise<IpcResult<ProjectOpenResult>>;
  bundleProject(project: Project, previousPath: string | null, generated: GeneratedAudio[], originals?: boolean): Promise<IpcResult<ProjectSaveResult>>;
  saveRecovery(project: Project, generated: GeneratedAudio[]): Promise<boolean>;
  readRecovery(): Promise<ProjectOpenResult | null>;
  clearRecovery(): Promise<void>;
  stems: {
    start(options: StemSetup): Promise<IpcResult<string>>;
    add(id: string, label: string, wav: Uint8Array): Promise<IpcResult<number>>;
    finish(id: string): Promise<IpcResult<number>>;
    cancel(id: string): Promise<void>;
  };
  exportWav(bytes: Uint8Array, suggestedName: string): Promise<IpcResult<ExportAudioResult>>;
  exportMp3(bytes: Uint8Array, suggestedName: string): Promise<IpcResult<ExportAudioResult>>;
  exportMp4(options: ExportVideoOptions): Promise<IpcResult<ExportAudioResult>>;
  visualizerStart(options: VisualizerExportSetup): Promise<IpcResult<string>>;
  visualizerFrame(id: string, frame: Uint8Array): Promise<IpcResult<number>>;
  visualizerFinish(id: string): Promise<IpcResult<ExportAudioResult>>;
  visualizerCancel(id: string): Promise<void>;
  confirmUnsaved(): Promise<UnsavedChoice>;
  onCloseRequested(listener: () => void): () => void;
  respondToClose(allow: boolean): void;
}

declare global {
  interface Window {
    bcut: BeatCutApi;
  }
}
