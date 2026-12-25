[CmdletBinding()]
param(
    [string]$Branch = 'main',
    [string]$ComposeProject = 'yimzo-v1'
)

$ErrorActionPreference = 'Stop'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $scriptDir

function Write-Step {
    param([string]$Message)
    Write-Host "`n[INFO] $Message" -ForegroundColor Cyan
}

function Stop-WithMessage {
    param([string]$Message)
    throw $Message
}

function Get-EnvMap {
    param([string]$Path)
    $map = @{}
    if (-not (Test-Path -LiteralPath $Path)) { return $map }
    foreach ($line in Get-Content -LiteralPath $Path) {
        if ($line -match '^\s*([A-Z][A-Z0-9_]*)\s*=(.*)$') {
            $map[$Matches[1]] = $Matches[2].Trim().Trim('"').Trim("'")
        }
    }
    return $map
}

function Test-PublicOrigin {
    param([string]$Value)
    if ([string]::IsNullOrWhiteSpace($Value)) { return $false }
    $trimmed = $Value.Trim()
    if ($trimmed.Contains('?') -or $trimmed.Contains('#')) { return $false }
    try {
        $uri = [System.Uri]$trimmed
        return ($uri.Scheme -eq 'https' -and
            -not [string]::IsNullOrWhiteSpace($uri.Host) -and
            -not $uri.UserInfo -and
            ($uri.AbsolutePath -eq '/' -or [string]::IsNullOrEmpty($uri.AbsolutePath)) -and
            -not $uri.Query -and -not $uri.Fragment)
    } catch { return $false }
}

function Test-EnvComplete {
    param([string]$Path)
    $env = Get-EnvMap -Path $Path
    $required = @('POSTGRES_USER','POSTGRES_PASSWORD','POSTGRES_DB','JWT_SECRET','GUEST_JWT_SECRET','YIMSTA_URL','YIMZO_URL')
    foreach ($key in $required) {
        if (-not $env.ContainsKey($key) -or [string]::IsNullOrWhiteSpace($env[$key])) {
            Write-Host "[INFO] .env is missing $key." -ForegroundColor Yellow
            return $false
        }
    }

    foreach ($key in @('POSTGRES_PASSWORD','JWT_SECRET','GUEST_JWT_SECRET')) {
        if ($env[$key] -match '(?i)replace-|changeme|your[-_ ]?(secret|password)|placeholder' -or $env[$key].Length -lt 32) {
            Write-Host "[INFO] .env contains an invalid or placeholder value for $key." -ForegroundColor Yellow
            return $false
        }
    }

    if ($env['JWT_SECRET'] -eq $env['GUEST_JWT_SECRET']) {
        Write-Host '[INFO] GUEST_JWT_SECRET must be distinct from JWT_SECRET.' -ForegroundColor Yellow
        return $false
    }

    $activeUrls = @($env['YIMSTA_URL'], $env['YIMZO_URL'])
    foreach ($url in $activeUrls) {
        if (-not (Test-PublicOrigin -Value $url)) {
            Write-Host '[INFO] YIMSTA_URL and YIMZO_URL must be valid HTTPS origins.' -ForegroundColor Yellow
            return $false
        }
    }
    if (@($activeUrls | Select-Object -Unique).Count -ne 2) {
        Write-Host '[INFO] Yimsta and Yimzo must use two distinct public URLs.' -ForegroundColor Yellow
        return $false
    }
    if ($env.ContainsKey('YIMLY_URL') -and -not [string]::IsNullOrWhiteSpace($env['YIMLY_URL']) -and -not (Test-PublicOrigin -Value $env['YIMLY_URL'])) {
        Write-Host '[INFO] Legacy YIMLY_URL must be a valid HTTPS origin when configured.' -ForegroundColor Yellow
        return $false
    }

    # YIMLY_URL is optional compatibility-only origin data for older bookmarks.
    # APP_ORIGIN is optional for additional origins; @yimsta/config includes the
    # active YIMSTA_URL and YIMZO_URL plus the legacy YIMLY_URL when configured.
    return $true
}

