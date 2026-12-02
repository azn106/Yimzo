@echo off
setlocal EnableExtensions EnableDelayedExpansion

cd /d "%~dp0"
title Yimzo - Update

set "COMPOSE_PROJECT=yimzo-v1"
set "COMPOSE_FILE=docker-compose.yml"

echo ========================================
echo             YIMZO UPDATE
echo ========================================
echo.

echo [1/7] Checking Git...
where git >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Git is not installed or not in PATH.
    goto FAILED
)

echo [2/7] Checking Docker and Compose...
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
    echo [ERROR] %COMPOSE_FILE% was not found in the repository root.
    goto FAILED
)
if not exist ".env" (
    echo [ERROR] .env is missing. Restore your local production .env before updating.
    goto FAILED
)

set "COMPOSE_OVERLAY="
if exist "docker-compose.drives.yml" (
    set "COMPOSE_OVERLAY=!COMPOSE_OVERLAY! -f docker-compose.drives.yml"
    echo [INFO] Additional media drives configuration found.
)
docker network inspect cloudflared_bridge >nul 2>&1
if not errorlevel 1 (
    if exist "docker-compose.cloudflare.yml" (
        set "COMPOSE_OVERLAY=!COMPOSE_OVERLAY! -f docker-compose.cloudflare.yml"
        echo [INFO] Cloudflare tunnel network found.
    )
)

echo.
echo [3/7] Checking Git branch and local changes...
for /f "delims=" %%B in ('git branch --show-current') do set "CURRENT_BRANCH=%%B"
if not "%CURRENT_BRANCH%"=="main" (
    echo [ERROR] This checkout is on branch "%CURRENT_BRANCH%", not "main".
    echo Switch to main before updating.
    goto FAILED
)
git diff --quiet
if errorlevel 1 (
    echo [ERROR] Tracked local changes were found. Commit or safely stash them first.
    goto FAILED
)
git diff --cached --quiet
if errorlevel 1 (
    echo [ERROR] Staged local changes were found. Commit or unstage them first.
    goto FAILED
)
git status --porcelain --untracked-files=all | findstr /r /c:"^??" >nul
if not errorlevel 1 (
    echo [ERROR] Untracked local files were found. Review or safely move them before updating.
    goto FAILED
)

echo.
echo [4/7] Creating a pre-update database, data and media backup...
if not exist "infrastructure\database\backup.ps1" (
    echo [ERROR] Backup script is missing. Refusing to update without a backup.
    goto FAILED
)
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0infrastructure\database\backup.ps1" -BackupDir "%~dp0backups"
if errorlevel 1 (
    echo [ERROR] Pre-update backup failed. The update has been cancelled.
    goto FAILED
)

echo.
echo [5/7] Pulling latest main...
git pull --ff-only origin main
if errorlevel 1 (
    echo [ERROR] Could not update from origin/main.
    goto FAILED
)

echo.
echo [6/7] Validating Compose configuration and building...
docker compose -p %COMPOSE_PROJECT% -f "%COMPOSE_FILE%" %COMPOSE_OVERLAY% config --quiet
if errorlevel 1 (
    echo [ERROR] Docker Compose configuration is invalid.
    goto FAILED
)
docker compose -p %COMPOSE_PROJECT% -f "%COMPOSE_FILE%" %COMPOSE_OVERLAY% build --pull
if errorlevel 1 (
    echo [ERROR] Docker image build failed. Running containers have not been replaced.
    goto FAILED
)

echo.
echo [7/7] Deploying Yimzo services...
docker compose -p %COMPOSE_PROJECT% -f "%COMPOSE_FILE%" %COMPOSE_OVERLAY% up -d
if errorlevel 1 (
    echo [ERROR] Yimzo deployment failed. Recent logs:
    docker compose -p %COMPOSE_PROJECT% -f "%COMPOSE_FILE%" %COMPOSE_OVERLAY% logs --tail=100
    goto FAILED
)

echo.
echo Waiting for all seven services to become healthy (up to 240 seconds)...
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
echo          YIMZO UPDATE COMPLETE
echo ========================================
docker compose -p %COMPOSE_PROJECT% -f "%COMPOSE_FILE%" %COMPOSE_OVERLAY% ps
echo.
pause
exit /b 0

:FAILED
echo.
echo ========================================
echo            UPDATE FAILED
echo ========================================
echo Review the error above. Persistent Docker volumes were not removed.
echo No volume-pruning or destructive cleanup commands are run by this script.
echo.
pause
exit /b 1
