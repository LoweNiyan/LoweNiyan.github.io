@echo off
setlocal
chcp 65001 >nul
title nyan.work - Local Admin
cd /d "%~dp0" || exit /b 1
where node >nul 2>&1
if errorlevel 1 (
  echo 请先安装 Node.js 22.12 或更高版本。
  pause
  exit /b 1
)
if not exist "node_modules\codemirror\package.json" (
  echo 正在安装项目依赖，请稍候...
  call npm ci
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
echo 正在重启 nyan.work 本地后台，关闭本窗口可停止服务。
node admin/server.mjs --restart --open
if errorlevel 1 pause
