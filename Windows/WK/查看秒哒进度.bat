@echo off
chcp 65001 >nul
title Miaoda Like - Progress
cd /d "%~dp0miaoda"
node status.js
echo.
echo Press any key to close...
pause >nul
