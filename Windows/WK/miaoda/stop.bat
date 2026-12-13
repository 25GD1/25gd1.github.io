@echo off
chcp 65001 >nul
title Miaoda Like - Stop
cd /d "%~dp0"
node stop.js
ping -n 4 127.0.0.1 >nul
