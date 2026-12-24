# Сторонние компоненты

Версии зависимостей зафиксированы в `package-lock.json`. При распространении готового приложения вместе с Electron поставляются его файлы лицензий. Сборка также содержит пакет `ffmpeg-static` и исходные документы лицензирования бинарника.

- Electron 33.4.11. [Исходники и лицензия Electron](https://github.com/electron/electron/tree/v33.4.11)
- Windows FFmpeg 6.1.1 из `ffmpeg-static`, сборка gyan.dev. Состав и GPL-текст включены в `ffmpeg.exe.README` и `ffmpeg.exe.LICENSE`. [Релиз пакета бинарников](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1) · [Ревизия исходного кода FFmpeg](https://github.com/FFmpeg/FFmpeg/commit/e38092ef93)
- React, Zustand, Lucide, yazl, fflate и инструменты сборки используются на условиях своих пакетов. Полный состав доступен через `npm ls --all`.

Готовые паттерны BeatCut и встроенные звуки генерируются из данных и синтезаторов проекта. Звуковые записи подключаемых пользователем файлов остаются под условиями их авторов.


## Пакеты звуков Windows

В каталоге [recorded-sounds.json](src/audio/recorded-sounds.json) у каждого файла записаны автор, страница источника, адрес аудио, лицензия и SHA-256. Все файлы этой коллекции выпущены под [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/).

- Записи ударных, бас-гитары и альт-саксофона Karoryfer Samples. Ссылки ведут к исходным наборам Big Rusty Drums, Swirly Drums, Frankensnare, Big Little Bass и Weresax.
- Мультисэмплы рояля, нейлоновой и стальной гитар из [Meta Open Sound](https://github.com/facebookincubator/Meta-open-sound).
- Записи [FreePats World Percussion](https://freepats.zenvoid.org/Percussion/world-and-rare-percussion.html#WorldPercussion). Часть конг и клавес происходит из Versilian Community Sample Library.
- Записи аналоговой TR-808 Майкла Фишера из [переиздания TidalCycles](https://github.com/tidalcycles/sounds-tr808-fischer).
- Авторские мелодии и лупы с OpenGameArt. Записанные эффекты и брейкбит EatMe поставляются из коллекции [Phazite](https://github.com/august-byrne/phazite-sounds) с сохранением исходной атрибуции.

## BeatCutHost (Windows x64)

The native helper uses Steinberg VST 3 Plug-in Interfaces, the free-audio CLAP headers and nlohmann/json. Pinned upstream revisions are listed in native/build.ps1. The respective license files are installed alongside BeatCutHost.exe under resources/native. DISTRHO DPF-Plugins 1.7 is used only for CI verification and is excluded from distribution.
