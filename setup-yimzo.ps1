$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$templatePath = Join-Path $root '.env.example'
$envPath = Join-Path $root '.env'

if (Test-Path -LiteralPath $envPath) {
    Write-Host '[INFO] .env already exists. It will not be changed.' -ForegroundColor Cyan
    exit 0
}
if (-not (Test-Path -LiteralPath $templatePath)) {
    throw '.env.example was not found. Cannot create the production environment.'
}

Write-Host ''
Write-Host 'YIMZO FIRST-TIME ENVIRONMENT SETUP' -ForegroundColor Cyan
Write-Host 'This creates private database and authentication secrets only.'
Write-Host 'The first-run Yimzo setup page will ask for separate public URLs for Yimly, Yimsta and Yimzo.'
Write-Host 'Each app URL is normalised and saved as HTTPS by Yimzo Core.'
Write-Host ''

function New-Secret {
    param([int]$Bytes = 32)
    $buffer = New-Object byte[] $Bytes
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($buffer) } finally { $rng.Dispose() }
    return ([System.BitConverter]::ToString($buffer) -replace '-', '').ToLowerInvariant()
}

$content = [System.IO.File]::ReadAllText($templatePath)
$requiredKeys = @('APP_ORIGIN', 'JWT_SECRET', 'GUEST_JWT_SECRET', 'POSTGRES_PASSWORD')
foreach ($key in $requiredKeys) {
    if ($content -notmatch "(?m)^$key=") {
        throw "The .env.example template is missing required key: $key"
    }
}

$content = [regex]::Replace($content, '(?m)^JWT_SECRET=.*$', "JWT_SECRET=$(New-Secret)")
$content = [regex]::Replace($content, '(?m)^GUEST_JWT_SECRET=.*$', "GUEST_JWT_SECRET=$(New-Secret)")
$content = [regex]::Replace($content, '(?m)^POSTGRES_PASSWORD=.*$', "POSTGRES_PASSWORD=$(New-Secret)")

if ($content -match '(?m)^([A-Z0-9_]*(?:SECRET|PASSWORD))=replace-') {
    throw 'A placeholder secret remains in the generated environment. No .env was written.'
}

# CreateNew prevents overwriting an existing .env, including during a concurrent first run.
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$stream = [System.IO.File]::Open($envPath, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
try {
    $writer = New-Object System.IO.StreamWriter($stream, $utf8NoBom)
    try { $writer.Write($content) } finally { $writer.Dispose() }
} catch {
    if (Test-Path -LiteralPath $envPath) { Remove-Item -LiteralPath $envPath -Force }
    throw
}

Write-Host ''
Write-Host '[OK] Created .env with unique JWT, guest JWT and PostgreSQL secrets.' -ForegroundColor Green
Write-Host '[INFO] App URLs are collected by the first-run setup page and stored by Yimzo Core.' -ForegroundColor Cyan
Write-Host '[INFO] .env is gitignored. Keep it private; it will not be overwritten by updates.' -ForegroundColor Cyan
