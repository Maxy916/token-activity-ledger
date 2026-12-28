@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
chcp 65001 >nul
set "NODE_OPTIONS="
set "NODE_PATH="
set "NODE=node"
if exist "runtime\" (
  set "NODE=%~dp0runtime\node.exe"
  if not exist "runtime\node.exe" (
    echo 便携版文件不完整。请重新下载并全部解压，保留 runtime 文件夹。
    pause
    exit /b 1
  )
) else (
  where node >nul 2>nul || (
    echo 当前是源代码版。请从 GitHub Releases 下载文件名含 portable 的 ZIP，全部解压后再试。
    pause
    exit /b 1
  )
)
"%NODE%" demo.cjs || (echo 示例启动失败，请确认已完整解压且文件夹可写。 & pause & exit /b 1)
if /i not "%~1"=="--no-browser" start "" "%~dp0.demo\workbuddysite\index.html"