try {
    Write-Host '========================================' -ForegroundColor Cyan
    Write-Host '      YIMZO DEPLOYMENT CONTROLLER' -ForegroundColor Cyan
    Write-Host '========================================'

    Write-Step 'Checking Git, Docker and Docker Compose...'
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Stop-WithMessage 'Git for Windows is required and must be on PATH.' }
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Stop-WithMessage 'Docker Desktop is required and must be on PATH.' }
    & docker info *> $null
    if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Docker Desktop is not running or the Docker engine is unavailable.' }
    & docker compose version *> $null
    if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Docker Compose v2 is unavailable.' }

    Write-Step 'Verifying repository branch and working tree...'
    $insideWorkTree = & git rev-parse --is-inside-work-tree 2>$null
    if ($LASTEXITCODE -ne 0 -or $insideWorkTree -ne 'true') { Stop-WithMessage 'This folder is not a valid Git working tree. Clone the Yimzo repository first.' }
    $currentBranch = (& git branch --show-current).Trim()
    if ($LASTEXITCODE -ne 0 -or $currentBranch -ne $Branch) {
        Stop-WithMessage "The current branch is '$currentBranch'; deployment requires '$Branch'. Switch branches explicitly and retry."
    }
    $gitChanges = & git status --porcelain --untracked-files=all
    if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Could not inspect the Git working tree.' }
    if ($gitChanges) { Stop-WithMessage 'Local tracked, staged or untracked changes were found. Commit, stash or back them up before updating.' }

    Write-Step "Pulling latest code from origin/$Branch..."
    $beforePull = (& git rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Could not determine the current Git commit.' }
    & git pull --ff-only origin $Branch
    if ($LASTEXITCODE -ne 0) { Stop-WithMessage "git pull failed. Deployment stopped; the local checkout was not deployed as if it were current." }
    $afterPull = (& git rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Could not determine the updated Git commit.' }
    if ($beforePull -ne $afterPull) {
        $selfChange = & git diff --name-only $beforePull $afterPull -- deploy-yimzo.ps1
        if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Could not determine whether the deployment controller changed during update.' }
        if ($selfChange) {
            Write-Host '[INFO] Deployment controller updated. Restarting the updated script from disk...' -ForegroundColor Cyan
            & powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File (Join-Path $scriptDir 'deploy-yimzo.ps1') -Branch $Branch -ComposeProject $ComposeProject
            exit $LASTEXITCODE
        }
    }

    $envPath = Join-Path $scriptDir '.env'
    $setupScript = Join-Path $scriptDir 'setup-yimzo.ps1'
    Write-Step 'Validating .env configuration...'
    if (-not (Test-EnvComplete -Path $envPath)) {
        if (-not (Test-Path -LiteralPath $setupScript)) { Stop-WithMessage 'setup-yimzo.ps1 is missing; cannot create or repair .env.' }
        Write-Host '[INFO] Configuration is missing or invalid. Starting setup...' -ForegroundColor Cyan
        & powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $setupScript
        if ($LASTEXITCODE -ne 0) { Stop-WithMessage "setup-yimzo.ps1 failed with exit code $LASTEXITCODE." }
        if (-not (Test-EnvComplete -Path $envPath)) { Stop-WithMessage 'Setup finished but .env is still incomplete or invalid.' }
    } else {
        Write-Host '[OK] All required environment values are valid. Setup skipped.' -ForegroundColor Green
    }

    Write-Step 'Validating Docker Compose configuration...'
    $composeFile = Join-Path $scriptDir 'docker-compose.yml'
    if (-not (Test-Path -LiteralPath $composeFile)) { Stop-WithMessage 'docker-compose.yml is missing.' }
    $composeOverlay = @()
    if (Test-Path -LiteralPath (Join-Path $scriptDir 'docker-compose.drives.yml')) { $composeOverlay += @('-f','docker-compose.drives.yml') }
    & docker network inspect cloudflared_bridge *> $null
    if ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath (Join-Path $scriptDir 'docker-compose.cloudflare.yml'))) {
        $composeOverlay += @('-f','docker-compose.cloudflare.yml')
    }
    $composeArgs = @('-p',$ComposeProject,'-f','docker-compose.yml') + $composeOverlay
    & docker compose @composeArgs config --quiet
    if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Docker Compose configuration validation failed.' }

    Write-Step 'Building Docker images...'
    & docker compose @composeArgs build --pull
    if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Docker image build failed. Existing containers were not replaced.' }

    Write-Step 'Starting Yimzo services...'
    & docker compose @composeArgs up -d
    if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Docker Compose deployment failed.' }

    Write-Step 'Waiting up to 240 seconds for all seven services...'
    $services = @('postgres','redis','audio-engine','api','worker','web','caddy')
    $elapsed = 0
    while ($elapsed -lt 240) {
        $allHealthy = $true
        foreach ($service in $services) {
            $containerName = "$ComposeProject-$service-1"
            $health = & docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' $containerName 2>$null
            if ($LASTEXITCODE -ne 0 -or $health.Trim() -ne 'healthy') { $allHealthy = $false; break }
        }
        if ($allHealthy) {
            Write-Host "`n[OK] All Yimzo services are healthy." -ForegroundColor Green
            & docker compose @composeArgs ps
            exit 0
        }
        Start-Sleep -Seconds 5
        $elapsed += 5
        Write-Host -NoNewline '.'
    }
    Write-Host "`n[ERROR] Service health timeout." -ForegroundColor Red
    & docker compose @composeArgs ps
    & docker compose @composeArgs logs --tail=100
    Stop-WithMessage 'Not all services became healthy within 240 seconds.'
}
catch {
    Write-Host "`n[ERROR] $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
