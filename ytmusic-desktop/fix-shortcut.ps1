$ws = New-Object -ComObject WScript.Shell
$target = Join-Path $env:LOCALAPPDATA 'Programs\ytmusic-desktop\Spotifree YT Music.exe'
# Start Menu shortcut
$lnk = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Spotifree.lnk'
$sc = $ws.CreateShortcut($lnk)
$sc.TargetPath = $target
$sc.WorkingDirectory = Split-Path $target
$sc.Save()
# remove stale shortcuts (old spotifree-desktop app / old names)
$dirs = @(
  (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'),
  ([Environment]::GetFolderPath('Desktop'))
)
foreach ($d in $dirs) {
  if (Test-Path $d) {
    Get-ChildItem -Path $d -Filter *.lnk -Recurse -ErrorAction SilentlyContinue | Where-Object {
      try { $t = ($ws.CreateShortcut($_.FullName)).TargetPath } catch { $t = '' }
      $t -like '*spotifree-desktop*' -or $t -like '*Spotifree YT Music*' -and ($t -notlike $target)
    } | ForEach-Object { Set-Content -Path $_.FullName -Value 'removed' }
  }
}
Write-Output "SHORTCUT_OK -> $target"
