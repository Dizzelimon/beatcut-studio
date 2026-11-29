import type { ExportLoudnessMode } from '@shared/types/audio';

export type SnapGrid = 'sixteenth' | 'eighth' | 'beat' | 'bar';
export type Format = 'wav' | 'mp3';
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
};

export const MAX_TIMELINE_ZOOM = 1200;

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
