import { useSyncExternalStore } from 'react';
const messages = {
  "Выбери петлю длиной до 30 секунд.": ["Choose a loop up to 30 seconds.", "Elige un bucle de hasta 30 segundos."],
  "Верх": ["Highs", "Agudos"],
  "Присутствие": ["Presence", "Presencia"],
  "Середина": ["Mids", "Medios"],
  "Бас": ["Bass", "Graves"],
  "Саб": ["Sub", "Subgraves"],
  "Обновление BeatCut Mobile": ["BeatCut Mobile update", "Actualización de BeatCut Mobile"],
  "Доступен BeatCut Mobile": ["BeatCut Mobile available", "BeatCut Mobile disponible"],
  "Что нового": ["What's new", "Novedades"],
  "Скачать APK": ["Download APK", "Descargar APK"],
  "Позже": ["Later", "Más tarde"],
  "Сбросить референсы": ["Reset references", "Restablecer referencias"],
  "Выбери клип": ["Choose a clip", "Elige un clip"],
  "Паттерн «": ["Pattern “", "El patrón «"],
  "» войдёт в аранжировку.": ["” will be included in the arrangement.", "» se incluirá en el arreglo."],
  "Сбросить ритм": ["Reset rhythm", "Restablecer ritmo"],
  "Вокал Студия · 7 пресетов + Автотюн": ["Vocal studio · 7 presets + Auto-Tune", "Estudio vocal · 7 presets y afinación"],
  "Разложи фразу на слоги, выбери мелодию и сравни её с оригиналом.": ["Split a phrase into syllables, choose a melody and compare it with the original.", "Divide la frase en sílabas, elige una melodía y compárala con el original."],
  "Ноты слогов / автотюн": ["Syllable notes / pitch correction", "Notas de las sílabas / afinación"],
  "Сила обработки (": ["Strength (", "Intensidad ("],
  "В ритм (YTPMV)": ["Sync to beat (YTPMV)", "Al ritmo (YTPMV)"],
  "Шаг слогов": ["Syllable spacing", "Intervalo entre sílabas"],
  "¼ доли (быстро)": ["¼ beat (fast)", "¼ de pulso (rápido)"],
  "1 доля (ровно)": ["1 beat (steady)", "1 pulso (regular)"],
  "Найти слоги": ["Detect syllables", "Detectar sílabas"],
  "Спеть фразу!": ["Sing the phrase!", "¡Cantar la frase!"],
  "Автотюн по тональности": ["Tune to key", "Afinar a la tonalidad"],
  "Нарезать на слоги": ["Slice into syllables", "Dividir en sílabas"],
  "Слог": ["Syllable", "Sílaba"],
  "сек": ["sec", "s"],
  "Нота": ["Note", "Nota"],
  "Стоп слог": ["Stop syllable", "Detener sílaba"],
  "Послушать слог": ["Play syllable", "Escuchar sílaba"],
  "К началу слога": ["Jump to syllable", "Ir al inicio de la sílaba"],
  "Оригинал": ["Original", "Original"],
  "Поющая версия": ["Sung version", "Versión cantada"],
  "Применить к клипу": ["Apply to clip", "Aplicar al clip"],
  "Инструмент": ["Instrument", "Instrumento"],
  "Пресет": ["Preset", "Preset"],
  "Пресет инструмента": ["Instrument preset", "Preset del instrumento"],
  "Выбрать тембр": ["Choose a tone", "Elegir timbre"],
  "Файл MIDI": ["MIDI file", "Archivo MIDI"],
  "Пример": ["Example", "Ejemplo"],
  "Штамп аккордов": ["Chord stamp", "Sello de acordes"],
  "Штамп аккордов…": ["Chord stamp…", "Sello de acordes…"],
  "Аккорды": ["Chords", "Acordes"],
  "Септаккорды (лоу-фай)": ["Seventh chords (lo-fi)", "Acordes de séptima (lo-fi)"],
  "Арпеджио": ["Arpeggio", "Arpegio"],
  "Только в тон": ["In key only", "Solo en la tonalidad"],
  "Слушать мелодию": ["Play melody", "Escuchar melodía"],
  "Редактор нот": ["Note editor", "Editor de notas"],
  "Ноты": ["Notes", "Notas"],
  "Проведи пальцем по клавишам. Чтобы записать ноты, коснись сетки или включи кисть.": ["Slide across the keys. Tap the grid or enable the brush to enter notes.", "Desliza el dedo sobre las teclas. Toca la cuadrícula o activa el pincel para escribir notas."],
  "Добавить свой звук": ["Add your sound", "Añadir sonido propio"],
  "Такт редактора": ["Editor bar", "Compás del editor"],
  "« Пред.": ["« Prev.", "« Ant."],
  "След. »": ["Next »", "Sig. »"],
  "Сетка нот": ["Note grid", "Cuadrícula de notas"],
  "Длина ноты": ["Note length", "Duración de la nota"],
  "шаг.": ["steps", "pasos"],
  "Сила ноты": ["Velocity", "Velocidad"],
  "До ноты MIDI": ["Target MIDI note", "Nota MIDI de destino"],
  "Слайд · мс": ["Slide · ms", "Deslizamiento · ms"],
  "Удалить ноту": ["Delete note", "Borrar nota"],
  "AI Сопровождение": ["AI accompaniment", "Acompañamiento con IA"],
  "Очистить сетку": ["Clear grid", "Vaciar cuadrícula"],
  "Свой сэмпл и тембр": ["Custom sample and tone", "Muestra y timbre propios"],
  "Слой сэмпла": ["Sample layer", "Capa de muestra"],
  "Без сэмпла": ["No sample", "Sin muestra"],
  "Основная нота сэмпла": ["Sample root note", "Nota raíz de la muestra"],
  "Подстройка · центы": ["Fine tuning · cents", "Afinación fina · cents"],
  "Уровень слоя": ["Layer level", "Nivel de capa"],
  "Определить ноту": ["Detect pitch", "Detectar nota"],
  "Повторять сэмпл внутри ноты": ["Loop sample while note plays", "Repetir muestra durante la nota"],
  "Фильтр": ["Filter", "Filtro"],
  "Удержание": ["Sustain", "Sostenimiento"],
  "Насыщение": ["Saturation", "Saturación"],
  "Громкость инструмента": ["Instrument volume", "Volumen del instrumento"],
  "Генератор": ["Oscillator", "Oscilador"],
  "Октава генератора": ["Oscillator octave", "Octava del oscilador"],
  "Расстройка · центы": ["Detune · cents", "Desafinación · cents"],
  "Уровень генератора": ["Oscillator level", "Nivel del oscilador"],
  "До 30 с ·": ["Up to 30 s ·", "Hasta 30 s ·"],
  "· без нормализации": ["· no normalization", "· sin normalización"],
  "дБ · корреляция": ["dB · correlation", "dB · correlación"],
  "Значение ·": ["Value ·", "Valor ·"],
  "Исходный RMS L/R, дБFS ·": ["Original L/R RMS, dBFS ·", "RMS I/D original, dBFS ·"],
  "Опиши трек словами (офлайн)": ["Describe your track (offline)", "Describe tu tema (sin conexión)"],
  "Мрачный агрессивный Dubstep 145 BPM, 2 минуты…": ["Dark aggressive dubstep, 145 BPM, 2 minutes…", "Dubstep oscuro y agresivo, 145 BPM, 2 minutos…"],
  "Разобрать": ["Analyze", "Analizar"],
  "Диалог, пауза перед дропом и живые ударные": ["Call and response, pre-drop pause and live drums", "Diálogo, pausa antes del drop y batería en vivo"],
  "Записанные ударные с разной силой": ["Recorded drums with velocity layers", "Batería grabada con distintas intensidades"],
  "Жанр (": ["Genre (", "Género ("],
  "Смешать с жанром": ["Blend with genre", "Mezclar con género"],
  "Без смешивания": ["No blend", "Sin mezcla"],
  "Авто": ["Auto", "Auto"],
  "Ручн.": ["Manual", "Manual"],
  "Режим": ["Mode", "Modo"],
  "Быстрый": ["Fast", "Rápido"],
  "Сбалансированный": ["Balanced", "Equilibrado"],
  "Творческий": ["Creative", "Creativo"],
  "Профессиональный": ["Professional", "Profesional"],
  "Экспериментальный": ["Experimental", "Experimental"],
  "Длительность:": ["Duration", "Duración"],
  "Скрыть теорию и Seed": ["Hide music theory and seed", "Ocultar teoría y semilla"],
  "Теория музыки и Seed ▾": ["Music theory and seed ▾", "Teoría y semilla ▾"],
  "Вступление": ["Intro", "Introducción"],
  "Тоника: Авто": ["Auto root", "Tónica automática"],
  "Лад: Авто": ["Auto scale", "Escala automática"],
  "Минор": ["Minor", "Menor"],
  "Мажор": ["Major", "Mayor"],
  "Фригийский": ["Phrygian", "Frigia"],
  "Гарм. минор": ["Harmonic minor", "Menor armónica"],
  "Дорийский": ["Dorian", "Dórica"],
  "Лидийский": ["Lydian", "Lidia"],
  "Новый Seed": ["New seed", "Nueva semilla"],
  "Сгенерировать трек": ["Generate track", "Generar tema"],
  "Отмена": ["Cancel", "Cancelar"],
  "Вар.": ["Var.", "Var."],
  "+ Вар.": ["+ Var.", "+ Var."],
  "Другое вступление": ["New intro", "Otra introducción"],
  "Генератор звуков (Pro Sound Library)": ["Sound generator (Pro Sound Library)", "Generador de sonidos (Pro Sound Library)"],
  "Мутация": ["Mutation", "Mutación"],
  "В дорожку": ["To track", "A pista"],
  "В джампады": ["To Jam Pads", "A Jam Pads"],
  "Поиск пресета": ["Find preset", "Buscar preset"],
  "Поиск пресета в банке": ["Search bank presets", "Buscar presets del banco"],
  "Визуализация звука": ["Audio visualizer", "Visualizador de audio"],
  "Отменить визуализацию": ["Undo visual edit", "Deshacer edición visual"],
  "Повторить визуализацию": ["Redo visual edit", "Rehacer edición visual"],
  "Формат кадра": ["Aspect ratio", "Relación de aspecto"],
  "Двигать": ["Move", "Mover"],
  "Рисовать": ["Draw", "Dibujar"],
  "Проведи пальцем по кадру.": ["Drag across the frame.", "Desliza el dedo por el fotograma."],
  "Замкнуть": ["Close path", "Cerrar trazado"],
  "Потяни выбранный слой по кадру.": ["Drag the selected layer across the frame.", "Arrastra la capa seleccionada por el fotograma."],
  "Демо": ["Demo", "Demo"],
  "Панели визуализатора": ["Visualizer panels", "Paneles del visualizador"],
  "Добавить слой": ["Add layer", "Añadir capa"],
  "Фото": ["Photo", "Foto"],
  "Слои визуализации": ["Visualizer layers", "Capas del visualizador"],
  "Фон": ["Background", "Fondo"],
  "Слой выше": ["Move layer up", "Subir capa"],
  "Слой ниже": ["Move layer down", "Bajar capa"],
  "Копировать слой": ["Duplicate layer", "Duplicar capa"],
  "Настроить": ["Settings", "Ajustes"],
  "Готовые сцены": ["Scene presets", "Escenas predefinidas"],
  "дол.": ["beats", "pulsos"],
  "Масштаб ·": ["Zoom ·", "Zoom ·"],
  "с ·": ["s ·", "s ·"],
  "Открыть VIZ": ["Open VIZ", "Abrir VIZ"],
  "Сохранить VIZ": ["Save VIZ", "Guardar VIZ"],
  "MP4 · H.264 + AAC · 720p · 30 кадров/с": ["MP4 · H.264 + AAC · 720p · 30 fps", "MP4 · H.264 + AAC · 720p · 30 fps"],
  "Прогресс MP4": ["MP4 progress", "Progreso MP4"],
  "Подготовка": ["Preparing", "Preparando"],
  "с": ["s", "s"],
  "Готовые аранжировки": ["Arrangement presets", "Arreglos predefinidos"],
  "Жанр аранжировки": ["Arrangement genre", "Género del arreglo"],
  "Вступление, основная часть и перебивка на пяти редактируемых дорожках.": ["Intro, main section and fill on five editable tracks.", "Intro, sección principal y transición en cinco pistas editables."],
  "В дорожки": ["Add to tracks", "Añadir a pistas"],
  "Готовый набор пэдов": ["Pad kit", "Kit de pads"],
  "Готовый набор": ["Preset kit", "Kit predefinido"],
  "Заменить звуки на 8 пэдах": ["Replace sounds on 8 pads", "Reemplazar sonidos de 8 pads"],
  "Загрузить на пэды": ["Load onto pads", "Cargar en pads"],
  "Звук для пэда «": ["Sound for pad “", "Sonido del pad «"],
  "Закрыть выбор звука": ["Close sound picker", "Cerrar selector de sonidos"],
  "Готовые лупы": ["Loop library", "Biblioteca de bucles"],
  "Пакеты звуков": ["Sound packs", "Paquetes de sonido"],
  "Набор лупов": ["Loop pack", "Paquete de bucles"],
  "На пэд": ["To pad", "A pad"],
  "Поиск по пакетам": ["Search packs", "Buscar paquetes"],
  "Бочка, гитара, 808…": ["Kick, guitar, 808…", "Bombo, guitarra, 808…"],
  "Категория пакета": ["Pack category", "Categoría del paquete"],
  "Все звуки": ["All sounds", "Todos los sonidos"],
  "Избранное": ["Favorites", "Favoritos"],
  "По этому фильтру звуков нет.": ["No sounds match this filter.", "No hay sonidos para este filtro."],
  "долей": ["beats", "pulsos"],
  "Показать ещё": ["Show more", "Mostrar más"],
  "Позиция в сэмпле": ["Sample position", "Posición en la muestra"],
  "Зерно · мс": ["Grain · ms", "Grano · ms"],
  "Фрагменты": ["Slices", "Fragmentos"],
  "Звучит первый подходящий слой. Вне диапазона играет основной тембр.": ["The first matching layer plays. Outside the range, the base tone plays.", "Suena la primera capa compatible. Fuera del rango suena el timbre base."],
  "От MIDI": ["MIDI from", "MIDI desde"],
  "До MIDI": ["MIDI to", "MIDI hasta"],
  "Сила от": ["Min velocity", "Velocidad mínima"],
  "Сила до": ["Max velocity", "Velocidad máxima"],
  "Тон": ["Pitch", "Tono"],
  "Громкость": ["Volume", "Volumen"],
  "Частота · Гц": ["Frequency · Hz", "Frecuencia · Hz"],
  "Глубина": ["Depth", "Profundidad"],
  "Все": ["All", "Todos"],
  "Удар": ["Hit", "Golpe"],
  "Фраза": ["Phrase", "Frase"],
  "Запись": ["Recording", "Grabación"],
  "Аудио или видео": ["Audio or video", "Audio o vídeo"],
  "Загрузить стартовый набор": ["Load starter kit", "Cargar kit inicial"],
  "В проекте": ["In project", "En el proyecto"],
  "Поиск звуков": ["Search sounds", "Buscar sonidos"],
  "Бочка, бас, голос…": ["Kick, bass, vocals…", "Bombo, bajo, voz…"],
  "По этому запросу звуков нет.": ["No matching sounds.", "No se encontraron sonidos."],
  "Добавь свои файлы или загрузи стартовый набор.": ["Add files or load the starter kit.", "Añade archivos o carga el kit inicial."],
  "WAV stems · 44,1 кГц ·": ["WAV stems · 44.1 kHz ·", "Pistas WAV · 44,1 kHz ·"],
  "Отмена ·": ["Cancel ·", "Cancelar ·"],
  "Перетащить левый край клипа": ["Drag left clip edge", "Arrastrar borde izquierdo del clip"],
  "Перетащить правый край клипа": ["Drag right clip edge", "Arrastrar borde derecho del clip"],
  "Левая граница петли": ["Loop start", "Inicio del bucle"],
  "Правая граница петли": ["Loop end", "Fin del bucle"],
  "Выбрано клипов:": ["Selected clips", "Clips seleccionados"],
  "Готово": ["Done", "Listo"],
  "← ¼ доли": ["← ¼ beat", "← ¼ de pulso"],
  "¼ доли →": ["¼ beat →", "¼ de pulso →"],
  "Копировать (": ["Copy (", "Copiar ("],
  "Удалить (": ["Delete (", "Borrar ("],
  "Развернуть звук": ["Reverse audio", "Invertir audio"],
  "Выровнять громкость": ["Match volume", "Igualar volumen"],
  "Открыть бит клипа": ["Open clip beat", "Abrir ritmo del clip"],
  "Копировать рядом": ["Duplicate next to clip", "Duplicar al lado"],
  "Убрать тишину": ["Trim silence", "Recortar silencio"],
  "Удалить клип": ["Delete clip", "Eliminar clip"],
  "Дорожка": ["Track", "Pista"],
  "Точное время · мс": ["Precise timing · ms", "Tiempo preciso · ms"],
  "Позиция клипа · мс": ["Clip position · ms", "Posición del clip · ms"],
  "Длина клипа · мс": ["Clip length · ms", "Duración del clip · ms"],
  "Начало в источнике · мс": ["Source start · ms", "Inicio en origen · ms"],
  "Повтор клипа": ["Loop clip", "Repetir clip"],
  "Скорость, тон, громкость и затухание": ["Speed, pitch, volume and fades", "Velocidad, tono, volumen y fundidos"],
  "Громкость клипа": ["Clip volume", "Volumen del clip"],
  "Сохранять тон при скорости": ["Preserve pitch at different speeds", "Conservar tono al cambiar velocidad"],
  "Форманты (без бурундука)": ["Preserve formants", "Conservar formantes"],
  "Панорама клипа": ["Clip pan", "Panorama del clip"],
  "Ø Фаза": ["Ø Phase", "Ø Fase"],
  "Стем:": ["Stem", "Pista"],
  "Применить скорость без смены тона": ["Apply speed without pitch change", "Aplicar velocidad sin cambiar tono"],
  "Видео-настройки (перенос с ПК)": ["Video settings (from desktop)", "Ajustes de vídeo (desde PC)"],
  "Звук видео выкл": ["Video muted", "Vídeo silenciado"],
  "Приглушить звук видео": ["Mute video", "Silenciar vídeo"],
  "Видеофильтр": ["Video filter", "Filtro de vídeo"],
  "Ч/Б": ["B&W", "B/N"],
  "Тёплый": ["Warm", "Cálido"],
  "Холодный": ["Cool", "Frío"],
  "Контраст": ["Contrast", "Contraste"],
  "Насыщенный": ["Vivid", "Vivo"],
  "Виньетка": ["Vignette", "Viñeta"],
  "· микшер": ["· mixer", "· mezclador"],
  "Выбери звук": ["Choose sound", "Elegir sonido"],
  "Громкость дорожки": ["Track volume", "Volumen de pista"],
  "Баланс лево / право": ["Left / right balance", "Balance izquierda / derecha"],
  "Удалить дорожку": ["Delete track", "Eliminar pista"],
  "Эффекты в один клик": ["One-click effects", "Efectos en un clic"],
  "Эквалайзер и компрессор (FL)": ["EQ and compressor (FL)", "Ecualizador y compresor (FL)"],
  "Эквалайзер": ["Equalizer", "Ecualizador"],
  "вкл": ["on", "sí"],
  "выкл": ["off", "no"],
  "Компрессор": ["Compressor", "Compresor"],
  "Пресет EQ": ["EQ preset", "Preset de EQ"],
  "Выбери пресет...": ["Choose a preset…", "Elige un preset…"],
  "Шина (Bus)": ["Bus", "Bus"],
  "Sidechain от": ["Sidechain from", "Sidechain desde"],
  "Выкл": ["Off", "Desactivado"],
  "Микрофон": ["Microphone", "Micrófono"],
  "Запиши фразу, прослушай дубль и добавь его на дорожку.": ["Record a phrase, listen to the take and add it to a track.", "Graba una frase, escucha la toma y añádela a una pista."],
  "Остановить запись": ["Stop recording", "Detener grabación"],
  "Запрашиваю микрофон…": ["Requesting microphone…", "Solicitando micrófono…"],
  "Разобрать запись": ["Analyze recording", "Analizar grabación"],
  "Голос в проект": ["Add vocals to project", "Añadir voz al proyecto"],
  "Прослушать дубль": ["Play take", "Escuchar toma"],
  "Лоу-фай за 1 клик": ["One-click lo-fi", "Lo-fi en un clic"],
  "Фонк-ремикс": ["Phonk remix", "Remix de phonk"],
  "Трэп-старт": ["Trap starter", "Inicio trap"],
  "Мелод. минор": ["Melodic minor", "Menor melódica"],
  "Миксолидийский": ["Mixolydian", "Mixolidia"],
  "Локрийский": ["Locrian", "Locria"],
  "Пентатоника": ["Pentatonic", "Pentatónica"],
  "Блюз": ["Blues", "Blues"],
  "Хроматическая": ["Chromatic", "Cromática"],
  "Грустный / До минор": ["Sad / C minor", "Triste / Do menor"],
  "Весёлый / До мажор": ["Happy / C major", "Alegre / Do mayor"],
  "Лирика / Ля минор": ["Lyrical / A minor", "Lírico / La menor"],
  "Тёмный / Ми фригийский": ["Dark / E Phrygian", "Oscuro / Mi frigio"],
  "Простой хит / Ре пентатоника": ["Simple hit / D pentatonic", "Éxito sencillo / Re pentatónica"],
  "Светлый / Соль мажор": ["Bright / G major", "Luminoso / Sol mayor"],
  "У тебя последняя версия BeatCut Mobile.": ["BeatCut Mobile is up to date.", "BeatCut Mobile está actualizado."],
  "Проверка недоступна. Проверь интернет и попробуй ещё раз.": ["Check your connection and try again.", "Comprueba la conexión y vuelve a intentarlo."],
  "Проект сохранён на этом устройстве.": ["Project saved on this device.", "Proyecto guardado en este dispositivo."],
  "Локальный проект открыт.": ["Local project opened.", "Proyecto local abierto."],
  "Файл сохранён.": ["File saved.", "Archivo guardado."],
  "Сохранение отменено.": ["Save cancelled.", "Guardado cancelado."],
  "Новый проект открыт.": ["New project opened.", "Proyecto nuevo abierto."],
  "Действие не удалось.": ["Action failed.", "No se pudo completar la acción."],
  "Выбери звук ниже": ["Choose a sound below", "Elige un sonido abajo"],
  "Нажми для запуска": ["Tap to start", "Toca para empezar"],
  "Старт со следующего такта": ["Start on next bar", "Iniciar en el próximo compás"],
  "Играет": ["Playing", "Reproduciendo"],
  "Стоп со следующего такта": ["Stop on next bar", "Parar en el próximo compás"],
  "ИИ · Провайдеры": ["AI · Providers", "IA · Proveedores"],
  "Провайдер ИИ": ["AI provider", "Proveedor de IA"],
  "Проверь тариф Free в консоли. Приложение не видит тариф. На платном тарифе возможны списания. Проверка инструмента расходует один запрос.": ["Check for Free in the console. The app cannot see your plan. Paid plans may incur charges. The tool test uses one request.", "Verifica el plan Free en la consola. La app no ve tu plan. Un plan de pago puede generar cargos. La prueba usa una solicitud."],
  "Тариф в консоли": ["View plan", "Ver plan"],
  "Проверить инструмент": ["Test tool call", "Probar herramienta"],
  "Сначала проверь инструмент.": ["Test the tool first.", "Primero prueba la herramienta."],
  "Вызов инструмента проверен": ["Tool call verified", "Llamada verificada"],
  "Модель с поддержкой инструментов": ["Tool-capable model", "Modelo con herramientas"],
  "Задание": ["Prompt", "Instrucciones"],
  "Модель не прошла проверку вызова инструмента.": ["Tool call failed validation.", "La llamada no pasó la validación."],
  "Нет связи с провайдером. Проверь сеть.": ["Provider unreachable. Check the network.", "Sin conexión al proveedor. Revisa la red."],
  "Проверь ключ выбранного провайдера.": ["Check the selected provider key.", "Verifica la clave del proveedor."],
  "Доступ запрещён. Проверь ключ, регион и бесплатный тариф.": ["Access denied. Check the key, region and free plan.", "Acceso denegado. Verifica clave, región y plan gratuito."],
  "Лимит запросов. Автоповтора нет. Черновики сохранены.": ["Rate limited. No retries. Drafts are safe.", "Límite alcanzado. Sin reintentos. Borradores guardados."],
  "Только бесплатно": ["Free only", "Solo gratis"],
  "Подключение доступно в приложении Android.": ["Connect in the Android app.", "Conéctate desde la aplicación de Android."],
  "Войти в OpenRouter": ["Sign in to OpenRouter", "Iniciar sesión en OpenRouter"],
  "Ввести свой ключ": ["Enter personal key", "Introducir clave personal"],
  "Проверить модели": ["Check models", "Verificar modelos"],
  "Отключить": ["Disconnect", "Desconectar"],
  "Ключи и отзыв доступа": ["Manage and revoke keys", "Gestionar y revocar claves"],
  "Войди через системный браузер и вставь одноразовый код в окне Android.": ["Sign in through the system browser and paste the one-time code in the Android dialog.", "Inicia sesión en el navegador del sistema y pega el código de un solo uso en el diálogo de Android."],
  "Проверь модели перед отправкой.": ["Check available models before sending.", "Verifica los modelos disponibles antes de enviar."],
  "Бесплатная модель": ["Free model", "Modelo gratuito"],
  "Проверено": ["Checked", "Verificado"],
  "Задание для OpenRouter": ["OpenRouter prompt", "Instrucciones para OpenRouter"],
  "Дрифт-фонк, пауза перед дропом, ковбелл в ответ на бас": ["Drift phonk, pause before the drop, cowbell answering the bass", "Drift phonk, pausa antes del drop y cencerro que responde al bajo"],
  "Первый тест": ["First test", "Primera prueba"],
  "Отправляются только текст, BPM и схема MIDI. Один запрос расходует квоту. Аудио и исходный проект остаются на устройстве.": ["Only text, BPM and the MIDI schema are sent. One request uses quota. Audio and the original project stay on this device.", "Solo se envían el texto, BPM y el esquema MIDI. Una solicitud consume cuota. El audio y el proyecto original permanecen en el dispositivo."],
  "Отправить и создать 8 тактов": ["Send and create 8 bars", "Enviar y crear 8 compases"],
  "Сохранение…": ["Saving…", "Guardando…"],
  "Создаю MIDI…": ["Creating MIDI…", "Creando MIDI…"],
  "Подключение…": ["Connecting…", "Conectando…"],
  "Локальная пауза": ["Local cooldown", "Pausa local"],
  "Отдельный черновик": ["Separate draft", "Borrador independiente"],
  "Последние 8 черновиков": ["Latest 8 drafts", "Últimos 8 borradores"],
  "Нота черновика": ["Draft note", "Nota del borrador"],
  "Высота MIDI": ["MIDI pitch", "Altura MIDI"],
  "Шаг от начала": ["Start step", "Paso inicial"],
  "Длина в шагах": ["Length in steps", "Duración en pasos"],
  "Слушать черновик": ["Play draft", "Escuchar borrador"],
  "ZIP черновика": ["Draft ZIP", "ZIP del borrador"],
  "Код или ключ не принят. Начни вход заново.": ["Code or key rejected. Sign in again.", "Código o clave rechazados. Inicia sesión de nuevo."],
  "Ключ недействителен. Отключи его и войди заново.": ["Invalid key. Disconnect and sign in again.", "Clave no válida. Desconecta e inicia sesión de nuevo."],
  "Доступ запрещён или код устарел. Проверь доступ в OpenRouter.": ["Access denied or code expired. Check your OpenRouter access.", "Acceso denegado o código caducado. Verifica tu acceso a OpenRouter."],
  "Квота недоступна. Платные запросы отключены.": ["No quota available. Paid requests are disabled.", "Cuota no disponible. Las solicitudes de pago están desactivadas."],
  "Лимит OpenRouter. Автоповтора нет. Черновики сохранены.": ["OpenRouter limit reached. No automatic retries. Drafts are safe.", "Límite de OpenRouter alcanzado. Sin reintentos automáticos. Borradores guardados."],
  "Нет связи с OpenRouter. Проверь сеть.": ["Cannot reach OpenRouter. Check your connection.", "No se puede contactar con OpenRouter. Revisa la conexión."],
  "Не удалось подтвердить нулевую стоимость ответа. Проверь историю OpenRouter.": ["Zero cost could not be confirmed. Check your OpenRouter activity.", "No se pudo confirmar el coste cero. Consulta la actividad en OpenRouter."],
  "Остановлено. Предыдущий черновик сохранён.": ["Stopped. Previous draft preserved.", "Detenido. Se conserva el borrador anterior."],
  "Время ожидания истекло. Автоповтора нет.": ["Request timed out. No automatic retry.", "Se agotó el tiempo de espera. Sin reintentos automáticos."],
  "Не удалось открыть хранилище ключа. Отключи подключение и войди заново.": ["Cannot access the key store. Disconnect and sign in again.", "No se pudo acceder al almacén de claves. Desconecta e inicia sesión de nuevo."],
  "Бесплатная модель недоступна. Проверь список моделей.": ["Free model unavailable. Check available models.", "Modelo gratuito no disponible. Verifica los modelos disponibles."],
  "Модель не вернула корректные 8 тактов MIDI. Черновики сохранены.": ["The model did not return 8 valid MIDI bars. Existing drafts are safe.", "El modelo no devolvió 8 compases MIDI válidos. Se conservan los borradores."],
  "Введи описание и целый темп от 60 до 200 BPM.": ["Enter a description and a whole tempo between 60 and 200 BPM.", "Escribe una descripción y un tempo entero entre 60 y 200 BPM."],
  "Проверь позицию и длину ноты. Шаг может быть занят.": ["Check note position and length. The step may be occupied.", "Verifica la posición y duración de la nota. El paso puede estar ocupado."],
  "Не удалось сохранить черновик. Проверь место на устройстве.": ["Could not save draft. Check device storage.", "No se pudo guardar el borrador. Revisa el almacenamiento."],
  "Данные изменились. Открой черновик заново.": ["Data changed. Reopen the draft.", "Los datos cambiaron. Abre de nuevo el borrador."],
  "Запрос не выполнен. Попробуй другую бесплатную модель.": ["Request failed. Try another free model.", "Error en la solicitud. Prueba otro modelo gratuito."],

  "Рисовать ноты": ["Draw notes", "Dibujar notas"],
  "Кисть": ["Brush", "Pincel"],
  "Выделение нот": ["Select notes", "Seleccionar notas"],
  "Выбрано нот": ["Selected notes", "Notas seleccionadas"],
  "Снять выделение нот": ["Deselect notes", "Deseleccionar notas"],
  "Выбрать такт": ["Select bar", "Seleccionar compás"],
  "Удалить выбранные ноты": ["Delete selected notes", "Eliminar notas seleccionadas"],
  "Тактов в мелодии": ["Melody length in bars", "Compases de la melodía"],
  "Октава": ["Octave", "Octava"],
  "Обновить клип": ["Update clip", "Actualizar clip"],
  "Открыть ноты клипа": ["Edit clip notes", "Editar notas del clip"],
  "Импорт MIDI": ["Import MIDI", "Importar MIDI"],
  "Слайд 808": ["808 slide", "Deslizamiento 808"],
  "+ Живой MIDI": ["+ Live MIDI", "+ MIDI en vivo"],
  "Спектр и стерео": ["Spectrum and stereo", "Espectro y estéreo"],
  "Измерить микс": ["Analyze mix", "Analizar mezcla"],
  "Папка сэмплов": ["Sample folder", "Carpeta de muestras"],
  "Выбрать папку": ["Choose folder", "Elegir carpeta"],
  "Остановить анализ": ["Stop analysis", "Detener análisis"],
  "Имя, BPM или нота": ["Name, BPM or note", "Nombre, BPM o nota"],
  "Тип по длине": ["Type by duration", "Tipo por duración"],
  "Похожие": ["Similar sounds", "Sonidos similares"],
  "В библиотеку": ["Add to library", "Añadir a biblioteca"],
  "Слушать": ["Listen", "Escuchar"],
  "Сбросить сходство": ["Clear similarity filter", "Quitar filtro de similitud"],
  "Локальный анализ до 100 файлов в 32 папках, всего до 96 МБ. Один файл до 12 МБ и 90 с. В проект попадут только выбранные звуки.": ["Scan up to 100 files in 32 folders on this device. Limit of 96 MB total, 12 MB and 90 s per file. Only selected sounds are imported.", "Análisis local de hasta 100 archivos en 32 carpetas. Máximo de 96 MB en total, 12 MB y 90 s por archivo. Solo se importan los sonidos elegidos."],
  "Найти дорожку или клип": ["Find track or clip", "Buscar pista o clip"],
  "Поиск на таймлайне": ["Search timeline", "Buscar en la línea de tiempo"],
  "Версии проекта": ["Project versions", "Versiones del proyecto"],
  "Название версии": ["Version name", "Nombre de versión"],
  "Сохранить версию": ["Save version", "Guardar versión"],
  "Версия для сравнения": ["Version to compare", "Versión para comparar"],
  "Выбери вариант": ["Choose a version", "Elegir versión"],
  "До 5 именованных версий и один снимок перед применением · до 288 МБ на проект.": ["Up to 5 named versions and one snapshot before applying changes · 288 MB per project.", "Hasta 5 versiones con nombre y una copia antes de aplicar cambios · 288 MB por proyecto."],
  "Без отметок применяется весь проект. Отметь дорожки для частичного переноса.": ["Select specific tracks or leave all unchecked to apply the entire project.", "Elige pistas concretas o deja todas sin marcar para aplicar el proyecto completo."],
  "Проект изменился · пересчитать": ["Project changed · recalculate", "El proyecto cambió · recalcular"],
  "Текущая петля до 30 с": ["Current loop up to 30 s", "Bucle actual de hasta 30 s"],
  "Первые 4 доли": ["First 4 beats", "Primeros 4 pulsos"],
  "A · проект": ["A · project", "A · proyecto"],
  "B · версия": ["B · version", "B · versión"],
  "Применить дорожки": ["Apply tracks", "Aplicar pistas"],
  "Применить версию": ["Apply version", "Aplicar versión"],
  "Удалить версию": ["Delete version", "Eliminar versión"],
  "Дорожки ZIP": ["Track stems ZIP", "ZIP de pistas"],
  "Группы ZIP": ["Group stems ZIP", "ZIP de grupos"],
  "только петля, без хвоста": ["loop only, no tail", "solo bucle, sin cola"],
  "весь проект + хвост 1,5 с": ["full project + 1.5 s tail", "proyecto completo + cola de 1,5 s"],
  "Разморозить": ["Unfreeze", "Descongelar"],
  "Заморозить": ["Freeze", "Congelar"],
  "Исходник сохранён": ["Original retained", "Original conservado"],
  "Автоматизация и A/B": ["Automation and A/B", "Automatización y A/B"],
  "Параметр": ["Parameter", "Parámetro"],
  "Точка у курсора": ["Add point at cursor", "Añadir punto en el cursor"],
  "Включить кривую": ["Enable curve", "Activar curva"],
  "Удалить точку": ["Delete point", "Eliminar punto"],
  "Выбери долю": ["Choose a beat", "Elegir pulso"],
  "A · без обработки": ["A · dry", "A · sin procesar"],
  "B · с обработкой": ["B · processed", "B · con procesamiento"],
  "До 8 с от курсора или начала петли · выравнивание по RMS": ["Up to 8 s from cursor or loop start · RMS matched", "Hasta 8 s desde el cursor o el inicio del bucle · RMS igualado"],
  "Своя волна, гранулы и нарезка": ["Custom wave, grains and slicing", "Onda propia, gránulos y cortes"],
  "Извлечь волну": ["Extract waveform", "Extraer onda"],
  "Гранулы в библиотеку": ["Save grains to library", "Guardar gránulos en biblioteca"],
  "Ровная сетка": ["Even grid", "Cuadrícula uniforme"],
  "Нарезать в копии": ["Slice into copies", "Dividir en copias"],
  "На свободные пэды": ["Send to free pads", "Enviar a pads libres"],
  "Убрать свою волну": ["Remove custom wave", "Quitar onda propia"],
  "Слои по силе нажатия": ["Velocity layers", "Capas de velocidad"],
  "Сэмпл": ["Sample", "Muestra"],
  "Удалить слой": ["Delete layer", "Eliminar capa"],
  "Добавить выбранный сэмпл": ["Add selected sample", "Añadir muestra seleccionada"],
  "Модуляция LFO": ["LFO modulation", "Modulación LFO"],
  "Цель": ["Target", "Destino"],
  "Добавить LFO": ["Add LFO", "Añadir LFO"],
  "Убрать LFO": ["Remove LFO", "Quitar LFO"],
  "Сравнить три варианта": ["Compare three takes", "Comparar tres versiones"],
  "Открыть в редакторе": ["Open in editor", "Abrir en el editor"],
  "Напеть, настучать или взять за основу MIDI": ["Hum, tap or start from MIDI", "Tararear, marcar el ritmo o partir de MIDI"],
  "Мелодия": ["Melody", "Melodía"],
  "Ритм": ["Rhythm", "Ritmo"],
  "До 30 секунд. Анализ на устройстве. Для ритма используется первый такт.": ["Up to 30 seconds. On-device analysis uses the first bar for rhythm.", "Hasta 30 segundos. El análisis local usa el primer compás para el ritmo."],
  "Звук проекта": ["Project sound", "Sonido del proyecto"],
  "Выбери запись": ["Choose recording", "Elegir grabación"],
  "Разобрать звук": ["Analyze sound", "Analizar sonido"],
  "Взять грув": ["Use groove", "Usar groove"],
  "Взять тембр": ["Use tone", "Usar timbre"],
  "Взять форму": ["Use structure", "Usar estructura"],
  "MIDI с таймлайна": ["MIDI from timeline", "MIDI de la línea de tiempo"],
  "Тембр эскиза": ["Sketch instrument", "Instrumento del boceto"],
  "Слушать эскиз": ["Preview sketch", "Escuchar boceto"],
  "Добавить MIDI": ["Add MIDI", "Añadir MIDI"],
  "Убрать мелодию": ["Remove melody", "Quitar melodía"],
  "Настучать": ["Tap rhythm", "Marcar ritmo"],
  "Взять текущий бит": ["Use current beat", "Usar ritmo actual"],
  "Сохранить паттерн": ["Save pattern", "Guardar patrón"],
  "Шаг нарезки": ["Slice interval", "Intervalo de corte"],
  "Целиком": ["No cuts", "Sin cortes"],
  "Видео на таймлайн": ["Add video to timeline", "Añadir vídeo a la línea de tiempo"],
  "До 48 МБ и 180 с. В местах наложения видна верхняя дорожка. Используй фон с таймлайна.": ["Up to 48 MB and 180 s. The top track is visible at overlaps. Choose timeline background.", "Hasta 48 MB y 180 s. Si hay superposición se ve la pista superior. Elige el fondo de la línea de tiempo."],
  "Ключевые кадры": ["Keyframes", "Fotogramas clave"],
  "Кадр у курсора": ["Keyframe at cursor", "Fotograma clave en el cursor"],
  "Экспорт MP4": ["Export MP4", "Exportar MP4"],
  "Экспортировать только петлю": ["Export loop only", "Exportar solo el bucle"],

  "Новый проект": ["New project", "Nuevo proyecto"],
  "Готовый пример": ["Try a demo", "Probar un ejemplo"],
  "Инструменты": ["Tools", "Instrumentos"],
  "Продюсер": ["Producer", "Productor"],
  "Ещё": ["More", "Más"],
  "Воспроизведение": ["Playback", "Reproducción"],
  "В начало": ["Go to start", "Ir al inicio"],
  "Петля": ["Loop", "Bucle"],
  "Метроном": ["Metronome", "Metrónomo"],
  "Таймлайн": ["Timeline", "Línea de tiempo"],
  "Шкала времени": ["Time ruler", "Regla de tiempo"],
  "Выбор нескольких": ["Multi-select", "Selección múltiple"],
  "Выделить всё": ["Select all", "Seleccionar todo"],
  "Разрезать у курсора": ["Split at cursor", "Cortar en el cursor"],
  "Снять": ["Deselect", "Deseleccionar"],
  "Масштаб": ["Zoom", "Zoom"],
  "Начало петли · доля": ["Loop start · beat", "Inicio del bucle · pulso"],
  "Конец петли · доля": ["Loop end · beat", "Fin del bucle · pulso"],
  "Свойства и микшер": ["Properties and mixer", "Propiedades y mezclador"],
  "Свернуть": ["Collapse", "Contraer"],
  "Тип дорожки": ["Track type", "Tipo de pista"],
  "Добавить дорожку": ["Add track", "Añadir pista"],
  "Лимитер мастер-шины защищает от клиппинга": [
    "Master limiter prevents clipping",
    "El limitador evita la saturación"
  ],
  "Формат": [
    "Format",
    "Formato"
  ],
  "MP3 · 320 кбит/с": [
    "MP3 · 320 kbps",
    "MP3 · 320 kbps"
  ],
  "Темп BPM": [
    "Tempo BPM",
    "Tempo BPM"
  ],
  "Настройки проекта": [
    "Project settings",
    "Ajustes del proyecto"
  ],
  "Как пользоваться": [
    "Help",
    "Ayuda"
  ],
  "Быстрый старт": [
    "Quick start",
    "Inicio rápido"
  ],
  "Собери первый трек": [
    "Make your first track",
    "Crea tu primer tema"
  ],
  "Открой": [
    "Open",
    "Abre"
  ],
  "Звуки → Пакеты": [
    "Sounds → Packs",
    "Sonidos → Paquetes"
  ],
  "или добавь свой аудио- или видеофайл.": [
    "or import audio or video.",
    "o importa audio o vídeo."
  ],
  "Загрузи аранжировку в": [
    "Load an arrangement in",
    "Carga un arreglo en"
  ],
  "Битах": [
    "Beats",
    "Ritmos"
  ],
  "или готовый набор в": [
    "or a kit in",
    "o un kit en"
  ],
  "Пэдах": [
    "Pads",
    "Pads"
  ],
  "В": [
    "In",
    "En"
  ],
  "Проекте": [
    "Project",
    "Proyecto"
  ],
  "коснись клипа (долгое нажатие выделяет несколько), открой": [
    "tap a clip (hold to select several), open",
    "toca un clip (mantén pulsado para seleccionar varios), abre"
  ],
  "или накрути EQ в микшере.": [
    "or adjust mixer EQ.",
    "o ajusta el EQ del mezclador."
  ],
  "Поехали!": [
    "Start",
    "Empezar"
  ],
  "Отменить": [
    "Undo",
    "Deshacer"
  ],
  "Повторить": [
    "Redo",
    "Rehacer"
  ],
  "Натапать BPM": [
    "Tap BPM",
    "Marcar BPM"
  ],
  "Подгонять длину клипов при смене BPM": [
    "Fit clip length to tempo changes",
    "Ajustar duración de clips al tempo"
  ],
  "Основная нота": [
    "Root note",
    "Nota raíz"
  ],
  "Лад": [
    "Mode",
    "Modo"
  ],
  "Готовая тональность": [
    "Key preset",
    "Tonalidad predefinida"
  ],
  "Общая громкость": [
    "Master volume",
    "Volumen general"
  ],
  "Настройки редактора": [
    "Editor settings",
    "Ajustes del editor"
  ],
  "Шаг привязки": [
    "Grid size",
    "Paso de cuadrícula"
  ],
  "¼ доли": [
    "¼ beat",
    "¼ de pulso"
  ],
  "½ доли": [
    "½ beat",
    "½ pulso"
  ],
  "Доля": [
    "Beat",
    "Pulso"
  ],
  "Такт": [
    "Bar",
    "Compás"
  ],
  "Линейка": [
    "Ruler",
    "Regla"
  ],
  "Такты": [
    "Bars",
    "Compases"
  ],
  "Время": [
    "Time",
    "Tiempo"
  ],
  "Магнит": [
    "Snap",
    "Ajuste"
  ],
  "Привязка к клипам и курсору": [
    "Snap to clips and playhead",
    "Ajustar a clips y cursor"
  ],
  "Подсказки при запуске": [
    "Show tips on startup",
    "Consejos al iniciar"
  ],
  "Гид новичка в проекте": [
    "Show beginner guide in project",
    "Mostrar guía en el proyecto"
  ],
  "Громкость экспорта": [
    "Export loudness",
    "Volumen de exportación"
  ],
  "-14 LUFS (стриминг / TikTok / YouTube)": [
    "−14 LUFS (TikTok, YouTube)",
    "−14 LUFS (TikTok, YouTube)"
  ],
  "Пик -1 дБ (максимум без клипа)": [
    "Peak −1 dB",
    "Pico −1 dB"
  ],
  "Без нормализации": [
    "No normalization",
    "Sin normalizar"
  ],
  "Тема интерфейса": [
    "Theme",
    "Tema"
  ],
  "Студия (тёмная)": [
    "Studio (dark)",
    "Estudio (oscuro)"
  ],
  "Ночь (OLED)": [
    "Night (OLED)",
    "Noche (OLED)"
  ],
  "Светлая": [
    "Light",
    "Claro"
  ],
  "Акцентный цвет": [
    "Accent color",
    "Color de acento"
  ],
  "Панели и клавиши": [
    "Panels and keys",
    "Paneles y teclas"
  ],
  "Рабочее пространство": [
    "Workspace",
    "Espacio de trabajo"
  ],
  "Один раздел": [
    "Single view",
    "Vista única"
  ],
  "Панель слева на широком экране": [
    "Left panel on wide screens",
    "Panel izquierdo en pantallas anchas"
  ],
  "Панель справа на широком экране": [
    "Right panel on wide screens",
    "Panel derecho en pantallas anchas"
  ],
  "Плавающая панель в проекте": [
    "Floating project panel",
    "Panel flotante en proyecto"
  ],
  "Инструмент рядом с проектом": [
    "Tool beside project",
    "Herramienta junto al proyecto"
  ],
  "Озвучивать ноты при постановке": [
    "Preview notes on placement",
    "Escuchar notas al colocarlas"
  ],
  "Играть с физической клавиатуры": [
    "Play on physical keyboard",
    "Tocar con teclado físico"
  ],
  "Клавиши на экране": [
    "On-screen keys",
    "Teclas en pantalla"
  ],
  "Одна октава": [
    "One octave",
    "Una octava"
  ],
  "Две октавы": [
    "Two octaves",
    "Dos octavas"
  ],
  "Громкость клавиш": [
    "Key volume",
    "Volumen de teclas"
  ],
  "Сбросить настройки": [
    "Reset settings",
    "Restablecer ajustes"
  ],
  "Скрыть сообщение": [
    "Dismiss",
    "Ocultar mensaje"
  ],
  "Скрыть ошибку": [
    "Dismiss error",
    "Ocultar error"
  ],
  "Панель": [
    "Panel",
    "Panel"
  ],
  "Закрыть плавающую панель": [
    "Close floating panel",
    "Cerrar panel flotante"
  ],
  "Бит-машина": [
    "Beat maker",
    "Caja de ritmos"
  ],
  "Бит-паттерны": [
    "Patterns",
    "Patrones"
  ],
  "Аранжировки": [
    "Arrangements",
    "Arreglos"
  ],
  "Готовые ритмы": [
    "Beat presets",
    "Ritmos predefinidos"
  ],
  "Жанр": [
    "Genre",
    "Género"
  ],
  "Все жанры": [
    "All genres",
    "Todos los géneros"
  ],
  "Готовый бит": [
    "Beat preset",
    "Ritmo predefinido"
  ],
  "Выбери ритм": [
    "Choose a rhythm",
    "Elegir ritmo"
  ],
  "Загрузить ритм": [
    "Load beat",
    "Cargar ritmo"
  ],
  "Загрузить пак «": [
    "Load pack «",
    "Cargar paquete «"
  ],
  "+ Копия": [
    "+ Copy",
    "+ Copia"
  ],
  "Удалить": [
    "Delete",
    "Eliminar"
  ],
  "Свой звук": [
    "Custom sound",
    "Sonido propio"
  ],
  "Добавить звук": [
    "Add sound",
    "Añadir sonido"
  ],
  "Очистить шаги": [
    "Clear steps",
    "Borrar pasos"
  ],
  "Сила шагов": [
    "Step velocity",
    "Intensidad"
  ],
  "Играть бит вместе с проектом": [
    "Play beat with project",
    "Reproducir ritmo con proyecto"
  ],
  "Шаги бит-машины": [
    "Beat steps",
    "Pasos del ritmo"
  ],
  "Звук дорожки": [
    "Track sound",
    "Sonido de pista"
  ],
  "Настройки звука": [
    "Sound settings",
    "Ajustes de sonido"
  ],
  "Послушать звук": [
    "Preview sound",
    "Escuchar sonido"
  ],
  "Заполнить ½": [
    "Fill ½",
    "Rellenar ½"
  ],
  "Заполнить ¼": [
    "Fill ¼",
    "Rellenar ¼"
  ],
  "Приглушить": [
    "Mute",
    "Silenciar"
  ],
  "Убрать звук": [
    "Remove sound",
    "Quitar sonido"
  ],
  "Громкость звука": [
    "Sound volume",
    "Volumen del sonido"
  ],
  "В проект": [
    "To project",
    "Al proyecto"
  ],
  "Обновить клип бита": [
    "Update beat clip",
    "Actualizar clip de ritmo"
  ],
  "Скачать бит": [
    "Download beat",
    "Descargar ritmo"
  ],
  "Джем-пэды": [
    "Jam pads",
    "Pads"
  ],
  "Стартовые лупы": [
    "Starter loops",
    "Bucles iniciales"
  ],
  "Пэды вместе с проектом": [
    "Play pads with project",
    "Reproducir pads con proyecto"
  ],
  "Плитка запускает луп в джеме. «Послушать» проигрывает звук один раз, «Соло» зацикливает один пэд без остальных.": [
    "Tap a pad to loop it. Preview plays once. Solo loops one pad alone.",
    "Toca un pad para repetirlo. La vista previa suena una vez. Solo repite únicamente ese pad."
  ],
  "Пакеты": [
    "Packs",
    "Paquetes"
  ],
  "Звук пэда": [
    "Pad sound",
    "Sonido del pad"
  ],
  "Настройки пэда": [
    "Pad settings",
    "Ajustes del pad"
  ],
  "Длина лупа": [
    "Loop length",
    "Duración del bucle"
  ],
  "такт.": [
    "bar(s)",
    "compás(es)"
  ],
  "Играть по очереди": [
    "Play in turn",
    "Tocar por turnos"
  ],
  "Без группы": [
    "No group",
    "Sin grupo"
  ],
  "Стоп": [
    "Stop",
    "Parar"
  ],
  "Последняя запись джема": [
    "Last jam recording",
    "Última improvisación"
  ],
  "Скачать джем": [
    "Download jam",
    "Descargar improvisación"
  ],
  "Звуки": [
    "Sounds",
    "Sonidos"
  ],
  "Синтезатор": [
    "Synthesizer",
    "Sintetizador"
  ],
  "Открываю визуализацию…": [
    "Opening visualizer…",
    "Abriendo visualizador…"
  ],
  "Изменить ширину панели": [
    "Resize panel",
    "Ajustar ancho"
  ],
  "Проект": [
    "Project",
    "Proyecto"
  ],
  "Открыть плавающую панель": [
    "Open floating panel",
    "Abrir panel flotante"
  ],
  "Название": [
    "Name",
    "Nombre"
  ],
  "Недоступных звуков:": [
    "Missing sounds:",
    "Sonidos ausentes:"
  ],
  ". Для переноса с ПК используй упакованный ZIP.": [
    ". Use a project ZIP to transfer from PC.",
    ". Usa un ZIP del proyecto para transferir desde el PC."
  ],
  "Открыть проект": [
    "Open project",
    "Abrir proyecto"
  ],
  "Сохранить": [
    "Save",
    "Guardar"
  ],
  "Новый": [
    "New",
    "Nuevo"
  ],
  "Шаблон трека в 1 клик": [
    "One-tap track template",
    "Plantilla en un toque"
  ],
  "ZIP для переноса на ПК": [
    "ZIP for PC",
    "ZIP para PC"
  ],
  "Гид новичка": [
    "Beginner guide",
    "Guía inicial"
  ],
  "Гид новичка (": [
    "Beginner guide (",
    "Guía inicial ("
  ],
  "Скрыть": [
    "Hide",
    "Ocultar"
  ],
  "Экспорт звука": [
    "Export audio",
    "Exportar audio"
  ],
  "Разделы": [
    "Sections",
    "Secciones"
  ],
  "Выбрать аудио или видео": [
    "Choose audio or video",
    "Elegir audio o vídeo"
  ],
  "Выбрать файл проекта": [
    "Choose project file",
    "Elegir proyecto"
  ],
  "Обработка": [
    "Processing",
    "Procesando"
  ],
  "Готовлю…": [
    "Preparing…",
    "Preparando…"
  ],
  "Язык": [
    "Language",
    "Idioma"
  ],
  "AI Трек": [
    "AI track",
    "Tema IA"
  ],
  "Биты": [
    "Beats",
    "Ritmos"
  ],
  "Синт": [
    "Synth",
    "Sinte"
  ],
  "Звуки+": [
    "Sounds+",
    "Audio+"
  ],
  "Пэды": [
    "Pads",
    "Pads"
  ],
  "База": [
    "Library",
    "Banco"
  ],
  "Визуал": [
    "Visuals",
    "Vídeo"
  ],
  "Визуализация": [
    "Visualizer",
    "Visualizador"
  ],
  "Индиго": [
    "Indigo",
    "Índigo"
  ],
  "Синий": [
    "Blue",
    "Azul"
  ],
  "Мята": [
    "Mint",
    "Menta"
  ],
  "Оранж": [
    "Orange",
    "Naranja"
  ],
  "Неон": [
    "Neon",
    "Neón"
  ],
  "Проверяю…": [
    "Checking…",
    "Buscando…"
  ],
  "Проверить обновления": [
    "Check for updates",
    "Buscar actualizaciones"
  ],
  "Стоп превью": [
    "Stop preview",
    "Parar escucha"
  ],
  "Послушать готовый ритм": [
    "Preview beat",
    "Escuchar ritmo"
  ],
  "Остановить": [
    "Stop",
    "Parar"
  ],
  "Слушать бит": [
    "Play beat",
    "Escuchar ritmo"
  ],
  "Стоп · только пэды": [
    "Stop pads",
    "Parar pads"
  ],
  "Слушать только пэды": [
    "Play pads only",
    "Solo pads"
  ],
  "Стоп соло": [
    "End solo",
    "Quitar solo"
  ],
  "Соло": [
    "Solo",
    "Solo"
  ],
  "Слушать только джем": [
    "Play jam only",
    "Solo improvisación"
  ],
  "Слушать проект": [
    "Play project",
    "Reproducir proyecto"
  ],
  "Записать джем": [
    "Record jam",
    "Grabar improvisación"
  ],
  "Завершить запись": [
    "Finish recording",
    "Finalizar grabación"
  ],
  "1. Добавь звуки или видео": [
    "1. Add sounds or video",
    "1. Añade sonidos o vídeo"
  ],
  "2. Поставь бит или сэмпл": [
    "2. Place a beat or sample",
    "2. Añade un ritmo o muestra"
  ],
  "3. Напиши мелодию / Enjoykin": [
    "3. Write a melody or use Enjoykin",
    "3. Crea una melodía o usa Enjoykin"
  ],
  "4. Включи эффект или EQ в микшере": [
    "4. Enable mixer effects or EQ",
    "4. Activa efectos o EQ en el mezclador"
  ]
};

