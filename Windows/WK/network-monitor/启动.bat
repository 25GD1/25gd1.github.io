@echo off
chcp 65001 >nul
title 网络监控中心
cd /d "%~dp0"
echo 正在启动网络监控中心...
node hub.js
pause
