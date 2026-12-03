[CmdletBinding()]
param(
    [string]$Branch = 'main',
    [string]$ComposeProject = 'yimzo-v1'
)

$ErrorActionPreference = 'Stop'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $scriptDir

function Write-Step {
    param([string]$Message)
    Write-Host "`n[INFO] $Message" -ForegroundColor Cyan
}

function Stop-WithMessage {
    param([string]$Message)
    Write-Host "`n[ERROR] $Message" -ForegroundColor Red
    throw $Message
}

Write-Host '========================================' -ForegroundColor Cyan
Write-Host '      YIMZO DEPLOYMENT CONTROLLER' -ForegroundColor Cyan
Write-Host '========================================'

# 1. Prerequisites check
Write-Step 'Checking Git, Docker and Compose...'
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Stop-WithMessage 'Git for Windows is required. Install Git and make sure git.exe is on PATH.'
}
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Stop-WithMessage 'Docker Desktop is required. Install/start Docker Desktop and retry.'
}
& docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage 'Docker Desktop is not running or the Docker engine is unavailable.'
}
& docker compose version *> $null
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage 'Docker Compose v2 is unavailable. Update Docker Desktop.'
}

# 2. Check local working tree modifications before pull
Write-Step 'Inspecting Git working tree...'
$currentBranch = (& git branch --show-current).Trim()
if ($LASTEXITCODE -eq 0 -and $currentBranch) {
    if ($currentBranch -ne $Branch) {
        Write-Host "[WARN] Current branch is '$currentBranch', expected '$Branch'. Proceeding without forced switch." -ForegroundColor Yellow
    }
    $gitChanges = & git status --porcelain
    if ($LASTEXITCODE -eq 0 -and $gitChanges) {
        Stop-WithMessage 'The local Yimzo working tree has uncommitted modifications. Commit, stash, or back them up before deploying/updating.'
    }
}

# 3. Pull latest main and execute updated controller script if modified
Write-Step "Pulling latest code from origin/$Branch..."
& git pull --ff-only origin $Branch
if ($LASTEXITCODE -ne 0) {
    Write-Host "[WARN] git pull failed or repository is detached. Continuing with local checkout..." -ForegroundColor Yellow
} else {
    # If deploy-yimzo.ps1 was updated by git pull, re-invoke the updated script from disk to ensure latest logic runs
    $selfPath = $MyInvocation.MyCommand.Path
    $gitDiffSelf = & git diff --name-only HEAD@{1} HEAD -- $selfPath
    if ($LASTEXITCODE -eq 0 -and $gitDiffSelf -and (Test-Path -LiteralPath $selfPath)) {
        Write-Host '[INFO] deploy-yimzo.ps1 was updated by git pull. Restarting updated deployment controller...' -ForegroundColor Cyan
        & powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $selfPath -Branch $Branch -ComposeProject $ComposeProject
        exit $LASTEXITCODE
    }
}

# 4. Environment (.env) existence and comprehensive validation
$envPath = Join-Path $scriptDir '.env'
$setupScript = Join-Path $scriptDir 'setup-yimzo.ps1'

function Test-EnvComplete {
    if (-not (Test-Path -LiteralPath $envPath)) {
        return $false
    }
    $envContent = Get-Content -LiteralPath $envPath -Raw
    $requiredVars = @(
        'POSTGRES_USER',
        'POSTGRES_PASSWORD',
        'POSTGRES_DB',
        'JWT_SECRET',
        'GUEST_JWT_SECRET',
        'APP_ORIGIN'
    )
    foreach ($var in $requiredVars) {
        if ($envContent -notmatch "(?m)^$var\s*=\s*\S+") {
            Write-Host "[INFO] .env is missing or missing value for required variable: $var" -ForegroundColor Yellow
            return $false
        }
    }
    # Check that APP_ORIGIN contains at least three URLs or valid origins
    if ($envContent -match '(?m)^APP_ORIGIN\s*=\s*(.+)$') {
        $originVal = $Matches[1].Trim()
        $origins = $originVal.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ }
        if ($origins.Count -lt 1) {
            Write-Host '[INFO] .env APP_ORIGIN is empty.' -ForegroundColor Yellow
            return $false
        }
    } else {
        return $false
    }
    return $true
}

