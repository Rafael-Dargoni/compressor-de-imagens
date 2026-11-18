@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Instale o Node.js para usar o compressor. & pause & exit /b 1)
set "IMAGE_APP_PORT=48722"
node -e "fetch('http://127.0.0.1:48722/').then(async r => process.exit(r.ok && (await r.text()).includes('id=' + String.fromCharCode(34) + 'workspace') ? 0 : 1)).catch(() => process.exit(1))"
if not errorlevel 1 (
  start "" "http://127.0.0.1:48722/"
  exit /b
)
if not exist node_modules\jpegtran-bin (
  call npm ci
  if errorlevel 1 (pause & exit /b 1)
)
node server.mjs --open
if errorlevel 1 pause
