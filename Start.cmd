@echo off
setlocal
cd /d "%~dp0" || exit /b 1
chcp 65001 >nul
set "WORKBUDDY_MUTEX_HELD="
where node >nul 2>nul || (echo Please install Node.js 24. & pause & exit /b 1)
if not exist workbuddysite\user-config.js copy /-y workbuddysite\user-config.example.js workbuddysite\user-config.js >nul
node workbuddysite\open.cjs
if errorlevel 1 (
  echo Check your Codex sessions and Python 3.14 for compressed logs. Only an existing snapshot can be displayed.
  if exist workbuddysite\snapshot.js if /i not "%~1"=="--no-browser" start "" "%~dp0workbuddysite\index.html"
  pause
  exit /b 1
)
if /i not "%~1"=="--no-browser" start "" "%~dp0workbuddysite\index.html"
