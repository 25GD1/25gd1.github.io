@echo off
chcp 65001 >nul
title Miaoda Like - Stop
cd /d "%~dp0miaoda"
node stop.js
ping -n 4 127.0.0.1 >nul
