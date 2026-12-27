# BeatCut Studio

[Русский](README.md) · [English](README.en.md) · [Español](README.es.md)

BeatCut Studio is a local music editor for Windows 10 and 11 (x64). Build beats, remix recordings and arrange vocals with CC0 recordings, synthesized sounds or your own audio and video.

**Edit (Alt+1)** shows media, a layered preview and properties above the timeline. Select a clip to adjust opacity and animate zoom. Step by output frame, then choose the aspect ratio, resolution and frame rate before exporting MP4.

**Audio (Alt+2)** restores the library, musical grid and tool strip. Click BPM for tempo, key and metronome. Drag the panel titles to rearrange each workspace. Use the arrow beside the workspace buttons to lock or reset panels. **F6** toggles timeline-only view.

[Windows releases](https://github.com/Dizzelimon/beatcut-studio/releases) · [Android 6.1.0](https://github.com/Dizzelimon/beatcut-studio/releases/tag/mobile-v6.1.0) · [Android source](mobile/)

Choose **Setup** to install or **Portable** to run from a folder. Windows builds are unsigned. The instructions below describe the desktop source on main. Older downloads may lack these features.

## Choose a language

Select **English** under **Язык / Language** on the welcome screen or in **Настройки → Интерфейс и тема**. Russian is the default. The desktop app remembers your choice locally. English and Spanish cover quick start, the beginner guide, toolbar, export menu and main settings. Some editors, presets and messages still use Russian. Russian labels below help you find those tools.

## Start a project

| Goal | Steps |
| --- | --- |
| Generate a song | Press **Ctrl+Shift+P → BeatCut → Создать трек**. Describe the style and tempo, choose a length and generate up to three takes. Compare the drop before confirming. Apply the full draft to include the video scene. |
| Develop a loop | Choose **Луп → Создать три идеи → Развернуть в трек** to keep the first eight bars. |
| Work from a reference | Choose **Use a reference → Своя музыка и звуки** and load audio or MIDI. |
| Write a melody | Choose **Write a melody**, pick a preset and draw notes with **Кисть**. Use **Добавить свой звук** to play a sample as an instrument. Click **В дорожку** to keep the part. |
| Make a beat | Open **Make a beat → Биты → Послушать**. Send it to **В бит-машину** to edit hits or **В трек** to insert two bars. |
| Find samples | Browse **Звуки → Пакеты**. Preview, star favorites or click **Добавить**. Drop files into the window to import your own sounds. |
| Arrange parts | **Биты → Аранжировки → В дорожки** places sections on separate instrument tracks. |
| Play pads | Choose **Jam → Готовый набор → Загрузить на пэды**. Use **Слушать только пэды** to solo the pads or **Записать джем на дорожку** to record clips. |
| Edit vocals | Choose **Edit vocals**, record or import audio, then try **Спеть фразу**. Compare and click **Применить к клипу**. Allow desktop microphone access in Windows if needed. |
| Trim | Drag a clip edge or double-click to enter position, length and source offset in milliseconds. **Магнит** toggles snapping. |
| Make a video | Open **Audio visualizer**, choose a scene, click **Слушать проект**, add layers and save MP4. [Visualizer guide in Russian](docs/VISUALIZER.md) |
| Export | Export the mix as WAV or 320 kbps MP3. **WAV stems in ZIP** exports aligned tracks or groups. **Pack project into ZIP** includes assets for transfer. Extract before opening the .bcut file. |

Click the logo to return to quick start. **? → Проверить обновления** checks for updates.

## Playing dense projects in 7.2

In **Settings → Audio and export → Timeline engine**, select **JUCE · β**. Try WASAPI and a buffer of 512 samples. ASIO requires a compatible installed driver. First playback prepares a temporary audio cache. Stop cancels it. Select the stereo mix option to keep the project master chain. The optional live VST3 monitor affects playback only. Editing switches back to Web Audio, the default engine. MIDI clips and exports are unchanged.

## From beat to master in 7.1

Choose House, Lo-Fi, Trap or Phonk on the start screen. Press play and edit the 16 steps. **Build from beat** sends the pattern and tempo to AutoComposer. Generate three takes and follow the colored parts on the arrangement map.

Use **Export → Mastering · A/B** to compare the original with a processed mix. Choose Dynamic (−16 LUFS), Balanced (−14 LUFS) or Dense (−11 LUFS). Measured loudness may fall short of the target to preserve peaks. The −1 dBTP ceiling applies before MP3 encoding. Level matching affects playback only. Both WAV and MP3 export B without changing the project.

## Desktop tools

Open **Mixer → VST3 · CLAP**, scan for a trusted x64 stereo effect, load it and choose **Apply and freeze**. The processed track plays and exports without the plug-in. Use **Thaw** before changing the source. This is offline processing. The host runs in a separate process with your user permissions.

- **Ctrl+K → Напеть** turns humming into notes. **Версии** lists saved takes and recovery copies.
- **Ctrl+K → Сэмплы** searches a folder, finds similar sounds, makes granular textures and maps slices to free pads. **Звучание** compares mixes.
- In AutoComposer, adjust instrument replies and the pause before the drop. Set either to zero to disable it. Use **1**, **2**, **3** to compare A, B and C. Press **Из B** next to a part to copy it with its sounds. To use only the matching section, select it and check **Только**. Short parts repeat and long ones are trimmed. Use the lock to protect a part and **Ctrl+Z** to undo.
- **Hide backup** collapses the recovery notice. Select **Save to versions** before the next save to keep a copy with its generated audio under **Ctrl+K → Версии → Все проекты**. Keep imported source files in place.
- **Ctrl+K → Агенты** connects Codex and Antigravity via MCP. Start in observer mode (**Наблюдатель**). Give agents distinct `takeName` values, keep the best tracks and save before closing. **Ctrl+Shift+F12** disconnects. [MCP guide in Russian](docs/AI_PLAYGROUND.md)

## Run from source

Install Node.js 22 or 24 x64. Open PowerShell in the repository root.

```powershell
npm ci
npm run typecheck
npm test
npm run dev
```

Installation downloads Electron and FFmpeg. The first run or build downloads audio and checks SHA-256 hashes. Packaged sounds work offline.

To build Windows x64 after stopping the dev server, run

The VST3 and CLAP helper requires PowerShell 7, CMake and Visual Studio with Desktop development with C++.

```powershell
pwsh -File native/build.ps1
npm run build -- --publish never
```

Find Setup and Portable in `release/<version>/`. Keep the .bcut project beside its corresponding `*_assets` folder. Autosave can recover the last unsaved project.

[Release notes](RELEASE_NOTES.md) · [Changelog](CHANGELOG.md) · [Architecture](docs/ARCHITECTURE.md) · [Mobile roadmap](docs/MOBILE.md) · [Third-party notices](THIRD_PARTY_NOTICES.md)
