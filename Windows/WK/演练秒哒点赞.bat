@echo off
chcp 65001 >nul
title Miaoda Like - Dry Run
cd /d "%~dp0miaoda"
node like.js --dry-run
echo.
echo (Auto close in 10s, or press any key)
ping -n 11 127.0.0.1 >nul
