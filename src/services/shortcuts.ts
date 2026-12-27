import { SNAP_STEP_BEATS } from '@shared/types/audio';
import { useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { useUIStore } from '@store/useUIStore';
import { transportSeek, transportToggle } from './audioRuntime';
import { exportProjectAudio, openProjectFromDisk, saveCurrentProject } from './projectService';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return target.type !== 'range' && target.type !== 'button';
  return target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target.isContentEditable;
}

export function installShortcuts(): () => void {
  const endGesture = (e: PointerEvent): void => useProjectStore.getState().endEditGesture(e.pointerId);
  const onBlur = (): void => useProjectStore.getState().endEditGesture();
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return;

    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();

    if (ctrl && !e.altKey && (key === 's' || key === 'o' || key === 'e')) {
      e.preventDefault();
      if (e.repeat) return;
      if (key === 's') void saveCurrentProject(e.shiftKey);
      if (key === 'o') void openProjectFromDisk();
      if (key === 'e') void exportProjectAudio();
      return;
    }

    if (isTypingTarget(e.target)) return;
    const ui = useUIStore.getState();
    if (!ctrl && !e.shiftKey && e.altKey && (e.code === 'Digit1' || e.code === 'Digit2')) {
      e.preventDefault();
      if (!e.repeat) ui.openWorkspace(e.code === 'Digit1' ? 'edit' : 'sound');
      return;
    }
    if (e.altKey) return;
    if (e.code === 'F6' && !ctrl && !e.shiftKey) {
      e.preventDefault();
      if (!e.repeat) ui.toggleFocus();
      return;
    }

    if (ctrl && key === 'a') {
      e.preventDefault();
      const allIds = useProjectStore.getState().project.tracks.flatMap((t) => t.clips.map((c) => c.id));
      ui.setSelection(allIds);
      return;
    }

    if (ctrl && (key === 'z' || key === 'y')) {
      e.preventDefault();
      const store = useProjectStore.getState();
      if (key === 'y' || e.shiftKey) store.redo();
      else store.undo();
      return;
    }

    if (!ctrl && e.code === 'Space') {
      if (e.target instanceof HTMLElement && e.target.closest('button, summary')) return;
      e.preventDefault();
      if (!e.repeat) void transportToggle();
      return;
    }

    const selected = ui.selectedClipIds;
    if (ctrl && key === 'd' && selected.length > 0) {
      e.preventDefault();
      const created = useProjectStore.getState().duplicateClips(selected);
      if (created.length > 0) ui.setSelection(created);
    } else if ((ctrl && key === 'b') || (!ctrl && key === 's')) {
      if (selected.length) {
        e.preventDefault();
        if (e.repeat) return;
        const store = useProjectStore.getState();
        const beat = useTransportStore.getState().positionBeat;
        const selection: string[] = [];
        const unlocked = new Set(store.project.tracks.filter((t) => !t.locked).flatMap((t) => t.clips.map((c) => c.id)));
        store.batchEdits(() => {
          for (const id of new Set(selected)) {
            selection.push(unlocked.has(id) ? (store.splitClip(id, beat)?.[1] ?? id) : id);
          }
        });
        ui.setSelection(selection);
      }
    } else if (!ctrl && (key === 'delete' || key === 'backspace') && selected.length > 0) {
      e.preventDefault();
      const store = useProjectStore.getState();
      const unlocked = new Set(store.project.tracks.filter((t) => !t.locked).flatMap((t) => t.clips.map((c) => c.id)));
      const removable = selected.filter((id) => unlocked.has(id));
      if (removable.length > 0) {
        store.removeClips(removable);
        ui.setSelection(selected.filter((id) => !unlocked.has(id)));
      }
    } else if (!ctrl && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && selected.length > 0) {
      e.preventDefault();
      const store = useProjectStore.getState();
      const beatsPerBar = store.project.timeSignature[0] || 4;
      const step = ui.snapMode === 'off' ? 0.25 : ui.snapMode === 'bar' ? beatsPerBar : SNAP_STEP_BEATS[ui.snapMode];
      const delta = (e.key === 'ArrowLeft' ? -1 : 1) * step;
      const moves = [];
      for (const track of store.project.tracks) {
        for (const clip of track.clips) {
          if (selected.includes(clip.id)) {
            moves.push({ clipId: clip.id, trackId: track.id, startBeat: Math.max(0, clip.startBeat + delta) });
          }
        }
      }
      if (moves.length > 0) store.moveClips(moves);
    } else if (!ctrl && (key === 'b' || key === 'c')) {
      ui.setTool('scissors');
    } else if (!ctrl && key === 'v') {
      ui.setTool('select');
    } else if (!ctrl && key === 'escape' && selected.length > 0) {
      ui.setSelection([]);
    } else if (!ctrl && key === 'home') {
      e.preventDefault();
      transportSeek(0);
    }
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('pointerup', endGesture);
  window.addEventListener('pointercancel', endGesture);
  window.addEventListener('blur', onBlur);
  return () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('pointerup', endGesture);
    window.removeEventListener('pointercancel', endGesture);
    window.removeEventListener('blur', onBlur);
  };
}
