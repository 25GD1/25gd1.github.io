@echo off
chcp 65001 >nul
title Daily Sign-in (Miaoda + ModelScope)
cd /d "%~dp0miaoda"
node like.js
echo.
cd /d "%~dp0moda"
node visit.js
echo.
echo (Auto close in 10s, or press any key)
ping -n 11 127.0.0.1 >nul