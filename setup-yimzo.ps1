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
    if ($candidate.Contains('?') -or $candidate.Contains('#')) {
        throw "$Label URL must be a hostname/origin only, without credentials, paths, query strings or fragments."
    }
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
    $pattern = "(?m)^$([regex]::Escape($Key))\s*=[^\r\n]*"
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

function Get-PublicUrlSetting {
    param([string]$Key, [string]$Label, [string]$Fallback)
    $raw = $existingMap[$Key]
    if ($raw) {
        try { return (Normalize-And-Validate-PublicUrl -InputUrl $raw -Label $Label) } catch { }
    }
    if ([Environment]::UserInteractive) {
        $answer = Read-Host "Enter $Label public URL [$Fallback]"
        if ([string]::IsNullOrWhiteSpace($answer)) { $answer = $Fallback }
        return (Normalize-And-Validate-PublicUrl -InputUrl $answer -Label $Label)
    }
    return (Normalize-And-Validate-PublicUrl -InputUrl $Fallback -Label $Label)
}

# Configure the two active app URLs. YIMLY_URL is retained as a legacy origin
# for existing bookmarks and CORS compatibility; it no longer selects a UI.
$yimlyRaw = $existingMap['YIMLY_URL']
if ([string]::IsNullOrWhiteSpace($yimlyRaw)) { $yimlyRaw = 'yimly.robinhort.link' }
try {
    $yimly = Normalize-And-Validate-PublicUrl $yimlyRaw 'Legacy Yimly origin'
} catch {
    $yimly = Normalize-And-Validate-PublicUrl 'yimly.robinhort.link' 'Legacy Yimly origin'
}
$yimstaRaw = Get-PublicUrlSetting -Key 'YIMSTA_URL' -Label 'Yimsta Karaoke' -Fallback 'yimsta.robinhort.link'
$yimzoRaw = Get-PublicUrlSetting -Key 'YIMZO_URL' -Label 'Yimzo Music Platform' -Fallback 'yimzo.robinhort.link'

$yimsta = Normalize-And-Validate-PublicUrl $yimstaRaw 'Yimsta'
$yimzo = Normalize-And-Validate-PublicUrl $yimzoRaw 'Yimzo'
if ($yimsta -eq $yimzo) { throw 'Yimsta and Yimzo must use distinct public URLs.' }

$map = Read-EnvMap -Content $content
$placeholderPattern = '(?i)replace-|changeme|your[-_ ]?(secret|password)|placeholder'
foreach ($key in @('JWT_SECRET','GUEST_JWT_SECRET','POSTGRES_PASSWORD')) {
    $value = $map[$key]
    if (-not $value -or $value -match $placeholderPattern -or $value.Length -lt 32) {
        $nextSecret = New-Secret
        $content = Set-EnvValue $content $key $nextSecret
        $map[$key] = $nextSecret
    }
}
while ($map['GUEST_JWT_SECRET'] -eq $map['JWT_SECRET']) {
    $nextSecret = New-Secret
    $content = Set-EnvValue $content 'GUEST_JWT_SECRET' $nextSecret
    $map['GUEST_JWT_SECRET'] = $nextSecret
}
$content = Set-EnvValue $content 'YIMLY_URL' $yimly
$content = Set-EnvValue $content 'YIMSTA_URL' $yimsta
$content = Set-EnvValue $content 'YIMZO_URL' $yimzo
# APP_ORIGIN remains an optional list of additional allowed origins. The API
# includes the two active app origins and the legacy YIMLY_URL origin from this .env file.

# Ensure the file ends with a newline and write atomically to avoid partial .env files.
$content = $content.TrimEnd() + "`n"
$tempPath = "$envPath.tmp"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($tempPath, $content, $utf8NoBom)
Move-Item -LiteralPath $tempPath -Destination $envPath -Force

Write-Host ''
Write-Host '[OK] .env created/repaired. Existing custom settings and valid secrets were preserved.' -ForegroundColor Green
Write-Host "  Yimzo:  $yimzo"
Write-Host "  Yimsta: $yimsta"
Write-Host "  Legacy Yimly origin (compatibility only): $yimly"
exit 0
