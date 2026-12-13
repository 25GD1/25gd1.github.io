@echo off
chcp 65001 >nul
title Miaoda Reset Login
cd /d "%~dp0miaoda"
node reset-login.js
echo.
echo Press any key to close...
pause >nul