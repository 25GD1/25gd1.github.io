@echo off
chcp 65001 >nul
title ModelScope Reset Login
cd /d "%~dp0moda"
node reset-login.js
echo.
echo Press any key to close...
pause >nul