[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$templatePath = Join-Path $root '.env.example'
$envPath = Join-Path $root '.env'

if (-not (Test-Path -LiteralPath $templatePath)) {
    throw '.env.example was not found. Cannot configure the Yimzo environment.'
}

Write-Host ''
Write-Host 'YIMZO CONFIGURATION & REPAIR SETUP' -ForegroundColor Cyan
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

    $normalisedHost = $uri.Host.ToLowerInvariant()
    $portPart = ''
    if (-not $uri.IsDefaultPort) {
        $portPart = ":$($uri.Port)"
    }
    return "https://$normalisedHost$portPart"
}

# Load existing .env values if present to prefill or preserve during repair
$existingEnv = @{}
if (Test-Path -LiteralPath $envPath) {
    foreach ($line in Get-Content -LiteralPath $envPath) {
        if ($line -match '^\s*([A-Z0-9_]+)=(.*)$') {
            $existingEnv[$Matches[1]] = $Matches[2].Trim()
        }
    }
}

$defaultYimly = if ($existingEnv['YIMLY_URL']) { $existingEnv['YIMLY_URL'] } else { 'yimly.robinhort.link' }
$defaultYimsta = if ($existingEnv['YIMSTA_URL']) { $existingEnv['YIMSTA_URL'] } else { 'yimsta.robinhort.link' }
$defaultYimzo = if ($existingEnv['YIMZO_URL']) { $existingEnv['YIMZO_URL'] } else { 'yimzo.robinhort.link' }

# If running interactively, prompt for the three public URLs; in non-interactive/automated runs, fallback to existing or defaults
$yimlyRaw = $null
$yimstaRaw = $null
$yimzoRaw = $null

if ([Environment]::UserInteractive) {
    $yimlyRaw = Read-Host "Enter public URL for Yimly (Jukebox) [$defaultYimly]"
    if (-not $yimlyRaw.Trim()) { $yimlyRaw = $defaultYimly }

    $yimstaRaw = Read-Host "Enter public URL for Yimsta (Karaoke) [$defaultYimsta]"
    if (-not $yimstaRaw.Trim()) { $yimstaRaw = $defaultYimsta }

    $yimzoRaw = Read-Host "Enter public URL for Yimzo (Management) [$defaultYimzo]"
    if (-not $yimzoRaw.Trim()) { $yimzoRaw = $defaultYimzo }
} else {
    $yimlyRaw = $defaultYimly
    $yimstaRaw = $defaultYimsta
    $yimzoRaw = $defaultYimzo
}

$yimlyUrl = Normalize-And-Validate-PublicUrl -InputUrl $yimlyRaw -Label 'Yimly'
$yimstaUrl = Normalize-And-Validate-PublicUrl -InputUrl $yimstaRaw -Label 'Yimsta'
$yimzoUrl = Normalize-And-Validate-PublicUrl -InputUrl $yimzoRaw -Label 'Yimzo'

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

# Store individual URL markers as well as combined APP_ORIGIN for complete configuration tracking
if ($content -notmatch '(?m)^YIMLY_URL=') {
    $content += "`nYIMLY_URL=$yimlyUrl"
} else {
    $content = [regex]::Replace($content, '(?m)^YIMLY_URL=.*$', "YIMLY_URL=$yimlyUrl")
}

if ($content -notmatch '(?m)^YIMSTA_URL=') {
    $content += "`nYIMSTA_URL=$yimstaUrl"
} else {
    $content = [regex]::Replace($content, '(?m)^YIMSTA_URL=.*$', "YIMSTA_URL=$yimstaUrl")
}

if ($content -notmatch '(?m)^YIMZO_URL=') {
    $content += "`nYIMZO_URL=$yimzoUrl"
} else {
    $content = [regex]::Replace($content, '(?m)^YIMZO_URL=.*$', "YIMZO_URL=$yimzoUrl")
}

$appOriginValue = "$yimlyUrl,$yimstaUrl,$yimzoUrl,http://localhost,http://127.0.0.1,http://localhost:5173,http://127.0.0.1:5173"
$content = [regex]::Replace($content, '(?m)^APP_ORIGIN=.*$', "APP_ORIGIN=$appOriginValue")

if ($content -match '(?m)^([A-Z0-9_]*(?:SECRET|PASSWORD))=replace-') {
    throw 'A placeholder secret remains in the generated environment. No .env was written.'
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($envPath, $content, $utf8NoBom)

Write-Host ''
Write-Host '[OK] Generated/repaired .env with validated HTTPS public app URLs and preserved secrets.' -ForegroundColor Green
Write-Host "  Yimly:  $yimlyUrl"
Write-Host "  Yimsta: $yimstaUrl"
Write-Host "  Yimzo:  $yimzoUrl"
Write-Host ''
exit 0
