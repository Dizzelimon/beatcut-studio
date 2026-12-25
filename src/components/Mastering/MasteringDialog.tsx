import { useEffect, useRef, useState } from 'react';
import { AudioLines, Download, LoaderCircle, X } from 'lucide-react';
import { encodeWav16, ExportError, renderProjectToBuffer } from '@audio/WavExporter';
import MasterWorker from '@audio/dsp/mastering.worker?worker&inline';
import type { MasterRequest, MasterResult } from '@audio/dsp/mastering.worker';
import { profiles, ceiling, type Profile, type Analysis } from '@audio/dsp/Mastering';
import { useUIStore } from '@store/useUIStore';
import { useProjectStore } from '@store/useProjectStore';
import { useTransportStore } from '@store/useTransportStore';
import { t, useLanguage } from '../../i18n';
import { transportPause } from '../../services/audioRuntime';
import { saveAudioExport } from '../../services/projectService';
import { MasterMonitor, type MasterMix } from './MasterMonitor';
import './mastering.css';

const names = { dynamic: 'Динамика', balanced: 'Баланс', dense: 'Плотность' };
const descriptions = {
  dynamic: 'Больше пространства для атак',
  balanced: 'Умеренная обработка',
  dense: 'Ближе и громче',
};
const db = (n: number) => (Math.abs(n) < 0.05 ? '0.0' : (n > 0 ? '+' : '') + n.toFixed(1)) + ' dB';

export default function MasteringDialog({ close }: { close: () => void }) {
  useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [project] = useState(() => useProjectStore.getState().project);
  const [rate] = useState(() => useUIStore.getState().exportSampleRate);
  const saving = useUIStore(s => s.exporting);
  const [profile, choose] = useState<Profile>('balanced');
  const [source, setSource] = useState<AudioBuffer>();
  const analysis = useRef<Analysis>();
  const [mix, ready] = useState<MasterMix>();
  const [error, fail] = useState('');
  const [notice, notify] = useState('');
  const [progress, updateProgress] = useState(0);
  const [attempt, retry] = useState(0);

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    if (useTransportStore.getState().status === 'playing') transportPause();
    return () => el.close();
  }, []);
  useEffect(() => {
    // Keep one unnormalized render, including the project's own effects and automation.
    const controller = new AbortController();
    const { signal } = controller;
    updateProgress(0);
    const timer = window.setTimeout(async () => {
      try {
        const buffer = await renderProjectToBuffer(project, { sampleRate: rate, master: false, normalize: 'off' },
          { signal, progress: updateProgress });
        if (!signal.aborted) setSource(buffer);
      } catch (e) {
        if (!signal.aborted) fail(e instanceof ExportError ? t(e.message) : t('Не удалось собрать микс.'));
      }
    }, 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [rate, project, attempt]);

  useEffect(() => {
    if (!source) return;
    let worker: Worker | undefined;
    let cancelled = false;
    const error = () => { if (!cancelled) fail(t('Не удалось обработать микс.')); };
    try {
      worker = new MasterWorker();
      worker.onerror = error;
      worker.onmessageerror = error;
      worker.onmessage = ({ data: { channels, report } }: MessageEvent<MasterResult>) => {
        if (cancelled) return;
        worker?.terminate();
        try {
          analysis.current = report.before;
          if (report.before.integratedLufs <= -70) {
            fail(t('В миксе тишина. Проверь громкость и выключенные дорожки.'));
            return;
          }
          const mastered = new AudioBuffer({ length: source.length, numberOfChannels: channels.length, sampleRate: rate });
          channels.forEach((samples, i) => mastered.getChannelData(i).set(samples));
          ready({ source, mastered, report });
        } catch { error(); }
      };
      const channels = Array.from({ length: source.numberOfChannels }, (_, i) => source.getChannelData(i).slice());
      const request: MasterRequest = { channels, sampleRate: rate, profile, cached: analysis.current };
      worker.postMessage(request, channels.map(c => c.buffer));
    } catch { error(); }
    return () => { cancelled = true; worker?.terminate(); };
  }, [source, profile, rate]);

  async function save(format: 'wav' | 'mp3') {
    if (!mix || saving) return;
    notify('');
    const outcome = await saveAudioExport(format, (project.name || 'BeatCut') + ' - Master',
      async () => encodeWav16(mix.mastered));
    if (outcome === 'saved') notify(t('Мастер сохранён') + ' · ' + format.toUpperCase());
    else if (outcome !== 'cancelled') notify(t('Не удалось сохранить мастер.'));
  }

  const report = mix?.report;
  const target = profiles[profile].target;
  return (
    <dialog className="mastering" ref={dialog} aria-labelledby="master-title"
      onCancel={e => { e.preventDefault(); if (!saving) close(); }}>
      <header>
        <AudioLines size={23} />
        <h2 id="master-title">{t('Мастеринг')}</h2>
        <span title={project.name}>{project.name}</span>
        <small>{rate / 1000} kHz</small>
        <button aria-label={t('Закрыть')} disabled={saving} onClick={close}><X size={17} /></button>
      </header>
      <main>
        <div className="master-profiles">
          {(Object.keys(profiles) as Profile[]).map(id => (
            <button key={id} disabled={saving || !!error} aria-pressed={profile === id}
              onClick={() => {
                if (id === profile) return;
                ready(undefined);
                notify('');
                choose(id);
              }}>
              <strong>{t(names[id])}</strong>
              <span>{profiles[id].target} LUFS</span>
              <small>{t(descriptions[id])}</small>
            </button>
          ))}
        </div>

        {error ? (
          <div className="master-state" role="alert">
            {error}
            <button onClick={() => {
              analysis.current = undefined;
              setSource(undefined);
              ready(undefined);
              fail('');
              retry(n => n + 1);
            }}>{t('Повторить')}</button>
          </div>
        ) : !mix || !report ? (
          <div className="master-state" role="status">
            <LoaderCircle className="animate-spin" size={26} />
            {source ? t('Анализирую громкость и обрабатываю звук…') : t('Собираю микс с дорожек…')}
            {!source && progress > 0 && (
              <div className="flex items-center gap-2"><progress max={1} value={progress} />{Math.floor(100 * progress)}%</div>
            )}
          </div>
        ) : (
          <>
            <MasterMonitor mix={mix} saving={saving} />
            <dl className="master-values">
              <div><dt>{t('Низкие')}</dt><dd>{db(report.bassDb)}</dd></div>
              <div><dt>{t('Высокие')}</dt><dd>{db(report.airDb)}</dd></div>
              <div><dt>{t('Сжатие до')}</dt><dd>{db(-report.reductionDb)}</dd></div>
              <div><dt>{t('Усиление')}</dt><dd>{db(report.gainDb)}</dd></div>
            </dl>
            <p className="master-note">
              {t('Цель')} {target} LUFS · {t('Предел')} {ceiling} dBTP.{' '}
              {report.after.integratedLufs < target - 0.5
                ? t('Громкость ниже цели, чтобы сохранить пики и не усилить шум.')
                : t('Значения измерены до кодирования в MP3.')}
            </p>
          </>
        )}
      </main>
      <footer>
        <span role="status">{saving ? t('Сохраняю…') : notice || t('Экспортируется версия B. Проект не изменится.')}</span>
        {(['mp3', 'wav'] as const).map(f => (
          <button key={f} disabled={!mix || saving} onClick={() => void save(f)}>
            <Download size={15} />{f.toUpperCase()}
          </button>
        ))}
      </footer>
    </dialog>
  );
}
