@echo off
chcp 65001 >nul
title ModelScope Login
cd /d "%~dp0moda"
node login.js
echo.
echo Press any key to close...
pause >nul