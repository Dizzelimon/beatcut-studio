# Сторонние компоненты

Версии зависимостей зафиксированы в `package-lock.json`. При распространении готового приложения вместе с Electron поставляются его файлы лицензий. Сборка также содержит пакет `ffmpeg-static` и исходные документы лицензирования бинарника.

- Electron 33.4.11. [Исходники и лицензия Electron](https://github.com/electron/electron/tree/v33.4.11)
- Windows FFmpeg 6.1.1 из `ffmpeg-static`, сборка gyan.dev. Состав и GPL-текст включены в `ffmpeg.exe.README` и `ffmpeg.exe.LICENSE`. [Релиз пакета бинарников](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1) · [Ревизия исходного кода FFmpeg](https://github.com/FFmpeg/FFmpeg/commit/e38092ef93)
- React, Zustand, Lucide, yazl и инструменты сборки используются на условиях своих пакетов. Полный состав доступен через `npm ls --all`.

Готовые паттерны BeatCut и встроенные звуки генерируются из данных и синтезаторов проекта. Звуковые записи подключаемых пользователем файлов остаются под условиями их авторов.