type Language = 'ru' | 'en' | 'es';
const key = 'beatcut.language';
const listeners = new Set<() => void>();
const catalog: Record<string, string[]> = messages;

function readLanguage(): Language {
  try {
    const saved = localStorage.getItem(key);
    if (saved === 'en' || saved === 'es') return saved;
  } catch { /* Storage can be disabled. */ }
  return 'ru';
}

let language = readLanguage();
declare global {
  interface Window { BeatCutLanguage?: { select(code: Language): void } }
}

function applyLanguage() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = language;
  window.BeatCutLanguage?.select(language);
}
applyLanguage();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useLanguage() {
  return useSyncExternalStore(subscribe, () => language);
}

export function t(source: string): string {
  if (language === 'ru') return source;
  return catalog[source]?.[language === 'en' ? 0 : 1] ?? source;
}

function changeLanguage(next: string) {
  if (next !== 'ru' && next !== 'en' && next !== 'es') return;
  language = next;
  applyLanguage();
  try { localStorage.setItem(key, next); } catch { /* Keep selection for this session. */ }
  listeners.forEach(listener => listener());
}

export function LanguagePicker() {
  const current = useLanguage();
  return (
    <label>
      {t("Язык")}
      <select
        id="interface-language" value={current} onChange={event => changeLanguage(event.target.value)}>
        <option value="ru">Русский</option>
        <option value="en">English</option>
        <option value="es">Español</option>
      </select>
    </label>
  );
}
