# Одна студия для двух агентов

BeatCut 7.0 для Windows работает и без подключения ИИ. Для начала открой копию проекта, нажми **Ctrl+K** и выбери нужную вкладку. Верхняя строка во вкладке **Команды** ищет действия на русском.

## Начни без внешнего агента

1. Нажми **Ctrl+Shift+P** и выбери **BeatCut**. В режиме «Создать трек» попробуй запрос «хаус, 124 BPM, диалог инструментов, без паузы».
2. Выбери длину, число вариантов и при желании открой **Сведение и видео**. Проверка баланса анализирует до 12 долей в самой энергичной секции. В занятом проекте она настраивает только новые партии и сохраняет общий уровень. При наличии своей визуализации она остаётся на месте.
3. Нажми **Создать вариант → Сравнить**. Прослушай начало или дроп. Чтобы получить видео, примени вариант целиком, открой **Визуализация звука** и сохрани MP4. «Продюсер» создаёт редактируемую сцену с ключевыми кадрами.
4. Для локальной правки выдели дорожку или клип, задай петлю и выбери «Тише на 3 дБ», «Громче на 3 дБ», «Убрать звук» или «На октаву выше». Сначала появится отдельный вариант.

## Подключение за несколько минут

1. Открой **Ctrl+K → Агенты → Включить MCP**. Оставь режим **Наблюдатель**.
2. Рядом с Codex нажми **Подключить**. Для Google Antigravity нажми такую же кнопку в его строке. Клиенты и BeatCut должны работать под твоей учётной записью на одном ПК.
3. Перезапусти клиентов или обнови список серверов MCP. Если список пустой, проверь, что BeatCut всё ещё открыт и в панели виден адрес сервера.
4. Установи темп **127 BPM** и переименуй первую дорожку в **MCP-CHECK-127**. Отправь обоим клиентам одну фразу.

> Через сервер beatcut вызови project и верни темп и имя первой дорожки. Проект не меняй. Если сервер недоступен, скажи об этом.

5. Оба клиента должны прочитать 127 и MCP-CHECK-127. В BeatCut рядом с каждым должно появиться время запроса. Теперь включи **С подтверждением** и обнови список инструментов в клиентах.

| Режим | Разрешения |
| --- | --- |
| Наблюдатель | Чтение проекта, структуры и измерений. Изменения отклоняются. |
| С подтверждением | Агент готовит правку. Её можно прослушать и отклонить. Черновик с собственным именем создаётся отдельно. |
| Автономно | Клиенты могут править проект без диалога. Применение отдельного варианта, передача звука и экспорт по-прежнему требуют подтверждения. |

**Ctrl+Shift+F12** в окне BeatCut отключает соединение и останавливает прослушивание. Также есть кнопка **Остановить и отключить**. При смене проекта адрес, ключи и режим сохраняются; запросы к старому проекту отменяются, черновики сеанса и разрешённые папки сбрасываются. При перезапуске программы подключение нужно включить заново. Режим общий для всех клиентов.

## Как передать задачу из студии

В «Продюсере» выбери Codex или Antigravity и нажми **Команда для агента**. Вставь скопированный текст в подключённый клиент. Агент получает задачу только при вызове `producer_inbox`. Отправка в очередь сама по себе не запускает клиент. При долгом ожидании повтори команду. Задачи адресованы конкретному клиенту, очередь относится к текущему проекту. Предпочтения «Мой стиль» хранятся на компьютере и передаются с задачей.

> Вызови producer_inbox с waitSeconds 20, прочитай project, создай черновик через compose с mode pro, dialogue 0.85, breath 0.75, autoMix true, sceneAspect «9:16» и takeName «Вечер». Для сравнения вызови measure_take с takeId и параметрами beat и beats из result.focus. Ответь через producer_reply с requestId, status done и коротким описанием. Оставь применение мне.

- `voice_midi` работает с записью из проекта. `compose` принимает guideNotes, guideClipId, patternId или referenceId. Для примера можно указать densityWeight от 0 до 1.
- `range_edit` изменяет только заданный интервал. В `batch` можно объединить до 500 поддерживаемых изменений (до 1000 с maxOperations) с одним Ctrl+Z. При отказе любой команды пакет не применяется.
- `export_file` с format «stems» предлагает сохранить WAV в ZIP. Параметр groups объединяет дорожки по шинам. Для loopOnly нужна активная петля. Агент получает статус операции. Путь выбирает пользователь.

## Попробуй две аранжировки

Лучше начать с пустого проекта. Включи режим с подтверждением. Передай Codex текст ниже.

> Сначала прочитай project. Через compose сделай 16 тактов фонка при 144 BPM с живым развитием темы. Укажи mode pro, takeName «Ночь» и revision из project. Покажи takeId. Не применяй вариант.

Затем передай Antigravity такой запрос.

> Через project и takes найди «Ночь» и его дорожку баса. Сделай второй вариант через track, слегка убрав бас. Укажи fromTakeId первого варианта и takeName «Воздух». Используй актуальный revision. Не меняй открытый проект.

В **Ctrl+K → Агенты** появятся варианты. Выдели петлю, чтобы прослушать один и тот же участок. Без петли сравниваются первые 12 долей. Нормализация стремится к −14 LUFS с ограничением пиков, поэтому на очень динамичной музыке громкость может отличаться.

