[CmdletBinding()]
param(
    [string]$InstallRoot = 'G:\Yimzo',
    [string]$Branch = 'develop/phase-2-backend-integration'
)

$ErrorActionPreference = 'Stop'
$RepositoryUrl = 'https://github.com/azn106/Yimzo.git'
$RequiredNetwork = 'cloudflared_bridge'

function Stop-WithMessage {
    param([string]$Message)
    Write-Host "[ERROR] $Message" -ForegroundColor Red
    throw $Message
}

if (-not (Test-Path -LiteralPath 'G:\')) {
    Stop-WithMessage 'Drive G: is not available. Connect the drive and run the installer again.'
}

$InstallRoot = [System.IO.Path]::GetFullPath($InstallRoot)
if (-not $InstallRoot.StartsWith('G:\', [System.StringComparison]::OrdinalIgnoreCase)) {
    Stop-WithMessage "InstallRoot must be on G:. Received: $InstallRoot"
}

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Stop-WithMessage 'Git for Windows is required. Install Git and make sure git.exe is on PATH.'
}

Write-Host ''
Write-Host 'YIMZO BETA INSTALLER' -ForegroundColor Cyan
Write-Host "Install location: $InstallRoot"
Write-Host "Development branch: $Branch"
Write-Host 'This installer does not delete existing folders, Docker volumes or media.'
Write-Host ''

if (Test-Path -LiteralPath $InstallRoot) {
    if (Test-Path -LiteralPath (Join-Path $InstallRoot '.git')) {
        Write-Host '[INFO] Existing Yimzo checkout found. It will not be overwritten.' -ForegroundColor Cyan
        $CurrentBranch = (& git -C $InstallRoot branch --show-current).Trim()
        if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Unable to read the current Git branch.' }
        if ($CurrentBranch -ne $Branch) {
            Stop-WithMessage "The existing checkout is on '$CurrentBranch', not '$Branch'. No branch switch or reset was performed."
        }
        $GitChanges = & git -C $InstallRoot status --porcelain
        if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Unable to inspect the existing Git working tree.' }
        if ($GitChanges) {
            Stop-WithMessage 'The existing checkout has uncommitted source changes. Commit or back them up before deployment.'
        }
    }
    else {
        $ExistingItems = @(Get-ChildItem -LiteralPath $InstallRoot -Force)
        if ($ExistingItems.Count -gt 0) {
            Stop-WithMessage "The target folder already exists and is not an Yimzo Git checkout: $InstallRoot. Nothing was changed."
        }
        Write-Host '[INFO] Using the existing empty install folder.' -ForegroundColor Cyan
        & git clone --branch $Branch --single-branch $RepositoryUrl $InstallRoot
        if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Git clone failed. Check GitHub access to the private repository.' }
    }
}
else {
    New-Item -ItemType Directory -Path (Split-Path -Parent $InstallRoot) -Force | Out-Null
    Write-Host '[INFO] Cloning the Yimzo repository...' -ForegroundColor Cyan
    & git clone --branch $Branch --single-branch $RepositoryUrl $InstallRoot
    if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Git clone failed. Check GitHub access to the private repository.' }
}

$RequiredFiles = @('docker-compose.yml', 'docker-compose.cloudflare.yml', 'deploy-yimzo.bat', 'setup-yimzo.ps1', '.env.example')
foreach ($File in $RequiredFiles) {
    if (-not (Test-Path -LiteralPath (Join-Path $InstallRoot $File))) {
        Stop-WithMessage "Required repository file is missing: $File"
    }
}

Write-Host '[INFO] Checking Docker Desktop and Compose...' -ForegroundColor Cyan
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Stop-WithMessage 'Docker Desktop is required. Install/start Docker Desktop and retry.'
}
& docker info *> $null
if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Docker Desktop is not running or the Docker engine is unavailable.' }
& docker compose version *> $null
if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Docker Compose v2 is unavailable. Update Docker Desktop.' }

Write-Host '[INFO] Checking the shared Cloudflare Docker network...' -ForegroundColor Cyan
& docker network inspect $RequiredNetwork *> $null
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage "Docker network '$RequiredNetwork' was not found. Create/attach the existing Cloudflare Tunnel network first; the installer will not create a replacement network."
}

# Keep the fresh Yimzo state separate from other projects. Existing folders are preserved.
New-Item -ItemType Directory -Path (Join-Path $InstallRoot 'Yimzo Data') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $InstallRoot 'Yimzo Media') -Force | Out-Null

Write-Host ''
Write-Host '[INFO] Starting the Yimzo deployment...' -ForegroundColor Cyan
Push-Location $InstallRoot
try {
    & (Join-Path $InstallRoot 'deploy-yimzo.bat')
    if ($LASTEXITCODE -ne 0) {
        Stop-WithMessage 'Yimzo deployment failed. Review the deployment output; persistent Docker volumes were not pruned.'
    }
}
finally {
    Pop-Location
}

Write-Host ''
Write-Host 'YIMZO DEPLOYMENT FINISHED' -ForegroundColor Green
Write-Host "Repository: $InstallRoot"
Write-Host "Yimzo data: $(Join-Path $InstallRoot 'Yimzo Data')"
Write-Host "Yimzo media: $(Join-Path $InstallRoot 'Yimzo Media')"
Write-Host ''
Write-Host 'Cloudflare Tunnel: all three hostnames use the same target:' -ForegroundColor Cyan
Write-Host '  yimly.robinhort.link  -> http://yimzo-caddy:80'
Write-Host '  yimsta.robinhort.link -> http://yimzo-caddy:80'
Write-Host '  yimzo.robinhort.link  -> http://yimzo-caddy:80'
Write-Host ''
Write-Host 'Complete first-run setup at https://yimzo.robinhort.link and enter all three public app URLs.'
