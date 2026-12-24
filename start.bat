@echo off
chcp 65001 >nul
cd /d "%~dp0"
title FileClassAI
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is missing. Please install version 22.13 or later from https://nodejs.org
  pause
  exit /b 1
)
if not exist node_modules (
  echo Downloading packages, this happens only once ...
  call npm ci --ignore-scripts
  if errorlevel 1 goto failed
)
if not exist dist\index.html (
  echo Building the user interface ...
  call npm run build
  if errorlevel 1 goto failed
)
echo Stop with Ctrl+C or by closing this window.
call npm start
if errorlevel 1 goto failed
exit /b 0
:failed
echo.
echo FileClassAI was stopped or could not start. See the messages above.
pause
exit /b 1
