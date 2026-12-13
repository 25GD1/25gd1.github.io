@echo off
title Network Monitor - Stop
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0network-monitor\scripts\stop-monitor.ps1"
echo.
echo (Window closes in 8 seconds, or press any key to close now)
ping -n 9 127.0.0.1 >nul
