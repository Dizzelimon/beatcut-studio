import { useCallback, useEffect, useState } from 'react';
import { ArrowUpCircle, X } from 'lucide-react';
import type { WindowsUpdate } from '@shared/types/ipc';
import { toast } from '@store/useUIStore';

const SNOOZE_KEY = 'beatcut:windows-update-snooze';
const DAY_MS = 24 * 60 * 60_000;

function snoozed(version: string): boolean {
  const value = localStorage.getItem(SNOOZE_KEY)?.split('@');
  return value?.[0] === version && Date.now() < Number(value[1]);
}

export function useWindowsUpdate() {
  const [update, setUpdate] = useState<WindowsUpdate | null>(null);
  const check = useCallback(async (manual: boolean) => {
    try {
      const result = await window.bcut.checkUpdate(manual);
      if (!result.ok) {
        if (manual) toast.info(result.error.message);
        return;
      }
      if (result.data && (manual || !snoozed(result.data.version))) setUpdate(result.data);
      else if (!result.data) {
        setUpdate(null);
        if (manual) toast.info('У тебя последняя версия BeatCut Studio.');
      }
    } catch {
      if (manual) toast.info('Проверка обновлений сейчас недоступна.');
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => void check(false), 2_000);
    const repeat = window.setInterval(() => void check(false), DAY_MS);
    return () => { window.clearTimeout(initial); window.clearInterval(repeat); };
  }, [check]);

  return {
    update,
    check,
    dismiss: () => {
      if (update) localStorage.setItem(SNOOZE_KEY, `${update.version}@${Date.now() + DAY_MS}`);
      setUpdate(null);
    },
  };
}

export function UpdateBanner({ update, onDismiss }: { update: WindowsUpdate; onDismiss: () => void }) {
  const open = async (action: 'notes' | 'download') => {
    if (!await window.bcut.openUpdate(action).catch(() => false)) toast.error('Не удалось открыть страницу релиза.');
  };

  return (
    <aside aria-label="Обновление BeatCut Studio" className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-accent/25 bg-accent/15 px-3 py-1.5 text-xs">
      <span className="flex items-center gap-1.5 font-semibold"><ArrowUpCircle size={15} /> Доступен BeatCut Studio {update.version}</span>
      <button type="button" className="rounded px-1.5 py-1 hover:bg-panel2" onClick={() => void open('notes')}>Что нового</button>
      <button type="button" className="rounded bg-accent px-2 py-1 font-semibold text-white" onClick={() => void open('download')}>Скачать</button>
      <button type="button" className="flex items-center gap-1 rounded px-1.5 py-1 text-mute hover:text-ink" onClick={onDismiss}><X size={13} /> Позже</button>
    </aside>
  );
}