Write-Step 'Validating .env configuration...'
if (-not (Test-EnvComplete)) {
    if (-not (Test-Path -LiteralPath $setupScript)) {
        Stop-WithMessage "setup-yimzo.ps1 is missing. Cannot repair incomplete .env configuration."
    }
    Write-Host '[INFO] .env is missing or incomplete. Running setup-yimzo.ps1 to configure public URLs and secrets...' -ForegroundColor Cyan
    & powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $setupScript
    if ($LASTEXITCODE -ne 0 -or -not (Test-EnvComplete)) {
        Stop-WithMessage 'Environment setup or repair failed. Cannot proceed with deployment.'
    }
} else {
    Write-Host '[OK] Valid .env configuration found. Preserving existing secrets and app URLs.' -ForegroundColor Green
}

# 5. Check Compose overlays and validate configuration
Write-Step 'Validating Docker Compose configuration...'
$composeFile = Join-Path $scriptDir 'docker-compose.yml'
if (-not (Test-Path -LiteralPath $composeFile)) {
    Stop-WithMessage "docker-compose.yml was not found at $composeFile"
}

$composeOverlay = @()
if (Test-Path -LiteralPath (Join-Path $scriptDir 'docker-compose.drives.yml')) {
    $composeOverlay += '-f', 'docker-compose.drives.yml'
    Write-Host '[INFO] Additional media drives overlay found.' -ForegroundColor Cyan
}
& docker network inspect cloudflared_bridge *> $null
if ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath (Join-Path $scriptDir 'docker-compose.cloudflare.yml'))) {
    $composeOverlay += '-f', 'docker-compose.cloudflare.yml'
    Write-Host '[INFO] Cloudflare tunnel network found. Attaching Caddy overlay.' -ForegroundColor Cyan
}

$composeArgs = @('-p', $ComposeProject, '-f', 'docker-compose.yml') + $composeOverlay

& docker compose @composeArgs config --quiet
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage 'Docker Compose configuration validation failed. Check .env values.'
}

# 6. Build images and start services
Write-Step 'Building Docker images (pulling base layers)...'
& docker compose @composeArgs build --pull
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage 'Docker image build failed. Existing containers were not replaced.'
}

Write-Step 'Starting Yimzo services...'
& docker compose @composeArgs up -d
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage 'Docker Compose up failed. Review recent container logs below.'
}

# 7. Health check loop (up to 240 seconds)
Write-Step 'Waiting for all services to become healthy (up to 240 seconds)...'
$elapsed = 0
$services = @('postgres', 'redis', 'audio-engine', 'api', 'worker', 'web', 'caddy')

while ($elapsed -lt 240) {
    $allHealthy = $true
    foreach ($svc in $services) {
        $containerName = "$ComposeProject-$svc-1"
        $statusJson = & docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' $containerName 2>$null
        if ($LASTEXITCODE -ne 0 -or $statusJson -ne 'healthy') {
            $allHealthy = $false
            break
        }
    }

    if ($allHealthy) {
        Write-Host "`n[OK] All Yimzo services are healthy!" -ForegroundColor Green
        & docker compose @composeArgs ps
        Write-Host "`n========================================" -ForegroundColor Green
        Write-Host "     YIMZO DEPLOYMENT COMPLETE" -ForegroundColor Green
        Write-Host "========================================" -ForegroundColor Green
        exit 0
    }

    Start-Sleep -Seconds 5
    $elapsed += 5
    Write-Host -NoNewline '.'
}

Write-Host "`n[ERROR] Not all Yimzo services became healthy within 240 seconds." -ForegroundColor Red
& docker compose @composeArgs ps
& docker compose @composeArgs logs --tail=100
Stop-WithMessage 'Health check timeout exceeded.'
