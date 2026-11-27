import { useRef, useState } from 'react';
import { CircleHelp, X } from 'lucide-react';
import { useUIStore } from '@store/useUIStore';
import { IconButton } from '../common/IconButton';

const HOTKEYS = [
  ['Пробел', 'Играть или поставить на паузу'],
  ['V / B', 'Выбор клипов / ножницы'],
  ['Ctrl+Z', 'Отменить правку'],
  ['Ctrl+Shift+Z / Ctrl+Y', 'Повторить правку'],
  ['Ctrl+D', 'Дублировать выбранные клипы'],
  ['Del', 'Удалить выбранные клипы'],
  ['Alt + тянуть клип', 'Двигать или обрезать клип без привязки к ритму'],
  ['Ctrl + колесо', 'Изменить масштаб таймлайна'],
  ['Shift + тянуть по линейке', 'Выделить участок для повтора'],
  ['Ctrl+S / Ctrl+Shift+S', 'Сохранить / сохранить как'],
  ['Ctrl+O / Ctrl+E', 'Открыть проект / экспортировать WAV'],
];

export function QuickStart() {
  const [showGuide, setShowGuide] = useState(false);
  const helpDialog = useRef<HTMLDialogElement>(null);

  const dismiss = (): void => {
    setShowGuide(false);
  };

  return (
    <>
      <IconButton tip="Справка и горячие клавиши" className="h-9 px-2" onClick={() => helpDialog.current?.showModal()}>
        <CircleHelp size={17} />
      </IconButton>

      <dialog
        ref={helpDialog}
        aria-labelledby="help-title"
        className="w-[540px] max-w-[90vw] rounded-xl2 border border-line bg-panel p-5 text-ink shadow-clip backdrop:bg-black/60"
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="help-title" className="text-lg font-semibold">Справка и горячие клавиши</h2>
          <IconButton tip="Закрыть справку" className="h-8 px-2" onClick={() => helpDialog.current?.close()}>
            <X size={16} />
          </IconButton>
        </div>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2 text-sm">
          {HOTKEYS.map(([key, action]) => (
            <div key={key} className="contents">
              <dt><kbd className="rounded bg-bg px-2 py-0.5 text-xs font-semibold text-ink">{key}</kbd></dt>
              <dd className="text-mute">{action}</dd>
            </div>
          ))}
        </dl>
        <button
          type="button"
          className="mr-2 mt-5 rounded-lg bg-panel2 px-3 py-2 text-sm font-semibold hover:bg-line"
          onClick={() => { helpDialog.current?.close(); useUIStore.getState().setWelcomeOpen(true); }}
        >
          Быстрый старт
        </button>
        <button
          type="button"
          className="mt-5 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-white hover:opacity-90"
          onClick={() => { helpDialog.current?.close(); setShowGuide(true); }}
        >
          Показать краткое обучение
        </button>
      </dialog>

      {showGuide && (
        <aside
          aria-labelledby="quick-start-title"
          className="fixed right-4 top-[4.25rem] z-50 w-[360px] rounded-xl2 border border-accent/60 bg-panel p-4 text-ink shadow-clip"
        >
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 id="quick-start-title" className="text-base font-semibold">Твой первый трек</h2>
            <IconButton tip="Скрыть обучение" className="h-7 px-1.5" onClick={dismiss}><X size={14} /></IconButton>
          </div>
          <ol className="ml-5 list-decimal space-y-2 text-sm leading-5 text-mute marker:font-semibold marker:text-accent">
            <li>Закинь видео-мем, чтобы вырезать звук, или нажми «Загрузить стартовый набор звуков».</li>
            <li>Собери бит квадратиками в «Бит-машине» или включи лупы на плитках Jam Pads.</li>
            <li>Выбери клип с фразой. В режиме Enjoykin нажми «Найти слоги», затем «Спеть фразу!».</li>
          </ol>
          <button
            type="button"
            className="mt-4 rounded-lg bg-accent px-4 py-2 text-sm font-bold text-white hover:opacity-90"
            onClick={dismiss}
          >
            Поехали!
          </button>
        </aside>
      )}
    </>
  );
}
