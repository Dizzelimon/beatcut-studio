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
- Авторские мелодии и лупы с OpenGameArt. Записанные эффекты, 808-басы, синтезаторы и ударные поставляются из коллекций [Phazite](https://github.com/august-byrne/phazite-sounds), [Sonic Pi CC0 Samples](https://github.com/sonic-pi-net/sonic-pi) (включая Arovane, The Black Dog и Freesound CC0), [FreePats](https://freepats.zenvoid.org/) (Lately Bass, Hang D Minor, Tubular Bells) и [Karoryfer Cowsynth](https://github.com/sfzinstruments/karoryfer.cowsynth) с сохранением исходной атрибуции. Всего в каталоге 259 CC0-сэмплов.
