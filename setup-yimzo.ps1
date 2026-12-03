[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$templatePath = Join-Path $root '.env.example'
$envPath = Join-Path $root '.env'

if (-not (Test-Path -LiteralPath $templatePath)) { throw '.env.example was not found.' }

Write-Host ''
Write-Host 'YIMZO CONFIGURATION & REPAIR SETUP' -ForegroundColor Cyan
Write-Host 'Existing settings and secrets will be preserved unless a required value is missing or invalid.'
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
    $candidate = $InputUrl.Trim()
    if (-not $candidate) { throw "$Label public URL cannot be empty." }
    if (-not ($candidate -match '^[a-zA-Z][a-zA-Z0-9+.-]*://')) { $candidate = "https://$candidate" }
    try { $uri = [System.Uri]$candidate } catch { throw "$Label URL is invalid: $InputUrl" }
    if ($uri.Scheme -notin @('http','https')) { throw "$Label URL must use HTTP or HTTPS." }
    if (-not $uri.Host -or $uri.UserInfo -or ($uri.AbsolutePath -ne '/' -and $uri.AbsolutePath) -or $uri.Query -or $uri.Fragment) {
        throw "$Label URL must be a hostname/origin only, without credentials, paths, query strings or fragments."
    }
    $port = if (-not $uri.IsDefaultPort) { ":$($uri.Port)" } else { '' }
    return "https://$($uri.Host.ToLowerInvariant())$port"
}

function Read-EnvMap {
    param([string]$Content)
    $values = @{}
    foreach ($line in ($Content -split "`r?`n")) {
        if ($line -match '^\s*([A-Z][A-Z0-9_]*)\s*=(.*)$') { $values[$Matches[1]] = $Matches[2].Trim().Trim('"').Trim("'") }
    }
    return $values
}

function Set-EnvValue {
    param([string]$Content, [string]$Key, [string]$Value)
    $pattern = "(?m)^$([regex]::Escape($Key))=.*$"
    if ([regex]::IsMatch($Content, $pattern)) {
        return [regex]::Replace($Content, $pattern, [System.Text.RegularExpressions.MatchEvaluator]{ param($m) "$Key=$Value" })
    }
    return $Content.TrimEnd() + "`n$Key=$Value`n"
}

$template = [System.IO.File]::ReadAllText($templatePath)
$existing = if (Test-Path -LiteralPath $envPath) { [System.IO.File]::ReadAllText($envPath) } else { '' }
$existingMap = Read-EnvMap -Content $existing
$templateMap = Read-EnvMap -Content $template

# Start from the existing file to retain every custom setting and comment.
$content = $existing
if (-not $content) { $content = $template }
foreach ($key in $templateMap.Keys) {
    if (-not $existingMap.ContainsKey($key)) { $content = Set-EnvValue -Content $content -Key $key -Value $templateMap[$key] }
}

$defaults = @{
    YIMLY_URL = if ($existingMap['YIMLY_URL']) { $existingMap['YIMLY_URL'] } else { 'yimly.robinhort.link' }
    YIMSTA_URL = if ($existingMap['YIMSTA_URL']) { $existingMap['YIMSTA_URL'] } else { 'yimsta.robinhort.link' }
    YIMZO_URL = if ($existingMap['YIMZO_URL']) { $existingMap['YIMZO_URL'] } else { 'yimzo.robinhort.link' }
}
if ([Environment]::UserInteractive) {
    $yimlyRaw = Read-Host "Yimly Jukebox public URL [$($defaults.YIMLY_URL)]"; if (-not $yimlyRaw.Trim()) { $yimlyRaw = $defaults.YIMLY_URL }
    $yimstaRaw = Read-Host "Yimsta Karaoke public URL [$($defaults.YIMSTA_URL)]"; if (-not $yimstaRaw.Trim()) { $yimstaRaw = $defaults.YIMSTA_URL }
    $yimzoRaw = Read-Host "Yimzo Management public URL [$($defaults.YIMZO_URL)]"; if (-not $yimzoRaw.Trim()) { $yimzoRaw = $defaults.YIMZO_URL }
} else {
    $yimlyRaw = $defaults.YIMLY_URL; $yimstaRaw = $defaults.YIMSTA_URL; $yimzoRaw = $defaults.YIMZO_URL
}

$yimly = Normalize-And-Validate-PublicUrl $yimlyRaw 'Yimly'
$yimsta = Normalize-And-Validate-PublicUrl $yimstaRaw 'Yimsta'
$yimzo = Normalize-And-Validate-PublicUrl $yimzoRaw 'Yimzo'
if (@(@($yimly,$yimsta,$yimzo) | Select-Object -Unique).Count -ne 3) { throw 'Yimly, Yimsta and Yimzo must use three distinct public URLs.' }

$map = Read-EnvMap -Content $content
foreach ($key in @('JWT_SECRET','GUEST_JWT_SECRET','POSTGRES_PASSWORD')) {
    $value = $map[$key]
    if (-not $value -or $value -match '(?i)replace-|changeme|placeholder' -or $value.Length -lt 32) { $content = Set-EnvValue $content $key (New-Secret) }
}
$content = Set-EnvValue $content 'YIMLY_URL' $yimly
$content = Set-EnvValue $content 'YIMSTA_URL' $yimsta
$content = Set-EnvValue $content 'YIMZO_URL' $yimzo
$appOrigins = "$yimly,$yimsta,$yimzo,http://localhost,http://127.0.0.1,http://localhost:5173,http://127.0.0.1:5173"
$content = Set-EnvValue $content 'APP_ORIGIN' $appOrigins

# Ensure the file ends with a newline and write atomically to avoid partial .env files.
$content = $content.TrimEnd() + "`n"
$tempPath = "$envPath.tmp"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($tempPath, $content, $utf8NoBom)
Move-Item -LiteralPath $tempPath -Destination $envPath -Force

Write-Host ''
Write-Host '[OK] .env created/repaired. Existing custom settings and valid secrets were preserved.' -ForegroundColor Green
Write-Host "  Yimly:  $yimly"
Write-Host "  Yimsta: $yimsta"
Write-Host "  Yimzo:  $yimzo"
exit 0
