import { t } from './language';
import { AudioEngine } from '@audio/AudioEngine';
import { useEffect, useRef, useState } from 'react';
import type { MobileSession } from '../core/session';
import type { Operation } from './TimelineEditor';

export function VoiceRecorder({ session, disabled, run, onSketch }: { onSketch?: (buffer: AudioBuffer) => Promise<string>; session: MobileSession; disabled: boolean; run: Operation }) {
  const recorder = useRef<MediaRecorder | null>(null);
  const timeout = useRef(0);
  const mounted = useRef(false);
  const pending = useRef(false);
  const [status, setStatus] = useState<'idle' | 'permission' | 'recording' | 'saving'>('idle');
  const [take, setTake] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [micError, setMicError] = useState('');
  useEffect(() => {
    mounted.current = true;
    const stop = () => { if (recorder.current?.state === 'recording') recorder.current.stop(); };
    const onVisibility = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beatcut-background', stop);
    return () => {
      mounted.current = false;
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beatcut-background', stop);
    };
  }, []);
  useEffect(() => {
    if (!take) { setUrl(''); return; }
    const objectUrl = URL.createObjectURL(take);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [take]);

  const start = async () => {
    if (pending.current || recorder.current) return;
    setMicError('');
    pending.current = true;
    setStatus('permission');
    let stream: MediaStream | null = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('Запись с микрофона недоступна.');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false });
      if (!mounted.current) { stream.getTracks().forEach((track) => track.stop()); return; }
      session.stop();
      const input = new MediaRecorder(stream);
      const source = stream;
      const parts: Blob[] = [];
      input.ondataavailable = (event) => { if (event.data.size) parts.push(event.data); };
      input.onerror = () => {
        if (mounted.current) setMicError('Запись прервалась. Попробуй ещё раз.');
      };
      input.onstop = () => {
        source.getTracks().forEach((track) => track.stop());
        clearTimeout(timeout.current);
        recorder.current = null;
        if (!mounted.current) return;
        setStatus('idle');
        if (parts.length) setTake(new File(parts, 'Запись с микрофона', { type: input.mimeType }));
      };
      input.start();
      setTake(null);
      recorder.current = input;
      setStatus('recording');
      timeout.current = window.setTimeout(() => {
        if (input.state === 'recording') input.stop();
      }, onSketch ? 30_000 : 175_000);
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      if (mounted.current) {
        setStatus('idle');
        setMicError(error instanceof DOMException ? 'Разреши BeatCut доступ к микрофону в настройках устройства.' :
          error instanceof Error ? error.message : 'Не удалось начать запись.');
      }
    } finally {
      pending.current = false;
    }
  };

  return <details className="panel project-panel">
    <summary>{t("Микрофон")}</summary>
    <p className="muted">{t("Запиши фразу, прослушай дубль и добавь его на дорожку.")}</p>
    {micError && <p role="alert" className="notice failure">{micError}</p>}
    <div className="toolbar">
      {status === 'recording' ? <button className="danger" onClick={() => {
        if (recorder.current?.state !== 'recording') return;
        setStatus('saving'); recorder.current.stop();
      }}>{t("Остановить запись")}</button> : <button className="secondary" disabled={disabled || status !== 'idle'}
        onClick={() => void start()}>{status === 'permission' ? t('Запрашиваю микрофон…') : take ? 'Перезаписать' : 'Записать голос'}</button>}
      {take && onSketch && <button className="primary" disabled={disabled} onClick={() => void run(async () =>
        onSketch(await AudioEngine.instance.decode(new Uint8Array(await take.arrayBuffer()))))}>{t("Разобрать запись")}</button>}
      {take && !onSketch && <button className="primary" disabled={disabled} onClick={() => void run(async () => {
        const asset = await session.importSound(take, true);
        setTake(null);
        return `«${asset.name}» добавлена на дорожку «Голос».`;
      })}>{t("Голос в проект")}</button>}
    </div>
    {url && <audio controls controlsList="nodownload" src={url} aria-label={t("Прослушать дубль")} />}
  </details>;
}
