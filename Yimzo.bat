@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Yimzo Deployment Launcher

echo ========================================
echo         YIMZO LAUNCHER
echo ========================================
echo.

where powershell.exe >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Windows PowerShell is required.
    goto FAILED
)

if not exist "%~dp0deploy-yimzo.ps1" (
    echo [ERROR] deploy-yimzo.ps1 was not found in the repository root.
    goto FAILED
)

echo [INFO] Launching deploy-yimzo.ps1...
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy-yimzo.ps1"
set "PS_EXIT=%ERRORLEVEL%"

if not "%PS_EXIT%"=="0" (
    echo.
    echo [ERROR] Deployment failed with exit code %PS_EXIT%.
    goto FAILED
)

echo.
echo [OK] Yimzo deployment completed successfully.
exit /b 0

:FAILED
echo.
echo ========================================
echo         YIMZO LAUNCHER FAILED
echo ========================================
echo.
pause
exit /b 1