- Для второго варианта целиком выбери **Применить вариант целиком** и проверь предложение.
- Для комбинации примени первый вариант, затем во втором раскрой **Взять отдельные дорожки**. Отметь бас и нажми **Объединить выбранные**. Дорожки с совпадающим ID заменяются, новые добавляются. Темп и размер должны совпадать.
- **Ctrl+Z** отменит применение. **Ctrl+S** сохранит принятый результат. В текущем сеансе можно сравнивать до шести черновиков. Их сохранённые копии доступны после перезапуска через **Ctrl+K → Версии → Все проекты**. Вкладка хранит до 20 автокопий и 30 снимков до правок на проект. Именованные версии хранятся до удаления. Смена папки оставляет старые версии по прежнему адресу. Для переноса импортированных файлов выбери **ZIP с аудио и видео**.
- Если работаешь с двумя агентами прямо в проекте, попроси их занять разные дорожки через `collaborate` с действием `reserve`. Бронь действует пять минут. Освободи её через `release` или вручную в панели. Старый `revision` не принимается даже при ручной правке.

## Звук, сэмплер и видео

| Что хочется сделать | Где попробовать |
| --- | --- |
| Найти звуки на диске | **Сэмплы → Моя папка**. Проверь название, ноту и ориентировочный BPM, нажми **Похожие** или **+**. Поиск обрабатывает до 500 файлов, до 24 МБ и 90 секунд каждый. Точные дубликаты определяются по содержимому. |
| Нарезать луп | Выбери звук проекта до 30 секунд. Используй ровную сетку или поиск ударов. Отметь **На свободные пэды** и нажми **Создать копии**. Занятые пэды сохранятся. |
| Сделать атмосферный фон | В сэмплере выбери гранулярный синтез. Начни с зерна 85 мс, разброса 0,25 и длины 2 секунды. |
| Играть своим звуком | В синтезаторе раскрой **Свои тембры и слои**. Нажми **Взять волну** для одного цикла. Для ударных выбери первый звук нарезки и раскладку от C4. Добавь слои по силе нажатия и настрой LFO. Ссылкам на сэмплы в пресете нужны звуки из исходного проекта. |
| Проверить микс | **Звучание → Измерить**. Сравни спектр и стерео, затем нажми **Сравнить до и после**. Для экономии ресурсов отдельную дорожку можно заморозить и вернуть. |
| Сделать ролик | Добавь своё видео в проект. В визуализаторе выбери фон с таймлайна, формат 9:16 и в слое укажи **Реакция на музыку → Откуда брать звук**. Фон с таймлайна в экспорте учитывает несколько нарезанных клипов. |

> Найди через highlight выразительные восемь долей. Установи на них петлю, найди мой видеоклип и предложи нарезку через cut_video по две доли. Для visual_scene выбери orbit, 9:16 и backgroundMode timeline. Через visual_layer добавь заголовок и назначь кольцу дорожку баса. Добавь visual_key с action pulse. После моей проверки предложи export_file с format visualizer и loopOnly true.

Время в MCP задаётся в долях от нуля. Параметр `loopOnly` работает для визуализатора и архива дорожек WAV. Включи петлю до экспорта. Экспорт визуализатора по MCP использует 720p и 30 кадров/с. Путь выбирает человек в диалоге Windows. Для длинного видео с несколькими источниками звука выбирай более короткие фрагменты.

## Подключение и приватность

BeatCut слушает только `http://127.0.0.1:38671/mcp` по Streamable HTTP. Каждому клиенту соответствует отдельный ключ Bearer. При автоматической настройке BeatCut создаёт резервную копию существующего файла с расширением .bak. Вручную конфигурацию можно получить через **Копировать**.

| Клиент | Файл |
| --- | --- |
| Codex | `%USERPROFILE%\.codex\config.toml` или `config.toml` в указанном CODEX_HOME |
| Antigravity | `%USERPROFILE%\.gemini\config\mcp_config.json` |
| Другой клиент | Перенеси URL и заголовок Authorization в его настройки Streamable HTTP. |

Токен есть в конфигурации клиента и может быть в резервной копии. Не отправляй конфигурацию в чат, не добавляй её в Git. При утечке нажми **Заменить все ключи** и подключи клиентов заново. Клиент может передавать сведения о проекте внешней модели. Короткую запись можно запросить через `audio_excerpt` только после согласия. Выбирай для тестов материалы, которыми можешь делиться.

Вкладка **Модели** использует запущенный на ПК Ollama на порту 11434 или LM Studio на порту 1234. По запросу отправляются описание задачи и краткие сведения о проекте. Модель должна уметь отвечать JSON. Каждая предложенная правка проходит проверку и запрашивает согласие.

## С телефона

Оставь BeatCut на включённом ПК. Используй удалённый сеанс клиента на этом компьютере. Не открывай порт BeatCut наружу.

