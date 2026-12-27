import { t, useLanguage } from '../../i18n';
import { VideoInspector } from '../VideoPreview/VideoInspector';
import { Grip, Pin, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { clamp } from '@shared/defaults';
import {
  AREA_LABELS, DOCK_SIDES, PANEL_IDS, PANEL_NAMES, createWorkspace, activatePanel, fitDockPair, fitPanel, placePanel,
  type DockSide, type PanelId, type PanelRect,
} from '@shared/workspaceLayout';
import { useUIStore } from '@store/useUIStore';
import { BottomDrawer, ToolTabs } from '../BottomDrawer/BottomDrawer';
import { LibraryPanel } from '../LibraryPanel/LibraryPanel';
import { VideoPreviewPanel } from '../VideoPreview/VideoPreviewPanel';

type Gesture = { pointer: number; x: number; y: number } & (
  { kind: 'move' | 'float-size'; panel: PanelId; rect: PanelRect } |
  { kind: 'dock-size'; side: DockSide; size: number }
);
type Draft =
  { kind: 'move' | 'float-size'; panel: PanelId; rect: PanelRect; side?: DockSide } |
  { kind: 'dock-size'; side: DockSide; size: number };

const HEADER = 31;
function dockAt(x: number, y: number): DockSide | undefined {
  const side = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-dock-target]')?.dataset.dockTarget;
  return DOCK_SIDES.find((value) => value === side);
}

