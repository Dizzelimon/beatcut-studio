# HANDOFF_STAGE_2 — BeatCut Studio (Готово к Этапу 3)

## 1. Команды установки и запуска (Windows 10/11)
```bash
npm install
npm run typecheck
npm run dev
```
Сборка установщика `.exe` (NSIS + Portable):
```bash
npm run build
```

## 2. Что уже реализовано и работает (Этапы 1 + 2)
- **Electron-бэкенд (`electron/`)**:
  - `main.ts`, `preload.ts`, `ipc/mediaHandlers.ts` — импорт аудио и видео (`.mp4`, `.webm`, `.mkv`, `.mov` через `ffmpeg-static` с извлечением WAV в кэш), сохранение/загрузка `.bcut`, экспорт 16-bit WAV.
- **Аудио-ядро (`src/audio/`)**:
  - `AudioEngine.ts` — синглтон `AudioContext`, мастер-шина с компрессором-лимитером и soft-clipper, кэш `AudioBuffer`, предпрослушка.
  - `Scheduler.ts` — lookahead-планировщик по `AudioContext.currentTime`, метроном, петля (Loop), система хуков `onScheduleWindow` и `onBar`.
  - `ClipVoice.ts`, `WaveformGenerator.ts`, `SilenceTrimmer.ts`, `WavExporter.ts` — общий рендер голосов для плеера и офлайн-экспорта WAV.
- **Творческие модули Этапа 2**:
  - `dsp/EffectPresets.ts` — 8 One-Click FX (Басс-буст, Эхо стадиона, Из телефона, Повтор-эхо, Сайдчейн-кач, Насыщение, Под водой, Хор/Объём), зарегистрированы в `EffectChainPlaceholder.ts`.
  - `dsp/MusicTheory.ts` и `dsp/EnjoykinPitchEngine.ts` — авто-нарезка речи на слоги, определение высоты тона (YIN), гранулярный OLA питч-шифт с сохранением длительности, Scale Lock и 5 готовых мелодий.
  - `BeatMakerEngine.ts` — 16-шаговый секвенсор со встроенным синтезом барабанов + возможностью подставить любой пользовательский звук + запекание паттерна в зацикленный клип на таймлайн.
  - `JamPadsEngine.ts` — режим Incredibox с квантизацией запуска/остановки по тактам, группами взаимоисключения и записью джема клипами на дорожку.
- **Интерфейс (`src/components/`)**:
  - `TopBar` (транспорт, Tap Tempo, Настроение/Scale Lock, сохранение/открытие, Экспорт WAV).
  - `LibraryPanel` (Звуки с Drag&Drop, Эффекты One-Click FX на выбранную дорожку, быстрый доступ к Пэдам).
  - `Timeline` (CapCut-таймлайн, Canvas-волны, магнитная сетка, Ножницы, обрезка краёв, «Убрать паузы», M/S, зум).
  - `BottomDrawer` (`ClipInspector`, `BeatMakerPanel`, `JamPadsPanel`, `EnjoykinPanel`).

## 3. Задачи для Этапа 3 (ChatGPT — Полировка, контент и релиз `.exe`)
1. **Undo / Redo (Ctrl+Z / Ctrl+Shift+Z)**:
   - В `src/store/useProjectStore.ts` все изменения проекта проходят через единую функцию `mutate(fn)`. Добавь стек истории (past/future до 50 шагов) вокруг `mutate`, кнопки Отменить/Повторить в `TopBar` и хоткеи в `src/services/shortcuts.ts`.
2. **Встроенная бесплатная библиотека процедурных звуков (Zero-Copyright Pack)**:
   - Сделай модуль `src/audio/BuiltInSamplePack.ts`, который через `OfflineAudioContext` генерирует набор готовых звуков (808-бас, сочный Kick, Phonk Cowbell, Trap Hi-Hat, Clap, Riser, Synth Chords в текущей тональности) и кнопку «Загрузить стартовый набор звуков» в `LibraryPanel` (через `registerGeneratedBuffer`), чтобы новичок мог сделать первый бит вообще без своих файлов.
3. **Сохранение сгенерированных клипов при сохранении `.bcut`**:
   - Сейчас сгенерированные буферы (Enjoykin-клипы и запечённые биты) имеют `sourceKind: 'generated'` и хранятся в памяти. На Этапе 3 добавь их сохранение рядом с `.bcut` (или в base64/WAV-папку проекта) и восстановление в `reloadProjectAssets` (`src/services/mediaService.ts`), чтобы после перезапуска программы Enjoykin-вокал не пропадал.
4. **Интерактивные подсказки для новичка (Онбординг) + диалог хоткеев**:
   - Ненавязчивый 3-шаговый стартовый тур при первом запуске («1. Добавь видео или загрузи стартовые звуки → 2. Собери бит → 3. Спой фразу в Enjoykin») и иконка `?` в `TopBar`.
5. **Экспорт в MP3 и финальная сборка Windows `.exe`**:
   - Докрутить экспорт `.mp3` через уже подготовленный `IPC.exportMp3Prepare` + `ffmpeg-static`.
   - Проверить `electron-builder.json`, добавить иконку приложения (`build/icon.ico`), оптимизировать ререндеры таймлайна при 20+ клипах и проверить чистую сборку `npm run build`.
