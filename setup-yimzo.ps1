[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$templatePath = Join-Path $root '.env.example'
$envPath = Join-Path $root '.env'

if (-not (Test-Path -LiteralPath $templatePath)) {
    throw '.env.example was not found. Cannot create the production environment.'
}

Write-Host ''
Write-Host 'YIMZO FIRST-TIME ENVIRONMENT SETUP' -ForegroundColor Cyan
Write-Host 'This configures secure database secrets, JWT keys, and public app URLs.'
Write-Host ''

function New-Secret {
    param([int]$Bytes = 32)
    $buffer = New-Object byte[] $Bytes
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($buffer) } finally { $rng.Dispose() }
    return ([System.BitConverter]::ToString($buffer) -replace '-', '').ToLowerInvariant()
}

function Normalize-And-Validate-PublicUrl {
    param([string]$InputUrl, [string]$Label)
    $trimmed = $InputUrl.Trim()
    if (-not $trimmed) {
        throw "$Label public URL cannot be empty."
    }

    $candidate = $trimmed
    if (-not ($candidate -match '^[a-zA-Z][a-zA-Z0-9+.-]*://')) {
        $candidate = "https://$candidate"
    }

    try {
        $uri = [System.Uri]$candidate
    } catch {
        throw "$Label URL '$InputUrl' is invalid: $_"
    }

    if ($uri.Scheme -ne 'http' -and $uri.Scheme -ne 'https') {
        throw "$Label URL scheme must be http or https. Received: $($uri.Scheme)"
    }
    if (-not $uri.Host) {
        throw "$Label URL is missing a valid hostname."
    }
    if ($uri.UserInfo) {
        throw "$Label URL must not contain credentials (username/password)."
    }
    if ($uri.AbsolutePath -and $uri.AbsolutePath -ne '/') {
        throw "$Label URL must not contain path segments, query strings, or fragments. Received path: $($uri.AbsolutePath)"
    }
    if ($uri.Query -or $uri.Fragment) {
        throw "$Label URL must not contain query strings or fragments."
    }

    # Normalise to HTTPS
    $normalisedHost = $uri.Host.ToLowerInvariant()
    $portPart = ''
    if (-not $uri.IsDefaultPort) {
        $portPart = ":$($uri.Port)"
    }
    return "https://$normalisedHost$portPart"
}

$yimlyRaw = Read-Host 'Enter public URL for Yimly (Jukebox) [e.g. yimly.robinhort.link]'
$yimlyUrl = Normalize-And-Validate-PublicUrl -InputUrl $yimlyRaw -Label 'Yimly'

$yimstaRaw = Read-Host 'Enter public URL for Yimsta (Karaoke) [e.g. yimsta.robinhort.link]'
$yimstaUrl = Normalize-And-Validate-PublicUrl -InputUrl $yimstaRaw -Label 'Yimsta'

$yimzoRaw = Read-Host 'Enter public URL for Yimzo (Management) [e.g. yimzo.robinhort.link]'
$yimzoUrl = Normalize-And-Validate-PublicUrl -InputUrl $yimzoRaw -Label 'Yimzo'

# Preserve existing secrets if .env already exists
$existingEnv = @{}
if (Test-Path -LiteralPath $envPath) {
    Write-Host '[INFO] Existing .env found. Preserving secrets while updating app URLs and origins.' -ForegroundColor Cyan
    foreach ($line in Get-Content -LiteralPath $envPath) {
        if ($line -match '^\s*([A-Z0-9_]+)=(.*)$') {
            $existingEnv[$Matches[1]] = $Matches[2]
        }
    }
}

$content = [System.IO.File]::ReadAllText($templatePath)
$requiredKeys = @('APP_ORIGIN', 'JWT_SECRET', 'GUEST_JWT_SECRET', 'POSTGRES_PASSWORD')
foreach ($key in $requiredKeys) {
    if ($content -notmatch "(?m)^$key=") {
        throw "The .env.example template is missing required key: $key"
    }
}

$jwtSecret = if ($existingEnv['JWT_SECRET'] -and $existingEnv['JWT_SECRET'] -notmatch 'replace-') { $existingEnv['JWT_SECRET'] } else { New-Secret }
$guestJwtSecret = if ($existingEnv['GUEST_JWT_SECRET'] -and $existingEnv['GUEST_JWT_SECRET'] -notmatch 'replace-') { $existingEnv['GUEST_JWT_SECRET'] } else { New-Secret }
$postgresPassword = if ($existingEnv['POSTGRES_PASSWORD'] -and $existingEnv['POSTGRES_PASSWORD'] -notmatch 'replace-') { $existingEnv['POSTGRES_PASSWORD'] } else { New-Secret }

$content = [regex]::Replace($content, '(?m)^JWT_SECRET=.*$', "JWT_SECRET=$jwtSecret")
$content = [regex]::Replace($content, '(?m)^GUEST_JWT_SECRET=.*$', "GUEST_JWT_SECRET=$guestJwtSecret")
$content = [regex]::Replace($content, '(?m)^POSTGRES_PASSWORD=.*$', "POSTGRES_PASSWORD=$postgresPassword")

# Multi-origin APP_ORIGIN including all three normalised public URLs and standard local dev origins
$appOriginValue = "$yimlyUrl,$yimstaUrl,$yimzoUrl,http://localhost,http://127.0.0.1,http://localhost:5173,http://127.0.0.1:5173"
$content = [regex]::Replace($content, '(?m)^APP_ORIGIN=.*$', "APP_ORIGIN=$appOriginValue")

if ($content -match '(?m)^([A-Z0-9_]*(?:SECRET|PASSWORD))=replace-') {
    throw 'A placeholder secret remains in the generated environment. No .env was written.'
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($envPath, $content, $utf8NoBom)

Write-Host ''
Write-Host '[OK] Updated .env with validated HTTPS public app URLs and APP_ORIGIN.' -ForegroundColor Green
Write-Host "  Yimly:  $yimlyUrl"
Write-Host "  Yimsta: $yimstaUrl"
Write-Host "  Yimzo:  $yimzoUrl"
Write-Host ''
