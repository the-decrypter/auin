@echo off
cd /d "%~dp0"
where node >nul 2>nul || (
  echo Install Node.js 22 or newer from https://nodejs.org/ and reopen this window.
  pause
  exit /b 1
)
set "AUIN_APP=%~dp0"
for /f "usebackq delims=" %%i in (`powershell.exe -NoProfile -File "%~dp0Select-Release.ps1"`) do set "AUIN_APP=%%i"
where ollama >nul 2>nul && start "Ollama" /min ollama serve
start "" http://127.0.0.1:7272
node "%AUIN_APP%\auin.mjs"
pause
