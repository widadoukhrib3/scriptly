@echo off
setlocal
cd /d "%~dp0"
where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js and npm were not found. Install Node.js 18 or newer, then reopen VS Code.
  pause
  exit /b 1
)
if not exist node_modules\express (
  echo Installing Express dependencies...
  call npm install
  if errorlevel 1 (pause & exit /b 1)
)
start "Scriptly backend" cmd /k npm run dev
timeout /t 2 /nobreak >nul
start "" http://localhost:3002
endlocal
