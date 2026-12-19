import { useEffect, useRef, useState } from 'react';
import { Mic, Play, Square, X } from 'lucide-react';
import { AudioEngine } from '@audio/AudioEngine';
import { toast } from '@store/useUIStore';
import { stopAudioPreview } from '../../services/beatCatalogService';
import { transportStop } from '../../services/audioRuntime';
import { decodeVoiceRecording, keepVoiceRecording } from '../../services/voiceService';

type Phase = 'ready' | 'connecting' | 'recording' | 'processing' | 'recorded';
const MAX_TAKE_MS = 120_000;

export function VoiceRecorder({ onClose, onClip }: { onClose: () => void; onClip?:(buffer: AudioBuffer)=>void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const meter = useRef<HTMLDivElement>(null);
  const release = useRef<(() => void) | null>(null);
  const operation = useRef(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [phase, setPhase] = useState<Phase>('ready');
  const [buffer, setBuffer] = useState<AudioBuffer | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [message, setMessage] = useState('');

  useEffect(() => {
    dialog.current?.showModal();
    void navigator.mediaDevices?.enumerateDevices().then((all) => {
      setDevices(all.filter(({ kind }) => kind === 'audioinput'));
    }).catch(() => undefined);
    return () => {
      operation.current++;
      release.current?.();
      stopAudioPreview();
    };
  }, []);

  const startRecording = async (): Promise<void> => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMessage('Микрофон недоступен. Проверь разрешения Windows или выбери готовый файл.');
      return;
    }
    stopAudioPreview();
    transportStop();
    const request = ++operation.current;
    setBuffer(null);
    setPhase('connecting');
    setMessage('');
    setSeconds(0);
    let stream: MediaStream | undefined;

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: true },
        video: false,
      });
      const currentStream = stream;
      if (operation.current !== request) {
        currentStream.getTracks().forEach((track) => track.stop());
        return;
      }

      const engine = AudioEngine.instance;
      await engine.resume();
      if (operation.current !== request) {
        currentStream.getTracks().forEach((track) => track.stop());
        return;
      }
      const input = engine.context.createMediaStreamSource(currentStream);
      const analyser = engine.context.createAnalyser();
      input.connect(analyser);
      const take = new MediaRecorder(currentStream);
      recorder.current = take;
      const chunks: Blob[] = [];
      const samples = new Uint8Array(analyser.fftSize);
      let frame = 0;
      const started = performance.now();
      const tick = (): void => {
        analyser.getByteTimeDomainData(samples);
        let peak = 0;
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128) / 128);
        if (meter.current) meter.current.style.width = `${Math.round(Math.sqrt(peak) * 100)}%`;
        setSeconds(Math.floor((performance.now() - started) / 1000));
        frame = requestAnimationFrame(tick);
      };
      const timeout = window.setTimeout(() => {
        if (take.state === 'recording') take.stop();
      }, MAX_TAKE_MS);
      release.current = (): void => {
        release.current = null;
        recorder.current = null;
        clearTimeout(timeout);
        cancelAnimationFrame(frame);
        input.disconnect();
        analyser.disconnect();
        take.ondataavailable = null;
        take.onstop = null;
        take.onerror = null;
        if (take.state !== 'inactive') take.stop();
        currentStream.getTracks().forEach((track) => track.stop());
      };
      take.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      take.onstop = async () => {
        release.current?.();
        if (operation.current !== request) return;
        setPhase('processing');
        try {
          const candidate = await decodeVoiceRecording(chunks, take.mimeType);
          if (operation.current !== request) return;
          if (candidate.duration < 0.15) throw new Error('Short recording');
          setBuffer(candidate);
          setPhase('recorded');
        } catch {
          if (operation.current !== request) return;
          setMessage('Запись слишком короткая или не прочиталась. Попробуй ещё раз.');
          setPhase('ready');
        }
      };
      take.onerror = () => {
        release.current?.();
        setMessage('Микрофон отключился. Проверь устройство и попробуй ещё раз.');
        setPhase('ready');
      };
      take.start(250);
      setPhase('recording');
      tick();
    } catch {
      release.current?.();
      stream?.getTracks().forEach((track) => track.stop());
      if (operation.current !== request) return;
      setMessage('Не удалось включить микрофон. Проверь выбранное устройство и разрешения Windows.');
      setPhase('ready');
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="voice-recorder-title"
      className="w-[430px] max-w-[90vw] rounded-2xl border border-line bg-panel p-5 text-ink shadow-clip backdrop:bg-black/65"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <header className="mb-4 flex items-center justify-between">
        <h2 id="voice-recorder-title" className="flex items-center gap-2 text-lg font-bold"><Mic size={18} className="text-track-vocal" /> Записать голос</h2>
        <button type="button" aria-label="Закрыть запись" onClick={onClose} className="rounded-lg bg-panel2 p-2 hover:bg-line"><X size={16} /></button>
      </header>
      {phase === 'ready' && (
        <label className="mb-4 block text-xs text-mute">
          Микрофон
          <select className="mt-1 w-full rounded-lg border border-line bg-bg p-2 text-ink" value={deviceId} onChange={(event) => setDeviceId(event.target.value)}>
            <option value="">Микрофон по умолчанию</option>
            {devices.filter((device) => device.deviceId && device.deviceId !== 'default').map((device, index) =>
              <option key={device.deviceId} value={device.deviceId}>{device.label || `Микрофон ${index + 1}`}</option>)}
          </select>
        </label>
      )}
      {phase === 'recording' && (
        <div className="mb-4">
          <p className="mb-1 text-sm font-semibold text-track-vocal">● Идёт запись · {seconds} с</p>
          <div className="h-2 overflow-hidden rounded-full bg-bg" aria-label="Уровень микрофона">
            <div ref={meter} className="h-full bg-gradient-to-r from-track-jam to-track-sfx" style={{ width: 0 }} />
          </div>
        </div>
      )}
      {message && <p role="status" className="mb-3 text-sm text-track-sfx">{message}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {phase === 'ready' && <button type="button" className="rounded-lg bg-track-vocal px-3 py-2 text-sm font-bold text-white" onClick={() => void startRecording()}>Начать запись</button>}
        {phase === 'connecting' && <p className="text-sm text-mute">Подключаю микрофон…</p>}
        {phase === 'processing' && <p className="text-sm text-mute">Готовлю запись…</p>}
        {phase === 'recording' && <button type="button" className="inline-flex items-center gap-2 rounded-lg bg-track-vocal px-3 py-2 text-sm font-bold text-white" onClick={() => recorder.current?.stop()}><Square size={15} /> Остановить запись</button>}
        {phase === 'recorded' && buffer && (
          <>
            <button type="button" className="inline-flex items-center gap-1 rounded-lg bg-panel2 px-3 py-2 text-xs hover:bg-line" onClick={() => void AudioEngine.instance.previewAudio(buffer).catch(() => toast.error('Не удалось прослушать запись.'))}><Play size={14} /> Послушать</button>
            <button type="button" className="rounded-lg bg-panel2 px-3 py-2 text-xs hover:bg-line" onClick={() => { stopAudioPreview(); setBuffer(null); setPhase('ready'); }}>Перезаписать</button>
            <button type="button" className="rounded-lg bg-accent px-3 py-2 text-xs font-bold text-white" onClick={() => { if(onClip)onClip(buffer);else keepVoiceRecording(buffer); onClose(); }}>{onClip?'Использовать запись':'Добавить голос'}</button>
          </>
        )}
      </div>
    </dialog>
  );
}
