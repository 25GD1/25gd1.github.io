@echo off
chcp 65001 >nul
title Miaoda Login
cd /d "%~dp0miaoda"
node login.js
echo.
echo Press any key to close...
pause >nul
