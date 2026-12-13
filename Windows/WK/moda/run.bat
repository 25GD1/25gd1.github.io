@echo off
chcp 65001 >nul
title ModelScope Daily Visit
cd /d "%~dp0"
node visit.js
echo.
echo (Auto close in 10s, or press any key)
ping -n 11 127.0.0.1 >nul