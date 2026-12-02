$ComposeArgs = @('-f', 'docker-compose.yml')
if (Test-Path -LiteralPath 'docker-compose.drives.yml') {
  $ComposeArgs += @('-f', 'docker-compose.drives.yml')
}
$ComposePrefix = 'docker compose -f "docker-compose.yml"'
if (Test-Path -LiteralPath 'docker-compose.drives.yml') {
  $ComposePrefix += ' -f "docker-compose.drives.yml"'
}

param(
  [Parameter(Mandatory=$true)][string]$DumpFile,
  [string]$DataArchive = "",
  [string]$MediaArchive = ""
)

$ComposeArgs = @('-f', 'docker-compose.yml')
if (Test-Path -LiteralPath 'docker-compose.drives.yml') {
  $ComposeArgs += @('-f', 'docker-compose.drives.yml')
}
$ComposePrefix = 'docker compose -f "docker-compose.yml"'
if (Test-Path -LiteralPath 'docker-compose.drives.yml') {
  $ComposePrefix += ' -f "docker-compose.drives.yml"'
}

$ErrorActionPreference = "Stop"
if (-not (Test-Path -LiteralPath $DumpFile)) { throw "Database dump not found: $DumpFile" }
if ($DataArchive -and -not (Test-Path -LiteralPath $DataArchive)) { throw "Data archive not found: $DataArchive" }
if ($MediaArchive -and -not (Test-Path -LiteralPath $MediaArchive)) { throw "Media archive not found: $MediaArchive" }

Write-Host "[Yimzo Restore] This replaces the PostgreSQL database contents and overlays the selected /data and /media archives."
Write-Host "[Yimzo Restore] Existing files not present in the archives are NOT deleted."
$confirmation = Read-Host "Type RESTORE to continue"
if ($confirmation -cne "RESTORE") {
  Write-Host "[Yimzo Restore] Cancelled. No changes were made." -ForegroundColor Yellow
  exit 1
}

$RunningServices = @(docker compose @ComposeArgs ps --status running --services)
if ($LASTEXITCODE -ne 0) { throw "Unable to inspect running Compose services" }
$ServicesToPause = @("api", "worker", "audio-engine")
$WasRunning = @{}
foreach ($service in $ServicesToPause) { $WasRunning[$service] = $RunningServices -contains $service }

try {
  Write-Host "[Yimzo Restore] Pausing API, worker and audio engine..."
  docker compose @ComposeArgs stop --timeout 1800 api worker audio-engine
  if ($LASTEXITCODE -ne 0) { throw "Unable to pause media-writing services" }

  Write-Host "[Yimzo Restore] Restoring PostgreSQL from $DumpFile..."
  $DbCommand = 'type "' + $DumpFile + '" | ' + $ComposePrefix + ' exec -T postgres sh -c "pg_restore -U $POSTGRES_USER -d $POSTGRES_DB --clean --if-exists --no-owner --no-privileges --exit-on-error --single-transaction"'
  cmd /c $DbCommand
  if ($LASTEXITCODE -ne 0) { throw "PostgreSQL restore failed with exit code $LASTEXITCODE" }

  if ($DataArchive) {
    Write-Host "[Yimzo Restore] Overlaying persistent /data from $DataArchive..."
    $DataCommand = 'type "' + $DataArchive + '" | ' + $ComposePrefix + ' run --rm -T --no-deps --entrypoint tar api -xzf - -C /data'
    cmd /c $DataCommand
    if ($LASTEXITCODE -ne 0) { throw "Yimzo Data restore failed" }
  }

  if ($MediaArchive) {
    Write-Host "[Yimzo Restore] Overlaying media library /media from $MediaArchive..."
    $MediaCommand = 'type "' + $MediaArchive + '" | ' + $ComposePrefix + ' run --rm -T --no-deps --entrypoint tar api -xzf - -C /media'
    cmd /c $MediaCommand
    if ($LASTEXITCODE -ne 0) { throw "Yimzo Media restore failed" }
  }

  Write-Host "[Yimzo Restore] Restore completed." -ForegroundColor Green
}
finally {
  foreach ($service in @("api", "worker", "audio-engine")) {
    if ($WasRunning[$service]) {
      docker compose @ComposeArgs start $service
      if ($LASTEXITCODE -ne 0) { Write-Warning "Could not restart $service after restore." }
    }
  }
}
