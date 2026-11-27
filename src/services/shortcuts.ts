import { useProjectStore } from '@store/useProjectStore';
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

    if (isTypingTarget(e.target) || e.altKey) return;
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

    const ui = useUIStore.getState();
    const selected = ui.selectedClipIds;
    if (ctrl && key === 'd' && selected.length > 0) {
      e.preventDefault();
      const created = useProjectStore.getState().duplicateClips(selected);
      if (created.length > 0) ui.setSelection(created);
    } else if (!ctrl && (key === 'delete' || key === 'backspace') && selected.length > 0) {
      e.preventDefault();
      useProjectStore.getState().removeClips(selected);
      ui.setSelection([]);
    } else if (!ctrl && (key === 'b' || key === 'c')) {
      ui.setTool('scissors');
    } else if (!ctrl && key === 'v') {
      ui.setTool('select');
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
