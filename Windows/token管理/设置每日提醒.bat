@echo off
title 额度管家 · 每日提醒设置
cd /d "%~dp0"

set "PWSH="
where pwsh >nul 2>nul
if not errorlevel 1 set "PWSH=pwsh"
if not defined PWSH set "PWSH=powershell"

"%PWSH%" -NoProfile -ExecutionPolicy Bypass -File "reminder-setup.ps1"

echo.
echo 按任意键关闭。
pause >nul