- В [ChatGPT на ПК](https://learn.chatgpt.com/docs/mobile) открой Settings → Connections → Control this PC, настрой соединение по QR-коду и на телефоне выбери этот ПК для задачи.
- В [Antigravity](https://antigravity.google/docs/remote-control/) включи Settings → Application → Enable Remote Control. На телефоне открой [панель управления](https://antigravity.google.com/) под тем же аккаунтом и выбери ПК.
- Доступность зависит от аккаунта и версии клиента. Диалоги подтверждения BeatCut остаются на ПК.

## Если что-то не работает

- При 401 замени ключи и заново подключи обе программы. При 403 проверь адрес 127.0.0.1 и путь /mcp.
- Если видны только команды чтения, проверь режим и перезагрузи список инструментов клиента.
- Если проект изменился, перечитай `project`, сравни результат и только затем повтори нужную операцию.
- Если в папке нет подходящих звуков, попробуй WAV или FLAC и проверь размер. Всегда остаётся обычная кнопка импорта.

[Настройки MCP в Codex](https://developers.openai.com/codex/mcp/) · [Настройки MCP в Antigravity](https://antigravity.google/docs/mcp/) · [Схемы 53 инструментов](../src/shared/playground.ts)

## Производственный MCP · этап 1 (ветка разработки)

Перед каждым изменением запрашивай `project`. В ответе есть `projectId` и `revision`. После смены проекта повторно запрашивай состояние и идентификаторы дорожек. В режиме наблюдения инструменты записи и доступа к диску отсутствуют.

### Большая транзакция

```json
{
  "revision": 42,
  "dryRun": true,
  "maxOperations": 1000,
  "steps": [
    { "new_track": { "type": "melody", "name": "Acid bass" } },
    { "write_midi": { "trackId": "$0.trackId", "bars": 1, "notes": [
      { "midi": 36, "startStep": 0, "lengthSteps": 4, "velocity": 0.9 }
    ] } },
    { "synth": { "clipId": "$1.clipId", "oscillator": { "wave": "sawtooth" }, "resonance": 8, "cutoffHz": 900 } },
    { "automate": { "trackId": "$0.trackId", "param": "filterCutoff", "points": [
      { "beat": 0, "value": 500 }, { "beat": 4, "value": 3000 }
    ] } }
  ]
}
```

Передай этот объект в `batch`. Номер шага начинается с нуля. Ссылка вида `$1.clipId` разрешается только на результат предыдущего шага и только в поле идентификатора. Для массива результатов поддержки разделения клипов используй `$1.clipIds.0`. Dry Run выполняет команды над изолированной копией, без звука, постоянного снимка и записи в текущий проект. Идентификаторы Dry Run временные. Удали `dryRun` и повтори пакет для применения. Пакет выполняется с одним Undo/Redo, в режиме Assist требует подтверждение. Ошибка, отозванное разрешение, конфликт блокировки или изменившаяся ревизия отменяют изменение. Обычный лимит — 500, верхняя граница — 1000, тело HTTP запроса — 2 МиБ. Импорт и сохранение вызываются отдельно от пакета правок.

### Импорт аудио

1. `authorize_audio_folder({"revision":42})` — пользователь подтверждает действие и выбирает локальную папку в нативном диалоге. Агент получает разрешение только на выбранную папку, без её абсолютного пути.
2. `import_audio({"revision":42,"relativePath":"drums/kick.wav","trackId":"...","beat":0})` — передаёт локальный звук в проект. `import_generated_audio` использует тот же механизм для сгенерированного агентом файла. Можно импортировать в библиотеку, опустив trackId.
3. `import_audio_batch` принимает `files`, массив из 1–32 объектов relativePath, trackId (необязательно), beat (необязательно). Ошибка любого файла отменяет весь импорт.
4. `get_audio_metadata({"assetId":"..."})` — длительность, частота дискретизации, количество каналов. `replace_audio` меняет источник одного аудиоклипа на существующий audio asset без удаления прежнего.

Форматы WAV, FLAC, MP3, OGG. Используй относительный путь с обычными слэшами, без «..» и абсолютных путей. Прямые ссылки за пределы папки отклоняются. Разрешение отдельное для каждого клиента и сбрасывается при смене проекта, отключении или переходе в Observer. Не более 64 МиБ на исходный файл, 128 МиБ исходных и декодированных данных на вызов, 300 секунд на файл после декодирования, моно/стерео. Импортированная копия сохраняется как WAV PCM16 вместе с проектом; оригинальный файл не изменяется. Формат и частота декодирования зависят от Web Audio.

### Управление проектами

Инструменты `new_project`, `open_project`, `save_project`, `save_project_as`, `duplicate_project`, `project_backup`, `restore_version` требуют актуальную revision и подтверждение пользователя даже в Auto. Новый проект и открытие версии соблюдают стандартный диалог несохранённых изменений. Открытие файла и Save As используют штатный нативный выбор. `duplicate_project` записывает отдельный файл с новым ID без переключения текущего проекта и без перезаписи существующего файла. `project_versions` возвращает до 50 снимков текущего проекта с пагинацией offset. Восстановление предварительно создаёт постоянную резервную копию и открывает выбранную версию как несохранённую копию. Снимки используют существующее хранилище версий. Исходные обычные (не импортированные через MCP) файлы могут сохраняться как ссылки, для переносимого архива используй export_file format project и originals true.

### Экспорт и прослушивание

- `export_audio`: format wav/mp3, опционально trackId, beat и beats, normalize off/peak/lufs14, master. По умолчанию без нормализации, точный диапазон без хвоста, полный трек с хвостом 1,5 с. Максимум 10 минут. Отдельная дорожка рендерится изолированно с её эффектами, без других дорожек. Для полного микса оставь trackId пустым.
- `export_stems`: groups и loopOnly, штатный существующий механизм синхронных дорожек WAV в ZIP.
- `audio_excerpt`: seconds от 1 до 30, прежний параметр beats (1–6) поддерживается. beat — начальная позиция, trackId — необязательная отдельная дорожка. Результат MCP — аудиоблок WAV. Клиенту без обработки аудио доступны численные результаты analyze.

Путь экспорта выбирает пользователь. Передача звука клиенту требует отдельного подтверждения.

### Инструменты и цепочки

- `create_instrument` создаёт редактируемый MIDI-клип, в том числе пустой, в текущей архитектуре инструмент живёт в патче клипа. Передай trackId, bars, необязательные beat, name, notes и объект patch с параметрами synth, например {"cutoffHz": 900, "oscillator": {"wave": "sawtooth"}}.
- `update_instrument` изменяет патч по clipId с теми же параметрами, что прежний synth. `get_instrument_parameters` возвращает настоящий патч клипа. Все прежние команды сохранены.
- `save_instrument_preset` (revision, clipId, необязательное name) и `load_instrument_preset` (revision, clipId) используют нативные диалоги для файла .bcpreset. Переносимый пресет включает встроенную волновую таблицу, но пока не переносит ссылки на сэмплы проекта. На этапе 2 нужно развить библиотеку сэмплерных пресетов.
- `create_effect_chain` добавляет до 32 insert-эффектов с presetId, intensity и enabled. `update_effect_chain` заменяет цепочку в заданном порядке; пустой массив её очищает. Идентификаторы пресетов — из catalog kind effects. Обе команды применяются атомарно и отменяются.
- `render_instrument` рендерит MIDI-клип по clipId, `render_selection` — явный список clipIds (до 128). Параметры format, beat, beats, normalize и master такие же, как export_audio. По умолчанию диапазон начинается с первого выбранного клипа. Не выбранные дорожки сохраняются как источники sidechain без добавления в мастер-микс. Сохраняется фактический сигнал через нативный диалог.
- Инструменты create_instrument, update_instrument, create_effect_chain, update_effect_chain поддерживаются в batch. Номер шага позволяет обратиться к созданным клипам и insert ID: `$1.clipId`, `$3.effectIds.0`.

## Quad в Windows, этап 2

В окне «Синтезатор» выбери группу пресетов Quad либо включи «Quad · 4 OSC». Ранее созданные партии без поля `quad` используют исходный движок. Редактируй копию проекта, если его понадобится открыть в старой сборке. Она не воспроизведёт новый тембр.

### Пример для клиента MCP

Вызови `project`, подставь текущую ревизию и ID дорожки в аргументы `create_instrument`. Номер готового пресета можно получить через `catalog` с `{"kind":"synth","query":"Quad"}`.

```json
{
  "revision": 1,
  "trackId": "replace-me",
  "name": "Pulse motion",
  "bars": 1,
  "notes": [
    {"midi":38,"startStep":0,"lengthSteps":5,"velocity":0.84},
    {"midi":45,"startStep":4,"lengthSteps":3,"velocity":0.72},
    {"midi":41,"startStep":10,"lengthSteps":4,"velocity":0.77}
  ],
  "patch": {
    "attackMs":5, "decayMs":175, "sustain":0.6, "releaseMs":90,
    "unison":3, "unisonDetune":12, "portamentoMs":90,
    "cutoffHz":850, "resonance":4, "subLevel":0.32,
    "quad":{
      "mode":"legato", "quality":"2x", "width":0.65,
      "osc1Wave":"pulse", "osc1Pulse":0.4,
      "osc2Level":0.28, "osc2Wave":"sawtooth", "osc2Tune":12,
      "osc3Level":0.14, "osc3Wave":"sine", "osc3FM":0.2,
      "osc4Level":0.1, "osc4Wave":"triangle", "osc4Tune":7,
      "filterA":"ladder", "filterB":"notch", "cutoffB":1400,
      "lfo1Beats":2, "lfo1Shape":"triangle",
      "distortion":"tube", "protectHz":130, "mix":0.38,
      "routes":[
        {"source":"lfo1","target":"osc1Pulse","depth":0.21},
        {"source":"env2","target":"cutoff","depth":0.35}
      ]
    }
  }
}
```

- `get_instrument_parameters` возвращает сохранённый `patch` и для Quad также `effectiveQuad` с заполненными значениями по умолчанию. В `update_instrument` передавай `clipId`, свежую `revision` и изменённые поля, например `"quad":{"osc3FM":0.42}`. Поля объединяются, массивы заменяются целиком. `classic:true` убирает Quad. Можно отменить через Undo.
- `osc1`…`osc4` имеют раздельные форму волны, уровень, полутон, центы, фазу, панораму, ширину импульса, фазовое искажение, синхронизацию, FM, AM и кольцевую модуляцию. Для пользовательской волны передай `waveAssetId` и `wavePosition` на уровне патча и выбери `table` на нужных осцилляторах. Они делят один извлечённый период. Пока его нет, используется синус.
- Фильтры работают последовательно либо параллельно. Для A задавай `cutoffHz` и `resonance` снаружи Quad. Для B используй `quad.cutoffB` и `quad.resonanceB`. Защита низа `protectHz` относится к секции Distortion, а общий Drive обрабатывает весь сигнал.
- В Matrix доступно до 16 маршрутов. Источники включают скорость нажатия, высоту ноты, четыре макроса, четыре LFO и четыре огибающих. ENV 1 совпадает с ADSR громкости. Ноль в `lfo1Beats` включает частоту в Гц, положительное значение задаёт длину цикла в долях. Кривая `lfo1Curve` и характеристика перегруза `transfer` принимают 2–64 точки от −1 до +1.
- На удерживаемой клавише плавно меняются макросы, срез, резонанс, уровни активных осцилляторов и другие непрерывные параметры. Смену алгоритма, числа голосов или маршрутов проверяй на следующей ноте. На больших партиях начни с 1× или 2×. Цена 8× растёт с числом голосов.
- Для дорожки команда `eq` принимает `bands` до 12 записей вида `{"hz":320,"gainDb":-3,"q":1.1}` в дополнение к прежним регуляторам. Пустой массив очищает дополнительные полосы. В `compress` передай `manual:true`, `thresholdDb`, `ratio`, `kneeDb`, `attackMs`, `releaseMs`, `makeupDb`, `mix`. При `manual:false` снова используется `amount`.
- Для цепочек дорожек добавлены `ping_pong`, `tape_echo`, `haas`, `phaser`, `flanger`, `reverse_hall`, `split_drive`. Передай их через `create_effect_chain` или `update_effect_chain`. В последнем случае передавай всю цепочку.

В сборке второго этапа архив BeatCut-DSP-Example содержит проект Cold-Circuit.bcut и WAV. Скрипт scripts/check-quad.cjs собирает восемь тактов через MCP и проверяет каждый такт после экспорта. Проект не требует сторонних сэмплов.

## Обработка дорожки в Windows

Выбери дорожку в **Микшер и EQ → DSP · Динамика и спектр**. Серый спектр снимается после регулировки входного уровня, зелёный — после панорамы и отключения звука дорожки. В списке сравнения можно добавить оранжевый спектр другой дорожки. Подсветка показывает полосы, где оба уровня выше −50 дБ и различаются меньше чем на 9 дБ. Это ориентир для прослушивания, по совпадению полос нельзя установить, что один инструмент маскирует другой.

Порядок обработки — входной уровень, EQ и компрессор канала, блок DSP, программируемый эффект, цепочка вставок, фильтр, сайдчейн, панорама и выход. В старых проектах DSP отключён. Воспроизведение и экспорт используют один и тот же AudioWorklet. При работе с выделением начни рендер чуть раньше нужного места, чтобы у задержек и спектрального анализа была история.

В MCP вызови `project`, подставь текущие `revision` и `trackId` и вызови `track_dsp` с такими аргументами.

```json
{
  "revision": 7,
  "trackId": "bass",
  "settings": {
    "multiband": true, "lowHz": 145, "highHz": 2700, "parallel": 0.6,
    "lowThreshold": -20, "lowRatio": 2.5, "attackMs": 15, "releaseMs": 125,
    "eqMode": "mid", "eqHz": 240, "eqDepth": -4, "eqThreshold": -32,
    "shapeBeats": 1, "shapeMix": 0.4, "shape": [0.1, 0.5, 0.9, 1, 1, 1, 1, 1]
  }
}
```

- `inspect` по `trackId` возвращает сохранённые значения в `dsp` и параметры с заполненными умолчаниями в `effectiveDSP`. Изменения объединяются, кривая заменяется целиком. Вызов включает блок, если не задано `enabled:false`. Так можно обойти обработку, сохранив параметры. Для полного сброса используй `reset:true, enabled:false`. Поддерживаются `batch`, проверка блокировок и отмена.
- Включи `gate` в режиме `gate` или `expander`. Время атаки, удержания и восстановления задаётся в мс. `transient` и `body` управляют атакой и продолжением звука в дБ.
- При активном `multiband` поле `listen` со значением `low`, `mid` или `high` оставит только одну полосу, включая экспорт. Верни `off` перед сведением. Режимы динамического EQ — `stereo`, `mid`, `side`, `off`. Нулевая глубина `eqDepth` оставляет статическую коррекцию `eqGain`.
- `shape` принимает от 2 до 32 точек в диапазоне 0…1. Кривая повторяется по сетке с периодом `shapeBeats`. В конце блока регулируются ширина стерео `width` и жёсткое ограничение пиков `clipper` с порогом `clipDb`.
- `shiftHz` сдвигает частоты на фиксированное число герц. При активном сдвиге фильтр вносит задержку 127 отсчётов, автоматической компенсации нет. На низких частотах подавление зеркальной составляющей слабее. Баланс задаёт `shiftMix`. Для гранулярной задержки используй `grainMix`, высоту в полутонах `grainPitch`, разброс в мс `grainSpread` и `grainReverse`.
- `freezeBeat` задаёт абсолютную позицию в долях, `freezeBeats` — время удержания спектра, `freezeMix` — долю эффекта. Для захвата нужны 1280 отсчётов. При запуске внутри интервала блок использует первый доступный фрагмент. Алгоритмическая реверберация после заморозки регулируется через `roomMix`, время спада `roomDecay` в секундах и частоту затухания верхов `roomDamping` в Гц.

## Контроль пиков при экспорте

Команда `analyze` разделяет пик отсчётов `samplePeakDb` и оценку межотсчётного пика `truePeakDb` с интерполяцией 4×. В `export_audio` можно задать `{"format":"wav","normalize":"truepeak","ceilingDb":-1,"limiterReleaseMs":90}`. Общий для двух каналов лимитер анализирует 5 мс вперёд и повторно измеряет PCM после обработки. Диапазон потолка от −12 до 0 дБ, восстановления от 10 до 1000 мс. Это оценка до кодирования, а после MP3 пики могут измениться. Лимитер сдерживает превышения, тихий микс автоматически не усиливает.

## Программируемый DSP · Windows, этап 3

В разделе **Синтезатор → DSP · Свой синтезатор** выбери Razor Bass, Pulse Kick или Wire Bell. Укажи формулу и нажми «Применить». Прослушай ноты на клавиатуре. Чтобы партия попала на таймлайн, добавь MIDI-клип или сохрани изменения открытого клипа обычной кнопкой синтезатора. Синтезатор по формуле заменяет источник звука патча. Настройки ADSR, громкости, насыщения, хоруса, задержки и реверберации остаются доступны. Если нужен другой движок, выбери «Убрать DSP», затем настрой обычный синтез или Quad.

Для обработки готового аудио и MIDI выбери дорожку в **Микшер и EQ → DSP · Свой эффект**. В примерах есть параллельный перегруз, фильтр и регулятор уровня. Одна формула обрабатывает два канала независимо. Кнопка Bypass позволяет сравнить с оригиналом. После применения двигай регуляторы, чтобы менять значения во время прослушивания. При изменении самой формулы нажми «Применить» заново. Предыдущий вариант работает, пока ты редактируешь черновик. До смены дорожки сохрани нужный черновик.

Кнопка «Сохранить» в редакторе создаёт файл `.bcdsp` с формулой, типом, регуляторами, текущими значениями и коэффициентом передискретизации. В другом проекте открой файл в таком же разделе и нажми «Применить». Для переноса всего патча с огибающей через MCP используй `save_instrument_preset` и `load_instrument_preset` с файлом `.bcpreset`. В проекте `.bcut` применённые программы сохраняются вместе с дорожками и клипами.

### Язык формул

Одна формула возвращает один отсчёт. Допустимы числа с десятичной точкой, круглые скобки и арифметика `+ - * /`. Используй латинские буквы, цифры и подчёркивание в названиях регуляторов, начинай с буквы. Регистр важен.

| Запись | Значение |
| --- | --- |
| `hz`, `velocity` | Частота MIDI-ноты и сила нажатия от 0 до 1. В эффекте равны 440 и 1 |
| `input` | Текущий отсчёт канала, обязателен для эффекта |
| `time`, `bpm` | Секунды от начала голоса или позиция транспорта в секундах для эффекта. Темп проекта |
| `pi`, `rate` | Число π и частота обработки с учётом передискретизации |
| `sine(f)`, `saw(f)`, `tri(f)`, `pulse(f,duty)` | Генераторы с накоплением фазы. Частота в Гц, ширина импульса от 0,01 до 0,99 |
| `noise()`, `decay(ms)` | Воспроизводимая последовательность шума и экспоненциальный спад |
| `lp(x,f)`, `hp(x,f)`, `bp(x,f)` | Фильтры низких, высоких частот и полосовой фильтр |
| `follow(x,ms)` | Огибающая пиков с мгновенной атакой и заданным временем восстановления |
| `sin(x)`, `abs(x)`, `sqrt(x)`, `min(x,y)`, `max(x,y)` | Синус в радианах, модуль, корень, минимум и максимум |
| `clip(x)`, `tanh(x)`, `fold(x)` | Жёсткое ограничение, мягкое насыщение и складывание волны |

Частоту дискретизации задаёт аудиоконтекст. Параметр `oversampling` принимает 1, 2 или 4. Обработчик усредняет внутренние отсчёты. На высоких частотах возможен алиасинг. При прослушивании плотных аккордов начни с 1×.

Формула допускает до 1024 символов, 12 регуляторов, 16 уровней вложенности и 80 инструкций. Бюджет на один выходной отсчёт канала равен 320 единицам с учётом передискретизации. Вызов функции стоит 4 единицы, прочие инструкции по одной. Ограничение относится к отдельному голосу или каналу эффекта, общая нагрузка растёт с числом голосов. Доступны только перечисленные операции. В аудиопоток передаются числа. Деление на почти нулевой знаменатель возвращает ноль, корень отрицательного числа тоже. Обработчик убирает постоянную составляющую и ограничивает амплитуду и скорость её изменения. Проверяй уровень итогового микса отдельно.

### Пример для MCP

Сначала вызови `validate_dsp` с `kind: "instrument"`, `source`, `parameters` и `oversampling`. Эта проверка доступна наблюдателю и не запускает звук. Затем получи через `project` свежую ревизию и ID дорожки. Подставь их в аргументы `batch`.

```json
{
  "revision": 7,
  "steps": [
    {"create_dsp_instrument": {
      "trackId": "bass", "instrumentName": "Razor", "bars": 1,
      "source": "tanh(3 * lp(saw(hz), cutoff + 2100 * decay(105)))",
      "oversampling": 2,
      "parameters": [{"name":"cutoff","min":60,"max":6000,"default":700}],
      "notes": [
        {"midi":38,"startStep":0,"lengthSteps":3,"velocity":0.8},
        {"midi":50,"startStep":6,"lengthSteps":2,"velocity":0.6}
      ]
    }},
    {"update_dsp_program":{"clipId":"$0.clipId","values":[{"name":"cutoff","value":960}]}},
    {"create_dsp_effect":{"trackId":"bass","effectName":"Warmth","source":"input * 0.7 + 0.3 * tanh(input * 3)"}}
  ]
}
```

Команда `update_dsp_program` принимает ровно один идентификатор. Используй `clipId` для синтезатора или `trackId` для эффекта. Поле `values` изменяет указанные регуляторы, `parameters` заменяет их список. Поле `enabled:false` обходит эффект. Читать формулы можно через `get_instrument_parameters` в `patch.program` и через `inspect` в `programFX`. Протестируй результат командами `analyze` и `render_instrument`. Если уже есть программируемый эффект, `create_dsp_effect` заменит его. Перед изменениями можно использовать `dryRun` в пакете и сохранить вариант через `takeName`.

Пример Signal Glass собран командами MCP. В архиве лежат редактируемый проект, WAV, исходная формула баса и полный пресет баса с огибающей. Начни с копии проекта, если собираешься открыть его в более ранней версии BeatCut. Старые версии не поддерживают исполнение новых формул.

## Stage 4 — Windows mixer

Read `mixer({sampleRate:48000})` for current routes, effective bus settings, FX, triggers and alignment in frames. Use `inspect` for automation. Read `project` before editing, supply its current revision and substitute actual IDs in the example. Send these steps in one `batch` to make the edit undoable as a unit.

```json
{
  "revision": 42,
  "steps": [
    {"route":{"trackId":"low","busGroup":"bass","parallelMix":0.3,"delayPre":true,"delaySend":0.12,"sidechainSources":["kick","snare"],"sidechainAmount":0.4}},
    {"set_bus":{"bus":"bass","parent":"drums","width":85,"compress":true,"threshold":-18,"ratio":3,"attack":12,"release":140,"makeup":-2}},
    {"set_returns":{"mono":false,"delayReturn":0.45,"reverbReturn":0.6}},
    {"update_effect_chain":{"trackId":"low","effects":[{"presetId":"bass_boost","branch":"A","intensity":0.2},{"presetId":"phaser","branch":"B","intensity":0.35}]}},
    {"automate":{"trackId":"low","param":"parallelMix","links":["reverbSend"],"points":[{"beat":0,"value":0.1,"curve":"bezier","c1":0.12,"c2":0.7},{"beat":4,"value":0.5,"curve":"smooth"},{"beat":8,"value":0.1}]}}
  ]
}
```

- The track fader precedes the channel strip and programmable DSP. Inserts run in list order within each branch. Empty branches are dry. A/B uses a linear crossfade. Post sends follow the panner, pre sends tap the input before the fader and FX. Both respect track mute/solo. Shared returns go to master independently of group mute.
- Reparent drums, bass, vocal and synth under one another or master. Cycles are rejected. Width scales Side while retaining Mid. Master Mono also affects export, so switch it off after monitoring. Bus compression uses Web Audio with a 6 dB knee and automatic gain plus user trim. Fixed latency compensation covers built-in group compressors and the frequency shifter. Intentional echo and reverb time remain audible.
- Ducking is triggered by note and clip events. Up to eight additional sources join the primary source. Duplicate triggers at the same beat count once.
- Curves start at each point. Choices are linear, exponential, smooth and bezier with two normalized control heights. Filter values use Hz through MCP, legacy project values 0..1 remain supported. Links scale the source across the target range. A target's own enabled lane takes priority. Pass links [] to clear.
- Use save_effect_chain and load_effect_chain individually with trackId and revision. The user selects a .bcchain file. It carries ordered inserts, enabled flags, intensity, branches and static blend. Loading replaces those settings and preserves sends, EQ, programmable DSP and automation.
- Open the routing panel in the mixer to view the selected path. Track peak and RMS are post-pan, before the group. The LUFS button measures a solo render through master for eight beats from the cursor, with no normalization or extra mastering. Use analyze for explicit ranges.

## Stage 5 — Reference Studio on Windows

The reference is a session-only recording. Loading one replaces the previous reference without creating a track, editing history or changing project revision. Opening a new project drops the reference. The panel accepts local audio. Agent access to a UI-loaded reference requires the user to enable analysis sharing. A client loading its own reference can query it privately. UI sharing grants analysis to all connected MCP clients. Keep this off for confidential recordings.

1. Read project. With the current revision, call authorize_audio_folder. The user selects a directory for this client.
2. Call load_reference with a relative WAV, MP3, FLAC or OGG path. The user confirms replacement. Files must be mono or stereo, 0.4–300 seconds, at most 64 MiB. Analysis uses decoded PCM at 44.1 kHz.
3. Call analyze_reference for the whole recording, or supply referenceStart and seconds. Use compare_reference for the full report. compare_spectrum, compare_stereo, compare_dynamics and compare_sections give focused views. Times in reports are relative to the selected excerpt.
4. Use compare_processing for A dry and B processed over 1–30 seconds. Dry bypasses track EQ, compressor, DSP, inserts, group routes and sends. It retains clip processing, instruments, volume, pan and master output. This comparison does not require a reference.
5. For each alternative pass takeId, optional trackId and beat. audio_excerpt returns a WAV with approval. Request dry true to check the unprocessed variant. Repeat the same range for other takes. audio_visual returns a PNG with approval. Views are all, waveform, spectrogram, dynamics and correlation. Set reference true for a graph of the loaded file. The reference itself cannot be exported through audio_excerpt.

Example tool arguments in order

```json
[
  {"name":"load_reference","arguments":{"relativePath":"mix.wav"}},
  {"name":"analyze_reference","arguments":{}},
  {"name":"compare_reference","arguments":{"referenceStart":2,"beat":4,"seconds":10}},
  {"name":"compare_processing","arguments":{"beat":4,"seconds":5}},
  {"name":"audio_visual","arguments":{"beat":4,"seconds":10,"view":"all"}},
  {"name":"audio_excerpt","arguments":{"beat":4,"seconds":10,"dry":true}}
]
```

All numeric comparisons use B minus A. Spectral deltas use a common integrated loudness with 1 dB true-peak headroom, attenuation only. Absolute levels remain unadjusted. A and B start at the same playback time without time stretching. Stereo width is the square root of the Side power fraction in percent. Correlation is normalized L/R cross power. Empty bands can have null deltas. Short-term LUFS uses 3 s windows at 0.5 s steps. Range is P95 minus P10 of 400 ms windows above the absolute gate. True peak uses 4× interpolation. These are engineering estimates. No broadcast certification is claimed.

BPM may have half/double time ambiguity. Key confidence measures profile separation, not a probability. Bass and kick are low-frequency peaks in sustained and onset windows, not isolated stems. Section boundaries and possible drops use energy and timbre changes. Repetition compares bar-length spectral envelopes assuming 4/4. The plots use 10 ms peak ranges, 48 logarithmic spectral bins sampled at about 10 fps, short RMS and correlation. The PNG is intended for visual inspection. Use the numeric report for precision.

## Stage 6 — Game Audio Studio (Windows)

Read project, then game_audio for active layers and game settings. Loop Start is inclusive, Loop End is exclusive. One frame contains both channels. The saved frame offsets stay fixed when tempo changes. Changing sampleRate rescales any omitted boundary to preserve time. Choose 44100 or 48000 Hz. For beat boundaries use round(beat × 60 × sampleRate / bpm). Recheck the grid after changing BPM. An old project defaults to a single full state.

Example for eight beats at 128 BPM and 48 kHz. Replace the revision with the current project revision before both writes.

```json
[
  {"name":"set_game_audio","arguments":{"revision":10,"sampleRate":48000,"startFrame":0,"endFrame":180000,"tailSeconds":2,"smoothMs":5,"autoStates":true,"quantize":"beat","fadeBeats":1}},
  {"name":"check_game_loop","arguments":{}},
  {"name":"preview_game","arguments":{"state":0}},
  {"name":"preview_game","arguments":{"intensity":0.65}},
  {"name":"preview_game","arguments":{"stop":true}},
  {"name":"export_game_audio","arguments":{"revision":11,"formats":["wav","ogg","flac"],"includeStems":true,"transitions":true}}
]
```

- set_game_audio edits project settings in one undoable operation. autoStates replaces the list with three editable gain presets. To supply custom states, pass states instead. Each state has name and gains, e.g. `{"name":"Explore","gains":[{"trackId":"existing-id","gain":0.3}]}`. Omitted layers play at unity. Use gains from 0 to 1. Muted, non-soloed under solo, and out-of-range layers follow the stem export rules.
- Each layer is a separate solo render with effects. Group processing and limiting therefore act per layer. One common attenuation leaves headroom for every state. State files sum the same layers used in preview. Avoid playing a premix and its stems simultaneously.
- Tail folding adds the selected release and reverb tail modulo the loop length. Its last 10 ms taper out. Set tailSeconds to 0 to disable. Smoothing matches seam values and local slopes without removing frames. Set smoothMs to 0 to omit smoothing. check_game_loop reports original and processed channel steps, slope differences, RMS of adjacent differences and heuristic warnings. A smooth waveform does not ensure musical phrasing or gapless playback with every decoder.
- preview_game starts phase-locked stems and changes gains on a shared clock. State indices start at zero. Intensity from 0 to 1 interpolates adjacent states. Quantization choices are now, beat, bar and loop. The grid restarts on wrap. Fades are limited to one cycle. Stop the preview when done.
- export_game_audio uses a confirmation and a native ZIP picker. State and stem WAVs have an inclusive smpl end. FLAC and Vorbis carry LOOPSTART=0, LOOPEND and LOOPLENGTH in frames. Transition clips are one-shot forward bridges from each state to the next. Start them at loop phase zero instead of the current mix. Start the next state at frame zero after the bridge. Arbitrary state changes use the runtime gain matrix.
- GameAudio.json maps files to states, layer gains, timing and transitions. Unity.json, Godot.json, Unreal.csv, FMOD.json and Wwise.json provide import data using the first selected format. Map these fields in your project or importer. Native engine projects, plug-ins and sound banks are not included. Verify decoder padding and import settings in the target engine.
- Bounds: 128 frames to 300 seconds, up to 10 seconds of tails, 100 ms of smoothing, 8 states, 64 active layers and a 512 MiB estimated PCM budget. Reduce the region or layer count if necessary.

## Сторонние эффекты Windows 7.0

Вызови `scan_plugins` с `{}`. Если нужна другая папка, передай `{"choose":true}` и попроси владельца выбрать её в окне. Сканирование возвращает идентификаторы файлов. Для первой загрузки потребуется подтверждение в Windows. MCP не принимает пути DLL и двоичные данные плагина.

Подставь идентификаторы из ответов и текущую ревизию из `project`. После каждой правки используй новую ревизию. Примеры ниже показывают последовательность отдельных вызовов.

```json
[
  {"name":"load_plugin","arguments":{"trackId":"TRACK","pluginId":"MODULE","revision":10}},
  {"name":"plugin_parameters","arguments":{"trackId":"TRACK","offset":0}},
  {"name":"set_plugin_parameter","arguments":{"trackId":"TRACK","paramId":3,"value":0.4,"revision":11}},
  {"name":"automate_plugin","arguments":{"trackId":"TRACK","paramId":3,"points":[{"beat":0,"value":0.4},{"beat":8,"value":0.65}],"revision":12}},
  {"name":"render_plugin","arguments":{"trackId":"TRACK","revision":13}},
  {"name":"thaw","arguments":{"trackId":"PRINT","revision":14}}
]
```

Выбери фактический `paramId` из `plugin_parameters`. Значения нормализованы от 0 до 1. Параметры с `locked` доступны только для чтения. Автоматизация заменяет статическую настройку, между точками используется линейная интерполяция каждые 128 отсчётов. До первой и после последней точки сохраняется крайнее значение. Пустой массив снимает автоматизацию.

Для ручной настройки вызови `open_plugin_editor` с `trackId` и `revision`. Закрой окно для фиксации правок до тайм-аута MCP. Для длительной настройки используй микшер. Вызов `remove_plugin` с теми же аргументами удаляет настройки. Команда `render_plugin` возвращает `result.trackId` новой дорожки и `result.assetId` для `analyze_asset`. Сохрани .bcut вместе с папкой звуков. Повторный рендер требует прежний модуль в той же папке. Незнакомые проекты могут содержать непрозрачные данные состояния плагинов.
