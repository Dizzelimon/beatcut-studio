import type { ExportLoudnessMode } from '@shared/types/audio';

export type SnapGrid = 'sixteenth' | 'eighth' | 'beat' | 'bar';
export type Format = 'wav' | 'mp3';
export type DockMode = 'single' | 'left' | 'right' | 'floating';
export type WorkspaceTool = 'composer' | 'forge' | 'instrument' | 'visualizer' | 'pads' | 'sounds' | 'beat';
export type MobileTheme = 'studio' | 'midnight' | 'light';

export interface EditorPreferences {
  snap: boolean;
  grid: SnapGrid;
  clipEdges: boolean;
  ruler: 'beats' | 'time';
  zoom: number;
  format: Format;
  exportNormalize: ExportLoudnessMode;
  startupGuide: boolean;
  beginnerGuide: boolean;
  theme: MobileTheme;
  accent: string;
  previewNotes: boolean;
  pianoGain: number;
  pianoOctaves: 1 | 2;
  keyboardPiano: boolean;
  workspaceMode: DockMode;
  workspaceTool: WorkspaceTool;
  workspaceWidth: number;
}

export const EDITOR_DEFAULTS: EditorPreferences = {
  snap: true,
  grid: 'sixteenth',
  clipEdges: true,
  ruler: 'beats',
  zoom: 36,
  format: 'wav',
  exportNormalize: 'peak',
  startupGuide: false,
  beginnerGuide: true,
  theme: 'studio',
  accent: '#8a70ff',
  previewNotes: true,
  pianoGain: .82,
  pianoOctaves: 1,
  keyboardPiano: true,
  workspaceMode: 'single',
  workspaceTool: 'instrument',
  workspaceWidth: .43,
};

export const MAX_TIMELINE_ZOOM = 2400;

const KEY = 'beatcut-editor-preferences';

export function readPreferences(): EditorPreferences {
  try {
    const saved: Partial<EditorPreferences> = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      snap: typeof saved.snap === 'boolean' ? saved.snap : EDITOR_DEFAULTS.snap,
      grid: ['sixteenth', 'eighth', 'beat', 'bar'].includes(saved.grid ?? '') ? saved.grid! : EDITOR_DEFAULTS.grid,
      clipEdges: typeof saved.clipEdges === 'boolean' ? saved.clipEdges : EDITOR_DEFAULTS.clipEdges,
      ruler: saved.ruler === 'time' ? 'time' : 'beats',
      zoom: typeof saved.zoom === 'number' && saved.zoom >= 16 && saved.zoom <= MAX_TIMELINE_ZOOM ? saved.zoom : EDITOR_DEFAULTS.zoom,
      format: saved.format === 'mp3' ? 'mp3' : 'wav',
      exportNormalize: saved.exportNormalize === 'off' || saved.exportNormalize === 'lufs14' ? saved.exportNormalize : 'peak',
      startupGuide: saved.startupGuide === true,
      beginnerGuide: typeof saved.beginnerGuide === 'boolean' ? saved.beginnerGuide : EDITOR_DEFAULTS.beginnerGuide,
      theme: saved.theme === 'midnight' || saved.theme === 'light' ? saved.theme : 'studio',
      previewNotes: saved.previewNotes !== false,
      pianoGain: typeof saved.pianoGain === 'number' && saved.pianoGain >= 0 && saved.pianoGain <= 1 ? saved.pianoGain : EDITOR_DEFAULTS.pianoGain,
      pianoOctaves: saved.pianoOctaves === 2 ? 2 : 1,
      keyboardPiano: saved.keyboardPiano !== false,
      workspaceMode: saved.workspaceMode === 'left' || saved.workspaceMode === 'right' || saved.workspaceMode === 'floating' ? saved.workspaceMode : 'single',
      workspaceTool: saved.workspaceTool && ['composer', 'forge', 'instrument', 'visualizer', 'pads', 'sounds', 'beat'].includes(saved.workspaceTool)
        ? saved.workspaceTool : EDITOR_DEFAULTS.workspaceTool,
      workspaceWidth: typeof saved.workspaceWidth === 'number' && saved.workspaceWidth >= .32 && saved.workspaceWidth <= .58
        ? saved.workspaceWidth : EDITOR_DEFAULTS.workspaceWidth,
      accent: typeof saved.accent === 'string' && /^#[0-9a-f]{6}$/i.test(saved.accent) ? saved.accent : EDITOR_DEFAULTS.accent,
    };
  } catch {
    return EDITOR_DEFAULTS;
  }
}

export function savePreferences(preferences: EditorPreferences): void {
  try { localStorage.setItem(KEY, JSON.stringify(preferences)); } catch { /* Keep preferences in this session. */ }
}

export function gridSize(grid: SnapGrid, bar: number): number {
  return { sixteenth: 0.25, eighth: 0.5, beat: 1, bar }[grid];
}
