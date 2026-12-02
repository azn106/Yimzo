$ComposeArgs = @('-f', 'docker-compose.yml')
if (Test-Path -LiteralPath 'docker-compose.drives.yml') {
  $ComposeArgs += @('-f', 'docker-compose.drives.yml')
}
$ComposePrefix = 'docker compose -f "docker-compose.yml"'
if (Test-Path -LiteralPath 'docker-compose.drives.yml') {
  $ComposePrefix += ' -f "docker-compose.drives.yml"'
}

param(
  [string]$BackupDir = ".\backups"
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
$Timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

$RunningServices = @(docker compose @ComposeArgs ps --status running --services)
if ($LASTEXITCODE -ne 0) { throw "Unable to inspect running Compose services" }
$ServicesToPause = @("api", "worker", "audio-engine")
$WasRunning = @{}
foreach ($service in $ServicesToPause) { $WasRunning[$service] = $RunningServices -contains $service }

try {
  Write-Host "[Yimzo Backup] Pausing API, worker and audio engine for a consistent database/media snapshot..."
  docker compose @ComposeArgs stop --timeout 1800 api worker audio-engine
  if ($LASTEXITCODE -ne 0) { throw "Unable to pause media-writing services" }

  $DumpPath = Join-Path $BackupDir "yimzo_db_$Timestamp.dump"
  $DataPath = Join-Path $BackupDir "yimzo_data_$Timestamp.tar.gz"
  $MediaPath = Join-Path $BackupDir "yimzo_media_$Timestamp.tar.gz"

  Write-Host "[Yimzo Backup] Dumping PostgreSQL database..."
  $DumpCommand = $ComposePrefix + ' exec -T postgres sh -c "pg_dump -U $POSTGRES_USER -d $POSTGRES_DB -Fc" > "' + $DumpPath + '"'
  cmd /c $DumpCommand
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $DumpPath) -or (Get-Item $DumpPath).Length -eq 0) {
    throw "PostgreSQL backup failed"
  }

  Write-Host "[Yimzo Backup] Archiving persistent /data..."
  $DataCommand = $ComposePrefix + ' run --rm -T --no-deps --entrypoint tar api -czf - -C /data . > "' + $DataPath + '"'
  cmd /c $DataCommand
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $DataPath) -or (Get-Item $DataPath).Length -eq 0) {
    throw "Yimzo Data backup failed"
  }

  Write-Host "[Yimzo Backup] Archiving media library /media..."
  $MediaCommand = $ComposePrefix + ' run --rm -T --no-deps --entrypoint tar api -czf - -C /media . > "' + $MediaPath + '"'
  cmd /c $MediaCommand
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $MediaPath) -or (Get-Item $MediaPath).Length -eq 0) {
    throw "Yimzo Media backup failed"
  }

  Write-Host "[Yimzo Backup] Database, data and media archives completed in $BackupDir" -ForegroundColor Green
}
finally {
  foreach ($service in @("api", "worker", "audio-engine")) {
    if ($WasRunning[$service]) {
      docker compose @ComposeArgs start $service
      if ($LASTEXITCODE -ne 0) { Write-Warning "Could not restart $service after backup." }
    }
  }
}
