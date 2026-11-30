import { activatePanel, createWorkspace, placePanel, type WorkspaceLayout } from '@shared/workspaceLayout';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ExportLoudnessMode, SnapMode } from '@shared/types/audio';
import { clamp, createId } from '@shared/defaults';

export type TimelineTool = 'select' | 'scissors';
export type LibraryTab = 'sounds' | 'beats' | 'pads' | 'effects';
export type DrawerTab = 'clip' | 'mixer' | 'instrument' | 'beat' | 'pads' | 'enjoykin';
export type ToastKind = 'error' | 'success' | 'info';
export type ThemePreset = 'studio' | 'midnight' | 'graphite' | 'light';
export type UiDensity = 'compact' | 'normal' | 'large';
export type WaveformStyle = 'bars' | 'mirror' | 'solid';
export type VideoAspect = '16:9' | '9:16' | '1:1';

export interface Toast {
  id: string;
  kind: ToastKind;
  message: string;
}

export const MIN_ZOOM = 8;
export const MAX_ZOOM = 2400;

export const THEME_PRESETS: Record<ThemePreset, {
  label: string;
  bg: string;
  panel: string;
  panel2: string;
  line: string;
  ink: string;
  mute: string;
  light?: boolean;
}> = {
  studio: {
    label: 'Тёмная студия',
    bg: '#121216',
    panel: '#1B1B22',
    panel2: '#23232C',
    line: '#2E2E3A',
    ink: '#ECECF3',
    mute: '#8B8B9C',
  },
  midnight: {
    label: 'Полуночный неон',
    bg: '#0B0E17',
    panel: '#121826',
    panel2: '#1A2336',
    line: '#26334D',
    ink: '#F1F5F9',
    mute: '#8CA0C4',
  },
  graphite: {
    label: 'Тёплый графит',
    bg: '#18181B',
    panel: '#222226',
    panel2: '#2C2C32',
    line: '#3A3A44',
    ink: '#F4F4F5',
    mute: '#A1A1AA',
  },
  light: {
    label: 'Светлая студия',
    bg: '#F3F4F8',
    panel: '#FFFFFF',
    panel2: '#E8EAF2',
    line: '#D1D5E4',
    ink: '#181822',
    mute: '#5B6075',
    light: true,
  },
};

export const ACCENT_COLORS = [
  { name: 'Фиолетовый', hex: '#7C5CFF' },
  { name: 'Небесно-синий', hex: '#3D9BFF' },
  { name: 'Изумрудный', hex: '#28C780' },
  { name: 'Оранжевый', hex: '#FF7A3D' },
  { name: 'Неоново-розовый', hex: '#FF4FA3' },
] as const;

interface UIState {
  zoom: number;
  snapMode: SnapMode;
  edgeSnap: boolean;
  rulerMode: 'beats' | 'time';
  startupGuide: boolean;
  preferredExport: 'wav' | 'mp3';

  // Расширенные настройки и редактирование интерфейса
  theme: ThemePreset;
  accentColor: string;
  uiDensity: UiDensity;
  trackHeight: 64 | 82 | 104;
  workspace: WorkspaceLayout;
  instrumentPreviewNotes: boolean;
  instrumentKeyboard: boolean;
  instrumentPreviewGain: number;
  libraryOpen: boolean;
  waveformStyle: WaveformStyle;
  followPlayhead: boolean;
  beginnerMode: boolean;
  guideDismissed: boolean;
  confirmDelete: boolean;
  exportSampleRate: 44100 | 48000;
  exportNormalize: ExportLoudnessMode;
  metronomeVolume: number;
  videoPanelOpen: boolean;
  videoAspect: VideoAspect;
  videoOverlayVisualizer: boolean;
  settingsOpen: boolean;

  tool: TimelineTool;
  selectedClipIds: string[];
  selectedTrackId: string | null;
  instrumentOpenClipId: string | null;
  activeBeatPatternIndex: number;
  libraryTab: LibraryTab;
  welcomeOpen: boolean;
  recoveryName: string | null;
  drawerOpen: boolean;
  drawerTab: DrawerTab;
  previewingAssetId: string | null;
  importing: number;
  exporting: boolean;
  toasts: Toast[];

  setRecoveryName: (name: string | null) => void;
  setWelcomeOpen: (open: boolean) => void;
  setZoom: (zoom: number) => void;
  setSnapMode: (mode: SnapMode) => void;
  setEdgeSnap: (on: boolean) => void;
  setRulerMode: (mode: 'beats' | 'time') => void;
  setStartupGuide: (enabled: boolean) => void;
  setPreferredExport: (format: 'wav' | 'mp3') => void;

