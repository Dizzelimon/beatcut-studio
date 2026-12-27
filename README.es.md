# BeatCut Studio

[Русский](README.md) · [English](README.en.md) · [Español](README.es.md)

BeatCut Studio es un editor local para Windows 10 y 11 (x64). Crea ritmos, remezcla grabaciones y arregla voces con sonidos CC0, instrumentos sintetizados o tus propios archivos de audio y vídeo.

**Montaje (Alt+1)** muestra los medios, la vista previa por capas y las propiedades sobre la línea de tiempo. Selecciona un clip para ajustar la opacidad y animar el zoom. Revisa fotograma a fotograma y elige el formato, la resolución y los fps para exportar a MP4.

**Audio (Alt+2)** recupera la biblioteca, la cuadrícula musical y las herramientas. Pulsa BPM para ajustar el tempo, la tonalidad y el metrónomo. Arrastra los paneles por el título. La flecha junto al selector permite bloquear o restablecer cada diseño. **F6** oculta y muestra los paneles.

[Versiones de Windows](https://github.com/Dizzelimon/beatcut-studio/releases) · [Android 6.1.0](https://github.com/Dizzelimon/beatcut-studio/releases/tag/mobile-v6.1.0) · [Código de Android](mobile/)

Elige **Setup** para instalar o **Portable** para ejecutar desde una carpeta. Las versiones de Windows no tienen firma digital. Esta guía describe el código de escritorio de la rama main. Las descargas anteriores pueden carecer de estas funciones.

## Cambiar el idioma

Elige **Español** en **Язык / Language** al iniciar o en **Настройки → Интерфейс и тема**. El idioma inicial es el ruso. La aplicación recuerda tu elección en el equipo. El español y el inglés cubren el inicio rápido, la guía, la barra superior, el menú de exportación y los ajustes principales. Algunos editores, preajustes y mensajes siguen en ruso. La tabla conserva sus nombres para que puedas encontrarlos.

## Primer proyecto

| Objetivo | Pasos |
| --- | --- |
| Generar un tema | Pulsa **Ctrl+Mayús+P → BeatCut → Создать трек**. Describe el estilo y el tempo, elige la duración y genera hasta tres versiones. Compara el drop antes de confirmar. Aplica el borrador completo para incluir la escena de vídeo. |
| Ampliar un bucle | **Луп → Создать три идеи → Развернуть в трек** conserva los primeros ocho compases. |
| Usar una referencia | Elige **Usar referencia → Своя музыка и звуки** e importa audio o MIDI. |
| Escribir una melodía | Abre **Escribir melodía**, elige un sonido y dibuja notas con **Кисть**. Usa **Добавить свой звук** para tocar una muestra. Pulsa **В дорожку** para guardar la parte. |
| Crear un ritmo | Abre **Crear un ritmo → Биты → Послушать**. Usa **В бит-машину** para modificar los golpes o **В трек** para insertar dos compases. |
| Buscar sonidos | En **Звуки → Пакеты**, escucha sonidos, marca favoritos o pulsa **Добавить**. Arrastra tus archivos a la ventana para importarlos. |
| Añadir un arreglo | **Биты → Аранжировки → В дорожки** coloca los instrumentos en pistas separadas. |
| Improvisar | Elige **Improvisar → Готовый набор → Загрузить на пэды**. Pulsa **Слушать только пэды** para aislar los pads o **Записать джем на дорожку** para grabar clips. |
| Editar voces | En **Editar voz**, graba o importa audio y prueba **Спеть фразу**. Compara y pulsa **Применить к клипу**. Si hace falta, permite el acceso al micrófono para aplicaciones de escritorio en Windows. |
| Recortar | Arrastra el borde del clip o haz doble clic para indicar posición, duración e inicio en el archivo original en milisegundos. **Магнит** activa el ajuste. |
| Crear un vídeo | Abre **Visualizador de audio**, elige una escena, pulsa **Слушать проект**, añade capas y guarda el MP4. [Guía en ruso](docs/VISUALIZER.md) |
| Exportar | Guarda la mezcla en WAV o MP3 a 320 kbps. **Pistas WAV en ZIP** exporta pistas o grupos sincronizados. **Guardar proyecto en ZIP** incluye los recursos. Extrae el ZIP antes de abrir el archivo .bcut. |

Pulsa el logotipo para volver al inicio. **? → Проверить обновления** busca actualizaciones.

## Proyectos con muchas pistas en la versión 7.2

En **Ajustes → Audio y exportación → Motor de la línea de tiempo**, selecciona **JUCE · β**. Prueba WASAPI con un búfer de 512 muestras. ASIO requiere un controlador compatible. La primera reproducción prepara una copia de audio temporal. Pulsa Detener para cancelar. La opción de mezcla estéreo conserva la cadena máster. El monitor VST3 solo afecta a la escucha. Al editar se vuelve a Web Audio, el motor predeterminado. Los clips MIDI y la exportación se conservan.

## Del ritmo al máster en la versión 7.1

Elige House, Lo-Fi, Trap o Phonk en la pantalla de inicio. Reproduce el ritmo y edita los 16 pasos. **Crear con este ritmo** lleva el patrón y el tempo a AutoComposer. Genera tres versiones y sigue las partes por colores en el mapa de secciones.

En **Exportar → Masterización · A/B**, compara el original con la mezcla procesada. Elige Dinámico (−16 LUFS), Equilibrado (−14 LUFS) o Intenso (−11 LUFS). El volumen medido puede quedar por debajo del objetivo para preservar los picos. El límite de −1 dBTP se aplica antes de codificar en MP3. Igualar el volumen solo afecta a la escucha. Tanto WAV como MP3 exportan la versión B sin modificar el proyecto.

## Herramientas de escritorio

Abre **Mezclador → VST3 · CLAP**, busca y carga un efecto estéreo x64 de confianza y pulsa **Aplicar y congelar**. Puedes escuchar y exportar la pista procesada sin el plugin. Pulsa **Descongelar** antes de editar el original. El procesamiento es sin conexión y se ejecuta en un proceso separado con tus permisos.

- **Ctrl+K → Напеть** convierte el tarareo en notas. **Версии** muestra versiones y copias de recuperación.
- **Ctrl+K → Сэмплы** busca sonidos similares en una carpeta, genera texturas granulares y asigna fragmentos a pads libres. **Звучание** compara mezclas.
- En AutoComposer ajusta las respuestas de los instrumentos y la pausa antes del drop. El valor cero desactiva cada efecto. Pulsa **1**, **2** o **3** para comparar A, B y C. Pulsa **Из B** junto a una parte para copiarla con sus sonidos. Para usar solo la sección correspondiente, selecciónala y marca **Только**. Las partes cortas se repiten y las largas se recortan. Usa el candado para proteger una parte y **Ctrl+Z** para deshacer.
- **Ocultar copia** contrae el aviso de recuperación. Pulsa **Guardar en versiones** antes del próximo guardado para conservar una copia con el audio generado en **Ctrl+K → Версии → Все проекты**. Mantén los archivos importados en su ubicación original.
- **Ctrl+K → Агенты** conecta Codex y Antigravity por MCP. Empieza en modo observador (**Наблюдатель**). Asigna un `takeName` distinto a cada agente, elige las pistas y guarda antes de cerrar. **Ctrl+Mayús+F12** desconecta la sesión. [Guía MCP en ruso](docs/AI_PLAYGROUND.md)

## Ejecutar desde el código fuente

Instala Node.js 22 o 24 x64 y abre PowerShell en la raíz del repositorio.

```powershell
npm ci
npm run typecheck
npm test
npm run dev
```

La instalación descarga Electron y FFmpeg. La primera ejecución o compilación descarga los sonidos y verifica sus hashes SHA-256. Los sonidos incluidos en el instalador funcionan sin conexión.

Para compilar en Windows x64, detén el servidor de desarrollo y ejecuta

El módulo VST3 y CLAP requiere PowerShell 7, CMake y Visual Studio con desarrollo de escritorio en C++.

```powershell
pwsh -File native/build.ps1
npm run build -- --publish never
```

Encontrarás Setup y Portable en `release/<versión>/`. Conserva el proyecto .bcut junto a su carpeta `*_assets`. El guardado automático permite recuperar el último proyecto sin guardar.

[Notas de versión](RELEASE_NOTES.md) · [Cambios](CHANGELOG.md) · [Arquitectura](docs/ARCHITECTURE.md) · [Plan móvil](docs/MOBILE.md) · [Componentes de terceros](THIRD_PARTY_NOTICES.md)
