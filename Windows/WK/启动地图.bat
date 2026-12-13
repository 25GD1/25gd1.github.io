@echo off
title Network Map - Start
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0network-monitor\scripts\start-map.ps1"
echo.
echo (Window closes in 10 seconds, or press any key to close now)
ping -n 11 127.0.0.1 >nul