  setTheme: (theme: ThemePreset) => void;
  setAccentColor: (color: string) => void;
  setUiDensity: (density: UiDensity) => void;
  setTrackHeight: (height: 64 | 82 | 104) => void;
  setWorkspace: (change: (layout: WorkspaceLayout) => WorkspaceLayout) => void;
  setInstrumentPreviewNotes: (on: boolean) => void;
  setInstrumentKeyboard: (on: boolean) => void;
  setInstrumentPreviewGain: (gain: number) => void;
  setLibraryOpen: (open: boolean) => void;
  setWaveformStyle: (style: WaveformStyle) => void;
  setFollowPlayhead: (on: boolean) => void;
  setBeginnerMode: (on: boolean) => void;
  setGuideDismissed: (dismissed: boolean) => void;
  setConfirmDelete: (on: boolean) => void;
  setExportSampleRate: (rate: 44100 | 48000) => void;
  setExportNormalize: (mode: ExportLoudnessMode) => void;
  setMetronomeVolume: (vol: number) => void;
  setVideoPanelOpen: (open: boolean) => void;
  setVideoAspect: (aspect: VideoAspect) => void;
  setVideoOverlayVisualizer: (on: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  resetUISettings: () => void;

  setTool: (tool: TimelineTool) => void;
  setSelection: (ids: string[]) => void;
  setSelectedTrack: (id: string | null) => void;
  requestOpenInstrumentClip: (clipId: string | null) => void;
  setActiveBeatPatternIndex: (index: number) => void;
  setLibraryTab: (tab: LibraryTab) => void;
  setDrawerOpen: (open: boolean) => void;
  setDrawerTab: (tab: DrawerTab) => void;
  setPreviewing: (assetId: string | null) => void;
  addImporting: (delta: number) => void;
  setExporting: (v: boolean) => void;
  pushToast: (kind: ToastKind, message: string) => void;
  dismissToast: (id: string) => void;
}

const DEFAULT_PERSISTED = {
  zoom: 48,
  snapMode: 'quarter' as SnapMode,
  edgeSnap: true,
  rulerMode: 'beats' as const,
  startupGuide: true,
  preferredExport: 'wav' as const,
  theme: 'studio' as ThemePreset,
  accentColor: '#7C5CFF',
  uiDensity: 'normal' as UiDensity,
  trackHeight: 82 as const,
  workspace: createWorkspace(),
  instrumentPreviewNotes: true,
  instrumentKeyboard: true,
  instrumentPreviewGain: .8,
  libraryOpen: true,
  waveformStyle: 'mirror' as WaveformStyle,
  followPlayhead: true,
  beginnerMode: true,
  guideDismissed: false,
  confirmDelete: false,
  exportSampleRate: 44100 as const,
  exportNormalize: 'peak' as ExportLoudnessMode,
  metronomeVolume: 0.5,
  videoPanelOpen: false,
  videoAspect: '16:9' as VideoAspect,
  videoOverlayVisualizer: false,
};

export const useUIStore = create<UIState>()(persist((set) => ({
  ...DEFAULT_PERSISTED,
  settingsOpen: false,
  tool: 'select',
  selectedClipIds: [],
  selectedTrackId: null,
  instrumentOpenClipId: null,
  activeBeatPatternIndex: 0,
  libraryTab: 'sounds',
  welcomeOpen: true,
  recoveryName: null,
  drawerOpen: true,
  drawerTab: 'clip',
  previewingAssetId: null,
  importing: 0,
  exporting: false,
  toasts: [],

  setRecoveryName: (recoveryName) => set({ recoveryName }),
  setWelcomeOpen: (welcomeOpen) => set({ welcomeOpen }),
  setZoom: (zoom) => set({ zoom: clamp(zoom, MIN_ZOOM, MAX_ZOOM) }),
  setSnapMode: (snapMode) => set({ snapMode }),
  setEdgeSnap: (edgeSnap) => set({ edgeSnap }),
  setRulerMode: (rulerMode) => set({ rulerMode }),
  setStartupGuide: (startupGuide) => set({ startupGuide }),
  setPreferredExport: (preferredExport) => set({ preferredExport }),

  setTheme: (theme) => set({ theme }),
  setAccentColor: (accentColor) => set({ accentColor }),
  setUiDensity: (uiDensity) => set({ uiDensity }),
  setTrackHeight: (trackHeight) => set({ trackHeight }),
  setWorkspace: (change) => set((state) => ({ workspace: change(state.workspace) })),
  setInstrumentPreviewNotes: (instrumentPreviewNotes) => set({ instrumentPreviewNotes }),
  setInstrumentKeyboard: (instrumentKeyboard) => set({ instrumentKeyboard }),
  setInstrumentPreviewGain: (gain) => set({ instrumentPreviewGain: clamp(gain, 0, 1) }),
  setLibraryOpen: (libraryOpen) => set((s) => ({
    libraryOpen, workspace: libraryOpen ? activatePanel(s.workspace, 'library') : s.workspace,
  })),
  setWaveformStyle: (waveformStyle) => set({ waveformStyle }),
  setFollowPlayhead: (followPlayhead) => set({ followPlayhead }),
  setBeginnerMode: (beginnerMode) => set({ beginnerMode }),
  setGuideDismissed: (guideDismissed) => set({ guideDismissed }),
  setConfirmDelete: (confirmDelete) => set({ confirmDelete }),
  setExportSampleRate: (exportSampleRate) => set({ exportSampleRate }),
  setExportNormalize: (exportNormalize) => set({ exportNormalize }),
  setMetronomeVolume: (metronomeVolume) => set({ metronomeVolume: clamp(metronomeVolume, 0, 1.5) }),
  setVideoPanelOpen: (videoPanelOpen) => set((s) => ({
    videoPanelOpen, workspace: videoPanelOpen ? activatePanel(s.workspace, 'video') : s.workspace,
  })),
  setVideoAspect: (videoAspect) => set({ videoAspect }),
  setVideoOverlayVisualizer: (videoOverlayVisualizer) => set({ videoOverlayVisualizer }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  resetUISettings: () => set({ ...DEFAULT_PERSISTED }),

  setTool: (tool) => set({ tool }),
  setSelection: (selectedClipIds) => set({ selectedClipIds }),
  setSelectedTrack: (selectedTrackId) => set({ selectedTrackId }),
  requestOpenInstrumentClip: (instrumentOpenClipId) => set({ instrumentOpenClipId }),
  setActiveBeatPatternIndex: (activeBeatPatternIndex) => set({ activeBeatPatternIndex: Math.max(0, activeBeatPatternIndex) }),
  setLibraryTab: (libraryTab) => set((s) => ({ libraryTab, workspace: activatePanel(s.workspace, 'library') })),
  setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
  setDrawerTab: (drawerTab) => set((s) => ({ drawerTab, workspace: activatePanel(s.workspace, 'tools') })),
  setPreviewing: (previewingAssetId) => set({ previewingAssetId }),
  addImporting: (delta) => set((s) => ({ importing: Math.max(0, s.importing + delta) })),
  setExporting: (exporting) => set({ exporting }),
  pushToast: (kind, message) =>
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id: createId('toast'), kind, message }] })),
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}), {
  name: 'beatcut-settings',
  version: 1,
  migrate: (persisted) => {
    const { libraryPosition, ...settings } = (persisted ?? {}) as Partial<UIState> & { libraryPosition?: 'left' | 'right' };
    const workspace = createWorkspace();
    return { ...DEFAULT_PERSISTED, ...settings, workspace: libraryPosition === 'right' ? placePanel(workspace, 'library', 'right') : workspace };
  },
  partialize: (state) => ({
    zoom: state.zoom,
    snapMode: state.snapMode,
    edgeSnap: state.edgeSnap,
    rulerMode: state.rulerMode,
    startupGuide: state.startupGuide,
    preferredExport: state.preferredExport,
    theme: state.theme,
    accentColor: state.accentColor,
    uiDensity: state.uiDensity,
    trackHeight: state.trackHeight,
    workspace: state.workspace,
    instrumentPreviewNotes: state.instrumentPreviewNotes,
    instrumentKeyboard: state.instrumentKeyboard,
    instrumentPreviewGain: state.instrumentPreviewGain,
    libraryOpen: state.libraryOpen,
    waveformStyle: state.waveformStyle,
    followPlayhead: state.followPlayhead,
    beginnerMode: state.beginnerMode,
    guideDismissed: state.guideDismissed,
    confirmDelete: state.confirmDelete,
    exportSampleRate: state.exportSampleRate,
    exportNormalize: state.exportNormalize,
    metronomeVolume: state.metronomeVolume,
    videoPanelOpen: state.videoPanelOpen,
    videoAspect: state.videoAspect,
    videoOverlayVisualizer: state.videoOverlayVisualizer,
  }),
  onRehydrateStorage: () => (state) => {
    if (state) state.setWelcomeOpen(state.startupGuide);
  },
}));

export const toast = {
  error: (message: string): void => useUIStore.getState().pushToast('error', message),
  success: (message: string): void => useUIStore.getState().pushToast('success', message),
  info: (message: string): void => useUIStore.getState().pushToast('info', message),
};
