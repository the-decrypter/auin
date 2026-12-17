@echo off
cd /d "%~dp0"
where node >nul 2>nul || (
  echo Install Node.js 22 or newer from https://nodejs.org/ and reopen this window.
  pause
  exit /b 1
)
where ollama >nul 2>nul && start "Ollama" /min ollama serve
start "" http://127.0.0.1:7272
node auin.mjs
pause
