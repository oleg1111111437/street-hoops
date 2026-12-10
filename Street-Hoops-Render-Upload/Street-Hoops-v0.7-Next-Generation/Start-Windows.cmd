@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22 or newer from https://nodejs.org/ and then reopen this launcher.
  pause
  exit /b 1
)
node -e "if(!Number(process.versions.node.split('.')[0]) || Math.max(22,Number(process.versions.node.split('.')[0]))!==Number(process.versions.node.split('.')[0]))process.exit(1)"
if errorlevel 1 (
  echo Node.js 22 or newer is required.
  pause
  exit /b 1
)
set HOST=127.0.0.1
set PORT=8080
echo Street Hoops - open http://localhost:8080 in Chrome or Edge.
echo Keep this window open while playing. Press Ctrl+C to stop.
node server.mjs
pause
