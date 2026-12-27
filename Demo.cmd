@echo off
setlocal
cd /d "%~dp0" || exit /b 1
node demo.cjs || (echo Demo failed. Please check Node.js 24. & pause & exit /b 1)
if /i not "%~1"=="--no-browser" start "" "%~dp0.demo\workbuddysite\index.html"
