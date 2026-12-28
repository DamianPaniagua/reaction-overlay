# Installs the app like a visitor would, runs it, installs it again as an update, and removes it.
$ErrorActionPreference = 'Stop'
$setup = Get-Item dist/Reaction-Overlay-Setup-*.exe
$folder = "$env:LOCALAPPDATA/Programs/reaction-overlay"
$data = "$env:APPDATA/Reaction Overlay"
$plex = "$env:LOCALAPPDATA/Plex/mpv.conf"
$line = 'input-ipc-server=reaction-overlay-plex'

function Check($name, $ok) {
  if (-not $ok) { throw "FAIL  $name" }
  Write-Host "ok    $name"
}
function Get-App { Get-ChildItem "$env:LOCALAPPDATA/Programs" -Recurse -Filter 'Reaction Overlay.exe' -ErrorAction Ignore | Select-Object -First 1 }

Start-Process $setup -ArgumentList '/S' -Wait
$exe = Get-App
Check "installs  $($setup.Name) $([math]::Round($setup.Length / 1MB)) MB" $exe
$folder = $exe.Directory.FullName
foreach ($f in 'LICENSE.txt', 'THIRD_PARTY.txt', 'licenses/onnxruntime.txt', 'LICENSES.chromium.html') { Check "has $f" (Test-Path "$folder/$f") }

$p = Start-Process $exe.FullName -PassThru
Start-Sleep 12
Check 'the installed app runs' (-not $p.HasExited)
Stop-Process -Name 'Reaction Overlay' -Force
Start-Sleep 2

# As if someone had used it for a while.
New-Item -ItemType Directory -Force (Split-Path $plex), "$data/scene-finder" | Out-Null
Set-Content $plex "$line`r`nvolume=50"
Set-Content "$plex.before-reaction-overlay" 'volume=50'
Set-Content "$data/scene-finder/ffmpeg.exe" 'x'
if (-not (Test-Path "$data/settings.json")) { Set-Content "$data/settings.json" '{}' }

Start-Process $setup -ArgumentList '/S' -Wait
Check 'an update keeps the Plex connection' ((Get-Content $plex -Raw) -match $line)
Check 'an update keeps the settings' ((Test-Path "$data/settings.json") -and (Test-Path "$data/scene-finder/ffmpeg.exe"))

$remove = (Get-ChildItem $folder -Filter 'Uninstall*.exe').FullName
Start-Process $remove -ArgumentList '/S' -Wait
for ($i = 0; $i -lt 60 -and (Get-App); $i++) { Start-Sleep 1 } # the uninstaller goes on in a copy of itself
Check 'removes the app' (-not (Get-App))
Check 'removes its line from Plex and nothing else' ((Get-Content $plex -Raw).Trim() -eq 'volume=50')
Check 'removes its copy of the Plex settings' (-not (Test-Path "$plex.before-reaction-overlay"))
Check 'removes the video reader' (-not (Test-Path "$data/scene-finder"))
Check 'keeps the settings when nobody was asked' (Test-Path "$data/settings.json")
