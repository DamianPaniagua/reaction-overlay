# Reads and controls Plex through the media controls built into Windows. Talks to the app in short text lines.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
function Say($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush() }
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
  function Await($op, [Type]$type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); if ($t.Wait(3000)) { $t.Result } }
  $manager = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
} catch { Say @{ error = "$($_.Exception.Message)" }; exit 1 }

$reader = New-Object System.IO.StreamReader ([Console]::OpenStandardInput())
$line = $reader.ReadLineAsync()
while ($true) {
  $s = $null
  try { foreach ($x in $manager.GetSessions()) { if ($x.SourceAppUserModelId -match 'plex' -and $x.SourceAppUserModelId -notmatch 'plexamp') { $s = $x; break } } } catch { }
  if ($line.IsCompleted) {
    $c = $line.Result
    if ($null -eq $c) { exit 0 }
    $line = $reader.ReadLineAsync()
    if ($s) {
      try {
        if ($c -eq 'pause') { $null = Await ($s.TryPauseAsync()) ([bool]) }
        elseif ($c -eq 'play') { $null = Await ($s.TryPlayAsync()) ([bool]) }
        elseif ($c -match '^seek ([0-9.]+)$') {
          $sec = [double]::Parse($Matches[1], [Globalization.CultureInfo]::InvariantCulture)
          $null = Await ($s.TryChangePlaybackPositionAsync([long]($sec * 10000000))) ([bool])
        }
      } catch { Say @{ error = "$($_.Exception.Message)" } }
    }
  }
  if ($s) {
    try {
      $i = $s.GetPlaybackInfo(); $t = $s.GetTimelineProperties(); $pos = $t.Position.TotalSeconds; $st = [int]$i.PlaybackStatus
      if ($st -eq 4 -and $t.LastUpdatedTime.Year -gt 2000) { $pos += ([DateTimeOffset]::UtcNow - $t.LastUpdatedTime).TotalSeconds }
      Say @{ found = $true; status = $st; pos = [math]::Round($pos, 3); canSeek = ([bool]$i.Controls.IsPlaybackPositionEnabled -and $t.EndTime.TotalSeconds -gt 1) }
    } catch { Say @{ found = $false } }
  } else { Say @{ found = $false } }
  Start-Sleep -Milliseconds 100
}
