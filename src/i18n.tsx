import { useSyncExternalStore } from 'react';
import messages from './messages.json';

type Language = 'ru' | 'en' | 'es';
const key = 'beatcut.language';
const listeners = new Set<() => void>();
const catalog: Record<string, string[]> = messages;

function readLanguage(): Language {
  try {
    const saved = localStorage.getItem(key);
    if (saved === 'en' || saved === 'es') return saved;
  } catch { /* Storage can be disabled. */ }
  return 'ru';
}

let language = readLanguage();
if (typeof document !== 'undefined') document.documentElement.lang = language;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useLanguage() {
  return useSyncExternalStore(subscribe, () => language);
}

export function t(source: string): string {
  if (language === 'ru') return source;
  return catalog[source]?.[language === 'en' ? 0 : 1] ?? source;
}

function changeLanguage(next: string) {
  if (next !== 'ru' && next !== 'en' && next !== 'es') return;
  language = next;
  document.documentElement.lang = next;
  try { localStorage.setItem(key, next); } catch { /* Keep selection for this session. */ }
  listeners.forEach(listener => listener());
}

export function LanguagePicker() {
  const current = useLanguage();
  return (
    <label className="inline-flex items-center gap-2 text-xs text-mute">
      {current === 'en' ? 'Language' : `${t('Язык')} / Language`}
      <select className="rounded-lg border border-line bg-bg px-2 py-1 text-ink"
        value={current} onChange={event => changeLanguage(event.target.value)}>
        <option value="ru">Русский</option>
        <option value="en">English</option>
        <option value="es">Español</option>
      </select>
    </label>
  );
}
