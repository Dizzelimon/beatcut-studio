import { clamp } from './defaults';

export const DOCK_SIDES = ['left', 'right', 'top', 'bottom'] as const;
export type DockSide = (typeof DOCK_SIDES)[number];
export type PanelArea = DockSide | 'floating';
export const PANEL_IDS = ['library', 'video', 'tools'] as const;
export type PanelId = (typeof PANEL_IDS)[number];
export type WorkspaceMode = 'sound' | 'edit';
export type WorkspacePreset = 'studio' | 'edit' | 'compose';
export interface PanelRect { x: number; y: number; width: number; height: number }
export interface WorkspaceLayout {
  areas: Record<PanelId, PanelArea>;
  floating: Record<PanelId, PanelRect>;
  selected: Partial<Record<DockSide, PanelId>>;
  sizes: Record<DockSide, number>;
  locked: boolean;
}

export const PANEL_NAMES: Record<PanelId, string> = {
  library: 'Библиотека', video: 'Видео-монитор', tools: 'Редактор и инструменты',
};
export const AREA_LABELS: Record<PanelArea, string> = {
  left: 'Слева', right: 'Справа', top: 'Сверху', bottom: 'Снизу', floating: 'Поверх таймлайна',
};

export function createWorkspace(preset: WorkspacePreset = 'studio'): WorkspaceLayout {
  const result: WorkspaceLayout = {
    areas: { library: 'left', video: 'right', tools: 'bottom' },
    selected: { left: 'library', right: 'video', bottom: 'tools' },
    sizes: { left: 288, right: 320, top: 235, bottom: 0 },
    floating: {
      library: { x: 32, y: 35, width: 335, height: 465 },
      video: { x: 100, y: 40, width: 430, height: 335 },
      tools: { x: 65, y: 105, width: 805, height: 440 },
    },
    locked: false,
  };
  if (preset === 'edit') {
    result.areas = { library: 'left', video: 'top', tools: 'right' };
    result.selected = { left: 'library', top: 'video', right: 'tools' };
    result.sizes = { left: 268, right: 288, top: 0, bottom: 0 };
  }
  if (preset === 'compose') {
    result.areas.library = 'right';
    result.selected.right = 'library';
    result.sizes.bottom = 455;
  }
  return result;
}

export function activatePanel(layout: WorkspaceLayout, id: PanelId): WorkspaceLayout {
  const side = layout.areas[id];
  if (side === 'floating' || layout.selected[side] === id) return layout;
  return { ...layout, selected: { ...layout.selected, [side]: id } };
}

export function placePanel(layout: WorkspaceLayout, id: PanelId, area: PanelArea, rect?: PanelRect): WorkspaceLayout {
  return activatePanel({
    ...layout,
    areas: { ...layout.areas, [id]: area },
    floating: rect ? { ...layout.floating, [id]: rect } : layout.floating,
  }, id);
}

export function fitPanel(rect: PanelRect, maxWidth: number, maxHeight: number): PanelRect {
  const width = clamp(rect.width, Math.min(255, maxWidth), maxWidth);
  const height = clamp(rect.height, Math.min(150, maxHeight), maxHeight);
  return { width, height, x: clamp(rect.x, 0, maxWidth - width), y: clamp(rect.y, 0, maxHeight - height) };
}

export function fitDockPair(first: number, second: number, limit: number): [number, number] {
  if (first + second <= limit) return [first, second];
  const width = Math.round(first / (first + second) * limit);
  return [width, limit - width];
}
