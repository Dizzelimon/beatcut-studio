import { Settings } from 'lucide-react';
import type { SnapMode } from '@shared/types/audio';
import { useUIStore } from '@store/useUIStore';

const SELECT = 'rounded-lg border border-line bg-bg px-2 py-1.5 text-xs text-ink';

export function SettingsMenu() {
  const snapMode = useUIStore((s) => s.snapMode);
  const edgeSnap = useUIStore((s) => s.edgeSnap);
  const rulerMode = useUIStore((s) => s.rulerMode);
  const startupGuide = useUIStore((s) => s.startupGuide);
  const preferredExport = useUIStore((s) => s.preferredExport);
  const ui = useUIStore.getState();
  return <details className="relative">
    <summary aria-label="Настройки" title="Настройки" className="flex h-8 cursor-pointer list-none items-center rounded-lg bg-panel2 px-2 hover:bg-line">
      <Settings size={15} />
    </summary>
    <section className="absolute right-0 top-10 z-[70] grid w-72 gap-3 rounded-xl border border-line bg-panel p-3 shadow-clip">
      <h2 className="text-sm font-bold">Настройки редактора</h2>
      <label className="flex items-center justify-between gap-2 text-xs">Магнитная сетка
        <select value={snapMode} className={SELECT} onChange={(e) => ui.setSnapMode(e.target.value as SnapMode)}>
          <option value="off">Выключена</option><option value="bar">Такт</option><option value="quarter">Доля</option>
          <option value="eighth">½ доли</option><option value="sixteenth">¼ доли</option>
        </select>
      </label>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" className="accent-accent" checked={edgeSnap} onChange={(e) => ui.setEdgeSnap(e.target.checked)} />
        Притягивать к краям клипов и курсору
      </label>
      <label className="flex items-center justify-between gap-2 text-xs">Линейка
        <select value={rulerMode} className={SELECT} onChange={(e) => ui.setRulerMode(e.target.value as 'beats' | 'time')}>
          <option value="beats">Такты</option><option value="time">Время</option>
        </select>
      </label>
      <label className="flex items-center justify-between gap-2 border-t border-line pt-2 text-xs">Экспорт по Ctrl+E
        <select value={preferredExport} className={SELECT} onChange={(e) => ui.setPreferredExport(e.target.value as 'wav' | 'mp3')}>
          <option value="wav">WAV</option><option value="mp3">MP3</option>
        </select>
      </label>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" className="accent-accent" checked={startupGuide} onChange={(e) => ui.setStartupGuide(e.target.checked)} />
        Показывать быстрый старт
      </label>
      <p className="text-[11px] leading-relaxed text-mute">Alt временно отключает магнит. Точное время в миллисекундах доступно в свойствах клипа.</p>
      <button className="rounded-lg bg-panel2 px-2 py-1.5 text-xs hover:bg-line" onClick={() => {
        ui.setZoom(48); ui.setSnapMode('quarter'); ui.setEdgeSnap(true); ui.setRulerMode('beats'); ui.setStartupGuide(true); ui.setPreferredExport('wav');
      }}>Восстановить настройки</button>
    </section>
  </details>;
}
