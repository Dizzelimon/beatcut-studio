$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location $PSScriptRoot
New-Item -ItemType Directory -Force fixtures | Out-Null
curl.exe -fsSL --retry 4 https://github.com/DISTRHO/DPF-Plugins/releases/download/v1.7/DPF-Plugins-v1.7-win64.zip -o fixtures/test.zip
if ((Get-FileHash fixtures/test.zip).Hash -ne 'FDC609E0936E9C999395B9DDD98A9A72739CB672D8838AB71849469AEE50AD98') { throw 'Fixture checksum mismatch' }
tar -xf fixtures/test.zip -C fixtures
node test.cjs
node player/test.cjs
