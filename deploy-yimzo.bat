@echo off
setlocal EnableExtensions EnableDelayedExpansion

cd /d "%~dp0"
title Yimzo - First Deployment

set "COMPOSE_PROJECT=yimzo-v1"
set "COMPOSE_FILE=docker-compose.yml"

echo ========================================
echo       YIMZO FIRST-TIME DEPLOYMENT
echo ========================================
echo.

echo [1/6] Checking Docker and Compose...
where docker >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Docker is not installed or not in PATH.
    goto FAILED
)
docker info >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Docker Desktop is not running. Start Docker Desktop and retry.
    goto FAILED
)
docker compose version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Docker Compose is unavailable. Update Docker Desktop and retry.
    goto FAILED
)
if not exist "%COMPOSE_FILE%" (
    echo [ERROR] %COMPOSE_FILE% was not found. Run this script from the cloned Yimzo folder.
    goto FAILED
)
if not exist ".env.example" (
    echo [ERROR] .env.example is missing.
    goto FAILED
)
if not exist "setup-yimzo.ps1" (
    echo [ERROR] setup-yimzo.ps1 is missing.
    goto FAILED
)

echo.
echo [2/6] Checking first-run environment...
if not exist ".env" (
    powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-yimzo.ps1"
    if errorlevel 1 (
        echo [ERROR] First-run environment setup failed.
        goto FAILED
    )
) else (
    echo [INFO] Existing .env found. It will be preserved.
)
if not exist ".env" (
    echo [ERROR] .env was not created.
    goto FAILED
)

echo.
echo [INFO] Checking optional Compose overlays...
set "COMPOSE_OVERLAY="
if exist "docker-compose.drives.yml" (
    set "COMPOSE_OVERLAY=!COMPOSE_OVERLAY! -f docker-compose.drives.yml"
    echo [INFO] Additional media drives configuration found.
)
docker network inspect cloudflared_bridge >nul 2>&1
if not errorlevel 1 (
    if exist "docker-compose.cloudflare.yml" (
        set "COMPOSE_OVERLAY=!COMPOSE_OVERLAY! -f docker-compose.cloudflare.yml"
        echo [INFO] Cloudflare tunnel network found. Attaching Caddy.
    )
) else (
    echo [INFO] Cloudflare tunnel network not found. Deploying for local/LAN access.
)

echo.
echo [3/6] Validating environment and Compose configuration...
docker compose -p %COMPOSE_PROJECT% -f "%COMPOSE_FILE%" %COMPOSE_OVERLAY% config --quiet
if errorlevel 1 (
    echo [ERROR] Docker Compose configuration is invalid. Check .env values.
    goto FAILED
)

echo.
echo [4/6] Building Yimzo images...
docker compose -p %COMPOSE_PROJECT% -f "%COMPOSE_FILE%" %COMPOSE_OVERLAY% build --pull
if errorlevel 1 (
    echo [ERROR] Image build failed. Existing containers were not replaced.
    goto FAILED
)

echo.
echo [5/6] Preparing persistent data and media folders and starting services...
if not exist "Yimzo Data" mkdir "Yimzo Data"
if not exist "Yimzo Media" mkdir "Yimzo Media"

docker compose -p %COMPOSE_PROJECT% -f "%COMPOSE_FILE%" %COMPOSE_OVERLAY% up -d
if errorlevel 1 (
    echo [ERROR] Deployment failed. Recent Yimzo logs:
    docker compose -p %COMPOSE_PROJECT% -f "%COMPOSE_FILE%" %COMPOSE_OVERLAY% logs --tail=100
    goto FAILED
)

echo.
echo [6/6] Waiting for all seven services to become healthy (up to 240 seconds)...
set /a ELAPSED=0

:HEALTH_LOOP
set "ALL_HEALTHY=1"
for %%S in (postgres redis audio-engine api worker web caddy) do (
    set "HEALTH_STATUS="
    for /f "delims=" %%H in ('docker inspect --format="{{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}" %COMPOSE_PROJECT%-%%S-1 2^>nul') do set "HEALTH_STATUS=%%H"
    if not "!HEALTH_STATUS!"=="healthy" set "ALL_HEALTHY=0"
)
if "!ALL_HEALTHY!"=="1" goto HEALTH_PASSED
if !ELAPSED! GEQ 240 goto HEALTH_FAILED
timeout /t 5 /nobreak >nul
set /a ELAPSED+=5
echo Waiting... !ELAPSED!s
goto HEALTH_LOOP

:HEALTH_FAILED
echo.
echo [ERROR] Not all Yimzo services became healthy within 240 seconds.
docker compose -p %COMPOSE_PROJECT% -f "%COMPOSE_FILE%" %COMPOSE_OVERLAY% ps
docker compose -p %COMPOSE_PROJECT% -f "%COMPOSE_FILE%" %COMPOSE_OVERLAY% logs --tail=100
goto FAILED

:HEALTH_PASSED
echo.
echo ========================================
echo     YIMZO DEPLOYMENT COMPLETE
echo ========================================
docker compose -p %COMPOSE_PROJECT% -f "%COMPOSE_FILE%" %COMPOSE_OVERLAY% ps
echo.
echo Open the Management app to complete first-run setup and enter the three public app URLs.
pause
exit /b 0

:FAILED
echo.
echo ========================================
echo          DEPLOYMENT FAILED
echo ========================================
echo Review the error above. Persistent Docker volumes were not removed.
echo This script does not run down, volume-pruning, or destructive cleanup commands.
echo.
pause
exit /b 1
