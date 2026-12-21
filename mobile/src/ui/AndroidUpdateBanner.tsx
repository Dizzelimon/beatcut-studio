import { t } from './language';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpCircle } from 'lucide-react';
import { version } from '../../package.json';
import { checkAndroidUpdate, type AndroidUpdate } from '../core/androidUpdates';

export { version as mobileVersion };
const DAY = 24 * 60 * 60_000;
const SNOOZE = 'beatcut:android-update-snooze';

export function useAndroidUpdate() {
  const [update, setUpdate] = useState<AndroidUpdate | null>(null);
  const [message, setMessage] = useState('');
  const [checking, setChecking] = useState(false);
  const pending = useRef(false);

  const check = useCallback(async (manual: boolean) => {
    if (pending.current) return;
    pending.current = true;
    if (manual) { setMessage(''); setChecking(true); }
    try {
      const available = await checkAndroidUpdate(version);
      const snooze = localStorage.getItem(SNOOZE)?.split('@');
      const hidden = available && snooze?.[0] === available.version && Number(snooze[1]) > Date.now();
      setUpdate(manual || !hidden ? available : null);
      if (manual && !available) setMessage('У тебя последняя версия BeatCut Mobile.');
    } catch {
      if (manual) setMessage('Проверка недоступна. Проверь интернет и попробуй ещё раз.');
    } finally {
      pending.current = false;
      if (manual) setChecking(false);
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => void check(false), 2_000);
    const repeat = window.setInterval(() => void check(false), DAY);
    return () => { window.clearTimeout(initial); window.clearInterval(repeat); };
  }, [check]);

  return { update, message, checking, check, dismiss: () => {
    if (update) localStorage.setItem(SNOOZE, `${update.version}@${Date.now() + DAY}`);
    setUpdate(null);
  } };
}

export function AndroidUpdateBanner({ update, dismiss }: { update: AndroidUpdate; dismiss: () => void }) {
  return (
    <aside aria-label={t("Обновление BeatCut Mobile")} className="panel project-panel mobile-update">
      <strong><ArrowUpCircle size={18} /> {t("Доступен BeatCut Mobile")} {update.version}</strong>
      <div className="toolbar">
        <a className="secondary update-link" href={update.notes}>{t("Что нового")}</a>
        <a className="primary update-link" href={update.apk}>{t("Скачать APK")}</a>
        <button type="button" className="secondary" onClick={dismiss}>{t("Позже")}</button>
      </div>
    </aside>
  );
}