export function Workspace({ children, welcome }: { children: ReactNode; welcome: boolean }) {
  useLanguage();
  const edit = useUIStore(s => s.workspaceMode === 'edit');
  const focus = useUIStore(s => s.focusTimeline);
  const names = edit ? { video: 'Просмотр', library: 'Медиафайлы', tools: 'Свойства' } : PANEL_NAMES;
  const element = useRef<HTMLDivElement>(null);
  const layout = useUIStore((s) => s.workspace);
  const update = useUIStore((s) => s.setWorkspace);
  const library = useUIStore((s) => s.libraryOpen);
  const video = useUIStore((s) => s.videoPanelOpen);
  const open = useUIStore((s) => s.drawerOpen);
  const tab = useUIStore((s) => s.drawerTab);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [front, setFront] = useState<PanelId>('tools');
  const [draft, setDraft] = useState<Draft | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const pending = useRef<Draft | null>(null);

  useLayoutEffect(() => {
    const root = element.current;
    if (!root) return;
    const measure = () => setSize({ w: root.clientWidth, h: root.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    gesture.current = null;
    pending.current = null;
    setDraft(null);
  }, [edit, focus, welcome]);

  const visible = { library: library && !welcome, video: video && !welcome, tools: !welcome && (!edit || open) };
  const panelsOn = (side: DockSide) => PANEL_IDS.filter((id) => visible[id] && layout.areas[id] === side);
  const activePanel = (side: DockSide) => {
    const group = panelsOn(side);
    const active = layout.selected[side];
    return active && group.includes(active) ? active : group[0];
  };
  const extent = (side: DockSide) => {
    const panel = activePanel(side);
    if (!panel || focus) return 0;
    if (panel === 'tools' && !open && (side === 'top' || side === 'bottom')) return HEADER;
    if (draft?.kind === 'dock-size' && draft.side === side) return draft.size;
    if (layout.sizes[side]) return layout.sizes[side];
    if (edit && side === 'top') return Math.round(size.h * .56);
    return (tab === 'instrument' ? 445 : tab === 'pads' ? 370 : tab === 'mixer' ? 288 : 256) + HEADER;
  };
  const [left, right] = fitDockPair(extent('left'), extent('right'), Math.max(0, size.w - 390));
  const timelineMin = edit ? 216 : 170;
  const [top, bottom] = fitDockPair(extent('top'), extent('bottom'), Math.max(0, size.h - timelineMin));
  const rendered = { left, right, top, bottom };

  function begin(event: PointerEvent<HTMLButtonElement>, values: Omit<Extract<Gesture, { side: DockSide }>, 'pointer' | 'x' | 'y'> |
    Omit<Extract<Gesture, { panel: PanelId }>, 'pointer' | 'x' | 'y'>) {
    if (layout.locked || gesture.current || event.button !== 0) return;
    gesture.current = { ...values, pointer: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    if (!current || current.pointer !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!pending.current && dx * dx + dy * dy < 25) return;
    let next: Draft;
    if (current.kind === 'dock-size') {
      const horiz = current.side === 'left' || current.side === 'right';
      const opposite = { left: right, right: left, top: bottom, bottom: top }[current.side];
      const max = Math.max(0, (horiz ? size.w - 390 : size.h - timelineMin) - opposite);
      const delta = (horiz ? dx : dy) * (current.side === 'left' || current.side === 'top' ? 1 : -1);
      next = { kind: current.kind, side: current.side, size: clamp(current.size + delta, Math.min(max, horiz ? 190 : 145), max) };
    } else {
      const rect = current.rect;
      next = { kind: current.kind, panel: current.panel, side: dockAt(event.clientX, event.clientY),
        rect: fitPanel(current.kind === 'move'
          ? { ...rect, x: rect.x + dx, y: rect.y + dy }
          : { ...rect, width: Math.min(size.w - rect.x, rect.width + dx), height: Math.min(size.h - rect.y, rect.height + dy) },
          size.w, size.h) };
    }
    pending.current = next;
    setDraft(next);
  }

  function finish(event: PointerEvent<HTMLDivElement>, commit: boolean) {
    if (gesture.current?.pointer !== event.pointerId) return;
    const next = pending.current;
    gesture.current = null;
    pending.current = null;
    setDraft(null);
    if (!commit || !next || !element.current) return;
    if (next.kind === 'dock-size') {
      update((value) => ({ ...value, sizes: { ...value.sizes, [next.side]: next.size } }));
      return;
    }
    const bounds = element.current.getBoundingClientRect();
    if (next.kind === 'move' && (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom)) return;
    const side = next.kind === 'move' ? dockAt(event.clientX, event.clientY) : undefined;
    update((value) => placePanel(value, next.panel, side ?? 'floating', side ? undefined : next.rect));
    setFront(next.panel);
  }

  function hide(id: PanelId) {
    const ui = useUIStore.getState();
    if (id === 'library') ui.setLibraryOpen(false);
    else if (id === 'video') ui.setVideoPanelOpen(false);
    else ui.setDrawerOpen(false);
  }

  function handle(panel: PanelId, selected: boolean, gripOnly = false) {
    return <button key={panel} type="button" className="workspace-tab" aria-pressed={selected} data-panel-handle={panel}
      aria-label={t(names[panel])}
      title={layout.locked ? t(names[panel]) : t('Потяни за название, чтобы перенести панель')}
      onPointerDown={(event) => {
        const bounds = element.current?.getBoundingClientRect();
        if (!bounds) return;
        const rect = fitPanel(layout.floating[panel], size.w, size.h);
        begin(event, { kind: 'move', panel, rect: layout.areas[panel] === 'floating' ? rect : {
          ...rect, x: event.clientX - bounds.left - Math.min(100, rect.width / 3), y: event.clientY - bounds.top - 15,
        } });
      }}
      onClick={() => { update((value) => activatePanel(value, panel)); setFront(panel); }}>
      {!layout.locked && <Grip size={13} className="shrink-0" />}
      {!gripOnly && <span className="truncate">{t(names[panel])}</span>}
    </button>;
  }

  return <div ref={element} data-space={edit ? 'edit' : 'sound'} data-focus={focus}
    className={`workspace ${layout.locked ? 'workspace-locked' : ''} ${edit && top ? 'workspace-cut' : ''}`}
    style={{ gridTemplateColumns: `${left}px minmax(0, 1fr) ${right}px`, gridTemplateRows: `${top}px minmax(0, 1fr) ${bottom}px` }}
    onPointerMove={move} onPointerUp={(e) => finish(e, true)} onPointerCancel={(e) => finish(e, false)}
    onLostPointerCapture={(e) => finish(e, false)}>
    <main className="workspace-main">{children}</main>
    {DOCK_SIDES.map((side) => {
      const group = panelsOn(side);
      if (!group.length) return null;
      const active = activePanel(side);
      const collapsed = (side === 'top' || side === 'bottom') && active === 'tools' && !open;
      return <div key={side} className="workspace-slot" style={{ gridArea: side }} data-dock-slot={side}>
        <div className="workspace-titlebar" data-dock-target={side}>
          {group.map(id => handle(id, id === active, !edit && id === 'tools' && active === id && group.length === 1 && !layout.locked))}
          {!edit && active === 'tools' ? <ToolTabs/> :
            <button type="button" className="workspace-close" title={t('Скрыть панель')} aria-label={t('Скрыть панель') + ' · ' + t(names[active])}
              onClick={() => hide(active)}><X size={14}/></button>}
        </div>
        {!layout.locked && !collapsed && <button type="button" className={`workspace-splitter workspace-splitter-${side}`}
          aria-label={`Размер группы: ${AREA_LABELS[side].toLowerCase()}`}
          onPointerDown={(event) => begin(event, { kind: 'dock-size', side, size: rendered[side] })}
          onKeyDown={(event) => {
            if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
            event.preventDefault();
            const delta = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -24 : 24;
            update((value) => ({ ...value, sizes: { ...value.sizes, [side]: Math.max(145, rendered[side] + delta) } }));
          }} />}
      </div>;
    })}
    {PANEL_IDS.map((id) => {
      const area = layout.areas[id];
      const floating = area === 'floating';
      const show = !focus && visible[id] && (floating || activePanel(area) === id);
      const rect = fitPanel(draft?.kind === 'float-size' && draft.panel === id ? draft.rect : layout.floating[id], size.w, size.h);
      return <div key={id} hidden={!show} data-workspace-panel={id} data-workspace-area={area}
        className={`workspace-panel ${floating ? 'workspace-floating' : ''}`}
        style={floating ? { left: rect.x, top: rect.y, width: rect.width,
          height: id === 'tools' && !open ? HEADER + 2 : rect.height,
          zIndex: id === front ? 24 : 20 } : { gridArea: area }}
        onPointerDownCapture={() => { if (floating) setFront(id); }}>
        {floating && <div className="workspace-titlebar">{handle(id, true)}
          {id === 'tools' && !edit && <ToolTabs/>}
          <button type="button" className="workspace-tab ml-auto" disabled={layout.locked}
            aria-label={`Пристыковать панель «${PANEL_NAMES[id]}»`}
            onClick={() => update((value) => placePanel(value, id, createWorkspace(edit ? 'edit' : 'studio').areas[id]))}><Pin size={13} /></button>
        </div>}
        <div className="workspace-content">
          {id === 'library' && <LibraryPanel />}
          {id === 'video' && show && <VideoPreviewPanel />}
          {id === 'tools' && <>
            {edit && show && <VideoInspector/>}
            <BottomDrawer visible={show && !edit && !focus} />
          </>}
        </div>
        {floating && !layout.locked && (id !== 'tools' || open) && <button type="button" className="workspace-float-resize"
          aria-label={`Размер панели «${PANEL_NAMES[id]}»`}
          onPointerDown={(event) => begin(event, { kind: 'float-size', panel: id, rect })} />}
      </div>;
    })}
    {draft?.kind === 'move' && <>
      <div className="workspace-ghost" aria-hidden style={{ left: draft.rect.x, top: draft.rect.y,
        width: draft.rect.width, height: draft.rect.height }}>{t(names[draft.panel])}</div>
      {DOCK_SIDES.map((side) => <div key={side} aria-hidden data-dock-target={side}
        className={`workspace-drop workspace-drop-${side} ${draft.side === side ? 'is-target' : ''}`}>{t(AREA_LABELS[side])}</div>)}
    </>}
  </div>;
}
