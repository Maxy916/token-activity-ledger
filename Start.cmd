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
set "WORKBUDDY_MUTEX_HELD="
set "WB_LAUNCH_MODE=auto"
if /i "%~1"=="--choose" set "WB_LAUNCH_MODE=choose"
if /i "%~1"=="--no-browser" set "WB_LAUNCH_MODE=quiet"
if not exist workbuddysite\user-config.js copy /-y workbuddysite\user-config.example.js workbuddysite\user-config.js >nul
"%NODE%" workbuddysite\open.cjs
if errorlevel 1 (
  echo 更新未完成，请检查本机 Codex 会话、文件夹写入权限和上方提示。
  echo 双击 ChooseFolder.cmd 可重新选择数据目录。双击 Demo.cmd 可查看示例。
  echo 已有快照可能不是最新数据。
  if exist workbuddysite\snapshot.js if /i not "%~1"=="--no-browser" start "" "%~dp0workbuddysite\index.html"
  if /i not "%~1"=="--no-browser" pause
  exit /b 1
)
if /i not "%~1"=="--no-browser" start "" "%~dp0workbuddysite\index.html"
