@echo off
chcp 65001 >nul
title Daily Sign-in Settings
cd /d "%~dp0miaoda"
node schedule.js
echo.
echo Press any key to close...
pause >nul