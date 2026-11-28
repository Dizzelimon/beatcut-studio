import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { SnapMode } from '@shared/types/audio';
import { clamp, createId } from '@shared/defaults';

export type TimelineTool = 'select' | 'scissors';
export type LibraryTab = 'sounds' | 'beats' | 'pads' | 'effects';
export type DrawerTab = 'clip' | 'beat' | 'pads' | 'enjoykin' | 'instrument';
export type ToastKind = 'error' | 'success' | 'info';

export interface Toast {
  id: string;
  kind: ToastKind;
  message: string;
}

export const MIN_ZOOM = 8;
export const MAX_ZOOM = 2400;

interface UIState {
  zoom: number;
  snapMode: SnapMode;
  edgeSnap: boolean;
  rulerMode: 'beats' | 'time';
  startupGuide: boolean;
  preferredExport: 'wav' | 'mp3';
  tool: TimelineTool;
  selectedClipIds: string[];
  selectedTrackId: string | null;
  libraryTab: LibraryTab;
  welcomeOpen: boolean;
  recoveryName: string | null;
  setRecoveryName: (name: string | null) => void;
  setWelcomeOpen: (open: boolean) => void;
  drawerOpen: boolean;
  drawerTab: DrawerTab;
  previewingAssetId: string | null;
  importing: number;
  exporting: boolean;
  toasts: Toast[];

  setZoom: (zoom: number) => void;
  setSnapMode: (mode: SnapMode) => void;
  setEdgeSnap: (on: boolean) => void;
  setRulerMode: (mode: 'beats' | 'time') => void;
  setStartupGuide: (enabled: boolean) => void;
  setPreferredExport: (format: 'wav' | 'mp3') => void;
  setTool: (tool: TimelineTool) => void;
  setSelection: (ids: string[]) => void;
  setSelectedTrack: (id: string | null) => void;
  setLibraryTab: (tab: LibraryTab) => void;
  setDrawerOpen: (open: boolean) => void;
  setDrawerTab: (tab: DrawerTab) => void;
  setPreviewing: (assetId: string | null) => void;
  addImporting: (delta: number) => void;
  setExporting: (v: boolean) => void;
  pushToast: (kind: ToastKind, message: string) => void;
  dismissToast: (id: string) => void;
}

export const useUIStore = create<UIState>()(persist((set) => ({
  zoom: 48,
  snapMode: 'quarter',
  edgeSnap: true,
  rulerMode: 'beats',
  startupGuide: true,
  preferredExport: 'wav',
  tool: 'select',
  selectedClipIds: [],
  selectedTrackId: null,
  libraryTab: 'sounds',
  welcomeOpen: true,
  recoveryName: null,
  setRecoveryName: (recoveryName) => set({ recoveryName }),
  setWelcomeOpen: (welcomeOpen) => set({ welcomeOpen }),
  drawerOpen: true,
  drawerTab: 'clip',
  previewingAssetId: null,
  importing: 0,
  exporting: false,
  toasts: [],

  setZoom: (zoom) => set({ zoom: clamp(zoom, MIN_ZOOM, MAX_ZOOM) }),
  setSnapMode: (snapMode) => set({ snapMode }),
  setEdgeSnap: (edgeSnap) => set({ edgeSnap }),
  setRulerMode: (rulerMode) => set({ rulerMode }),
  setStartupGuide: (startupGuide) => set({ startupGuide }),
  setPreferredExport: (preferredExport) => set({ preferredExport }),
  setTool: (tool) => set({ tool }),
  setSelection: (selectedClipIds) => set({ selectedClipIds }),
  setSelectedTrack: (selectedTrackId) => set({ selectedTrackId }),
  setLibraryTab: (libraryTab) => set({ libraryTab }),
  setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
  setDrawerTab: (drawerTab) => set({ drawerTab }),
  setPreviewing: (previewingAssetId) => set({ previewingAssetId }),
  addImporting: (delta) => set((s) => ({ importing: Math.max(0, s.importing + delta) })),
  setExporting: (exporting) => set({ exporting }),
  pushToast: (kind, message) =>
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id: createId('toast'), kind, message }] })),
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}), {
  name: 'beatcut-settings',
  partialize: ({ zoom, snapMode, edgeSnap, rulerMode, startupGuide, preferredExport }) =>
    ({ zoom, snapMode, edgeSnap, rulerMode, startupGuide, preferredExport }),
  onRehydrateStorage: () => (state) => {
    if (state) state.setWelcomeOpen(state.startupGuide);
  },
}));

export const toast = {
  error: (message: string): void => useUIStore.getState().pushToast('error', message),
  success: (message: string): void => useUIStore.getState().pushToast('success', message),
  info: (message: string): void => useUIStore.getState().pushToast('info', message),
};
