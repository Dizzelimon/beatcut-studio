import { useRef, useState } from 'react';
import { CircleHelp, X } from 'lucide-react';
import { useUIStore } from '@store/useUIStore';
import { IconButton } from '../common/IconButton';

const HOTKEYS = [
  ['Alt+1 / Alt+2', 'Монтаж / Звук'],
  ['F6', 'Скрыть или вернуть панели вокруг таймлайна'],
  ['Пробел', 'Играть или поставить на паузу'],
  ['Рамка мышкой / Ctrl+A', 'Выделить несколько или все клипы'],
  ['Shift / Ctrl + клик', 'Добавить или убрать клип из выделения'],
  ['← / →', 'Сдвинуть выбранные клипы по сетке'],
  ['V / B', 'Выбор клипов / ножницы'],
  ['S (или Ctrl+B)', 'Разрезать выбранный клип по курсору'],
  ['Правый клик по клипу', 'Быстрое меню действий с клипом'],
  ['Ctrl+Z / Ctrl+Y', 'Отменить / повторить правку'],
  ['Ctrl+D / Del', 'Дублировать / удалить выбранные клипы'],
  ['Alt + тянуть клип', 'Двигать или обрезать без магнита'],
  ['Ctrl + колесо / Shift + колесо', 'Масштаб / горизонтальная прокрутка'],
  ['Z–M / Q–U (в Синтезаторе)', 'Играть ноты с клавиатуры ПК'],
  ['Ctrl+S / Ctrl+O / Ctrl+E', 'Сохранить / открыть / быстрый экспорт'],
];

export function QuickStart({ onCheckUpdate }: { onCheckUpdate: () => void }) {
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
        className="w-[580px] max-w-[92vw] rounded-xl2 border border-line bg-panel p-5 text-ink shadow-clip backdrop:bg-black/60"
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
          Быстрый старт и шаблоны
        </button>
        <button
          type="button"
          className="mt-5 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-white hover:opacity-90"
          onClick={() => { helpDialog.current?.close(); setShowGuide(true); }}
        >
          Показать подсказку новичка
        </button>
        <button type="button" className="mt-3 block rounded-lg bg-panel2 px-3 py-2 text-sm hover:bg-line"
          onClick={() => { helpDialog.current?.close(); onCheckUpdate(); }}>
          Проверить обновления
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
            <li>Перетащи аудио/видео или загрузи «Стартовый набор звуков» слева.</li>
            <li>Собери бит в «Бит-машине», аккорды в «Синтезаторе» или джеми на Jam Pads.</li>
            <li>Выбери клип с голосом → «Вокал Студия» → выбери пресет и нажми «Применить»!</li>
            <li>Подкрути баланс в «Микшер и EQ» и нажми «Экспорт» (WAV / MP3 / MP4).</li>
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
