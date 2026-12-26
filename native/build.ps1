$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location $PSScriptRoot
function Get-Headers($repo, $commit, $folder, $license) {
  $dest = "sdk/$folder"
  if (!(Test-Path "$dest/$commit")) {
    New-Item -ItemType Directory -Force $dest | Out-Null
    curl.exe -fsSL --retry 4 "https://codeload.github.com/$repo/tar.gz/$commit" -o "sdk/$folder.tar.gz"
    tar -xf "sdk/$folder.tar.gz" --strip-components=1 -C $dest
    New-Item -ItemType File -Force "$dest/$commit" | Out-Null
  }
  Copy-Item "$dest/$license" "runtime/$folder-license.txt"
}
New-Item -ItemType Directory -Force runtime | Out-Null
Get-Headers steinbergmedia/vst3_pluginterfaces 4f547e8e102b47de4a8b8aaf343c73b700786372 pluginterfaces LICENSE.txt
Get-Headers free-audio/clap e0657772aac32bb40ab383d9bc2e342ee77aab6a clap LICENSE
Get-Headers nlohmann/json 55f93686c01528224f448c19128836e7df245f72 json LICENSE.MIT
cmake -S . -B out -A x64
cmake --build out --config Release
Copy-Item out/Release/BeatCutHost.exe runtime/

# Standalone PCM mixer. No JUCE code is linked into Electron or BeatCutHost.
Get-Headers juce-framework/JUCE ae9ad0d7bc5f7a96d11c69b23c1560132aadb99a juce LICENSE.md
cmake -S player -B out/player -A x64
cmake --build out/player --config Release
Copy-Item out/player/Release/BeatCutAudio.exe runtime/
Copy-Item player/NOTICE.txt runtime/player-license.txt
# Ship the corresponding source and offline build inputs with the executable.
tar -czf runtime/BeatCutAudio-source.tar.gz player sdk/json/single_include sdk/json/LICENSE.MIT sdk/juce/modules sdk/juce/extras/Build/CMake sdk/juce/CMakeLists.txt sdk/juce/LICENSE.md
