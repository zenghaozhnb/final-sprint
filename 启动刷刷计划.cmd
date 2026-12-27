@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 or newer is required. Install it from https://nodejs.org/
  pause
  exit /b 1
)
node "scripts\launch.mjs"
if errorlevel 1 (
  echo.
  echo Failed to start. See the message above or artifacts\logs\stable-server.err.log
  pause
  exit /b 1
)
endlocal
