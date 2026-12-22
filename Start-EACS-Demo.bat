@echo off
setlocal
set "PROJECT_ROOT=%~dp0"
set "LAUNCHER=%PROJECT_ROOT%Start-EACS-Demo.ps1"

if not exist "%LAUNCHER%" (
  echo ERROR: Start-EACS-Demo.ps1 was not found.
  echo Place this BAT file in the root of your eacs-capstone folder,
  echo beside Start-EACS-Demo.ps1.
  pause
  exit /b 1
)

echo ========================================================
echo   EACS CAPSTONE DEMO LAUNCHER
echo ========================================================
echo Starting/checking backend, web dashboards, and SOS watcher...
echo After startup, click SOS in Driver Console. The watcher should
ECHO start SUMO automatically; do not run run_simulation.py manually.
echo.

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%LAUNCHER%"
set "EXIT_CODE=%ERRORLEVEL%"

echo.
if not "%EXIT_CODE%"=="0" (
  echo EACS startup reported an error. Read the message above.
) else (
  echo Launcher finished. Keep the opened backend, app, and watcher windows running.
  echo Driver SOS is what starts SUMO; no manual bridge command is needed per SOS.
)
pause
exit /b %EXIT_CODE%
