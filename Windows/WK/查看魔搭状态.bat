@echo off
chcp 65001 >nul
title ModelScope Status
cd /d "%~dp0moda"
node status.js
echo.
echo Press any key to close...
pause >nul